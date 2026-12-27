import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  addDoc,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { db } from "../firebaseConnection";
import { roundCurrency, itemDate, toTs, parseNumber } from "../utils/financial";
import { selectInitialBalance } from "./reportsService";
import { PLAN_CONFIG } from "../constants/appConfig";

const QR_CASH_REGISTER_CONFIG_KEY = "@tig_config_caixa_qr";
// Correção 11: o prazo de exclusão tem UMA fonte, `PLAN_CONFIG.DIAS_EXCLUSAO_IGREJA`
// (7 dias). Não há fallback local: se o appConfig não definir, o erro aparece
// em vez de um segundo valor silencioso.
const DELETION_DAYS = PLAN_CONFIG.CHURCH_DELETION_DAYS;
const DELETION_MS = DELETION_DAYS * 24 * 60 * 60 * 1000;

export const DEFAULT_PRIVACY = {
  ocultarNomesDoadores: true,
  ocultarNomesApp: false,
  ocultarNomesLeitores: true,
};

export function resolvePrivacy(savedPrivacy) {
  const p = savedPrivacy || {};
  return {
    ocultarNomesDoadores:
      typeof p.ocultarNomesDoadores === "boolean"
        ? p.ocultarNomesDoadores
        : DEFAULT_PRIVACY.ocultarNomesDoadores,
    ocultarNomesApp:
      typeof p.ocultarNomesApp === "boolean"
        ? p.ocultarNomesApp
        : DEFAULT_PRIVACY.ocultarNomesApp,
    ocultarNomesLeitores:
      typeof p.ocultarNomesLeitores === "boolean"
        ? p.ocultarNomesLeitores
        : DEFAULT_PRIVACY.ocultarNomesLeitores,
  };
}

export async function loadSettingsData(churchId) {
  if (!churchId) {
    return {
      initialBalanceId: null,
      balanceValue: "",
      savedBalance: null,
      basePixConfig: null,
      pixKey: "",
    };
  }

  let defaultConfig = null;
  try {
    const localRaw = await AsyncStorage.getItem(
      `${QR_CASH_REGISTER_CONFIG_KEY}_${churchId}`
    );
    if (localRaw) {
      defaultConfig = JSON.parse(localRaw);
    }
  } catch {}

  try {
    const configSnap = await getDoc(
      doc(db, "configuracoesCaixaQr", churchId)
    );
    if (configSnap.exists()) {
      defaultConfig = {
        ...(defaultConfig || {}),
        ...(configSnap.data() || {}),
      };
    }
  } catch {}

  const q = query(
    collection(db, "registros"),
    where("igrejaId", "==", churchId),
    where("tipo", "==", "Saldo inicial")
  );
  const snap = await getDocs(q);

  let initialBalanceId = null;
  let balanceValue = "";
  let savedBalance = null;

  // Correção 17: usa o mesmo critério do relatório (`selectInitialBalance`,
  // o mais antigo) em vez de `snap.docs[0]`, cuja ordem não é garantida
  // (a query não tem `orderBy`). Relatório e tela passam a ler o mesmo doc.
  const initialBalance = selectInitialBalance(
    snap.docs.map((d) => ({ id: d.id, ...d.data() }))
  );

  if (initialBalance) {
    const balanceData = initialBalance;
    const amount =
      Number(balanceData.valorRecebidoTotal) || Number(balanceData.valorTotal) || 0;
    initialBalanceId = balanceData.id;
    balanceValue = String(amount).replace(".", ",");
    savedBalance = roundCurrency(amount);
  }

  const pixKey = String(defaultConfig?.chavePix || "").trim();

  return {
    initialBalanceId,
    balanceValue,
    savedBalance,
    basePixConfig: defaultConfig,
    pixKey,
  };
}

