// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/salesService.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `salesService.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "../../firebaseConnection";
import { createQrAccess12h } from "../qrAccessService";
import { roundCurrency } from "../../utils/money";
import {
  ACTIVE_CASH_REGISTER_KEY,
  CASH_REGISTER_CACHE_KEY,
  QR_CASH_REGISTER_CONFIG_KEY,
  CASH_REGISTER_STATUS_OPEN,
  CASH_REGISTER_STATUS_AWAITING_APPROVAL,
} from "./qrCashRegisterConstants";
import { formatCurrencyBRL } from "./salesFormatting";
import {
  cashRegisterHasEntries,
  cashRegisterHasEntriesForApproval,
  normalizeEntryCollection,
  removeItemFromCollection,
  sumEntryList,
} from "./cashRegisterEntries";

export function normalizeCashRegisterSlug(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .toUpperCase();
}

export function buildCashRegisterScopeKeys({
  churchId,
  cashRegisterId = "",
  cashRegisterName = "",
  qrId = "",
}) {
  if (!churchId) {
    return { scope: "", activeKey: "", cacheKey: "" };
  }
  let scope = "PADRAO";
  if (String(cashRegisterId || "").trim()) {
    scope = `ID_${normalizeCashRegisterSlug(cashRegisterId)}`;
  } else if (String(cashRegisterName || "").trim()) {
    scope = `NOME_${normalizeCashRegisterSlug(cashRegisterName)}`;
  } else if (String(qrId || "").trim()) {
    scope = `QR_${normalizeCashRegisterSlug(qrId)}`;
  }
  return {
    scope,
    activeKey: `${ACTIVE_CASH_REGISTER_KEY}_${churchId}_${scope}`,
    cacheKey: `${CASH_REGISTER_CACHE_KEY}_${churchId}_${scope}`,
  };
}

export async function clearQrCashRegisterCache({ cacheKey, activeKey }) {
  try {
    if (cacheKey) await AsyncStorage.removeItem(cacheKey);
    if (activeKey) await AsyncStorage.removeItem(activeKey);
  } catch {}
}

export async function fetchQrCashRegisterDocumentById(cashRegisterId) {
  const cleanId = String(cashRegisterId || "").trim();
  if (!cleanId || !db) return null;

  try {
    const snap = await getDoc(doc(db, "caixasQr", cleanId));
    if (!snap?.exists?.()) return null;
    const data = snap.data() || {};
    if (!cashRegisterHasEntries(data)) return null;
    return {
      id: snap.id,
      ...data,
    };
  } catch {
    return null;
  }
}

