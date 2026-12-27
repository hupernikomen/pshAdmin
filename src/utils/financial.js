/** Helpers de caixa — regra única para Home, A receber, A pagar, Relatório e Context */

// Correção 23: `roundCurrency` vive em utils/money.js e `toTs`/`endOfDayTs`/
// `itemDate` em utils/dates.js. Este arquivo só os re-exporta
// (os novos módulos não importam daqui, então não há ciclo); os
// nomes e o comportamento são os mesmos de antes. O import +
// export (em vez de `export ... from`) é proposital: as funções
// deste arquivo usam esses nomes internamente.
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

/** Entradas realizadas até limitTs — pela data de cada recebimento */
export function realizedIncomeUntil(item, limitTs) {
  const received = Array.isArray(item.valoresRecebidos)
    ? item.valoresRecebidos
    : [];

  if (received.length > 0) {
    return received.reduce((acc, r) => {
      const ts = toTs(r.data);
      if (ts && ts <= limitTs) return acc + (Number(r.valor) || 0);
      return acc;
    }, 0);
  }

  const ts = itemDate(item);
  if (ts && ts <= limitTs) return Number(item.valorRecebidoTotal) || 0;
  return 0;
}

/** Saídas realizadas até limitTs — pela data de cada pagamento */
export function realizedExpenseUntil(item, limitTs) {
  const paid = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];

  if (paid.length > 0) {
    return paid.reduce((acc, p) => {
      const ts = toTs(p.data);
      if (ts && ts <= limitTs) return acc + (Number(p.valor) || 0);
      return acc;
    }, 0);
  }

  const installments = Array.isArray(item.parcelas) ? item.parcelas : [];
  const paidInstallments = installments.filter(
    (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
  );

  if (paidInstallments.length > 0) {
    return paidInstallments.reduce((acc, p) => {
      const ts = toTs(p.dataPagamento || p.pagoEm || p.data);
      if (ts && ts <= limitTs) return acc + (Number(p.valor) || 0);
      return acc;
    }, 0);
  }

  const ts = itemDate(item);
  if (ts && ts <= limitTs) return Number(item.valorPagoTotal) || 0;
  return 0;
}

/** Saldo realizado (caixa): só baixas com data ≤ fim de hoje */
export function calculateRealizedBalance(list) {
  const limite = endOfDayTs();
  let total = 0;

  (list || []).forEach((item) => {
    if (item.tipoMovimento === "entrada") {
      total += realizedIncomeUntil(item, limite);
    } else if (item.tipoMovimento === "saida") {
      total -= realizedExpenseUntil(item, limite);
    }
  });

  return roundCurrency(total);
}

