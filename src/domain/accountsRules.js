/**
 * Regras puras de Contas a Pagar e a Receber (sem React, RN ou Firestore).
 *
 * Correção 26: o critério de "parcela aberta" é único e vive em
 * domain/futureExpensesRules.js (`isInstallmentOpen`); `buildPayablesItems`
 * e `nextOpenInstallment` usam ele em vez de reimplementar o filtro.
 * `calculateReceivableItemValue` continua separado de propósito: é o
 * conceito "lista de contas a receber" (tudo que falta, sem filtro
 * de data), diferente do "a receber futuro / posição de hoje" da
 * canônica (`receivableItemValue`, em futureExpensesRules.js).
 */
import { roundCurrency } from "./balanceRules";
import {
  groupInstallmentsByMonths,
  isInstallmentOpen,
  pendingExpenseTotals,
} from "./futureExpensesRules";
import { toTs } from "../utils/dates";
import { classifyExpenseCategory } from "./expenseCategoryRules";

/** @typedef {import("./types").Registro} Registro */
/** @typedef {import("./types").Parcela} Parcela */

export { groupInstallmentsByMonths, pendingExpenseTotals };

export function normalizeExpenseCondition(item) {
  const raw = String(item?.condicaoPagamento || item?.tipo || "").trim();
  if (
    raw === "Parcelado" ||
    raw === "Parcelada" ||
    (Array.isArray(item?.parcelas) && item.parcelas.length > 0) ||
    Number(item?.quantidadeParcelas) > 1
  ) {
    return "Parcelado";
  }
  return "À vista";
}

export function normalizeExpenseNature(item) {
  // Correção 21: a regra única vive em expenseCategoryRules.js.
  // O ?? "consumo" preserva o contrato antigo desta função (sempre
  // retorna uma categoria; a canônica retorna null só para item
  // nulo ou não-saída, o que não ocorre em buildPayablesItems).
  return classifyExpenseCategory(item) ?? "consumo";
}

export function nextOpenInstallment(item) {
  const installments = Array.isArray(item?.parcelas) ? item.parcelas : [];
  // Correção 26: mesmo critério canônico de parcela aberta
  // (`isInstallmentOpen`): parcela com status "aberta" mas com `pago`,
  // `dataPagamento` ou `pagoEm` não é mais a "próxima" — antes ela
  // travava a baixa das installments seguintes.
  const openInstallments = installments
    .filter((p) => isInstallmentOpen(p))
    .sort((a, b) => (Number(a.numero) || 0) - (Number(b.numero) || 0));
  return openInstallments[0] || null;
}

export function canSettleInstallment(item) {
  if (!item?.isParcela) return true;
  const proxima = nextOpenInstallment(item);
  if (!proxima) return true;
  return Number(proxima.numero) === Number(item.parcelaNumero);
}

export function hasPaidInstallment(item) {
  const pagoTotal = Number(item?.valorPagoTotal) || 0;
  if (pagoTotal > 0) return true;

  const installments = Array.isArray(item?.parcelas) ? item.parcelas : [];
  return installments.some(
    (p) => p.status === "paga" || p.status === "quitada" || !!p.pagoEm
  );
}