export async function deleteQrCashRegisterHistoryEntry({
  item,
  currentSource,
  currentCashRegisterId = "",
  defaultCashRegisterName = "Caixa Vendas",
  cacheKey = "",
  activeKey = "",
}) {
  const targetCashRegisterId = currentSource?.id || currentCashRegisterId;
  if (!item || !targetCashRegisterId || !db) {
    throw new Error("Não foi possível identificar o lançamento para exclusão.");
  }

  const targetRef = doc(db, "caixasQr", targetCashRegisterId);
  const sourceField = item.__sourceField;

  // A exclusão roda dentro de uma transação: o documento é lido de novo
  // lá dentro e as listas e os totais são recalculados a partir dele.
  // Antes, o código lia o documento só para conferir se estava aberto e
  // montava as listas a partir da cópia (possivelmente velha) do celular:
  // se outro vendedor registrasse uma venda ao mesmo tempo, a exclusão
  // reescrevia o caixa inteiro com a lista velha e a venda dele sumia.
  // O segundo updateDoc com arrayRemove também some: com o dado fresco
  // a remoção por id já encontra o item.
  let result = null;
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(targetRef);
    if (
      !snap.exists() ||
      snap.data()?.status !== CASH_REGISTER_STATUS_OPEN
    ) {
      throw new Error(
        "Este caixa já foi fechado e aguarda aprovação do tesoureiro ou admin."
      );
    }

    const fresh = snap.data() || {};
    const { newList } = removeItemFromCollection(fresh?.[sourceField], item);

    const finalCashList =
      sourceField === "lancamentosEspecie"
        ? newList
        : fresh?.lancamentosEspecie ?? [];
    const finalPixList =
      sourceField === "lancamentosPix"
        ? newList
        : fresh?.lancamentosPix ?? [];
    const finalLaterList =
      sourceField === "lancamentosDepois"
        ? newList
        : fresh?.lancamentosDepois ?? [];

    const newCashTotal = sumEntryList(finalCashList);
    const newPixTotal = sumEntryList(finalPixList);
    const newLaterTotal = sumEntryList(finalLaterList);
    const newGrandTotal = Number(
      (newCashTotal + newPixTotal + newLaterTotal).toFixed(2)
    );
    const noEntriesLeft =
      normalizeEntryCollection(finalCashList).length === 0 &&
      normalizeEntryCollection(finalPixList).length === 0 &&
      normalizeEntryCollection(finalLaterList).length === 0;
    const isCashRegisterEmptyOrMissing = noEntriesLeft || newGrandTotal <= 0;

    const now = Date.now();
    const payloadUpdate = {
      [sourceField]: newList,
      nomeCaixa: defaultCashRegisterName,
      totalEspecie: newCashTotal,
      totalPix: newPixTotal,
      totalDepois: newLaterTotal,
      totalGeral: newGrandTotal,
      atualizadoEm: now,
      ...(isCashRegisterEmptyOrMissing
        ? {
            status: "fechado",
            fechadoEm: now,
          }
        : {}),
    };

    tx.update(targetRef, payloadUpdate);

    result = {
      isCashRegisterEmpty: isCashRegisterEmptyOrMissing,
      updatedDoc: isCashRegisterEmptyOrMissing
        ? null
        : { ...fresh, ...payloadUpdate, id: targetCashRegisterId },
    };
  });

  if (result.isCashRegisterEmpty) {
    await clearQrCashRegisterCache({ cacheKey, activeKey });
    return { isCashRegisterEmpty: true, updatedDoc: null };
  }

  if (result.updatedDoc) {
    await saveQrCashRegisterCache({
      cacheKey,
      activeKey,
      cashRegister: result.updatedDoc,
    });
  }

  return { isCashRegisterEmpty: false, updatedDoc: result.updatedDoc };
}

export async function generateGuestQrCashRegister({
  churchId,
  churchName = "Igreja",
  cashRegisterName = "Caixa Vendas",
  pixConfig,
  currentCashRegisterId = "",
  openCashRegisterId = "",
  explicitId = "",
  createdByUid = null,
  createdByName = "Tesouraria",
}) {
  const pending = await listQrCashRegistersPendingApproval(churchId);
  if (pending.length > 0) {
    throw new Error(
      "Existe um caixa fechado aguardando aprovação do tesoureiro ou admin. Aguarde a baixa para abrir um novo caixa."
    );
  }

  const cleanKey = String(pixConfig?.chavePix || "").trim();
  if (!cleanKey) {
    throw new Error(
      "Configure a chave Pix da igreja em Configurações antes de gerar o QR."
    );
  }
  const cleanReceiver = String(
    pixConfig?.nomeRecebedor || churchName || ""
  ).trim();

  const now = Date.now();
  const candidateId = String(
    currentCashRegisterId || openCashRegisterId || explicitId || ""
  ).trim();

  let targetCashRegisterId = candidateId;
  if (candidateId && db) {
    const candidateSnap = await getDoc(doc(db, "caixasQr", candidateId));
    if (
      candidateSnap.exists() &&
      candidateSnap.data()?.status !== CASH_REGISTER_STATUS_OPEN
    ) {
      targetCashRegisterId = `${generateQrCashRegisterId(churchId)}_${Math.random()
        .toString(36)
        .slice(2, 6)}`;
    }
  }
  if (!targetCashRegisterId) {
    targetCashRegisterId = `${generateQrCashRegisterId(churchId)}_${Math.random()
      .toString(36)
      .slice(2, 6)}`;
  }

  const qrPass = await createQrAccess12h({
    churchId,
    churchName,
    createdByUid,
    createdByName,
    route: "PaginaQr",
    title: cashRegisterName,
  });

  await updateDoc(doc(db, "acessosQr", qrPass.qrId), {
    caixaId: targetCashRegisterId,
    nomeCaixa: cashRegisterName,
    chavePix: cleanKey,
    nomeRecebedor: cleanReceiver || churchName || "Igreja",
  });

  await setDoc(
    doc(db, "caixasQr", targetCashRegisterId),
    {
      igrejaId: churchId,
      igrejaNome: churchName,
      nomeCaixa: cashRegisterName,
      chavePix: cleanKey,
      nomeRecebedor: cleanReceiver || churchName || "Igreja",
      qrId: qrPass.qrId,
      status: CASH_REGISTER_STATUS_OPEN,
      abertoEm: now,
      atualizadoEm: now,
    },
    { merge: true }
  );

  return {
    qrId: qrPass.qrId,
    qrPayload: qrPass.qrPayload,
    cashRegisterId: targetCashRegisterId,
    cashRegisterName,
  };
}

