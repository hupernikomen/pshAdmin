/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para listagem de valores a receber:
 * - Filtra os registros financeiros que possuem saldo pendente a receber.
 * - Identifica se a entrada é futura com base no limite do dia atual.
 * - Ordena os itens pendentes cronologicamente pela data.
 */
export { montarItensAReceber } from "../domain/contasRegras";