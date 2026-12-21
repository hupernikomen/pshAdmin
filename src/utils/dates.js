/**
 * Utilitários únicos de data (correção 23).
 *
 * `paraTs`, `fimDoDiaTs` e `dataDoItem` viviam copiados em
 * utils/financeiro.js e domain/saldoRegras.js (implementações
 * idênticas) e em variantes divergentes em outros módulos — essas
 * variantes NÃO foram unificadas (ver os comentários em
 * `paraTsCaixinha`, `paraTsPlano`, `dataDoItemDizimo` e
 * `dataDoItemDespesa`).
 *
 * Este módulo não importa nada: utils/financeiro.js apenas
 * re-exporta daqui, então não há ciclo de import.
 */

/**
 * Converte número, Date, Timestamp do Firestore ou string
 * ("DD/MM/AAAA" ou formato aceito por `Date.parse`) em ms.
 * Retorna 0 para vazio/inválido.
 */
export function paraTs(val) {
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
      const dia = Number(brMatch[1]);
      const mes = Number(brMatch[2]) - 1;
      const ano = Number(brMatch[3]);
      return new Date(ano, mes, dia).getTime();
    }
    const parsed = Date.parse(s);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Fim do dia local (23:59:59.999) em ms. */
export function fimDoDiaTs(d = new Date()) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x.getTime();
}

/** Data de um lançamento (`data`/`createdAt`/`reg`) em ms; 0 se ausente. */
export function dataDoItem(item) {
  return paraTs(item?.data || item?.createdAt || item?.reg) || 0;
}
