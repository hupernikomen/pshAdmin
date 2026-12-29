// CORREÇÃO 6 (e 12) — Regra dos últimos registros editáveis.
// ----------------------------------------------------------
// Quantos registros mais recentes podem ser editados (3). Usado pela
// lista do histórico (para mostrar o botão Editar) e pela tela de
// edição (defesa em profundidade). Para mudar a quantidade, altere
// só este valor — nada de número espalhado pelo código.
// O prazo de tempo da edição (48h) continua sendo TEMPO_EDICAO_RG
// abaixo, e é a única fonte desse prazo (correção 12).
//
// CORREÇÃO 4 — URL do backend de pagamentos centralizada aqui.
// --------------------------------------------------------------
// ANTES: o app lia a URL do backend de `process.env.EXPO_PUBLIC_MP_BACKEND_URL`
// ou `process.env.MP_BACKEND_URL`, que não existem num app React Native CLI
// (não Expo) — a URL ficava vazia e o Pix nunca era gerado.
//
// DEPOIS: a URL é esta constante, no mesmo arquivo das outras configurações
// do app. O valor é a URL pública da Cloud Function `mercadoPagoPagamentos`
// (o backend que expõe POST /criar-pix e GET /status-pix/:paymentId).
//
// PASSO MANUAL: depois de `firebase deploy --only functions`, copie a URL da
// função `mercadoPagoPagamentos` no console do Firebase → Build → Functions
// e cole aqui, entre as aspas. Enquanto estiver vazia, o app mostra
// "Serviço de pagamento não configurado no servidor." ao tentar gerar o Pix.
//
// NUNCA coloque segredos (Access Token, chave de webhook) neste arquivo:
// eles ficam só no servidor, como segredos das Cloud Functions.
//
// 28 DEZ 2026 — NÃO EXISTE MAIS PLANO.
// -------------------------------------
// A lógica de plano vivia aqui (`verificarStatusRelatorio`,
// `verificarStatus`, `ehAcessoVitalicio` etc.) e divergia de
// `src/domain/planRules.js`; na correção 25 tudo passou a delegar para o
// domínio. Em 28 de dezembro de 2026 o bloqueio de recursos (paywall)
// foi desligado, os planos foram retirados e o premium virou para
// sempre: as delegações de status de liberação (`checkReportStatus`,
// `checkStatus`, `isLifetimeAccess`, `getReportExpiryMs`,
// `getChurchCreationDateMs`, `calculateInitialReportExpiryMs`) ficaram
// sem nenhum chamador e foram removidas, junto com `FREE_LIMITS`,
// `PREMIUM_LOCK` e o re-export de `INITIAL_FREE_DAYS`. O objeto também
// mudou de nome (`PLAN_CONFIG` → `APP_CONFIG`) porque não há mais
// plano nenhum — o que sobrou é só o preço do pagamento único e o
// `hasAdsRemoved` (o marcador de anúncios removidos, em
// `domain/planRules.js`).
import {
  PIX_ADS_AMOUNT as PIX_ADS_AMOUNT_RULE,
  hasAdsRemoved as hasAdsRemovedRule,
} from "../domain/planRules";

export const PAYMENT_BACKEND_URL = "https://mercadopagopagamentos-3k7ecdoztq-uc.a.run.app";

// URLs das Cloud Functions de aprovação de relatório (29 Dez 2026).
// ---------------------------------------------------------------
// `pedirAprovacaoRelatorio` cria o pedido (status `pendente`) e
// `responderAprovacaoRelatorio` registra o parecer do fiscal
// (aprovar ou não aprovar, com motivo) — ver `functions/index.js`.
//
// PASSO MANUAL: depois de `firebase deploy --only functions`, copie
// a URL de cada função no console do Firebase → Build → Functions
// e cole aqui, entre as aspas. Enquanto estiverem vazias, pedir a
// aprovação ou responder mostra "Serviço de aprovação não
// configurado no servidor." — o resto do app continua normal.
// As URLs seguem o mesmo formato das outras funções do projeto
// (ex.: `https://excluirigreja-3k7ecdoztq-uc.a.run.app`).
export const REPORT_APPROVAL_REQUEST_BACKEND_URL = "https://us-central1-psh-admin-8c0f7.cloudfunctions.net/pedirAprovacaoRelatorio";
export const REPORT_APPROVAL_RESPOND_BACKEND_URL = "https://us-central1-psh-admin-8c0f7.cloudfunctions.net/responderAprovacaoRelatorio";

export const APP_CONFIG = {
  // Preço do pagamento único para remover os anúncios para sempre
  // (R$ 14,90), vindo de `domain/planoRegras.js` — tem que ser igual
  // ao do servidor (`VALOR_PREMIUM_PIX`, `functions/index.js`).
  // O servidor ignora o valor enviado pelo app e usa o preço dele.
  PIX_ADS_AMOUNT: PIX_ADS_AMOUNT_RULE,
  // Prazo de exclusão da igreja (correção 11): ÚNICA fonte do valor.
  // `configuracoesService.js` (agendamento) e `Settings.js` (mensagem e
  // prévia) leem daqui; não há fallback local em nenhum dos dois.
  CHURCH_DELETION_DAYS: 7,

  // Limite de tempo para editar um registro (72 horas em milissegundos).
  // É a ÚNICA fonte do prazo (correções 6 e 12): `registroEdit.js` lê
  // este valor, e as mensagens das telas mostram as horas dele.
  RECORD_EDIT_WINDOW_MS: 72 * 60 * 60 * 1000,

  // Quantidade de registros mais recentes que podem ser editados.
  // É a ÚNICA fonte dessa regra (correção 6): `registroEdit.js` lê
  // este valor, e as mensagens das telas mostram a quantidade dele.
  LATEST_EDITABLE_RECORDS: 3,

  // 28 Dez 2026 — o bloqueio foi desligado e o premium virou para
  // sempre: delega para `hasAdsRemoved` (domain/planoRegras.js).
  // Verdadeiro só quando `isPremium` é true no documento da igreja
  // (pagamento único de R$ 14,90 confirmado pelo webhook). Usado para
  // esconder os anúncios do Histórico e para não gerar Pix à toa na
  // tela de pagamento.
  hasAdsRemoved(church) {
    return hasAdsRemovedRule(church);
  },
};
