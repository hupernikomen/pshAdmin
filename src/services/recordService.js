/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para a criação de novos registros financeiros:
 * - Validação e arredondamento de valores monetários e datas.
 * - Cálculo e montagem de cronogramas de parcelas e pagamentos associados.
 * - Envio de recibos e comprovantes para o Firebase Storage com tratamento de timeout.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  runTransaction,
  updateDoc,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { db, storage } from "../firebaseConnection";
import { roundCurrency, parseNumber } from "../utils/financial";

export { roundCurrency, parseNumber };

export function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
}

export function addOneMonth(d) {
  const x = new Date(d);
  x.setMonth(x.getMonth() + 1);
  return x;
}

export function isFutureDate(d) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = new Date(d || new Date());
  day.setHours(0, 0, 0, 0);
  return day.getTime() > today.getTime();
}

export function buildInstallments({
  totalAmount,
  quantity,
  baseDate,
  paidNowAmount,
  paymentOrigin,
  cashBoxId,
  cashBoxName,
}) {
  const total = roundCurrency(totalAmount);
  const n = Math.max(1, parseInt(quantity, 10) || 1);
  const base = roundCurrency(total / n);
  let remainingPaid = roundCurrency(paidNowAmount);
  const list = [];
  const payments = [];

  for (let i = 1; i <= n; i++) {
    const amount = i === n ? roundCurrency(total - base * (n - 1)) : base;
    const dueDate = new Date(baseDate);
    dueDate.setMonth(dueDate.getMonth() + (i - 1));
    const dueTimestamp = dueDate.getTime();

    const covers = remainingPaid >= amount - 0.001;
    if (covers) {
      remainingPaid = roundCurrency(remainingPaid - amount);
      list.push({
        numero: i,
        valor: amount,
        vencimento: dueTimestamp,
        status: "paga",
        pagoEm: startOfDay(baseDate),
        origemPagamento: paymentOrigin || null,
        caixinhaId: paymentOrigin === "caixinha" ? cashBoxId : null,
        caixinhaNome: paymentOrigin === "caixinha" ? cashBoxName : null,
      });
      payments.push({
        valor: amount,
        data: startOfDay(baseDate),
        id: `${Date.now()}_${i}`,
        parcelaNumero: i,
        origemPagamento: paymentOrigin || null,
        caixinhaId: paymentOrigin === "caixinha" ? cashBoxId : null,
        caixinhaNome: paymentOrigin === "caixinha" ? cashBoxName : null,
      });
    } else {
      list.push({
        numero: i,
        valor: amount,
        vencimento: dueTimestamp,
        status: "aberta",
        pagoEm: null,
        origemPagamento: null,
        caixinhaId: null,
        caixinhaNome: null,
      });
    }
  }

  const paidTotalAmount = roundCurrency(
    list.filter((p) => p.status === "paga").reduce((a, p) => a + p.valor, 0)
  );

  return {
    parcelas: list,
    valoresPagos: payments,
    valorPagoTotal: paidTotalAmount,
    status: paidTotalAmount >= total - 0.001 ? "quitada" : "aberta",
  };
}

