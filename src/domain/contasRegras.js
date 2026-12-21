/**
 * Regras puras de Contas a Pagar e a Receber (sem React, RN ou Firestore).
 */
import { arred } from "./saldoRegras";
import {
  agruparParcelamentosPorMeses,
  totaisPendentesDespesas,
} from "./despesasFuturasRegras";
import { classificarCategoriaDespesa } from "./categoriaDespesaRegras";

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
  const abertas = parcelas
    .filter((p) => p.status === "aberta" || !p.status)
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
        if (p.status !== "aberta") return;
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
  const dataRef = Number(item?.data || item?.vencimento || 0);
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