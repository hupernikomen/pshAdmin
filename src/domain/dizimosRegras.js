/**
 * Regras puras de Dízimos (sem React, sem Firestore e sem dependência circular).
 */

import { arred } from "../utils/money";
import { normalizarTextoSemTrim } from "../utils/text";

/** @typedef {import("./tipos").Registro} Registro */

// Correção 23: delega ao `arred` único (utils/money.js) —
// implementação idêntica à anterior.
export function arredDizimo(v) {
  return arred(v);
}

// Correção 23: NÃO unificado com `dataDoItem` (utils/dates.js).
// DIVERGÊNCIA: esta cópia usa só `Number(...)` — Timestamp do
// Firestore e strings de data viram 0 aqui (Date funciona, pois
// `Number(date)` é o timestamp), enquanto o canônico (via `paraTs`)
// converte Timestamp e strings também. Unificar mudaria quais
// dízimos entram nos totais/médias, então a implementação própria
// foi mantida de propósito.
export function dataDoItemDizimo(item) {
  return Number(item?.data || item?.createdAt || item?.reg || 0) || 0;
}

export function isMovimentoDizimo(item) {
  if (!item || item.tipoMovimento !== "entrada") return false;
  // Correção 23: delega ao normalizador único (utils/text.js).
  // Sem trim, como antes — e o `item.tipo || ""` preserva o
  // comportamento exato para entradas falsy não-string.
  const texto = normalizarTextoSemTrim(item.tipo || "");
  return texto.includes("dizimo");
}

export function inicioMediaDizimos(createdAt) {
  const d = new Date(Number(createdAt) || 0);
  if (!createdAt || Number.isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth() + 1, 1, 0, 0, 0, 0);
}

/**
 * Soma dízimos realizados em um mês/ano específicos até `limiteTs`.
 * @param {Registro[]} lista
 * @param {number} mes - Mês 0-based (0 = janeiro, como `Date.getMonth()`).
 * @param {number} ano - Ano (ex.: 2026).
 * @param {number} [limiteTs] - Ignora recebimentos após este ms.
 * @returns {number} Total de dízimos do mês.
 */
export function totalDizimosNoMes(lista, mes, ano, limiteTs) {
  return arredDizimo(
    (lista || []).reduce((acc, item) => {
      if (!isMovimentoDizimo(item)) return acc;

      const recebidos = Array.isArray(item.valoresRecebidos)
        ? item.valoresRecebidos
        : [];

      if (recebidos.length > 0) {
        const somaRecebidos = recebidos.reduce((s, r) => {
          const ts = Number(r?.data || 0);
          if (!ts || (limiteTs && ts > limiteTs)) return s;
          const dt = new Date(ts);
          if (dt.getMonth() === mes && dt.getFullYear() === ano) {
            return s + (Number(r?.valor) || 0);
          }
          return s;
        }, 0);
        return acc + somaRecebidos;
      }

      const ts = dataDoItemDizimo(item);
      if (!ts || (limiteTs && ts > limiteTs)) return acc;
      const dt = new Date(ts);
      if (dt.getMonth() === mes && dt.getFullYear() === ano) {
        return acc + (Number(item?.valorRecebidoTotal) || 0);
      }
      return acc;
    }, 0)
  );
}

/**
 * Calcula a média mensal de dízimos nos meses fechados anteriores ao mês/ano atual.
 * @param {{ lista: Registro[], mesAtual: number, anoAtual: number, limiteTs?: number, igrejaCreatedAt?: number }} args
 *   `mesAtual` é 0-based (0 = janeiro).
 * @returns {number} Média mensal (0 sem meses fechados).
 */
export function calcularMediaDizimosFechados({
  lista,
  mesAtual,
  anoAtual,
  limiteTs,
  igrejaCreatedAt,
}) {
  const inicioMedia = inicioMediaDizimos(igrejaCreatedAt);

  if (inicioMedia) {
    const idxInicio = inicioMedia.getFullYear() * 12 + inicioMedia.getMonth();
    const idxAtual = anoAtual * 12 + mesAtual;
    const idxUltimoFechado = idxAtual - 1;
    const mesesFechados = idxUltimoFechado - idxInicio + 1;

    if (mesesFechados < 1) return 0;

    const fimUltimoFechado = new Date(
      Math.floor(idxUltimoFechado / 12),
      (idxUltimoFechado % 12) + 1,
      0,
      23,
      59,
      59,
      999
    ).getTime();

    const totalFechados = (lista || []).reduce((acc, item) => {
      if (!isMovimentoDizimo(item)) return acc;

      const recebidos = Array.isArray(item.valoresRecebidos)
        ? item.valoresRecebidos
        : [];

      if (recebidos.length > 0) {
        return (
          acc +
          recebidos.reduce((s, r) => {
            const ts = Number(r?.data || 0);
            if (!ts || (limiteTs && ts > limiteTs)) return s;
            if (ts < inicioMedia.getTime() || ts > fimUltimoFechado) return s;
            const dt = new Date(ts);
            const idx = dt.getFullYear() * 12 + dt.getMonth();
            if (idx >= idxInicio && idx <= idxUltimoFechado) {
              return s + (Number(r?.valor) || 0);
            }
            return s;
          }, 0)
        );
      }

      const ts = dataDoItemDizimo(item);
      if (!ts || (limiteTs && ts > limiteTs)) return acc;
      if (ts < inicioMedia.getTime() || ts > fimUltimoFechado) return acc;
      const dt = new Date(ts);
      const idx = dt.getFullYear() * 12 + dt.getMonth();
      if (idx >= idxInicio && idx <= idxUltimoFechado) {
        return acc + (Number(item?.valorRecebidoTotal) || 0);
      }
      return acc;
    }, 0);

    return arredDizimo(totalFechados / mesesFechados);
  }

  if (mesAtual >= 1) {
    let total = 0;
    for (let m = 0; m < mesAtual; m++) {
      total += totalDizimosNoMes(lista, m, anoAtual, limiteTs);
    }
    return arredDizimo(total / mesAtual);
  }

  return 0;
}