/**
 * Regras puras de Relatório Financeiro (sem React, sem RN/PDF-lib e sem dependência circular).
 */
import { isTitheMovement } from "./titheRules";
import { monthKey } from "./monthKey";
import { classifyExpenseCategory } from "./expenseCategoryRules";
import { roundCurrency } from "../utils/money";
import { normalizeText } from "../utils/text";

/** @typedef {import("./types").Registro} FinancialRecord */

// Correção 23: delega ao `roundCurrency` único (utils/money.js) —
// implementação idêntica à anterior.
export function roundReport(v) {
  return roundCurrency(v);
}

// Correção 23: delega ao `normalizeText` único (utils/text.js) —
// implementação idêntica à anterior.
export function normalizeReportText(v) {
  return normalizeText(v);
}

export function classifyIncomeGroup(item) {
  if (!item || item.tipoMovimento !== "entrada") return "outros";
  if (isTitheMovement(item)) return "dizimos";

  const t = normalizeReportText(item.tipo);
  if (t.includes("oferta")) return "ofertas";
  if (t.includes("campanha")) return "campanhas";
  if (t.includes("venda")) return "vendas";
  return "outros";
}

export function classifyExitCategory(item) {
  // Correção 21: a regra única vive em expenseCategoryRules.js.
  // Mantido o nome/export para não tocar em reportPdf.js.
  // Única diferença de comportamento: saída sem natureza explícita
  // agora retorna "consumo" em vez de null (antes ela sumia dos
  // três totalizadores do relatório).
  return classifyExpenseCategory(item);
}

/**
 * Gera a série mensal de dízimos para `monthKeys` (ex.: ["2026-05", ..., "2026-10"]).
 * @param {FinancialRecord[]} list
 * @param {string[]} [monthKeys] - Chaves `AAAA-MM` (ver `monthKey`).
 * @returns {Record<string, number>} Mapa chave do mês → total de dízimos.
 */
export function mapTithesByMonths(list, monthKeys = []) {
  const map = {};
  const monthSet = new Set(monthKeys);

  (list || []).forEach((item) => {
    if (!isTitheMovement(item)) return;
    const ts = Number(item?.data || item?.createdAt || item?.reg || 0);
    if (!ts) return;

    const dt = new Date(ts);
    if (Number.isNaN(dt.getTime())) return;

    const monthKeyStr = monthKey(dt);
    if (!monthSet.has(monthKeyStr)) return;

    const value = Number(item?.valorRecebidoTotal) || 0;
    map[monthKeyStr] = roundReport((map[monthKeyStr] || 0) + value);
  });

  return map;
}