export async function saveImageToStorage(uri, churchId) {
  if (!uri) return null;
  try {
    const response = await fetch(uri);
    const blob = await response.blob();

    const safeId = churchId || "sem_igreja";
    const fileName = `recibos/${safeId}_${Date.now()}.jpg`;
    const storageRef = ref(storage, fileName);

    const uploadPromise = uploadBytes(storageRef, blob);
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Timeout no upload")), 20000)
    );

    const snapshot = await Promise.race([uploadPromise, timeoutPromise]);
    if (blob.close) blob.close();

    const downloadUrl = await getDownloadURL(snapshot.ref);
    return downloadUrl;
  } catch (e) {
    console.log("Erro no upload do recibo:", e);
    throw new Error(
      "Falha ao enviar o recibo. Verifique sua conexão com a internet."
    );
  }
}
// CORREÇÃO 31 — movida de src/screens/Registro.js: é pura (só
// calcula o próximo vencimento a partir do dia e da data-base) e era
// usada só por `settleLinkedSource`, que também veio para cá.
export function calculateNextFixedDueDate(dueDay, baseDateTimestamp = Date.now()) {
  const day = Math.max(1, Math.min(31, Number(dueDay) || 10));
  const base = new Date(Number(baseDateTimestamp) || Date.now());
  const nextMonth = new Date(base.getFullYear(), base.getMonth() + 1, 1);
  const lastDayOfNextMonth = new Date(
    nextMonth.getFullYear(),
    nextMonth.getMonth() + 1,
    0
  ).getDate();
  const adjustedDay = Math.min(day, lastDayOfNextMonth);
  return new Date(
    nextMonth.getFullYear(),
    nextMonth.getMonth(),
    adjustedDay,
    12,
    0,
    0,
    0
  ).getTime();
}

// CORREÇÃO 31 — movida de src/screens/Registro.js (`salvar()`):
// cria o registro e debita a caixinha de origem na MESMA transação
// do Firestore (correção 7). O upload do recibo continua fora da
// transação e acontece antes, na tela. Os dados que eram lidos do
// closure da tela (churchId, uid, movementType, paymentOrigin,
// cashBoxId) agora chegam no 3º parâmetro.
export async function saveRecordWithDebit(
recordPayload,
paidNowAmount,
{ churchId, userId, movementType, paymentOrigin, cashBoxId }
) {
  const needsDebit =
    movementType === "saida" &&
    paymentOrigin === "caixinha" &&
    cashBoxId &&
    paidNowAmount > 0;

  const recordRef = doc(collection(db, "registros"));
  const movementRef = needsDebit
    ? doc(collection(db, "registros"))
    : null;

  await runTransaction(db, async (tx) => {
    tx.set(recordRef, recordPayload);

    if (!needsDebit) return;

    const cashBoxRef = doc(db, "caixinhas", cashBoxId);
    const cashBoxSnap = await tx.get(cashBoxRef);
    if (!cashBoxSnap.exists()) throw new Error("Caixinha não encontrada.");

    const cashBoxData = cashBoxSnap.data() || {};
    const current = Number(cashBoxData.valor) || 0;
    if (paidNowAmount > current + 0.001) {
      throw new Error("Saldo insuficiente na caixinha.");
    }

    tx.update(cashBoxRef, { valor: increment(-paidNowAmount) });

    const now = Date.now();
    const cashBoxName = String(cashBoxData.nome || "Caixinha").trim();
    tx.set(movementRef, {
      igrejaId: churchId,
      idUsuario: userId,
      tipoMovimento: "caixinha",
      tipoRegistro: "caixinha",
      isCaixinha: true,
      acaoCaixinha: "retirar",
      caixinhaId: cashBoxId,
      nomeCaixinha: cashBoxName,
      caixinhaNome: cashBoxName,
      tipo: "Caixinha",
      descricao: `Retirada · ${cashBoxName}`,
      valor: roundCurrency(paidNowAmount),
      valorTotal: roundCurrency(paidNowAmount),
      data: now,
      reg: now,
      createdAt: now,
    });
  });

  return recordRef.id;
}

// CORREÇÃO 31 — movida de src/screens/Registro.js (`salvar()`):
// apaga o gasto projetado que originou o registro. Falha silenciosa
// (só log), como antes.
export async function removeLinkedProjection(cameFromProjection, projectionId) {
  if (cameFromProjection && projectionId) {
    try {
      await deleteDoc(doc(db, "gastosProjetados", projectionId));
    } catch (projError) {
      console.log("Erro ao remover gasto projetado após registro:", projError);
    }
  }
}

