/**
 * Utilitário único de arredondamento monetário (correção 23).
 *
 * Antes, a mesma fórmula (`Math.round((Number(v) || 0) * 100) / 100`)
 * estava copiada em sete lugares: `arred` (utils/financeiro.js e
 * domain/saldoRegras.js), `arredCaixinha`, `arredDizimo`,
 * `arredDespesa`, `arredRelatorio` e `arredondarDois`
 * (services/sales_srv.js). Todas as cópias eram semanticamente
 * idênticas e agora delegam para cá; os nomes antigos continuam
 * exportados nos arquivos de origem para não tocar nos chamadores.
 */

export function arred(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}
