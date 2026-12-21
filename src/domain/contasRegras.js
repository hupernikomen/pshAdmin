/**
 * Regras puras de Contas a Pagar e a Receber (sem React, RN ou Firestore).
 *
 * Correção 26: o critério de "parcela aberta" é único e vive em
 * domain/despesasFuturasRegras.js (`isParcelaAberta`); `montarItensAPagar`
 * e `proximaParcelaAberta` usam ele em vez de reimplementar o filtro.
 * `calcularValorAReceberItem` continua separado de propósito: é o
 * conceito "lista de contas a receber" (tudo que falta, sem filtro
 * de data), diferente do "a receber futuro / posição de hoje" da
 * canônica (`valorAReceberItem`, em despesasFuturasRegras.js).
 */
import { arred } from "./saldoRegras";
import {
  agruparParcelamentosPorMeses,
  isParcelaAberta,
  totaisPendentesDespesas,
} from "./despesasFuturasRegras";
import { paraTs } from "../utils/dates";
import { classificarCategoriaDespesa } from "./categoriaDespesaRegras";

/** @typedef {import("./tipos").Registro} Registro */
/** @typedef {import("./tipos").Parcela} Parcela */

export { agruparParcelamentosPorMeses, totaisPendentesDespesas };

export function normalizarCondicaoSaida(item) {
  const bruto = String(item?.condicaoPagamento || item?.tipo || "").trim();
  if (
    bruto === "Parcelado" ||
    bruto === "Parcelada" ||
    (Array.isArray(item?.parcelas) && item.parcelas.length > 0) ||
    Number(item?.quantidadeParcelas) > 1
  ) {
    return "Parcelado";
  }
  return "À vista";
}

export function normalizarCategoriaBemSaida(item) {
  // Correção 21: a regra única vive em categoriaDespesaRegras.js.
  // O ?? "consumo" preserva o contrato antigo desta função (sempre
  // retorna uma categoria; a canônica retorna null só para item
  // nulo ou não-saída, o que não ocorre em montarItensAPagar).
  return classificarCategoriaDespesa(item) ?? "consumo";
}

export function proximaParcelaAberta(item) {
  const parcelas = Array.isArray(item?.parcelas) ? item.parcelas : [];
  // Correção 26: mesmo critério canônico de parcela aberta
  // (`isParcelaAberta`): parcela com status "aberta" mas com `pago`,
  // `dataPagamento` ou `pagoEm` não é mais a "próxima" — antes ela
  // travava a baixa das parcelas seguintes.
  const abertas = parcelas
    .filter((p) => isParcelaAberta(p))
    .sort((a, b) => (Number(a.numero) || 0) - (Number(b.numero) || 0));
  return abertas[0] || null;
}

export function podeBaixarParcela(item) {
  if (!item?.isParcela) return true;
  const proxima = proximaParcelaAberta(item);
  if (!proxima) return true;
  return Number(proxima.numero) === Number(item.parcelaNumero);
}

export function temPrestacaoPaga(item) {
  const pagoTotal = Number(item?.valorPagoTotal) || 0;
  if (pagoTotal > 0) return true;

  const parcelas = Array.isArray(item?.parcelas) ? item.parcelas : [];
  return parcelas.some(
    (p) => p.status === "paga" || p.status === "quitada" || !!p.pagoEm
  );
}

