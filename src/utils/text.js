/**
 * Utilitários únicos de normalização de texto (correção 23).
 *
 * Antes, a cadeia NFD + remover diacríticos + trim + minúsculas
 * estava copiada em pelo menos seis arquivos, com pequenas variações
 * (com/sem trim, `??` vs `||`). As variantes estão reunidas aqui:
 * - `normalizeText`: NFD + sem acentos + trim + minúsculas
 *   (idêntica a `normalizeReportText` e
 *   `normalizeCategoryText`; `normalizeCashBoxName` e o
 *   `normalizeText` de despesasFixasService.js delegam passando
 *   `v || ""` para preservar o comportamento exato deles para
 *   entradas falsy não-string).
 * - `normalizeTextNoTrim`: mesma cadeia sem o trim (era o
 *   trecho inline de `isTitheMovement`).
 * - `removeAccents`: só a etapa NFD + remover diacríticos.
 *
 * NÃO unificadas aqui (pipelines diferentes, não só normalização):
 * `limparTextoPix` e `normalizarSlugCaixa` (sales_srv.js, com
 * maiúsculas e filtragem de caracteres) e `normalizeMonthSearch` /
 * o sanitizador de nome de arquivo (reportPdf.js, sem trim e
 * com outra ordem de operações).
 */

export function removeAccents(v) {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function normalizeText(v) {
  return removeAccents(v).trim().toLowerCase();
}

export function normalizeTextNoTrim(v) {
  return removeAccents(v).toLowerCase();
}
