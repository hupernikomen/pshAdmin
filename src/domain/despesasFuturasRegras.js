/**
 * Regras puras de Despesas Futuras, Parcelamentos e Projeção (sem React, sem Firestore e sem ciclo).
 *
 * Correção 26 — CANÔNICA de "a receber / a pagar (posição de hoje)":
 * `valorAReceberItem`, `valorAPagarItem`, `totaisPendentesDespesas` e
 * `isParcelaAberta` são a única implementação desses conceitos. As
 * cópias em utils/financeiro.js viraram delegações finas para cá, e
 * domain/contasRegras.js usa `isParcelaAberta` para montar a lista
 * de contas a pagar. Conceito DIFERENTE que continua separado:
 * - "lista de contas a receber" (tela A Receber, sem filtro de
 *   data): `calcularValorAReceberItem`, em domain/contasRegras.js.
 * (O conceito "até o fim do período" — `valorAReceberAte` /
 * `valorAPagarAte` em utils/financeiro.js — foi removido na
 * correção 30 por não ter chamadores.)
 */

import { chaveMes } from "./chaveMes";
import { arred } from "../utils/money";
import { fimDoDiaTs } from "../utils/dates";

/** @typedef {import("./tipos").Registro} Registro */
/** @typedef {import("./tipos").Parcela} Parcela */

// Correção 23: delega ao `arred` único (utils/money.js) —
// implementação idêntica à anterior.
export function arredDespesa(v) {
  return arred(v);
}

// Correção 23: NÃO unificado com `dataDoItem` (utils/dates.js).
// DIVERGÊNCIA: mesma que `dataDoItemDizimo` — só `Number(...)`,
// então Timestamp do Firestore e strings de data viram 0 aqui
// (Date funciona, pois `Number(date)` é o timestamp), enquanto o
// canônico os converte em timestamp. Unificar mudaria as
// pendências/projeções, então a implementação própria foi mantida
// de propósito.
export function dataDoItemDespesa(item) {
  return Number(item?.data || item?.createdAt || item?.reg || 0) || 0;
}

// Correção 23: delega ao `fimDoDiaTs` único (utils/dates.js) —
// implementação idêntica à anterior.
export function fimDoDiaDespesaTs(d = new Date()) {
  return fimDoDiaTs(d);
}

export function isParcelaAberta(parcela) {
  if (!parcela) return false;
  if (parcela.status === "paga" || parcela.status === "quitada") return false;
  if (parcela.pago || parcela.dataPagamento || parcela.pagoEm) return false;
  return parcela.status === "aberta" || !parcela.status;
}

/**
 * Valor pendente a pagar de uma saída (posição de hoje).
 *
 * Correção 26: canônica do conceito. Usada pelo FinanceiroContext
 * (saldo projetado da Home), por `totaisPendentesDespesas`, por
 * `mesesHorizonteProjecao` e (via delegação) por
 * utils/financeiro.js.
 * @param {Registro} item
 * @returns {number} Falta a pagar (0 quando quitada ou sem pendência).
 */
export function valorAPagarItem(item) {
  if (item?.tipoMovimento !== "saida") return 0;
  if (item?.status === "quitada") return 0;

  const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
  if (parcelas.length > 0) {
    return arredDespesa(
      parcelas.reduce((acc, p) => {
        if (isParcelaAberta(p)) {
          return acc + (Number(p.valor) || 0);
        }
        return acc;
      }, 0)
    );
  }

  const total = Number(item.valorTotal) || 0;
  const pago = Number(item.valorPagoTotal) || 0;
  const falta = arredDespesa(total - pago);
  return falta > 0 ? falta : 0;
}

/**
 * Valor a receber de uma entrada futura (data estritamente após o limite informado).
 *
 * Correção 26: canônica do conceito. Usada pelo FinanceiroContext
 * (saldo projetado da Home), por `totaisPendentesDespesas`, por
 * `mesesHorizonteProjecao` e (via delegação) por
 * utils/financeiro.js. A data é lida com `dataDoItemDespesa`
 * (só `Number(...)`, ver comentário acima) — Timestamp do
 * Firestore e string de data valem 0, ou seja, o lançamento não
 * conta como futuro. Divergência conhecida, mantida de propósito
 * desde a correção 23.
 * @param {Registro} item
 * @param {number} [limiteTs] - Fim do dia de hoje em ms.
 * @returns {number} Falta a receber (0 quando não é entrada futura).
 */
export function valorAReceberItem(item, limiteTs = fimDoDiaDespesaTs()) {
  if (item?.tipoMovimento !== "entrada") return 0;
  if (item?.tipo === "Saldo inicial") return 0;

  const ts = dataDoItemDespesa(item);
  if (!ts || ts <= limiteTs) return 0;

  const total = Number(item.valorTotal) || 0;
  const recebido = Number(item.valorRecebidoTotal) || 0;
  const falta = arredDespesa(total - recebido);
  return falta > 0 ? falta : 0;
}

