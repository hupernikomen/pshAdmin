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
// (posição de hoje)" vive em domain/despesasFuturasRegras.js
// (valorAReceberItem, valorAPagarItem, totaisPendentesDespesas).
// É ela que o FinanceiroContext usa para o saldo projetado da
// Home. As funções abaixo são só delegações finas para não quebrar
// os importadores existentes (services/home_srv.js). Não há ciclo:
// despesasFuturasRegras importa só utils/money, utils/dates e
// domain/chaveMes, nunca utils/financeiro.
import {
  valorAReceberItem as valorAReceberItemCanonico,
  valorAPagarItem as valorAPagarItemCanonico,
  totaisPendentesDespesas,
} from "../domain/despesasFuturasRegras";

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

/** Alias usado em partes antigas do código */
export function dataDoMovimento(item) {
  return dataDoItem(item);
}

/**
 * A receber: sempre o que ainda falta (total − recebido).
 * Saldo inicial nunca entra.
 * Usado na Home (posição de hoje, sem filtro de mês).
 *
 * Correção 26: delegação fina para a canônica
 * (domain/despesasFuturasRegras.js). Diferenças em relação à
 * versão anterior deste arquivo (que lia a data com `paraTs`):
 * a canônica lê a data com `dataDoItemDespesa` (só `Number(...)`,
 * mantida divergente de propósito na correção 23), então um
 * lançamento cuja `data` seja um Timestamp do Firestore passa a
 * valer 0 aqui (antes valeria a falta, se futuro). Na prática não
 * muda nada visível: o único chamador desta função é
 * `obterPendenciasHoje` (services/home_srv.js), que não tem
 * chamador no app — a Home usa `totaisPendentesDespesas` direto.
 */
export function valorAReceberItem(item) {
  return valorAReceberItemCanonico(item);
}

/**
 * A pagar: parcelas abertas (ou sem status) OU documento não quitado com falta.
 * Usado na Home (posição de hoje, sem filtro de mês).
 *
 * Correção 26: delegação fina para a canônica
 * (domain/despesasFuturasRegras.js, que usa `isParcelaAberta`).
 * Diferença em relação à versão anterior deste arquivo: uma
 * parcela com status "aberta" mas com `pago`, `dataPagamento` ou
 * `pagoEm` preenchido não conta mais como aberta. Na prática não
 * muda nada visível: o único chamador desta função é
 * `obterPendenciasHoje` (services/home_srv.js), que não tem
 * chamador no app.
 */
export function valorAPagarItem(item) {
  return valorAPagarItemCanonico(item);
}

/**
 * A receber do relatório: só o que já era devido até o fim do período.
 * Lançamento com data depois desse fim não entra em mês anterior.
 * Não delega para valorAReceberItem: aquela é a posição "de hoje"
 * (só lança ts > fim do dia de hoje) e zeraria qualquer período passado.
 *
 * Correção 26: conceito diferente ("até o fim do período", não
 * "posição de hoje") — esta é a canônica dele e NÃO foi unificada
 * com valorAReceberItem. Mantida intacta.
 */
export function valorAReceberAte(item, fimTs) {
  if (item?.tipoMovimento !== "entrada") return 0;
  if (item?.tipo === "Saldo inicial") return 0;
  if (item?.status === "quitada") return 0;

  const ts = dataDoItem(item);
  if (!ts || ts > fimTs) return 0;

  const total = Number(item.valorTotal) || 0;
  const recebido = Number(item.valorRecebidoTotal) || 0;
  const falta = arred(total - recebido);
  return falta > 0 ? falta : 0;
}

/**
 * A pagar do relatório: parcela aberta só entra se o vencimento
 * for até o fim do período. Parcela de novembro não altera setembro.
 *
 * Correção 26: conceito diferente ("até o fim do período") — esta
 * é a canônica dele e NÃO foi unificada com valorAPagarItem.
 * Mantida intacta.
 */
export function valorAPagarAte(item, fimTs) {
  if (item?.tipoMovimento !== "saida") return 0;

  const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
  if (parcelas.length > 0) {
    return arred(
      parcelas.reduce((acc, p) => {
        const aberta = p.status === "aberta" || !p.status;
        if (!aberta) return acc;
        const ts = paraTs(p.vencimento || p.data);
        if (!ts || ts > fimTs) return acc;
        return acc + (Number(p.valor) || 0);
      }, 0)
    );
  }

  if (item?.status === "quitada") return 0;
  const ts = dataDoItem(item);
  if (!ts || ts > fimTs) return 0;

  const total = Number(item.valorTotal) || 0;
  const pago = Number(item.valorPagoTotal) || 0;
  const falta = arred(total - pago);
  return falta > 0 ? falta : 0;
}

export function isEntradaFutura(item, limiteHoje = fimDoDiaTs()) {
  const ts = dataDoItem(item);
  return !!ts && ts > limiteHoje;
}

/** Timestamp estável do dia (meio-dia local) para gravação de pagamento/recebimento */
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

/**
 * Totais de pendências de hoje (Home). Não usar no relatório por mês.
 *
 * Correção 26: delegação fina para a canônica
 * (`totaisPendentesDespesas`, domain/despesasFuturasRegras.js).
 * Mesmo formato de retorno ({ totalAReceber, totalAPagar }) e
 * mesma semântica; a única diferença é a leitura de data e o
 * critério de parcela aberta, herdados da canônica (ver
 * valorAReceberItem/valorAPagarItem acima). Sem chamador direto
 * no app hoje (a Home usa `totaisPendentesDespesas` via
 * FinanceiroContext) — mantida para não quebrar importadores.
 */
export function totaisPendentes(lista) {
  return totaisPendentesDespesas(lista);
}