export function buildPayablesItems(financeData) {
  const list = [];

  (financeData || []).forEach((i) => {
    if (i.tipoMovimento !== "saida") return;
    if (i.status === "quitada") return;

    const paymentCondition = normalizeExpenseCondition(i);
    const expenseNature = normalizeExpenseNature(i);
    const fixedExpense = expenseNature === "fixa";
    const baseItem = {
      ...i,
      tipo: paymentCondition,
      condicaoPagamento: paymentCondition,
      categoriaBem: expenseNature,
      despesaFixa: fixedExpense,
    };

    const installments = Array.isArray(i.parcelas) ? i.parcelas : [];

    if (installments.length > 0) {
      installments.forEach((p) => {
        // Correção 26: critério canônico de parcela aberta
        // (`isInstallmentOpen`, domain/futureExpensesRules.js), o
        // mesmo que o total "a pagar" da Home usa. Antes o filtro
        // era `p.status !== "aberta"`: (a) parcela sem status NÃO
        // aparecia na lista, mas CONTAVA no total da Home; (b)
        // parcela "aberta" com `dataPagamento`/`pago` aparecia
        // como pagável, mas NÃO contava no total. Agora lista e
        // total usam o mesmo critério.
        if (!isInstallmentOpen(p)) return;
        list.push({
          ...baseItem,
          isParcela: true,
          rowId: `${i.id}_p${p.numero}`,
          parcelaNumero: p.numero,
          parcelaTotal: i.quantidadeParcelas || installments.length,
          falta: roundCurrency(p.valor),
          vencimento: p.vencimento,
          parcelaRef: p,
        });
      });
      return;
    }

    const total = Number(i.valorTotal) || 0;
    const paid = Number(i.valorPagoTotal) || 0;
    if (total > paid) {
      list.push({
        ...baseItem,
        isParcela: false,
        rowId: i.id,
        falta: roundCurrency(total - paid),
      });
    }
  });

  return list.sort((a, b) => {
    const dateA = a.vencimento || a.data || 0;
    const dateB = b.vencimento || b.data || 0;
    return dateA - dateB;
  });
}

/**
 * Valor a receber de uma entrada, para a LISTA da tela A Receber.
 *
 * Correção 26: conceito DIFERENTE do `receivableItemValue` canônico
 * (domain/futureExpensesRules.js) e por isso NÃO unificado:
 * a tela A Receber lista tudo que ainda falta — inclusive
 * vencido e sem data — enquanto a canônica só conta entradas
 * FUTURAS (data > fim do dia de hoje). Unificar sumiria com os
 * recebíveis vencidos da tela. DÚVIDA DE PRODUTO registrada (ver
 * relatório): se a intenção da tela for mostrar só o futuro,
 * aí sim ela deve delegar para a canônica; sem essa confirmação,
 * o comportamento atual foi preservado.
 *
 * Outras diferenças preservadas:
 * - sem exclusão de "Saldo inicial": na prática não faz falta,
 *   porque o Saldo inicial é sempre gravado com
 *   `valorRecebidoTotal === valorTotal` e status "quitada"
 *   (services/configuracoesService.js), então a falta é 0;
 * - fallback `item.valor`: quando `valorTotal` é 0/ausente (item
 *   antigo, só com o campo `valor`) e nada foi recebido, a falta
 *   é `item.valor`. Sem ele, esses itens sumiriam da tela.
 * @param {Registro} item
 * @returns {number} Falta a receber (0 quando não há pendência).
 */
export function calculateReceivableItemValue(item) {
  if (!item || item.tipoMovimento !== "entrada") return 0;
  const total = Number(item.valorTotal) || 0;
  const recebido = Number(item.valorRecebidoTotal) || 0;
  if (total > 0) {
    return Math.max(0, roundCurrency(total - recebido));
  }
  return recebido > 0 ? 0 : roundCurrency(Number(item.valor) || 0);
}

export function isFutureIncomeItem(item, todayLimit) {
  // Correção 26: leitura de data com `toTs` (utils/dates.js),
  // que trata número, Date, Timestamp do Firestore e string
  // "DD/MM/AAAA". Antes era `Number(...)`: Timestamp virava NaN
  // e a entrada futura era marcada como não-futura (`isFuturo:
  // false`) na lista. Só afeta a flag de exibição, não o valor.
  const refDate = toTs(item?.data || item?.vencimento || 0);
  if (!refDate || !todayLimit) return false;
  return refDate > todayLimit;
}

export function buildReceivablesItems(financeData, todayLimit) {
  const list = [];

  (financeData || []).forEach((i) => {
    const value = calculateReceivableItemValue(i);
    if (value <= 0.001) return;

    list.push({
      ...i,
      rowId: i.id,
      falta: roundCurrency(value),
      isFuturo: isFutureIncomeItem(i, todayLimit),
    });
  });

  return list.sort((a, b) => (a.data || 0) - (b.data || 0));
}
