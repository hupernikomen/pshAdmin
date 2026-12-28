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
// CORREÇÃO 25 — Regras de plano/expiração delegadas para o domínio.
// --------------------------------------------------------------
// ANTES: PLAN_CONFIG tinha a sua própria cópia da lógica de plano
// (`ehAcessoVitalicio`, `obterDataExpiracaoMs`, `obterDataCriacaoIgrejaMs`,
// `calcularVencimentoInicialRelatorioMs`, `verificarStatusRelatorio`,
// `verificarStatus`), que divergia de `s../domain/planRules.js`:
// só lia `relatorioExpiraEm` (o domínio também lê `expiraRelatorioEm` e
// `liberadoRelatorioAte`) e não entendia Timestamp bruto
// `{seconds, nanoseconds}`. A mesma igreja podia estar liberada no
// relatório (`FinanceiroContext`/`Reports`, que usam o domínio) e
// bloqueada no paywall (`PaywallScreen`/`PagamentoPixScreen`, que usam
// PLAN_CONFIG) — ou vice-versa.
//
// DEPOIS: `s../domain/planRules.js` é a ÚNICA fonte da regra. As
// constantes de plano e os métodos abaixo apenas delegam para ela,
// mantendo nomes e assinaturas — nenhum chamador precisou mudar.
// As constantes que NÃO são de plano (DIAS_EXCLUSAO_IGREJA,
// TEMPO_EDICAO_RG, ULTIMOS_REGISTROS_EDITAVEIS, limites, PREMIUM_LOCK)
// continuam definidas aqui, como antes.
import {
  PIX_REPORT_AMOUNT as PIX_REPORT_AMOUNT_RULE,
  INITIAL_FREE_DAYS as INITIAL_FREE_DAYS_RULE,
  REPORT_RELEASE_DAYS as REPORT_RELEASE_DAYS_RULE,
  isLifetimePlan,
  getReportExpiryMs,
  getChurchCreationForPlanMs,
  evaluateChurchReportStatus,
  evaluatePlanStatus,
  hasAdsRemoved as hasAdsRemovedRule,
  calculateInitialReportExpiryMs as calculateInitialReportExpiryRule,
} from "../domain/planRules";

export const PAYMENT_BACKEND_URL = "https://mercadopagopagamentos-3k7ecdoztq-uc.a.run.app";

export const PLAN_CONFIG = {
  // Correção 25: valores canônicos vindos de `domain/planoRegras.js`
  // (mesmos valores de antes: R$ 1,00 / 90 dias / 15 dias).
  PIX_REPORT_AMOUNT: PIX_REPORT_AMOUNT_RULE,
  INITIAL_FREE_DAYS: INITIAL_FREE_DAYS_RULE,
  REPORT_RELEASE_DAYS: REPORT_RELEASE_DAYS_RULE,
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

  FREE_LIMITS: {
    HISTORY_LIMIT: Infinity,
    ALLOWS_CASH_BOXES: true,
    MAX_USERS: Infinity,
    ALLOWS_RECEIPT_UPLOAD: true,
  },

  PREMIUM_LOCK: {
    size: 14,
    colorDark: "#FFB74D",
    colorLight: "#EF6C00",
  },

  // Correção 25: delega para `isPlanoVitalicio` (domain/planoRegras.js).
  isLifetimeAccess(church) {
    return isLifetimePlan(church);
  },

  // Correção 25: delega para `obterExpiracaoRelatorioMs`
  // (domain/planoRegras.js). MUDANÇA DE COMPORTAMENTO (intencional,
  // unificação): além de `relatorioExpiraEm`, passa a valer
  // `expiraRelatorioEm` e `liberadoRelatorioAte`, e Timestamp bruto
  // `{seconds, nanoseconds}` passa a ser entendido — antes esses casos
  // voltavam 0 e a igreja caía no trial de 90 dias ou em BLOQUEADO.
  getReportExpiryMs(church) {
    return getReportExpiryMs(church);
  },

  // Correção 25: delega para `obterCriacaoIgrejaPlanoMs`
  // (domain/planoRegras.js). O contrato antigo (null quando ausente ou
  // inválido) é preservado: 0 vira null. MUDANÇA DE COMPORTAMENTO
  // (intencional, unificação): data de criação como string numérica
  // ("1730000000000") ou como Timestamp bruto `{seconds, nanoseconds}`
  // passa a ser entendida — antes voltava null e o trial era ignorado.
  getChurchCreationDateMs(church) {
    const ms = getChurchCreationForPlanMs(church);
    return ms > 0 ? ms : null;
  },

  // Correção 25: delega para `calcularVencimentoInicialRelatorioMs`
  // (domain/planoRegras.js). Matemática idêntica à antiga
  // (`baseMs + 90 dias`); nenhum comportamento muda.
  calculateInitialReportExpiryMs(baseMs = Date.now()) {
    return calculateInitialReportExpiryRule(baseMs);
  },

  // Item 1 (28 Dez 2026) — o bloqueio foi desligado, mas o pagamento
  // continua: delega para `hasAdsRemoved` (domain/planoRegras.js).
  // Verdadeiro quando a igreja pagou (anúncios removidos) ou tem
  // acesso vitalício. Usado para esconder os anúncios do Histórico
  // e para não gerar Pix à toa na tela de pagamento.
  hasAdsRemoved(church) {
    return hasAdsRemovedRule(church);
  },

  /**
   * Correção 25: delega para `avaliarStatusRelatorioIgreja`
   * (domain/planoRegras.js). Mesma forma de retorno de antes:
   * - liberado: boolean
   * - modo: "VITALICIO" | "GRATIS_INICIAL" | "PAGO_ATIVO" | "BLOQUEADO"
   * - diasRestantes: number | null
   * - expiraEm: number | null
   */
  checkReportStatus(church, nowMs = Date.now()) {
    return evaluateChurchReportStatus(church, nowMs);
  },

  // Correção 25: delega para `avaliarStatusPlano`
  // (domain/planoRegras.js). Mesma forma de retorno de antes
  // (`{ isPremium, tipo, diasRestantes, textoStatus }`) e texto
  // byte-idêntico ao antigo.
  checkStatus(church) {
    return evaluatePlanStatus(church);
  },
};
