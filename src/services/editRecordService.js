/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para a edição e exclusão de registros financeiros:
 * - Realiza cálculos de arredondamento monetário e conversão de timestamps/datas.
 * - Ajusta e realinha listas de valores recebidos/pagos e parcelas quando o valor total é modificado.
 * - Mapeia as devoluções de valores para as Caixinhas em caso de exclusão do lançamento.
 * - Gerencia a remoção de recibos salvos no Firebase Storage.
 */
import {
  addDoc,
  collection,
  doc,
  getDoc,
  increment,
  updateDoc,
  deleteDoc,
} from "firebase/firestore";
import { ref, deleteObject } from "firebase/storage";
import { db, storage } from "../firebaseConnection";
import { roundCurrency, parseNumber } from "../utils/financial";

export { roundCurrency, parseNumber };

export function timestampToDate(ts) {
  const num = Number(ts) || 0;
  const d = num ? new Date(num) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

export function formatDate(d) {
  if (!d) return "";
  return d.toLocaleDateString("pt-BR");
}

export function alignDateList(list, oldDate, newDate) {
  if (!Array.isArray(list) || list.length === 0) return list;
  if (list.length === 1) {
    return [{ ...list[0], data: newDate }];
  }
  return list.map((p) => {
    const ts = Number(p?.data || 0);
    if (!ts || ts === oldDate) return { ...p, data: newDate };
    return p;
  });
}

// CORREÇÃO 8 — definição única de "parcela paga": status "paga" ou
// "quitada", ou a flag `pago`. É a mesma condição que
// `alignPaidInstallments` já usava; agora num só lugar, para
// `recalculateInstallments` e `sumPaidInstallments` usarem a mesma regra.
function isInstallmentPaid(p) {
  return p?.status === "paga" || p?.status === "quitada" || p?.pago;
}

export function alignPaidInstallments(installments, oldDate, newDate) {
  if (!Array.isArray(installments) || installments.length === 0) return installments;
  const paid = installments.filter((p) => isInstallmentPaid(p));
  return installments.map((p) => {
    const isPaid = isInstallmentPaid(p);
    if (!isPaid) return p;
    const ts = Number(p.dataPagamento || p.pagoEm || 0);
    const isSingle = paid.length === 1;
    if (isSingle || !ts || ts === oldDate) {
      return { ...p, dataPagamento: newDate, pagoEm: newDate };
    }
    return p;
  });
}

// Soma real dos valores de uma lista de pagamentos/recebimentos.
// É a única fonte do total pago/recebido: o campo `valorPagoTotal` /
// `valorRecebidoTotal` do registro deve ser esta soma, nunca o total
// novo atribuído direto (correção 8).
export function sumValueList(list) {
  if (!Array.isArray(list) || list.length === 0) return 0;
  return roundCurrency(list.reduce((s, p) => s + (Number(p?.valor) || 0), 0));
}

// Soma dos valores das parcelas já pagas (ver `isInstallmentPaid`).
export function sumPaidInstallments(installments) {
  if (!Array.isArray(installments) || installments.length === 0) return 0;
  return roundCurrency(
    installments.reduce(
      (s, p) => (isInstallmentPaid(p) ? s + (Number(p?.valor) || 0) : s),
      0
    )
  );
}

// CORREÇÃO 8 — produz, num único caminho, a lista final de
// pagamentos/recebimentos de um registro editado e o total pago/
// recebido real (a soma da lista). Antes, dois trechos do `salvar()`
// se contradiziam: um sobrescrevia o valor do primeiro pagamento com
// o novo total e outro (`alignDateList` sobre a lista original)
// descartava essa alteração — e o total era atribuído direto ao novo
// total, mesmo com o registro só parcialmente pago.
//
// - Cada entrada da lista É um pagamento já feito: seu valor nunca é
//   reescrito, só a data é realinhada (mesma regra de antes, via
//   `alignDateList`).
// - Exceção: pagamento único que cobre o total antigo (registro sem
//   parcelas, com uma só entrada igual ao total) — nesse caso a
//   entrada É o total, e editar o total edita o pagamento.
//   (`isSingleFullPayment` é calculado pela tela.)
export function adjustPaymentList(
  originalList,
  { oldDate, newDate, newTotal, isSingleFullPayment = false } = {}
) {
  const list = Array.isArray(originalList) ? originalList : [];
  if (list.length === 0) return { list: [], total: 0 };

  if (isSingleFullPayment) {
    const finalList = [
      { ...list[0], valor: roundCurrency(newTotal), data: newDate },
    ];
    return { list: finalList, total: roundCurrency(newTotal) };
  }

  const finalList = alignDateList(list, oldDate, newDate);
  return { list: finalList, total: sumValueList(finalList) };
}

// CORREÇÃO 8 — redistribui o novo total SOMENTE entre as parcelas em
// aberto. Parcelas já pagas mantêm valor e data originais: antes, o
// novo total era dividido por todas as parcelas, mudando valores
// históricos já pagos. Se o total não mudou, nada é recalculado.
// Se o novo total for menor que o já pago, lança erro explícito em
// vez de criar valor negativo; se todas as parcelas já estiverem
// pagas e o total aumentar, também lança erro — não há parcela em
// aberto para absorver a diferença. (O `salvar()` da tela já bloqueia
// o primeiro caso antes de chegar aqui; o erro aqui é a segunda
// trava de segurança.)
export function recalculateInstallments(oldInstallments, newTotalAmount) {
  if (!Array.isArray(oldInstallments) || oldInstallments.length === 0) return [];

  const oldTotalSum = roundCurrency(
    oldInstallments.reduce((s, p) => s + (Number(p?.valor) || 0), 0)
  );
  if (roundCurrency(newTotalAmount) === oldTotalSum) {
    return oldInstallments.map((p) => ({ ...p }));
  }

  const paidSum = sumPaidInstallments(oldInstallments);
  const remaining = roundCurrency(newTotalAmount - paidSum);

  if (remaining < 0) {
    throw new Error(
      "O novo total é menor que o valor já pago nas parcelas. O total não pode ser menor que o já pago."
    );
  }

  const open = oldInstallments.filter((p) => !isInstallmentPaid(p));
  if (open.length === 0) {
    if (remaining > 0) {
      throw new Error(
        "Todas as parcelas já foram pagas. Não é possível aumentar o total de um registro totalmente quitado por parcelas."
      );
    }
    // Total igual ao já pago e nada em aberto: nada muda.
    return oldInstallments.map((p) => ({ ...p }));
  }

  const num = open.length;
  const base = roundCurrency(remaining / num);
  let openIndex = 0;

  return oldInstallments.map((p) => {
    if (isInstallmentPaid(p)) return { ...p };
    openIndex += 1;
    const isLastOpen = openIndex === num;
    const adjustedAmount = isLastOpen
      ? roundCurrency(remaining - base * (num - 1))
      : base;
    return {
      ...p,
      valor: adjustedAmount,
    };
  });
}

export function calculateAvailableFreeBalance(financeCtx) {
  // CORREÇÃO 29 — `financeiroCtx?.resumoFinanceiro` saiu da lista de
  // alvos: o estado foi removido do contexto porque nunca recebia
  // valor (sempre `[]`) e `Number([][chave])` é NaN para todas as
  // chaves abaixo — ele nunca devolvia um número. O primeiro alvo
  // (o próprio contexto, que expõe `saldoDisponivel`) já resolve
  // a chamada feita por EditarRegistro.js.
  const targets = [
    financeCtx,
    financeCtx?.financeData,
    financeCtx?.resumo,
  ];

  const directKeys = [
    "saldoLivre",
    "saldoDisponivel",
    "saldoAtualLivre",
    "livre",
  ];

  for (const target of targets) {
    if (!target || typeof target !== "object") continue;
    for (const key of directKeys) {
      const value = Number(target[key]);
      if (Number.isFinite(value)) return roundCurrency(value);
    }
  }

  const data = financeCtx?.financeData;
  if (data && typeof data === "object") {
    const income = Number(data.totalEntradas ?? data.entradas ?? NaN);
    const expenses = Number(data.totalSaidas ?? data.saidas ?? NaN);
    const reserved = Number(
      data.totalCaixinhas ?? data.saldoCaixinhas ?? data.caixinhas ?? 0
    );
    if (Number.isFinite(income) && Number.isFinite(expenses)) {
      return roundCurrency(income - expenses - (Number.isFinite(reserved) ? reserved : 0));
    }
  }

  return null;
}

export function simulateFreeBalanceAfterEdit(
  financeCtx,
  item,
  previousAmount,
  newAmount
) {
  const currentBalance = calculateAvailableFreeBalance(financeCtx);
  if (currentBalance === null) {
    return { known: false, currentBalance: null, projectedBalance: null };
  }

  const difference = roundCurrency(Number(newAmount || 0) - Number(previousAmount || 0));
  let freeBalanceDelta = 0;

  if (item?.tipoMovimento === "entrada") {
    freeBalanceDelta = difference;
  } else if (item?.tipoMovimento === "saida") {
    freeBalanceDelta = -difference;
  }

  const projectedBalance = roundCurrency(currentBalance + freeBalanceDelta);
  return {
    known: true,
    currentBalance,
    projectedBalance,
  };
}

export function buildCashBoxRefunds(item) {
  const map = new Map();
  const add = (cashBoxId, amount) => {
    if (!cashBoxId || !(amount > 0)) return;
    map.set(cashBoxId, roundCurrency((map.get(cashBoxId) || 0) + amount));
  };

  const paid = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
  paid.forEach((p) => {
    if (p?.origemPagamento === "caixinha" && p.caixinhaId) {
      add(p.caixinhaId, Number(p.valor) || 0);
    }
  });

  const installments = Array.isArray(item.parcelas) ? item.parcelas : [];
  installments.forEach((p) => {
    if (
      p?.status === "paga" &&
      p?.origemPagamento === "caixinha" &&
      p.caixinhaId
    ) {
      const alreadyInPaid = paid.some(
        (vp) =>
          vp.parcelaNumero === p.numero &&
          vp.origemPagamento === "caixinha" &&
          vp.caixinhaId === p.caixinhaId
      );
      if (!alreadyInPaid) {
        add(p.caixinhaId, Number(p.valor) || 0);
      }
    }
  });

  if (
    item.tipoMovimento === "saida" &&
    item.origemPagamento === "caixinha" &&
    item.caixinhaId &&
    paid.length === 0
  ) {
    add(
      item.caixinhaId,
      Number(item.valorPagoTotal) || Number(item.valorTotal) || 0
    );
  }

  return map;
}

export async function refundToCashBoxes(currentItem, depositToCashBox) {
  const refunds = buildCashBoxRefunds(currentItem);
  if (refunds.size === 0) return;

  for (const [cashBoxId, amount] of refunds.entries()) {
    if (typeof depositToCashBox === "function") {
      await depositToCashBox(cashBoxId, amount);
    } else {
      // CORREÇÃO 7 — o acréscimo é feito com `increment` no servidor,
      // sem ler o saldo antes: duas devoluções simultâneas não perdem
      // valores. A leitura continua só para pular caixinhas que não
      // existem mais (mesmo comportamento de antes).
      const refDoc = doc(db, "caixinhas", cashBoxId);
      const snap = await getDoc(refDoc);
      if (!snap.exists()) continue;
      await updateDoc(refDoc, {
        valor: increment(amount),
        atualizadoEm: Date.now(),
      });
    }
  }
}

export async function removeReceiptFromStorage(receiptUrl) {
  if (!receiptUrl || !storage) return;
  try {
    const decodedUrl = decodeURIComponent(receiptUrl);
    const startIndex = decodedUrl.indexOf("/o/");
    if (startIndex === -1) return;

    const endIndex = decodedUrl.indexOf("?");
    const pathWithO = decodedUrl.substring(
      startIndex + 3,
      endIndex !== -1 ? endIndex : undefined
    );

    if (pathWithO) {
      const imageRef = ref(storage, pathWithO);
      await deleteObject(imageRef);
    }
  } catch (e) {
    console.log(
      "Aviso: Não foi possível apagar o recibo do Storage ou ele já não existe.",
      e
    );
  }
}
// CORREÇÃO 31 — acesso ao Firestore que vivia dentro da tela
// EditarRegistro.js. A tela continua responsável por validar (prazo de
// 48h, últimos 3 registros, saldo livre), montar o `patch` e mostrar os
// alertas; aqui ficam só as leituras/escritas no banco.

export async function loadRecordById(id) {
  if (!id) return null;
  const snap = await getDoc(doc(db, "registros", id));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

export async function updateRecord({ id, patch, projectionId }) {
  await updateDoc(doc(db, "registros", id), patch);

  if (projectionId) {
    try {
      await deleteDoc(doc(db, "gastosProjetados", projectionId));
    } catch (projError) {
      console.log("Erro ao remover gasto projetado associado:", projError);
    }
  }
}

export async function deleteRecordToTrash({ item, churchId }) {
  try {
    const { id: _id, ...rest } = item;
    await addDoc(collection(db, "lixeira"), {
      ...rest,
      registroIdOriginal: item.id,
      dataexclusao: Date.now(),
      igrejaId: item.igrejaId || churchId || null,
      idUsuario: item.idUsuario || null,
    });
  } catch (eLixo) {
    console.log("Aviso lixeira:", eLixo);
  }

  await deleteDoc(doc(db, "registros", item.id));
}
