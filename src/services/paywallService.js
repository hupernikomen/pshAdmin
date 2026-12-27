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
 *   1. cria a cobrança Pix (`createPixPayment` → POST /criar-pix); e
 *   2. consulta o status do pagamento (`checkPixPaymentStatus` →
 *      GET /status-pix/:paymentId).
 * A liberação acontece SÓ no servidor, no webhook do Mercado Pago
 * (`functions/index.js`), depois que o pagamento é aprovado e a
 * assinatura é validada. A tela PagamentoPixScreen aguarda a liberação
 * chegar pelo listener em tempo real do IgrejaContext.
 *
 * CORREÇÃO 25 — valor do pacote lido da fonte canônica.
 * ---------------------------------------------------
 * A cópia de `calcularNovaExpiracaoRelatorio` que a auditoria citava
 * neste arquivo já não existia mais (removida na correção 4). O único
 * dado de plano que restava aqui era `PLAN_CONFIG.VALOR_RELATORIO_PIX`;
 * agora ele vem direto de `src/domain/planRules.js`, a única fonte
 * da regra de plano — mesmo valor (R$ 1,00), nenhum comportamento muda.
 */
import { PIX_REPORT_AMOUNT } from "../domain/planRules";
import { createPixPayment, checkPaymentStatus } from "./mercadoPagoService";

export async function processPixSubscription({
  userEmail,
  churchName,
  churchId,
}) {
  return await createPixPayment({
    plan: "RELATORIO_15_DIAS",
    amount: PIX_REPORT_AMOUNT,
    userEmail,
    churchName,
    churchId,
  });
}

export async function checkPixPaymentStatus(paymentId) {
  return await checkPaymentStatus(paymentId);
}