/**
 * Totais pendentes de hoje (Home / FinanceiroContext).
 *
 * Correção 26: canônica do conceito. É esta que o
 * FinanceiroContext chama para `totalAReceber` / `totalAPagar` /
 * `saldoProjetado` da Home.
 * @param {Registro[]} lista - Histórico COMPLETO da igreja.
 * @param {number} [limiteHoje] - Fim do dia de hoje em ms.
 * @returns {{ totalAReceber: number, totalAPagar: number }}
 */
export function totaisPendentesDespesas(lista, limiteHoje = fimDoDiaDespesaTs()) {
  let aReceber = 0;
  let aPagar = 0;

  (lista || []).forEach((item) => {
    aReceber += valorAReceberItem(item, limiteHoje);
    aPagar += valorAPagarItem(item);
  });

  return {
    totalAReceber: arredDespesa(aReceber),
    totalAPagar: arredDespesa(aPagar),
  };
}

/**
 * Calcula quantos meses à frente existem pendências (a receber ou a pagar).
 */
export function mesesHorizonteProjecao(lista, dataRef = new Date()) {
  const agora = dataRef instanceof Date ? dataRef : new Date(dataRef);
  const agoraTs = agora.getTime();
  let maxTs = 0;

  for (const item of lista || []) {
    if (item?.tipoMovimento === "entrada") {
      const falta = valorAReceberItem(item, agoraTs);
      if (!(falta > 0.001)) continue;
      const ts = dataDoItemDespesa(item);
      if (ts && ts > agoraTs) maxTs = Math.max(maxTs, ts);
      continue;
    }

    if (item?.tipoMovimento !== "saida") continue;

    const falta = valorAPagarItem(item);
    if (!(falta > 0.001)) continue;

    const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
    let pegouParcela = false;

    for (const p of parcelas) {
      if (!isParcelaAberta(p)) continue;
      const ts = Number(p?.vencimento || p?.data || 0);
      if (ts) {
        maxTs = Math.max(maxTs, ts);
        pegouParcela = true;
      }
    }

    if (pegouParcela) continue;
    if (item.tipo === "Sem Prazo" && !item.vencimento) continue;

    const ts = Number(
      item.vencimento || item.data || dataDoItemDespesa(item) || 0
    );
    if (ts && ts > agoraTs) maxTs = Math.max(maxTs, ts);
  }

  if (!maxTs) return 1;

  const fim = new Date(maxTs);
  const meses =
    (fim.getFullYear() - agora.getFullYear()) * 12 +
    (fim.getMonth() - agora.getMonth());

  return Math.max(1, meses);
}

/**
 * Agrupa parcelamentos e saídas pendentes por descrição ao longo de `mesesChaves`
 * (ex.: ["2026-11", "2026-12", ...]) e acumula o restante após o último mês.
 */
export function agruparParcelamentosPorMeses(lista, mesesChaves = []) {
  const mapaDescricaoMes = {};
  const ultimoMesChave = mesesChaves[mesesChaves.length - 1] || "";

  function garantirEntrada(desc) {
    if (!mapaDescricaoMes[desc]) {
      mapaDescricaoMes[desc] = { meses: {}, maisValor: 0 };
    }
    return mapaDescricaoMes[desc];
  }

  (lista || []).forEach((item) => {
    if (item?.tipoMovimento !== "saida") return;
    const desc = String(item?.descricao || item?.tipo || "Despesa").trim();
    const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];

    if (parcelas.length > 0) {
      parcelas.forEach((p) => {
        if (!isParcelaAberta(p)) return;
        const ts = Number(p?.vencimento || p?.data || 0);
        if (!ts) return;
        const dt = new Date(ts);
        if (Number.isNaN(dt.getTime())) return;

        const keyMes = chaveMes(dt);
        const entry = garantirEntrada(desc);
        const valorParcela = Number(p?.valor) || 0;

        if (mesesChaves.includes(keyMes)) {
          entry.meses[keyMes] = arredDespesa(
            (entry.meses[keyMes] || 0) + valorParcela
          );
        } else if (ultimoMesChave && keyMes > ultimoMesChave) {
          entry.maisValor = arredDespesa(entry.maisValor + valorParcela);
        }
      });
      return;
    }

    const total = Number(item?.valorTotal) || 0;
    const pago = Number(item?.valorPagoTotal) || 0;
    const pendente = arredDespesa(total - pago);
    if (pendente > 0 && item?.status !== "quitada") {
      const ts = Number(item?.data || dataDoItemDespesa(item) || 0);
      if (!ts) return;
      const dt = new Date(ts);
      if (Number.isNaN(dt.getTime())) return;

      const keyMes = chaveMes(dt);
      const entry = garantirEntrada(desc);

      if (mesesChaves.includes(keyMes)) {
        entry.meses[keyMes] = arredDespesa((entry.meses[keyMes] || 0) + pendente);
      } else if (ultimoMesChave && keyMes > ultimoMesChave) {
        entry.maisValor = arredDespesa(entry.maisValor + pendente);
      }
    }
  });

  return mapaDescricaoMes;
}
