/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Gerencia a cobrança Pix de R$ 1,00 para 15 dias de geração de relatórios.
 *
 * CORREÇÃO 4 — a liberação NÃO é mais feita pelo app.
 * ---------------------------------------------------
 * ANTES: `salvarLiberacaoRelatorioNaIgreja` gravava `relatorioExpiraEm`,
 * `ultimoPagamentoRelatorioEm` e `valorUltimoPagamentoRelatorio` direto
 * no Firestore a partir do celular, sem nenhuma verificação de pagamento.
 * Qualquer pessoa podia liberar os relatórios sem pagar.
 *
 * DEPOIS: este arquivo não grava mais nada no Firestore. Ele só:
 *   1. cria a cobrança Pix (`gerarPagamentoPix` → POST /criar-pix); e
 *   2. consulta o status do pagamento (`checarStatusPagamentoPix` →
 *      GET /status-pix/:paymentId).
 * A liberação acontece SÓ no servidor, no webhook do Mercado Pago
 * (`functions/index.js`), depois que o pagamento é aprovado e a
 * assinatura é validada. A tela PagamentoPixScreen aguarda a liberação
 * chegar pelo listener em tempo real do IgrejaContext.
 */
import { PLAN_CONFIG } from "../constants/appConfig";
import { gerarPagamentoPix, verificarStatusPagamento } from "./mercadoPagoService";

export async function processarAssinaturaPix({
  emailUsuario,
  nomeIgreja,
  igrejaId,
}) {
  return await gerarPagamentoPix({
    plano: "RELATORIO_15_DIAS",
    valor: PLAN_CONFIG.VALOR_RELATORIO_PIX,
    emailUsuario,
    nomeIgreja,
    igrejaId,
  });
}

export async function checarStatusPagamentoPix(paymentId) {
  return await verificarStatusPagamento(paymentId);
}
