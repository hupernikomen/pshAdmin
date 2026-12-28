/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Gerencia a cobrança Pix única de R$ 14,90 para remover os anúncios
 * para sempre. O pagamento grava só `isPremium: true` no servidor
 * (webhook) — é o marcador de "anúncios removidos". Não há plano,
 * não há prazo e não há renovação (28 Dez 2026).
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
 * CORREÇÃO 25 — valor do pagamento lido da fonte canônica.
 * ---------------------------------------------------
 * O preço (R$ 14,90) vem direto de `src/domain/planRules.js`
 * (`PIX_ADS_AMOUNT`), a única fonte do valor — tem que ser igual ao
 * do servidor (`VALOR_PREMIUM_PIX`, `functions/index.js`).
 */
import { PIX_ADS_AMOUNT } from "../domain/planRules";
import { createPixPayment, checkPaymentStatus } from "./mercadoPagoService";

export async function processPixSubscription({
  userEmail,
  churchName,
  churchId,
}) {
  return await createPixPayment({
    plan: "REMOVER_ANUNCIOS",
    amount: PIX_ADS_AMOUNT,
    userEmail,
    churchName,
    churchId,
  });
}

export async function checkPixPaymentStatus(paymentId) {
  return await checkPaymentStatus(paymentId);
}
