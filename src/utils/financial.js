/** Helpers de caixa — regra única para Home, A receber, A pagar, Relatório e Context */

// Correção 23: `roundCurrency` vive em utils/money.js e `toTs`/`endOfDayTs`/
// `itemDate` em utils/dates.js. Este arquivo só os re-exporta
// (os novos módulos não importam daqui, então não há ciclo); os
// nomes e o comportamento são os mesmos de antes. O import +
// export (em vez de `export ... from`) é proposital: `parseNumber`
// usa `roundCurrency` internamente e os demais nomes seguem
// re-exportados para os importadores existentes.
import { roundCurrency } from "./money";
import { toTs, endOfDayTs, itemDate } from "./dates";

// Correção 26: a implementação canônica de "a receber / a pagar
export { roundCurrency, toTs, endOfDayTs, itemDate };

export function parseNumber(txt) {
  if (txt === null || txt === undefined) return 0;
  if (typeof txt === "number") {
    return Number.isFinite(txt) ? roundCurrency(txt) : 0;
  }
  let s = String(txt).trim();
  if (!s) return 0;
  if (s.includes(",") && s.includes(".")) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  } else if (s.includes(".")) {
    const parts = s.split(".");
    if (!(parts.length === 2 && parts[1].length <= 2)) {
      s = s.replace(/\./g, "");
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? roundCurrency(n) : 0;
}


export function dayTs(d) {
  const x = new Date(d);
  x.setHours(12, 0, 0, 0);
  return x.getTime();
}