// CORREÇÃO 31 — movida de src/screens/Registro.js (`salvar()`):
// avança o vencimento da despesa fixa e/ou dá baixa na conta de
// origem (parcela ou conta avulsa). `despesaFixaId`, `origemContaId`
// e `parcelaNumeroOrigem` eram lidos do closure da tela e agora
// chegam como parâmetros. Falhas aqui continuam só logadas, como antes.
export async function settleLinkedSource({
paidNowAmount,
paymentDateTimestamp,
effectiveOrigin,
effectiveCashBoxId,
effectiveCashBoxName,
fixedExpenseId,
sourceAccountId,
sourceInstallmentNumber,
}) {
  if (!(paidNowAmount > 0)) return;

  if (fixedExpenseId) {
    try {
      const fixedRef = doc(db, "despesasFixas", fixedExpenseId);
      const fixedSnap = await getDoc(fixedRef);
      if (fixedSnap.exists()) {
        const fixedData = fixedSnap.data() || {};
        const nextMs = calculateNextFixedDueDate(
          fixedData.diaVencimento,
          paymentDateTimestamp || Date.now()
        );
        await updateDoc(fixedRef, {
          proximoVencimentoMs: nextMs,
          proximoVencimentoDate: nextMs,
          ultimoPagamentoEm: paymentDateTimestamp || Date.now(),
          atualizadoEm: Date.now(),
        });
      }
    } catch (fixedError) {
      console.log("Erro ao avançar vencimento da despesa fixa:", fixedError);
    }
  }

  if (sourceAccountId) {
    try {
      const recordRef = doc(db, "registros", sourceAccountId);
      const recordSnap = await getDoc(recordRef);
      if (recordSnap.exists()) {
        const recordData = recordSnap.data() || {};
        const installments = Array.isArray(recordData.parcelas)
          ? recordData.parcelas
          : [];
        const currentPayments = Array.isArray(recordData.valoresPagos)
          ? recordData.valoresPagos
          : [];
        const newPaidTotal = roundCurrency(
          (Number(recordData.valorPagoTotal) || 0) + paidNowAmount
        );
        const recordTotal = Number(recordData.valorTotal) || 0;

        if (installments.length > 0 && sourceInstallmentNumber != null) {
          const updatedInstallments = installments.map((p) => {
            if (Number(p.numero) !== Number(sourceInstallmentNumber)) return p;
            return {
              ...p,
              status: "paga",
              pagoEm: paymentDateTimestamp,
              dataPagamento: paymentDateTimestamp,
              origemPagamento: effectiveOrigin,
              caixinhaId: effectiveCashBoxId,
              caixinhaNome: effectiveCashBoxName,
            };
          });
          const allPaid = updatedInstallments.every(
            (p) => p.status === "paga" || p.status === "quitada"
          );

          await updateDoc(recordRef, {
            parcelas: updatedInstallments,
            valoresPagos: [
              ...currentPayments,
              {
                valor: paidNowAmount,
                data: paymentDateTimestamp,
                id: `${paymentDateTimestamp}_${Date.now()}`,
                parcelaNumero: sourceInstallmentNumber,
                origemPagamento: effectiveOrigin,
                caixinhaId: effectiveCashBoxId,
                caixinhaNome: effectiveCashBoxName,
              },
            ],
            valorPagoTotal: newPaidTotal,
            status: allPaid ? "quitada" : "aberta",
            updatedAt: Date.now(),
          });
        } else {
          await updateDoc(recordRef, {
            valoresPagos: [
              ...currentPayments,
              {
                valor: paidNowAmount,
                data: paymentDateTimestamp,
                id: `${paymentDateTimestamp}_${Date.now()}`,
                origemPagamento: effectiveOrigin,
                caixinhaId: effectiveCashBoxId,
                caixinhaNome: effectiveCashBoxName,
              },
            ],
            valorPagoTotal: newPaidTotal,
            status:
              newPaidTotal >= recordTotal - 0.001 ? "quitada" : "aberta",
            updatedAt: Date.now(),
          });
        }
      }
    } catch (accountError) {
      console.log("Erro ao dar baixa na conta de origem:", accountError);
    }
  }
}