export function montarItensAPagar(dadosFinancas) {
  const lista = [];

  (dadosFinancas || []).forEach((i) => {
    if (i.tipoMovimento !== "saida") return;
    if (i.status === "quitada") return;

    const condicaoPagamento = normalizarCondicaoSaida(i);
    const categoriaBem = normalizarCategoriaBemSaida(i);
    const despesaFixa = categoriaBem === "fixa";
    const baseItem = {
      ...i,
      tipo: condicaoPagamento,
      condicaoPagamento,
      categoriaBem,
      despesaFixa,
    };

    const parcelas = Array.isArray(i.parcelas) ? i.parcelas : [];

    if (parcelas.length > 0) {
      parcelas.forEach((p) => {
        // Correção 26: critério canônico de parcela aberta
        // (`isParcelaAberta`, domain/despesasFuturasRegras.js), o
        // mesmo que o total "a pagar" da Home usa. Antes o filtro
        // era `p.status !== "aberta"`: (a) parcela sem status NÃO
        // aparecia na lista, mas CONTAVA no total da Home; (b)
        // parcela "aberta" com `dataPagamento`/`pago` aparecia
        // como pagável, mas NÃO contava no total. Agora lista e
        // total usam o mesmo critério.
        if (!isParcelaAberta(p)) return;
        lista.push({
          ...baseItem,
          isParcela: true,
          rowId: `${i.id}_p${p.numero}`,
          parcelaNumero: p.numero,
          parcelaTotal: i.quantidadeParcelas || parcelas.length,
          falta: arred(p.valor),
          vencimento: p.vencimento,
          parcelaRef: p,
        });
      });
      return;
    }

    const total = Number(i.valorTotal) || 0;
    const pago = Number(i.valorPagoTotal) || 0;
    if (total > pago) {
      lista.push({
        ...baseItem,
        isParcela: false,
        rowId: i.id,
        falta: arred(total - pago),
      });
    }
  });

  return lista.sort((a, b) => {
    const da = a.vencimento || a.data || 0;
    const db_ = b.vencimento || b.data || 0;
    return da - db_;
  });
}

/**
 * Valor a receber de uma entrada, para a LISTA da tela A Receber.
 *
 * Correção 26: conceito DIFERENTE do `valorAReceberItem` canônico
 * (domain/despesasFuturasRegras.js) e por isso NÃO unificado:
 * a tela A Receber lista tudo que ainda falta — inclusive
 * vencido e sem data — enquanto a canônica só conta entradas
 * FUTURAS (data > fim do dia de hoje). Unificar sumiria com os
 * recebíveis vencidos da tela. DÚVIDA DE PRODUTO registrada (ver
 * relatório): se a intenção da tela for mostrar só o futuro,
 * aí sim ela deve delegar para a canônica; sem essa confirmação,
 * o comportamento atual foi preservado.
 *
 * Outras diferenças preservadas:
 * - sem exclusão de "Saldo inicial": na prática não faz falta,
 *   porque o Saldo inicial é sempre gravado com
 *   `valorRecebidoTotal === valorTotal` e status "quitada"
 *   (services/configuracoesService.js), então a falta é 0;
 * - fallback `item.valor`: quando `valorTotal` é 0/ausente (item
 *   antigo, só com o campo `valor`) e nada foi recebido, a falta
 *   é `item.valor`. Sem ele, esses itens sumiriam da tela.
 * @param {Registro} item
 * @returns {number} Falta a receber (0 quando não há pendência).
 */
export function calcularValorAReceberItem(item) {
  if (!item || item.tipoMovimento !== "entrada") return 0;
  const total = Number(item.valorTotal) || 0;
  const recebido = Number(item.valorRecebidoTotal) || 0;
  if (total > 0) {
    return Math.max(0, arred(total - recebido));
  }
  return recebido > 0 ? 0 : arred(Number(item.valor) || 0);
}

export function isEntradaFuturaItem(item, limiteHoje) {
  // Correção 26: leitura de data com `paraTs` (utils/dates.js),
  // que trata número, Date, Timestamp do Firestore e string
  // "DD/MM/AAAA". Antes era `Number(...)`: Timestamp virava NaN
  // e a entrada futura era marcada como não-futura (`isFuturo:
  // false`) na lista. Só afeta a flag de exibição, não o valor.
  const dataRef = paraTs(item?.data || item?.vencimento || 0);
  if (!dataRef || !limiteHoje) return false;
  return dataRef > limiteHoje;
}

export function montarItensAReceber(dadosFinancas, limiteHoje) {
  const lista = [];

  (dadosFinancas || []).forEach((i) => {
    const valor = calcularValorAReceberItem(i);
    if (valor <= 0.001) return;

    lista.push({
      ...i,
      rowId: i.id,
      falta: arred(valor),
      isFuturo: isEntradaFuturaItem(i, limiteHoje),
    });
  });

  return lista.sort((a, b) => (a.data || 0) - (b.data || 0));
}
