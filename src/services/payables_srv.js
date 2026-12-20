/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para a gestão de despesas "A Pagar":
 * - Mapeia e organiza os itens pendentes e parcelas em aberto.
 * - Calcula devoluções de valores para caixinhas em caso de estorno/exclusão.
 * - Valida ordem de pagamento de parcelas e verifica prestações já quitadas.
 */
export { montarDevolucoesCaixinha } from "./editarRegistroService";
export {
  proximaParcelaAberta,
  podeBaixarParcela,
  temPrestacaoPaga,
  montarItensAPagar,
} from "../domain/contasRegras";