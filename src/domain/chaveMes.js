/**
 * Chave de mês única do app — formato real `AAAA-MM` (mês 01 a 12).
 *
 * CORREÇÃO 18 — convenção de mês inconsistente:
 * `relatorioRegras.js` (`mapearDizimosPorMeses`), `despesasFuturasRegras.js`
 * (`agruparParcelamentosPorMeses`) e `relatorioPdf.js` (listas de meses das
 * tabelas de dízimos e parcelamentos) montavam a chave com `getMonth()`
 * (0 a 11), enquanto `caixinhasRegras.js` (`chaveMesCaixinha`) e
 * `projecaoService.js` (`listarMesesAnteriores`) já usavam `getMonth() + 1`.
 * As chaves do relatório só funcionavam porque produtor e consumidor
 * compartilhavam o mesmo erro; qualquer cruzamento com o formato real
 * `AAAA-MM` (ex.: a chave persistida `ultimoCicloReservaEmergencia` da
 * caixinha) falharia silenciosamente — janeiro virava "2026-00".
 *
 * Regra: TODA chave de mês em string passa por `chaveMes`. Nenhum outro
 * arquivo monta `${ano}-${mes}` na mão. O formato é sempre `AAAA-MM`,
 * com `getMonth() + 1` e mês com 2 dígitos.
 *
 * Módulo puro, sem dependências: pode ser importado por `domain`,
 * `services` e `utils` sem risco de ciclo.
 */

/**
 * Devolve a chave `AAAA-MM` de uma data.
 * Aceita Date, timestamp (ms), objeto estilo Firestore Timestamp
 * (`toMillis()` / `{ seconds, nanoseconds }`) ou string conversível.
 * Devolve "" quando a data é inválida.
 * @param {Date | number | import("./tipos").TimestampLike | string} [data]
 * @returns {string} Chave `AAAA-MM` ou "".
 */
export function chaveMes(data = new Date()) {
  let d;
  if (data instanceof Date) {
    d = data;
  } else if (data && typeof data === "object" && typeof data.toMillis === "function") {
    d = new Date(Number(data.toMillis()) || 0);
  } else if (
    data &&
    typeof data === "object" &&
    typeof data.seconds === "number"
  ) {
    d = new Date(
      data.seconds * 1000 + Math.floor((data.nanoseconds || 0) / 1e6)
    );
  } else {
    d = new Date(data);
  }
  if (Number.isNaN(d.getTime())) return "";
  const ano = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  return `${ano}-${mes}`;
}

/**
 * Índice 0–11 do mês de uma chave `AAAA-MM` (para indexar arrays como
 * `MESES_CURTO`, que são 0-based). Devolve -1 quando a chave é inválida.
 * @param {string} chave - Chave `AAAA-MM`.
 * @returns {number} Índice 0–11 ou -1.
 */
export function indiceMesChave(chave) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(chave || ""));
  if (!m) return -1;
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12) return -1;
  return mes - 1;
}
