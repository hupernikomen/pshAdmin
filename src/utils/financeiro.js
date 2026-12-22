/** Helpers de caixa — regra única para Home, A receber, A pagar, Relatório e Context */

// Correção 23: `arred` vive em utils/money.js e `paraTs`/`fimDoDiaTs`/
// `dataDoItem` em utils/dates.js. Este arquivo só os re-exporta
// (os novos módulos não importam daqui, então não há ciclo); os
// nomes e o comportamento são os mesmos de antes. O import +
// export (em vez de `export ... from`) é proposital: as funções
// deste arquivo usam esses nomes internamente.
import { arred } from "./money";
import { paraTs, fimDoDiaTs, dataDoItem } from "./dates";

// Correção 26: a implementação canônica de "a receber / a pagar
export { arred, paraTs, fimDoDiaTs, dataDoItem };

export function parseNumero(txt) {
  if (txt === null || txt === undefined) return 0;
  if (typeof txt === "number") {
    return Number.isFinite(txt) ? arred(txt) : 0;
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
  return Number.isFinite(n) ? arred(n) : 0;
}


export function tsDoDia(d) {
  const x = new Date(d);
  x.setHours(12, 0, 0, 0);
  return x.getTime();
}

/** Entradas realizadas até limiteTs — pela data de cada recebimento */
export function valorRealizadoEntradaAte(item, limiteTs) {
  const recebidos = Array.isArray(item.valoresRecebidos)
    ? item.valoresRecebidos
    : [];

  if (recebidos.length > 0) {
    return recebidos.reduce((acc, r) => {
      const ts = paraTs(r.data);
      if (ts && ts <= limiteTs) return acc + (Number(r.valor) || 0);
      return acc;
    }, 0);
  }

  const ts = dataDoItem(item);
  if (ts && ts <= limiteTs) return Number(item.valorRecebidoTotal) || 0;
  return 0;
}

/** Saídas realizadas até limiteTs — pela data de cada pagamento */
export function valorRealizadoSaidaAte(item, limiteTs) {
  const pagos = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];

  if (pagos.length > 0) {
    return pagos.reduce((acc, p) => {
      const ts = paraTs(p.data);
      if (ts && ts <= limiteTs) return acc + (Number(p.valor) || 0);
      return acc;
    }, 0);
  }

  const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
  const pagas = parcelas.filter(
    (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
  );

  if (pagas.length > 0) {
    return pagas.reduce((acc, p) => {
      const ts = paraTs(p.dataPagamento || p.pagoEm || p.data);
      if (ts && ts <= limiteTs) return acc + (Number(p.valor) || 0);
      return acc;
    }, 0);
  }

  const ts = dataDoItem(item);
  if (ts && ts <= limiteTs) return Number(item.valorPagoTotal) || 0;
  return 0;
}

/** Saldo realizado (caixa): só baixas com data ≤ fim de hoje */
export function calcularSaldoRealizado(lista) {
  const limite = fimDoDiaTs();
  let total = 0;

  (lista || []).forEach((item) => {
    if (item.tipoMovimento === "entrada") {
      total += valorRealizadoEntradaAte(item, limite);
    } else if (item.tipoMovimento === "saida") {
      total -= valorRealizadoSaidaAte(item, limite);
    }
  });

  return arred(total);
}