export async function loadQrCashRegisterConfig(churchId, qrId = "") {
  if (!churchId) return { defaultConfig: null, accessMeta: null };

  let defaultConfig = null;
  try {
    const localRaw = await AsyncStorage.getItem(
      `${QR_CASH_REGISTER_CONFIG_KEY}_${churchId}`
    );
    if (localRaw) defaultConfig = JSON.parse(localRaw);
  } catch {}

  try {
    const snap = await getDoc(doc(db, "configuracoesCaixaQr", churchId));
    if (snap.exists()) {
      defaultConfig = { ...(defaultConfig || {}), ...(snap.data() || {}) };
      await AsyncStorage.setItem(
        `${QR_CASH_REGISTER_CONFIG_KEY}_${churchId}`,
        JSON.stringify(defaultConfig)
      );
    }
  } catch {}

  let accessMeta = null;
  if (qrId) {
    try {
      const snapQr = await getDoc(doc(db, "acessosQr", qrId));
      if (snapQr.exists()) accessMeta = snapQr.data() || null;
    } catch {}
  }

  return { defaultConfig, accessMeta };
}

export async function saveQrCashRegisterCache({ cacheKey, activeKey, cashRegister }) {
  if (!cacheKey || !cashRegister?.id || cashRegister?.status !== CASH_REGISTER_STATUS_OPEN) {
    return;
  }
  try {
    await AsyncStorage.setItem(cacheKey, JSON.stringify(cashRegister));
    if (activeKey) {
      await AsyncStorage.setItem(activeKey, cashRegister.id);
    }
  } catch {}
}

export async function readQrCashRegisterCache({
  churchId,
  explicitId = "",
  configuredCashRegisterName = "",
  activeKey = "",
  cacheKey = "",
}) {
  if (!churchId) return { savedId: "", compatibleCache: null };

  let savedId = "";
  let compatibleCache = null;

  try {
    if (cacheKey) {
      const raw = await AsyncStorage.getItem(cacheKey);
      if (raw) {
        const cached = JSON.parse(raw);
        const sameId = !explicitId || cached?.id === explicitId;
        const sameName =
          !configuredCashRegisterName ||
          !cached?.nomeCaixa ||
          normalizeCashRegisterSlug(cached.nomeCaixa) ===
            normalizeCashRegisterSlug(configuredCashRegisterName);

        if (
          cached?.igrejaId === churchId &&
          cached?.status === CASH_REGISTER_STATUS_OPEN &&
          sameId &&
          sameName
        ) {
          compatibleCache = cached;
          if (cached?.id) savedId = cached.id;
        } else {
          await clearQrCashRegisterCache({ cacheKey, activeKey });
        }
      }
    }

    if (!savedId && activeKey) {
      const savedActive = (await AsyncStorage.getItem(activeKey)) || "";
      if (savedActive && db) {
        const activeSnap = await getDoc(doc(db, "caixasQr", savedActive));
        if (
          activeSnap.exists() &&
          activeSnap.data()?.status === CASH_REGISTER_STATUS_OPEN
        ) {
          savedId = savedActive;
        } else {
          await clearQrCashRegisterCache({ cacheKey, activeKey });
        }
      }
    }
  } catch {}

  return { savedId, compatibleCache };
}

