// src/utils/subscription.js
//
// CORREÇÃO 25 — este arquivo não tem mais lógica própria de plano.
// --------------------------------------------------------------
// ANTES: `calculateExpirationDate` somava 30/365 dias a partir de agora
// (com `setDate`) e `checkSubscriptionStatus` repassava
// `PLAN_CONFIG.verificarStatus` — uma terceira cópia da regra de
// status, além de `domain/planRules.js` e `constants/appConfig.js`.
//
// DEPOIS: tudo delega para `src/domain/planRules.js`, a única fonte
// da regra. Nomes e assinaturas foram mantidos — o único chamador,
// `Caixinhas.js` (`checkSubscriptionStatus`), não precisou mudar —
// e `calculateExpirationDate` continua sem nenhum chamador no app
// (código morto preservado por compatibilidade; o plano premium de
// verdade é liberado pelo webhook do servidor, `functions/index.js`).
//
// ITEM 1 (28 Dez 2026) — o bloqueio foi desligado e `Caixinhas.js`
// deixou de chamar `checkSubscriptionStatus`: ele não tem mais
// nenhum chamador no app. As funções ficam aqui por compatibilidade
// (a regra canônica continua em `domain/planRules.js`).
//
// ATENÇÃO — `calculateExpirationDate` NÃO estende uma expiração ativa:
// MENSAL soma 30 dias e ANUAL soma 365 dias sempre a partir de agora,
// igual ao webhook do servidor. Isso é diferente do pacote de
// relatórios (`calculateNewReportExpiration`, que estende a
// expiração ativa). Renovar o premium estendendo o prazo é decisão
// de produto e exigiria mudar o servidor junto — ver a "DÚVIDA ABERTA"
// em `domain/planRules.js` (`calculateNewPremiumExpiration`).
import {
  calculateNewPremiumExpiration,
  evaluatePlanStatus,
} from "../domain/planRules";

export function calculateExpirationDate(planType) {
  return calculateNewPremiumExpiration(planType);
}

export function checkSubscriptionStatus(activeChurch) {
  const status = evaluatePlanStatus(activeChurch);

  return {
    isPremium: status.isPremium,
    type: status.type,
    daysRemaining: status.daysRemaining ?? 0,
    isTrial: status.type === "TRIAL",
    isPaid: status.type === "PAGO",
    isLifetime: status.type === "VITALICIO",
    remainingTimeText: status.statusText,
  };
}
