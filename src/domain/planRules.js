/**
 * Regras de anúncios e do pagamento único (sem React e sem Firestore).
 *
 * 28 DEZ 2026 — NÃO EXISTE MAIS PLANO.
 * -------------------------------
 * Não há plano vitalício nem nenhum outro plano, não há período grátis
 * de 90 dias e não há liberação de relatórios por prazo. A única coisa
 * que vale é o booleano `isPremium` no documento da igreja:
 *   - `isPremium: true`  → sem anúncios, para sempre;
 *   - `isPremium: false` (ou ausente) → com anúncios.
 * O pagamento é único: R$ 14,90 via Pix, uma só vez, sem mensalidade
 * e sem renovação. O webhook grava só `isPremium: true` ao confirmar
 * o pagamento — nunca uma data de expiração (`dataExpiracaoPremium`
 * foi removido do código). O app checa só o booleano (`hasAdsRemoved`).
 * Nenhuma igreja já cadastrada tinha pagamento, então todas começam
 * com Premium: false — não houve migração (decisão do Wilson, 28 Dez
 * 2026).
 *
 * HISTÓRICO (o que foi removido aqui, e por quê):
 * - CORREÇÃO 25: a lógica de plano vivia em quatro lugares que
 *   divergiam; tudo passou a delegar para este arquivo. As funções
 *   de status de liberação (`evaluateChurchReportStatus`,
 *   `evaluatePlanStatus`, `getReportExpiryMs`,
 *   `getChurchCreationForPlanMs`, `calculateInitialReportExpiryMs`,
 *   `calculateNewReportExpiration`, `calculateNewPremiumExpiration`),
 *   as constantes `INITIAL_FREE_DAYS`, `MONTHLY_PLAN_DAYS`,
 *   `ANNUAL_PLAN_DAYS`, `MS_PER_DAY` e `REPORT_RELEASE_DAYS`, e as
 *   funções `toTsPlan` e `isLifetimePlan` foram removidas em 28 Dez
 *   2026 — ficaram sem chamador quando o paywall foi desligado, os
 *   planos foram retirados e o premium virou para sempre (R$ 14,90,
 *   pagamento único).
 * - `src/utils/subscription.js` (que só delegava para cá) foi apagado.
 * - O painel de administração tem cópia própria do status antigo de
 *   relatórios (não usa este arquivo).
 */

export const PIX_ADS_AMOUNT = 14.9;

// O único marcador de "anúncios removidos": o booleano `isPremium`
// no documento da igreja. Ausente conta como false (com anúncios).
export function hasAdsRemoved(church) {
  if (!church || typeof church !== "object") return false;
  return Boolean(church.isPremium);
}
