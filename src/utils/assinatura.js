// src/utils/assinatura.js
//
// CORREÇÃO 25 — este arquivo não tem mais lógica própria de plano.
// --------------------------------------------------------------
// ANTES: `calcularDataExpiracao` somava 30/365 dias a partir de agora
// (com `setDate`) e `verificarStatusAssinatura` repassava
// `PLAN_CONFIG.verificarStatus` — uma terceira cópia da regra de
// status, além de `domain/planoRegras.js` e `constants/appConfig.js`.
//
// DEPOIS: tudo delega para `src/domain/planoRegras.js`, a única fonte
// da regra. Nomes e assinaturas foram mantidos — o único chamador,
// `Caixinhas.js` (`verificarStatusAssinatura`), não precisou mudar —
// e `calcularDataExpiracao` continua sem nenhum chamador no app
// (código morto preservado por compatibilidade; o plano premium de
// verdade é liberado pelo webhook do servidor, `functions/index.js`).
//
// ATENÇÃO — `calcularDataExpiracao` NÃO estende uma expiração ativa:
// MENSAL soma 30 dias e ANUAL soma 365 dias sempre a partir de agora,
// igual ao webhook do servidor. Isso é diferente do pacote de
// relatórios (`calcularNovaExpiracaoRelatorio`, que estende a
// expiração ativa). Renovar o premium estendendo o prazo é decisão
// de produto e exigiria mudar o servidor junto — ver a "DÚVIDA ABERTA"
// em `domain/planoRegras.js` (`calcularNovaExpiracaoPremium`).
import {
  calcularNovaExpiracaoPremium,
  avaliarStatusPlano,
} from "../domain/planoRegras";

export function calcularDataExpiracao(tipoPlano) {
  return calcularNovaExpiracaoPremium(tipoPlano);
}

export function verificarStatusAssinatura(igrejaAtiva) {
  const status = avaliarStatusPlano(igrejaAtiva);

  return {
    isPremium: status.isPremium,
    tipo: status.tipo,
    diasRestantes: status.diasRestantes ?? 0,
    isTrial: status.tipo === "TRIAL",
    isPago: status.tipo === "PAGO",
    isVitalicio: status.tipo === "VITALICIO",
    tempoRestanteTexto: status.textoStatus,
  };
}
