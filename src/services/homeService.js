/**
 * CORREÇÃO 28 — este arquivo NÃO é uma fachada de reexportação: ele contém
 * lógica própria da Home (totais do mês). A regra de
 * projeção `projectionHorizonMonths` vive em
 * `src/domain/futureExpensesRules.js` e deve ser importada direto de lá
 * (como `src/screens/Home.js` já faz) — não reexportá-la daqui.
 */
import {
  realizedIncomeUntil,
  realizedExpenseUntil,
} from "../utils/financial";

export function startOfMonthTs(month, year) {
  return new Date(year, month, 1, 0, 0, 0, 0).getTime();
}

export function endOfMonthTs(month, year) {
  return new Date(year, month + 1, 0, 23, 59, 59, 999).getTime();
}

export function incomeInMonth(item, month, year, todayLimit) {
  if (item?.tipoMovimento !== "entrada") return 0;
  if (item?.tipo === "Saldo inicial") return 0;

  const cap = Math.min(Number(todayLimit) || 0, endOfMonthTs(month, year));
  const monthStart = startOfMonthTs(month, year);
  if (cap < monthStart) return 0;

  const totalUntilMonthEnd = realizedIncomeUntil(item, cap);
  const totalUntilBeforeMonth = realizedIncomeUntil(item, monthStart - 1);
  return Math.max(0, totalUntilMonthEnd - totalUntilBeforeMonth);
}

export function expensesInMonth(item, month, year, todayLimit) {
  if (item?.tipoMovimento !== "saida") return 0;

  const cap = Math.min(Number(todayLimit) || 0, endOfMonthTs(month, year));
  const monthStart = startOfMonthTs(month, year);
  if (cap < monthStart) return 0;

  const totalUntilMonthEnd = realizedExpenseUntil(item, cap);
  const totalUntilBeforeMonth = realizedExpenseUntil(item, monthStart - 1);
  return Math.max(0, totalUntilMonthEnd - totalUntilBeforeMonth);
}
