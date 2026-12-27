/**
 * Regras puras de Dízimos (sem React, sem Firestore e sem dependência circular).
 */

import { roundCurrency } from "../utils/money";
import { normalizeTextNoTrim } from "../utils/text";

/** @typedef {import("./types").Registro} Registro */

// Correção 23: delega ao `roundCurrency` único (utils/money.js) —
// implementação idêntica à anterior.
export function roundTithe(v) {
  return roundCurrency(v);
}

// Correção 23: NÃO unificado com `itemDate` (utils/dates.js).
// DIVERGÊNCIA: esta cópia usa só `Number(...)` — Timestamp do
// Firestore e strings de data viram 0 aqui (Date funciona, pois
// `Number(date)` é o timestamp), enquanto o canônico (via `toTs`)
// converte Timestamp e strings também. Unificar mudaria quais
// dízimos entram nos totais/médias, então a implementação própria
// foi mantida de propósito.
export function titheItemDate(item) {
  return Number(item?.data || item?.createdAt || item?.reg || 0) || 0;
}

export function isTitheMovement(item) {
  if (!item || item.tipoMovimento !== "entrada") return false;
  // Correção 23: delega ao normalizador único (utils/text.js).
  // Sem trim, como antes — e o `item.tipo || ""` preserva o
  // comportamento exato para entradas falsy não-string.
  const text = normalizeTextNoTrim(item.tipo || "");
  return text.includes("dizimo");
}

export function titheAverageStart(createdAt) {
  const d = new Date(Number(createdAt) || 0);
  if (!createdAt || Number.isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth() + 1, 1, 0, 0, 0, 0);
}

/**
 * Soma dízimos realizados em um mês/ano específicos até `limitTs`.
 * @param {Registro[]} list
 * @param {number} month - Mês 0-based (0 = janeiro, como `Date.getMonth()`).
 * @param {number} year - Ano (ex.: 2026).
 * @param {number} [limitTs] - Ignora recebimentos após este ms.
 * @returns {number} Total de dízimos do mês.
 */
export function totalTithesInMonth(list, month, year, limitTs) {
  return roundTithe(
    (list || []).reduce((acc, item) => {
      if (!isTitheMovement(item)) return acc;

      const received = Array.isArray(item.valoresRecebidos)
        ? item.valoresRecebidos
        : [];

      if (received.length > 0) {
        const receivedSum = received.reduce((s, r) => {
          const ts = Number(r?.data || 0);
          if (!ts || (limitTs && ts > limitTs)) return s;
          const dt = new Date(ts);
          if (dt.getMonth() === month && dt.getFullYear() === year) {
            return s + (Number(r?.valor) || 0);
          }
          return s;
        }, 0);
        return acc + receivedSum;
      }

      const ts = titheItemDate(item);
      if (!ts || (limitTs && ts > limitTs)) return acc;
      const dt = new Date(ts);
      if (dt.getMonth() === month && dt.getFullYear() === year) {
        return acc + (Number(item?.valorRecebidoTotal) || 0);
      }
      return acc;
    }, 0)
  );
}

/**
 * Calcula a média mensal de dízimos nos meses fechados anteriores ao mês/ano atual.
 * @param {{ list: Registro[], currentMonth: number, currentYear: number, limitTs?: number, churchCreatedAt?: number }} args
 *   `currentMonth` é 0-based (0 = janeiro).
 * @returns {number} Média mensal (0 sem meses fechados).
 */
export function calculateClosedMonthsTitheAverage({
  list,
  currentMonth,
  currentYear,
  limitTs,
  churchCreatedAt,
}) {
  const averageStart = titheAverageStart(churchCreatedAt);

  if (averageStart) {
    const startIdx = averageStart.getFullYear() * 12 + averageStart.getMonth();
    const currentIdx = currentYear * 12 + currentMonth;
    const lastClosedIdx = currentIdx - 1;
    const closedMonths = lastClosedIdx - startIdx + 1;

    if (closedMonths < 1) return 0;

    const lastClosedEnd = new Date(
      Math.floor(lastClosedIdx / 12),
      (lastClosedIdx % 12) + 1,
      0,
      23,
      59,
      59,
      999
    ).getTime();

    const closedTotal = (list || []).reduce((acc, item) => {
      if (!isTitheMovement(item)) return acc;

      const received = Array.isArray(item.valoresRecebidos)
        ? item.valoresRecebidos
        : [];

      if (received.length > 0) {
        return (
          acc +
          received.reduce((s, r) => {
            const ts = Number(r?.data || 0);
            if (!ts || (limitTs && ts > limitTs)) return s;
            if (ts < averageStart.getTime() || ts > lastClosedEnd) return s;
            const dt = new Date(ts);
            const idx = dt.getFullYear() * 12 + dt.getMonth();
            if (idx >= startIdx && idx <= lastClosedIdx) {
              return s + (Number(r?.valor) || 0);
            }
            return s;
          }, 0)
        );
      }

      const ts = titheItemDate(item);
      if (!ts || (limitTs && ts > limitTs)) return acc;
      if (ts < averageStart.getTime() || ts > lastClosedEnd) return acc;
      const dt = new Date(ts);
      const idx = dt.getFullYear() * 12 + dt.getMonth();
      if (idx >= startIdx && idx <= lastClosedIdx) {
        return acc + (Number(item?.valorRecebidoTotal) || 0);
      }
      return acc;
    }, 0);

    return roundTithe(closedTotal / closedMonths);
  }

  if (currentMonth >= 1) {
    let total = 0;
    for (let m = 0; m < currentMonth; m++) {
      total += totalTithesInMonth(list, m, currentYear, limitTs);
    }
    return roundTithe(total / currentMonth);
  }

  return 0;
}