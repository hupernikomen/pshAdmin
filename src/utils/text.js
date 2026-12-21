/**
 * Utilitários únicos de normalização de texto (correção 23).
 *
 * Antes, a cadeia NFD + remover diacríticos + trim + minúsculas
 * estava copiada em pelo menos seis arquivos, com pequenas variações
 * (com/sem trim, `??` vs `||`). As variantes estão reunidas aqui:
 * - `normalizarTexto`: NFD + sem acentos + trim + minúsculas
 *   (idêntica a `normalizarTextoRelatorio` e
 *   `normalizarTextoCategoria`; `normalizarNomeCaixinha` e o
 *   `normalizarTexto` de despesasFixasService.js delegam passando
 *   `v || ""` para preservar o comportamento exato deles para
 *   entradas falsy não-string).
 * - `normalizarTextoSemTrim`: mesma cadeia sem o trim (era o
 *   trecho inline de `isMovimentoDizimo`).
 * - `removerAcentos`: só a etapa NFD + remover diacríticos.
 *
 * NÃO unificadas aqui (pipelines diferentes, não só normalização):
 * `limparTextoPix` e `normalizarSlugCaixa` (sales_srv.js, com
 * maiúsculas e filtragem de caracteres) e `normalizarBuscaMes` /
 * o sanitizador de nome de arquivo (relatorioPdf.js, sem trim e
 * com outra ordem de operações).
 */

export function removerAcentos(v) {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function normalizarTexto(v) {
  return removerAcentos(v).trim().toLowerCase();
}

export function normalizarTextoSemTrim(v) {
  return removerAcentos(v).toLowerCase();
}
