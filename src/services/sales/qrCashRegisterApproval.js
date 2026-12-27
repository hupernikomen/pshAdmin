// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/salesService.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `salesService.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.

import {
  collection,
  doc,
  getDoc,
  runTransaction,
} from "firebase/firestore";
import { db } from "../../firebaseConnection";
import { dayTs } from "../../utils/financial";
import { roundCurrency } from "../../utils/money";
import { CASH_REGISTER_STATUS_AWAITING_APPROVAL } from "./qrCashRegisterConstants";

async function resolveQrReleaseCashRegisterName(cashRegister) {
  if (cashRegister?.qrId) {
    try {
      const accessSnap = await getDoc(doc(db, "acessosQr", cashRegister.qrId));
      if (accessSnap.exists()) {
        const accessData = accessSnap.data() || {};
        const releaseName = String(
          accessData.nomeCaixa || accessData.titulo || ""
        ).trim();
        if (releaseName) return releaseName;
      }
    } catch {}
  }

  return String(cashRegister?.nomeCaixa || cashRegister?.titulo || cashRegister?.id || "").trim();
}

export async function approveOrRejectQrCashRegister({
  cashRegister,
  action = "confirmar",
  userId = null,
}) {
  if (!cashRegister?.id || !cashRegister?.igrejaId) {
    throw new Error("Caixa inválido para aprovação.");
  }

  const now = Date.now();
  const cashRegisterRef = doc(db, "caixasQr", cashRegister.id);

  if (action === "rejeitar") {
    // CORREÇÃO 7 — a rejeição verifica o status dentro da transação:
    // um caixa já aprovado não pode mais ser excluído, e rejeitar um
    // caixa que já foi excluído não dá erro (idempotente).
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(cashRegisterRef);
      if (!snap.exists()) {
        return { status: "rejeitado", confirmedTotal: 0, laterCount: 0 };
      }
      if (snap.data()?.status === "aprovado") {
        throw new Error("Caixa já aprovado e lançado no financeiro.");
      }
      tx.delete(cashRegisterRef);
      return { status: "rejeitado", confirmedTotal: 0, laterCount: 0 };
    });
  }

  const todayDate = new Date(now);
  const todayTimestamp = dayTs(todayDate);
  const deadline30DaysDate = new Date(
    todayDate.getFullYear(),
    todayDate.getMonth(),
    todayDate.getDate() + DAYS_AFTER_DEADLINE
  );
  const deadline30DaysTimestamp = dayTs(deadline30DaysDate);

  // Nome resolvido ANTES da transação (lê `acessosQr`, fora dela).
  const cashRegisterRefName = await resolveQrReleaseCashRegisterName(cashRegister);

  // CORREÇÃO 7 — a aprovação inteira (lançamento de entrada, contas
  // "A receber" e marcação do caixa como aprovado) acontece numa única
  // transação, lendo o status atual do caixa dentro dela: aprovar o
  // mesmo caixa duas vezes não duplica os lançamentos — a segunda
  // chamada só devolve o resultado da primeira, sem escrever nada.
  return await runTransaction(db, async (tx) => {
    const snap = await tx.get(cashRegisterRef);
    if (!snap.exists()) {
      throw new Error("Caixa não encontrado para aprovação.");
    }

    const data = snap.data() || {};

    if (data.status === "aprovado") {
      const alreadyTotal = roundCurrency(
        roundCurrency(data.totalEspecie) + roundCurrency(data.totalPix)
      );
      const alreadyLaterCount = (
        Array.isArray(data.lancamentosDepois) ? data.lancamentosDepois : []
      ).filter((l) => roundCurrency(l?.total) > 0).length;
      return {
        status: "aprovado",
        confirmedTotal: alreadyTotal,
        laterCount: alreadyLaterCount,
        alreadyApproved: true,
      };
    }

    if (data.status !== CASH_REGISTER_STATUS_AWAITING_APPROVAL) {
      throw new Error("Caixa não está aguardando aprovação.");
    }

    // Totais lidos do documento atualizado do banco, não do objeto
    // recebido (que pode estar desatualizado).
    const cashTotal = roundCurrency(data.totalEspecie);
    const pixTotal = roundCurrency(data.totalPix);
    const confirmedTotal = roundCurrency(cashTotal + pixTotal);
    const laterEntries = Array.isArray(data.lancamentosDepois)
      ? data.lancamentosDepois
      : [];

    if (confirmedTotal > 0) {
      const methodDetails = [
        cashTotal > 0
          ? `Espécie ${cashTotal.toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            })}`
          : null,
        pixTotal > 0
          ? `PIX ${pixTotal.toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            })}`
          : null,
      ]
        .filter(Boolean)
        .join(" + ");

      tx.set(doc(collection(db, "registros")), {
        igrejaId: data.igrejaId || cashRegister.igrejaId,
        idUsuario: userId,
        tipoMovimento: "entrada",
        tipo: "Vendas",
        descricao: `Fechamento de ${cashRegisterRefName}`,
        observacao: `${methodDetails}`,
        valorTotal: confirmedTotal,
        valorRecebidoTotal: confirmedTotal,
        valoresRecebidos: [
          {
            id: `cx_${cashRegister.id}_${now}`,
            valor: confirmedTotal,
            data: todayTimestamp,
          },
        ],
        status: "quitada",
        origemCaixaQrId: cashRegister.id,
        data: todayTimestamp,
        reg: now,
        createdAt: now,
      });
    }

    let laterCreatedCount = 0;
    for (let idx = 0; idx < laterEntries.length; idx++) {
      const entry = laterEntries[idx] || {};
      const entryAmount = roundCurrency(entry.total);
      if (entryAmount <= 0) continue;

      const buyer = String(entry.nomeComprador || "Comprador").trim();
      const itemsSummary =
        Array.isArray(entry.itens) && entry.itens.length > 0
          ? entry.itens.map((it) => `${it.quantidade || 1}x ${it.nome}`).join(", ")
          : "Venda caixa QR";

      const itemTimestamp = now + idx + 1;
      tx.set(doc(collection(db, "registros")), {
        igrejaId: data.igrejaId || cashRegister.igrejaId,
        idUsuario: userId,
        tipoMovimento: "entrada",
        tipo: "A receber",
        descricao: `${buyer} · ${itemsSummary}`,
        nomeComprador: buyer,
        valorTotal: entryAmount,
        valorRecebidoTotal: 0,
        valoresRecebidos: [],
        status: "aberta",
        origemCaixaQrId: cashRegister.id,
        origemLancamentoId: entry.id || null,
        data: deadline30DaysTimestamp,
        reg: itemTimestamp,
        createdAt: itemTimestamp,
      });
      laterCreatedCount += 1;
    }

    tx.update(cashRegisterRef, {
      status: "aprovado",
      aprovadoEm: now,
      aprovadoPor: userId,
      atualizadoEm: now,
    });

    return {
      status: "aprovado",
      confirmedTotal,
      laterCount: laterCreatedCount,
    };
  });
}
