/**
 * Regras puras de Relatório Financeiro (sem React, sem RN/PDF-lib e sem dependência circular).
 */
import { isMovimentoDizimo } from "./dizimosRegras";
import { chaveMes } from "./chaveMes";
import { classificarCategoriaDespesa } from "./categoriaDespesaRegras";
import { arred } from "../utils/money";
import { normalizarTexto } from "../utils/text";

// Correção 23: delega ao `arred` único (utils/money.js) —
// implementação idêntica à anterior.
export function arredRelatorio(v) {
  return arred(v);
}

// Correção 23: delega ao `normalizarTexto` único (utils/text.js) —
// implementação idêntica à anterior.
export function normalizarTextoRelatorio(v) {
  return normalizarTexto(v);
}

export function classificarGrupoEntrada(item) {
  if (!item || item.tipoMovimento !== "entrada") return "outros";
  if (isMovimentoDizimo(item)) return "dizimos";

  const t = normalizarTextoRelatorio(item.tipo);
  if (t.includes("oferta")) return "ofertas";
  if (t.includes("campanha")) return "campanhas";
  if (t.includes("venda")) return "vendas";
  return "outros";
}

export function classificarCategoriaSaida(item) {
  // Correção 21: a regra única vive em categoriaDespesaRegras.js.
  // Mantido o nome/export para não tocar em relatorioPdf.js.
  // Única diferença de comportamento: saída sem natureza explícita
  // agora retorna "consumo" em vez de null (antes ela sumia dos
  // três totalizadores do relatório).
  return classificarCategoriaDespesa(item);
}

/**
 * Calcula o caixa livre subtraindo o total reservado em caixinhas do saldo atual.
 */
export function calcularCaixaLivreRelatorio(saldoAtual, totalReservas) {
  return arredRelatorio((Number(saldoAtual) || 0) - (Number(totalReservas) || 0));
}

/**
 * Gera a série mensal de dízimos para `mesesChaves` (ex.: ["2026-05", ..., "2026-10"]).
 */
export function mapearDizimosPorMeses(lista, mesesChaves = []) {
  const mapa = {};
  const setMeses = new Set(mesesChaves);

  (lista || []).forEach((item) => {
    if (!isMovimentoDizimo(item)) return;
    const ts = Number(item?.data || item?.createdAt || item?.reg || 0);
    if (!ts) return;

    const dt = new Date(ts);
    if (Number.isNaN(dt.getTime())) return;

    const keyMes = chaveMes(dt);
    if (!setMeses.has(keyMes)) return;

    const valor = Number(item?.valorRecebidoTotal) || 0;
    mapa[keyMes] = arredRelatorio((mapa[keyMes] || 0) + valor);
  });

  return mapa;
}