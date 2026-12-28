/**
 * Utilitários únicos de data (correção 23).
 *
 * `toTs`, `endOfDayTs` e `itemDate` viviam copiados em
 * utils/financial.js e domain/balanceRules.js (implementações
 * idênticas) e em variantes divergentes em outros módulos — essas
 * variantes NÃO foram unificadas (ver os comentários em
 * `toTsCashBox`, `titheItemDate` e `expenseItemDate`).
 * (`toTsPlan` existia aqui e foi removido em 28 Dez 2026, junto
 * com os planos — não há mais nada que o use.)
 *
 * Este módulo não importa nada: utils/financial.js apenas
 * re-exporta daqui, então não há ciclo de import.
 */

/**
 * Converte número, Date, Timestamp do Firestore ou string
 * ("DD/MM/AAAA" ou formato aceito por `Date.parse`) em ms.
 * Retorna 0 para vazio/inválido.
 */
export function toTs(val) {
  if (!val) return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? 0 : val.getTime();
  }
  if (typeof val === "object") {
    if (typeof val.toMillis === "function") return Number(val.toMillis()) || 0;
    if (typeof val.seconds === "number") {
      return val.seconds * 1000 + Math.floor((val.nanoseconds || 0) / 1e6);
    }
  }
  if (typeof val === "string") {
    const s = val.trim();
    const brMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (brMatch) {
      const day = Number(brMatch[1]);
      const month = Number(brMatch[2]) - 1;
      const year = Number(brMatch[3]);
      return new Date(year, month, day).getTime();
    }
    const parsed = Date.parse(s);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Fim do dia local (23:59:59.999) em ms. */
export function endOfDayTs(d = new Date()) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x.getTime();
}

/** Data de um lançamento (`data`/`createdAt`/`reg`) em ms; 0 se ausente. */
export function itemDate(item) {
  return toTs(item?.data || item?.createdAt || item?.reg) || 0;
}