export function generateQrCashRegisterId(churchId = "") {
  const churchSuffix = String(churchId || "QR")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(-4)
    .toUpperCase();
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `CAIXA-${stamp}-${churchSuffix || "GERAL"}-${rand}`;
}

export async function findOpenQrCashRegister({ churchId, preferredCashRegisterId = "" }) {
  if (!churchId) return null;

  if (preferredCashRegisterId) {
    const preferredRef = doc(db, "caixasQr", preferredCashRegisterId);
    const preferredSnap = await getDoc(preferredRef);
    if (
      preferredSnap.exists() &&
      preferredSnap.data()?.status === CASH_REGISTER_STATUS_OPEN
    ) {
      return { id: preferredSnap.id, ...preferredSnap.data() };
    }
  }

  const q = query(
    collection(db, "caixasQr"),
    where("igrejaId", "==", churchId),
    where("status", "==", CASH_REGISTER_STATUS_OPEN),
    limit(10)
  );
  const snap = await getDocs(q);
  if (snap.empty) return null;

  const sorted = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((c) => c.status === CASH_REGISTER_STATUS_OPEN)
    .sort((a, b) => (b.abertoEm || 0) - (a.abertoEm || 0));
  return sorted[0] || null;
}

export async function getOrCreateOpenCashRegister({
  churchId,
  churchName = "",
  qrId = "",
  preferredCashRegisterId = "",
}) {
  if (!churchId) return null;

  const pending = await listQrCashRegistersPendingApproval(churchId);
  if (pending.length > 0) {
    throw new Error(
      "Existe um caixa fechado aguardando aprovação do tesoureiro ou admin. Aguarde a baixa para continuar."
    );
  }

  if (preferredCashRegisterId) {
    const preferredSnap = await getDoc(doc(db, "caixasQr", preferredCashRegisterId));
    if (preferredSnap.exists()) {
      const preferredData = preferredSnap.data() || {};
      if (preferredData.status === CASH_REGISTER_STATUS_OPEN) {
        return { id: preferredSnap.id, ...preferredData };
      }
      if (
        preferredData.status === CASH_REGISTER_STATUS_AWAITING_APPROVAL ||
        preferredData.status === "aprovado" ||
        preferredData.status === "rejeitado"
      ) {
        throw new Error(
          "Este caixa já foi encerrado e aguarda ou concluiu a aprovação do tesoureiro ou admin."
        );
      }
    }
  }

  const existing = await findOpenQrCashRegister({ churchId });
  if (existing && existing.status === CASH_REGISTER_STATUS_OPEN) {
    return existing;
  }

  const newId = generateQrCashRegisterId(churchId);
  const now = Date.now();
  const newCashRegister = {
    igrejaId: churchId,
    igrejaNome: churchName,
    qrId,
    status: CASH_REGISTER_STATUS_OPEN,
    abertoEm: now,
    fechadoEm: null,
    lancamentosEspecie: [],
    lancamentosPix: [],
    lancamentosDepois: [],
    totalEspecie: 0,
    totalPix: 0,
    totalDepois: 0,
    totalGeral: 0,
  };

  await setDoc(doc(db, "caixasQr", newId), newCashRegister);
  return { id: newId, ...newCashRegister };
}

