/**
 * Chave de mês única do app — formato real `AAAA-MM` (mês 01 a 12).
 *
 * CORREÇÃO 18 — convenção de mês inconsistente:
 * `reportRules.js` (`mapTithesByMonths`), `futureExpensesRules.js`
 * (`groupInstallmentsByMonths`) e `reportPdf.js` (listas de meses das
 * tabelas de dízimos e parcelamentos) montavam a key com `getMonth()`
 * (0 a 11), enquanto `cashBoxRules.js` (`cashBoxMonthKey`) e
 * `projecaoService.js` (`listarMesesAnteriores`) já usavam `getMonth() + 1`.
 * As chaves do relatório só funcionavam porque produtor e consumidor
 * compartilhavam o mesmo erro; qualquer cruzamento com o formato real
 * `AAAA-MM` (ex.: a key persistida `ultimoCicloReservaEmergencia` da
 * caixinha) falharia silenciosamente — janeiro virava "2026-00".
 *
 * Regra: TODA key de mês em string passa por `monthKey`. Nenhum outro
 * arquivo monta `${year}-${month}` na mão. O formato é sempre `AAAA-MM`,
 * com `getMonth() + 1` e mês com 2 dígitos.
 *
 * Módulo puro, sem dependências: pode ser importado por `domain`,
 * `services` e `utils` sem risco de ciclo.
 */

/**
 * Devolve a key `AAAA-MM` de uma date.
 * Aceita Date, timestamp (ms), objeto estilo Firestore Timestamp
 * (`toMillis()` / `{ seconds, nanoseconds }`) ou string conversível.
 * Devolve "" quando a date é inválida.
 * @param {Date | number | import("./types").TimestampLike | string} [date]
 * @returns {string} Chave `AAAA-MM` ou "".
 */
export function monthKey(date = new Date()) {
  let d;
  if (date instanceof Date) {
    d = date;
  } else if (date && typeof date === "object" && typeof date.toMillis === "function") {
    d = new Date(Number(date.toMillis()) || 0);
  } else if (
    date &&
    typeof date === "object" &&
    typeof date.seconds === "number"
  ) {
    d = new Date(
      date.seconds * 1000 + Math.floor((date.nanoseconds || 0) / 1e6)
    );
  } else {
    d = new Date(date);
  }
  if (Number.isNaN(d.getTime())) return "";
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/**
 * Índice 0–11 do mês de uma key `AAAA-MM` (para indexar arrays como
 * `SHORT_MONTHS`, que são 0-based). Devolve -1 quando a key é inválida.
 * @param {string} key - Chave `AAAA-MM`.
 * @returns {number} Índice 0–11 ou -1.
 */
export function monthKeyIndex(key) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(key || ""));
  if (!m) return -1;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return -1;
  return month - 1;
}
