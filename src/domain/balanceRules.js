/**
 * Regras puras de cálculo de saldo (sem React, sem Firestore e sem dependência circular).
 * Centraliza saldo realizado, saldo anterior, saldo disponível (caixa livre) e projeção.
 * A leitura de datas usa `toTs` (utils/financeiro), que trata número, Date e
 * Timestamp do Firestore — nunca `Number()` direto em campo de data (correção 19).
 */

// Correção 23: `roundCurrency` vive em utils/money.js e `toTs`/`endOfDayTs`/
// `itemDate` em utils/dates.js. Os nomes continuam exportados
// daqui (accountsRules.js, AReceber.js e Payables.js importam `roundCurrency`
// deste arquivo) e o comportamento é o mesmo de antes.
import { roundCurrency } from "../utils/money";
import { toTs, endOfDayTs, itemDate } from "../utils/dates";

/** @typedef {import("./types").Registro} FinancialRecord */

export { roundCurrency, endOfDayTs, itemDate };

/**
 * Entradas realizadas até `limitTs` (pela data de cada recebimento ou do item).
 * Ignora lançamentos de "Saldo inicial" quando tratados separadamente.
 * @param {FinancialRecord} item
 * @param {number} limitTs - Fim do período em ms.
 * @param {{ includeInitialBalance?: boolean }} [opts]
 * @returns {number} Valor realizado (arredondado só no totalizador).
 */
export function realizedIncomeUntil(item, limitTs, { includeInitialBalance = true } = {}) {
  if (item?.tipoMovimento !== "entrada") return 0;
  if (!includeInitialBalance && item?.tipo === "Saldo inicial") return 0;

  const received = Array.isArray(item.valoresRecebidos)
    ? item.valoresRecebidos
    : [];

  if (received.length > 0) {
    return received.reduce((acc, r) => {
      const ts = toTs(r.data);
      if (ts && ts <= limitTs) return acc + (Number(r.valor) || 0);
      return acc;
    }, 0);
  }

  const ts = itemDate(item);
  if (ts && ts <= limitTs) return Number(item.valorRecebidoTotal) || 0;
  return 0;
}

/**
 * Saídas realizadas até `limitTs` (pela data de cada pagamento ou parcela paga).
 * @param {FinancialRecord} item
 * @param {number} limitTs - Fim do período em ms.
 * @returns {number} Valor realizado.
 */
export function realizedExpenseUntil(item, limitTs) {
  if (item?.tipoMovimento !== "saida") return 0;

  const paid = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
  if (paid.length > 0) {
    return paid.reduce((acc, p) => {
      const ts = toTs(p.data);
      if (ts && ts <= limitTs) return acc + (Number(p.valor) || 0);
      return acc;
    }, 0);
  }

  const installments = Array.isArray(item.parcelas) ? item.parcelas : [];
  const paidInstallments = installments.filter(
    (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
  );
  if (paidInstallments.length > 0) {
    return paidInstallments.reduce((acc, p) => {
      const ts = toTs(p.dataPagamento || p.pagoEm || p.data);
      if (ts && ts <= limitTs) return acc + (Number(p.valor) || 0);
      return acc;
    }, 0);
  }

  const ts = itemDate(item);
  if (ts && ts <= limitTs) return Number(item.valorPagoTotal) || 0;
  return 0;
}

/**
 * Saldo realizado acumulado até `limitTs` (por padrão, fim do dia de hoje).
 * @param {FinancialRecord[]} list - Histórico COMPLETO da igreja: limitar esta
 *   list corrompe o saldo (ver `paginacaoHistorico.md`).
 * @param {number} [limitTs] - Fim do período em ms.
 * @returns {number} Saldo realizado arredondado.
 */
export function calculateRealizedBalance(list, limitTs = endOfDayTs()) {
  let total = 0;

  (list || []).forEach((item) => {
    if (item?.tipoMovimento === "entrada") {
      total += realizedIncomeUntil(item, limitTs, {
        includeInitialBalance: true,
      });
    } else if (item?.tipoMovimento === "saida") {
      total -= realizedExpenseUntil(item, limitTs);
    }
  });

  return roundCurrency(total);
}

/**
 * Saldo anterior do mês a partir do saldo atual e das entradas/saídas do mês.
 * @param {number} currentBalance
 * @param {number} monthIncome
 * @param {number} monthExpenses
 * @returns {number}
 */
export function calculatePreviousMonthBalance(currentBalance, monthIncome, monthExpenses) {
  return roundCurrency(
    (Number(currentBalance) || 0) -
      (Number(monthIncome) || 0) +
      (Number(monthExpenses) || 0)
  );
}

/**
 * Caixa livre (saldo realizado descontando o total reservado nas caixinhas).
 * @param {number} realizedBalance
 * @param {number} totalReserved
 * @returns {number}
 */
export function calculateAvailableBalance(realizedBalance, totalReserved) {
  return roundCurrency((Number(realizedBalance) || 0) - (Number(totalReserved) || 0));
}

/**
 * Saldo projetado considerando contas a receber e a pagar.
 * @param {number} baseBalance
 * @param {number} [totalReceivable]
 * @param {number} [totalPayable]
 * @returns {number}
 */
export function calculateProjectedBalance(
  baseBalance,
  totalReceivable = 0,
  totalPayable = 0
) {
  return roundCurrency(
    (Number(baseBalance) || 0) +
      (Number(totalReceivable) || 0) -
      (Number(totalPayable) || 0)
  );
}