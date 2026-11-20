/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para listagem de valores a receber:
 * - Filtra os registros financeiros que possuem saldo pendente a receber.
 * - Identifica se a entrada é futura com base no limite do dia atual.
 * - Ordena os itens pendentes cronologicamente pela data.
 */
import {
  arred,
  valorAReceberItem,
  isEntradaFutura,
} from "../utils/financeiro";

export function montarItensAReceber(dadosFinancas, limiteHoje) {
  const lista = [];

  (dadosFinancas || []).forEach((i) => {
    const valor = valorAReceberItem(i);
    if (valor <= 0.001) return;

    lista.push({
      ...i,
      rowId: i.id,
      falta: arred(valor),
      isFuturo: isEntradaFutura(i, limiteHoje),
    });
  });

  return lista.sort((a, b) => (a.data || 0) - (b.data || 0));
}