export async function saveInitialBalanceConfig({
  targetChurchId,
  userId,
  amountText,
  currentBalanceId,
}) {
  if (!targetChurchId || !userId) {
    return { initialBalanceId: currentBalanceId || null, savedBalance: null };
  }

  const cleanText = String(amountText || "").trim();
  if (!cleanText) {
    return { initialBalanceId: currentBalanceId || null, savedBalance: null };
  }

  const amount = roundCurrency(parseNumber(cleanText));
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("Informe um saldo inicial válido.");
  }

  let currentId = currentBalanceId || null;
  let duplicates = 0;

  if (!currentId) {
    const existingQuery = query(
      collection(db, "registros"),
      where("igrejaId", "==", targetChurchId),
      where("tipo", "==", "Saldo inicial")
    );
    const existingSnap = await getDocs(existingQuery);
    if (!existingSnap.empty) {
      // Correção 17: se houver mais de um "Saldo inicial", o canônico é o
      // mais antigo (mesmo critério do relatório). Os demais NÃO são
      // apagados aqui: dois documentos podem ter valores diferentes e
      // apagar um deles seria perda de dado financeiro. Eles ficam
      // inertes para leitura/edição (ambas usam o mais antigo) até uma
      // limpeza manual/comparação de valores — ver `duplicados` no retorno.
      duplicates = Math.max(0, existingSnap.docs.length - 1);
      const oldest = selectInitialBalance(
        existingSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
      );
      currentId = oldest ? oldest.id : existingSnap.docs[0].id;
    }
  }

  if (currentId) {
    // Correção 17: a edição preserva a data histórica. Antes,
    // `valoresRecebidos` era reescrito com `data: Date.now()`, mudando a
    // data do saldo inicial para hoje a cada edição. Agora o recebimento
    // mantém a data (e o `id`) do recebimento existente; `data`/`reg`/
    // `createdAt` do documento nem entram no `updateDoc`, então também
    // são preservados.
    const currentSnap = await getDoc(doc(db, "registros", currentId));
    const current = currentSnap.exists() ? currentSnap.data() : {};
    const currentReceived = Array.isArray(current.valoresRecebidos)
      ? current.valoresRecebidos
      : [];
    const firstReceipt = currentReceived[0] || {};
    const originalDate =
      toTs(firstReceipt.data) ||
      itemDate(current) ||
      Date.now(); // só para doc sem nenhuma data (malformado); não há o que preservar
    const receiptId =
      firstReceipt.id != null
        ? String(firstReceipt.id)
        : String(originalDate);

    await updateDoc(doc(db, "registros", currentId), {
      valorTotal: amount,
      valorRecebidoTotal: amount,
      valoresRecebidos: [
        { valor: amount, data: originalDate, id: receiptId },
      ],
      status: "quitada",
      updatedAt: Date.now(),
    });
  } else {
    const now = Date.now();
    const docRef = await addDoc(collection(db, "registros"), {
      igrejaId: targetChurchId,
      idUsuario: userId,
      tipoMovimento: "entrada",
      tipo: "Saldo inicial",
      data: now,
      descricao: "Saldo inicial",
      valorTotal: amount,
      valoresRecebidos: [{ valor: amount, data: now, id: String(now) }],
      valorRecebidoTotal: amount,
      observacao: "",
      status: "quitada",
      reg: now,
      createdAt: now,
    });
    currentId = docRef.id;
  }

  return {
    initialBalanceId: currentId,
    savedBalance: amount,
    // Correção 17: nº de "Saldo inicial" extras encontrados (além do
    // canônico). > 0 indica que existe duplicado a limpar manualmente.
    initialBalanceDuplicates: duplicates,
  };
}

export async function savePixKeyConfig({
  churchId,
  churchName,
  currentName,
  keyText,
  basePixConfig,
}) {
  if (!churchId) return null;

  const cleanKey = String(keyText || "").trim();
  const currentBase = basePixConfig || {};
  const cleanReceiver = String(
    currentBase.nomeRecebedor || churchName || ""
  ).trim();

  const defaultPayload = {
    ...currentBase,
    igrejaId: churchId,
    nomeCaixa:
      String(currentBase.nomeCaixa || currentName || "").trim() ||
      "Caixa Principal",
    chavePix: cleanKey,
    nomeRecebedor: cleanReceiver,
    caixaIdPadrao: currentBase.caixaIdPadrao || "",
    atualizadoEm: Date.now(),
  };

  try {
    await AsyncStorage.setItem(
      `${QR_CASH_REGISTER_CONFIG_KEY}_${churchId}`,
      JSON.stringify(defaultPayload)
    );
  } catch {}

  await setDoc(doc(db, "configuracoesCaixaQr", churchId), defaultPayload, {
    merge: true,
  });

  if (currentBase.caixaIdPadrao) {
    try {
      await updateDoc(doc(db, "caixasQr", currentBase.caixaIdPadrao), {
        chavePix: cleanKey,
        nomeRecebedor: defaultPayload.nomeRecebedor,
        atualizadoEm: Date.now(),
      });
    } catch {}
  }

  return { pixKey: cleanKey, basePixConfig: defaultPayload };
}

export async function saveChurchPrivacy(churchId, updated) {
  if (!churchId) return;
  await updateDoc(doc(db, "igrejas", churchId), {
    privacidade: updated,
    updatedAt: Date.now(),
  });
}

export async function scheduleChurchDeletion(churchId, uid) {
  if (!churchId) return null;
  const now = Date.now();
  const scheduledAt = now + DELETION_MS;

  await updateDoc(doc(db, "igrejas", churchId), {
    exclusaoAgendadaEm: now,
    exclusaoPrevistaEm: scheduledAt,
    exclusaoSolicitadaPor: uid || null,
    updatedAt: now,
  });

  return scheduledAt;
}

export async function cancelChurchDeletion(churchId) {
  if (!churchId) return;
  await updateDoc(doc(db, "igrejas", churchId), {
    exclusaoAgendadaEm: null,
    exclusaoPrevistaEm: null,
    exclusaoSolicitadaPor: null,
    updatedAt: Date.now(),
  });
}