export async function recordSaleInQrCashRegister({
  churchId,
  churchName = "",
  qrId = "",
  cashRegisterId = "",
  basketItems = [],
  total = 0,
  paymentMethod = "especie",
  buyerName = "",
}) {
  const totalNumber = Number(total);
  if (!churchId) {
    throw new Error("Igreja não identificada para registrar a venda.");
  }
  if (!Array.isArray(basketItems) || basketItems.length === 0) {
    throw new Error("Adicione pelo menos um produto na cesta.");
  }
  if (!Number.isFinite(totalNumber) || totalNumber <= 0) {
    throw new Error("O valor total deve ser maior que zero.");
  }

  const cleanBuyer = String(buyerName || "").trim();
  if (paymentMethod === "depois" && !cleanBuyer) {
    throw new Error(
      "Informe o nome do comprador para registrar como Pagar Depois."
    );
  }

  const currentCashRegister = await getOrCreateOpenCashRegister({
    churchId,
    churchName,
    qrId,
    preferredCashRegisterId: cashRegisterId,
  });

  if (!currentCashRegister || currentCashRegister.status !== CASH_REGISTER_STATUS_OPEN) {
    throw new Error(
      "Não é possível lançar vendas em um caixa fechado aguardando aprovação."
    );
  }

  const roundedAmount = Number(totalNumber.toFixed(2));
  const now = Date.now();

  const itemsSummary = basketItems.map((entry) => ({
    produtoId: entry.produto.id,
    nome: entry.produto.nome,
    precoUnitario: Number(entry.produto.preco) || 0,
    quantidade: Number(entry.quantidade) || 1,
    subtotal: Number(
      (
        (Number(entry.produto.preco) || 0) * (Number(entry.quantidade) || 1)
      ).toFixed(2)
    ),
  }));

  const saleEntry = {
    id: `LANC-${now}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
    formaPagamento: paymentMethod,
    nomeComprador: paymentMethod === "depois" ? cleanBuyer : null,
    itens: itemsSummary,
    total: roundedAmount,
    criadoEm: now,
  };

  const arrayField =
    paymentMethod === "pix"
      ? "lancamentosPix"
      : paymentMethod === "depois"
      ? "lancamentosDepois"
      : "lancamentosEspecie";

  const totalField =
    paymentMethod === "pix"
      ? "totalPix"
      : paymentMethod === "depois"
      ? "totalDepois"
      : "totalEspecie";

  const cashRegisterRef = doc(db, "caixasQr", currentCashRegister.id);
  await updateDoc(cashRegisterRef, {
    [arrayField]: arrayUnion(saleEntry),
    [totalField]: increment(roundedAmount),
    totalGeral: increment(roundedAmount),
    atualizadoEm: now,
  });

  const updatedSnap = await getDoc(cashRegisterRef);
  return {
    cashRegisterId: currentCashRegister.id,
    saleEntry,
    cashRegister: updatedSnap.exists()
      ? { id: updatedSnap.id, ...updatedSnap.data() }
      : null,
  };
}

export async function closeQrCashRegisterSale({
  churchId,
  churchName,
  qrId,
  openCashRegister,
  explicitId = "",
  currentCashRegisterId = "",
  basketItems = [],
  total = 0,
  paymentMethod = "especie",
  buyerName = "",
  displayCashRegisterName = "Caixa",
}) {
  const trimmedBuyer = String(buyerName || "").trim();
  const normalizedItems = basketItems.map((entry) => ({
    ...entry,
    produto: entry.produto?.avulso
      ? { ...entry.produto, id: "avulso", nome: "Valor avulso" }
      : entry.produto,
  }));

  const validPreferredId =
    openCashRegister && openCashRegister.status === CASH_REGISTER_STATUS_OPEN
      ? openCashRegister.id
      : "";

  const ensuredCashRegister = await getOrCreateOpenCashRegister({
    churchId,
    churchName,
    qrId,
    preferredCashRegisterId: validPreferredId,
  });

  const result = await recordSaleInQrCashRegister({
    churchId,
    churchName,
    qrId,
    cashRegisterId: ensuredCashRegister?.id || "",
    basketItems: normalizedItems,
    total,
    paymentMethod,
    buyerName: paymentMethod === "depois" ? trimmedBuyer : "",
  });

  const previousBase =
    openCashRegister && openCashRegister.status === CASH_REGISTER_STATUS_OPEN
      ? openCashRegister
      : ensuredCashRegister || {};
  const previousTotal = Number(previousBase.totalGeral || 0);
  const returnedCashRegister = result?.cashRegister;
  const returnedTotal = Number(returnedCashRegister?.totalGeral || 0);

  const updatedCashRegister =
    returnedCashRegister && returnedTotal > previousTotal
      ? { ...returnedCashRegister, status: CASH_REGISTER_STATUS_OPEN }
      : {
          ...previousBase,
          ...(returnedCashRegister || {}),
          id: returnedCashRegister?.id || ensuredCashRegister?.id || previousBase.id,
          status: CASH_REGISTER_STATUS_OPEN,
          totalEspecie: roundCurrency(
            Number(previousBase.totalEspecie || 0) +
              (paymentMethod === "especie" ? total : 0)
          ),
          totalPix: roundCurrency(
            Number(previousBase.totalPix || 0) +
              (paymentMethod === "pix" ? total : 0)
          ),
          totalDepois: roundCurrency(
            Number(previousBase.totalDepois || 0) +
              (paymentMethod === "depois" ? total : 0)
          ),
          totalGeral: roundCurrency(previousTotal + total),
        };

  const methodLabel =
    paymentMethod === "pix"
      ? "PIX"
      : paymentMethod === "depois"
      ? `Pagar Depois · ${trimmedBuyer}`
      : "Espécie";

  return {
    updatedCashRegister,
    confirmationMessage: `${formatCurrencyBRL(total)} (${methodLabel}).`,
  };
}

export async function closeCashRegisterForApproval({
  openCashRegister,
  currentCashRegisterId = "",
  churchId = "",
  churchName = "",
  qrId = "",
  defaultCashRegisterName = "Caixa Vendas",
  cacheKey = "",
  activeKey = "",
  closedByUid = null,
  closedByName = null,
}) {
  const targetId = String(openCashRegister?.id || currentCashRegisterId || "").trim();
  if (!targetId || !db) {
    throw new Error("Não há caixa aberto com lançamentos para encerrar.");
  }

  const cashRegisterRef = doc(db, "caixasQr", targetId);
  const currentSnap = await getDoc(cashRegisterRef);
  if (currentSnap.exists() && currentSnap.data()?.status !== CASH_REGISTER_STATUS_OPEN) {
    throw new Error("Este caixa já foi encerrado.");
  }

  const currentData = currentSnap.exists()
    ? { id: currentSnap.id, ...currentSnap.data() }
    : { id: targetId, ...(openCashRegister || {}) };

  const cashTotal = sumEntryList(currentData.lancamentosEspecie);
  const pixTotal = sumEntryList(currentData.lancamentosPix);
  const laterTotal = sumEntryList(currentData.lancamentosDepois);
  const grandTotal = roundCurrency(cashTotal + pixTotal + laterTotal);

  if (grandTotal <= 0) {
    throw new Error("Adicione ao menos um lançamento antes de fechar o caixa.");
  }

  const now = Date.now();
  const closingPayload = {
    igrejaId: currentData.igrejaId || churchId,
    igrejaNome: currentData.igrejaNome || churchName,
    qrId: currentData.qrId || qrId || "",
    nomeCaixa: defaultCashRegisterName,
    status: CASH_REGISTER_STATUS_AWAITING_APPROVAL,
    fechadoEm: now,
    encerradoEm: now,
    encerradoPorUid: closedByUid || null,
    encerradoPorNome: closedByName || null,
    totalEspecie: cashTotal,
    totalPix: pixTotal,
    totalDepois: laterTotal,
    totalGeral: grandTotal,
    atualizadoEm: now,
  };

  await updateDoc(cashRegisterRef, closingPayload);
  await clearQrCashRegisterCache({ cacheKey, activeKey });

  return {
    closedCashRegister: {
      ...currentData,
      ...closingPayload,
    },
  };
}

export async function listQrCashRegistersPendingApproval(churchId) {
  if (!churchId) return [];

  const q = query(
    collection(db, "caixasQr"),
    where("igrejaId", "==", churchId),
    where("status", "==", CASH_REGISTER_STATUS_AWAITING_APPROVAL),
    limit(20)
  );
  const snap = await getDocs(q);
  if (snap.empty) return [];

  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((c) => cashRegisterHasEntriesForApproval(c))
    .sort(
      (a, b) =>
        (b.encerradoEm || b.atualizadoEm || b.abertoEm || 0) -
        (a.encerradoEm || a.atualizadoEm || a.abertoEm || 0)
    );
}
