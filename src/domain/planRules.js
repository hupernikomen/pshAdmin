/**
 * Regras puras de liberação de plano e relatórios (sem React e sem Firestore).
 *
 * CORREÇÃO 25 — este arquivo é a ÚNICA fonte da regra de plano/expiração.
 * ---------------------------------------------------------------------------
 * ANTES: a lógica vivia em quatro lugares que divergiam:
 *   - `src/constants/appConfig.js` (`PLAN_CONFIG.verificarStatusRelatorio`,
 *     `verificarStatus`, `ehAcessoVitalicio`, `obterDataExpiracaoMs`,
 *     `obterDataCriacaoIgrejaMs`, `calculateInitialReportDueMs`);
 *   - `src/utils/subscription.js` (`calculateExpirationDate`, 30/365 dias);
 *   - `src/services/paywallService.js` (`calculateNewReportExpiration` —
 *     removido já na correção 4, quando a liberação passou para o servidor);
 *   - aqui mesmo (`evaluateChurchReportStatus`,
 *     `calculateNewReportExpiration`).
 * A mesma igreja podia estar liberada num lugar e bloqueada em outro
 * (ex.: `appConfig` só lia `relatorioExpiraEm`, aqui também
 * `expiraRelatorioEm`/`liberadoRelatorioAte`; `appConfig` não entendia
 * Timestamp bruto `{seconds, nanoseconds}`, aqui sim).
 *
 * DEPOIS: todas as regras moram aqui. `appConfig` (PLAN_CONFIG),
 * `subscription` e `paywallService` apenas delegam, mantendo os nomes
 * exportados e as assinaturas — nenhum chamador precisou mudar.
 *
 * O QUE NÃO FOI UNIFICADO (de propósito):
 *   - `toTsPlan` continua divergente do `toTs` canônico
 *     (`utils/dates.js`) — ver o comentário da correção 23 abaixo.
 *   - O webhook do Mercado Pago (`functions/index.js`, correção 4) tem
 *     lógica PRÓPRIA de expiração no servidor e NÃO foi alterado aqui:
 *     o pacote RELATORIO_15_DIAS estende a expiração ativa (igual a
 *     `calculateNewReportExpiration`), mas o plano premium MENSAL/ANUAL
 *     recomeça do zero (30/365 dias a partir de agora, sem estender).
 *     `calculateNewPremiumExpiration` abaixo preserva esse comportamento
 *     do servidor; mudar isso é decisão de produto e exigiria mudar o
 *     servidor junto — ver "DÚVIDA ABERTA" no fim deste arquivo.
 */

export const PIX_REPORT_AMOUNT = 1.0;
export const INITIAL_FREE_DAYS = 90;
export const REPORT_RELEASE_DAYS = 15;
export const MS_PER_DAY = 1000 * 60 * 60 * 24;

// Duração dos planos premium (antes só em `utils/subscription.js` e no
// webhook do servidor). MENSAL = 30 dias, ANUAL = 365 dias — NÃO confundir
// com REPORT_RELEASE_DAYS (15 dias, pacote de relatórios por R$ 1,00).
export const MONTHLY_PLAN_DAYS = 30;
export const ANNUAL_PLAN_DAYS = 365;

// Correção 23: NÃO unificado com `toTs` (utils/dates.js).
// DIVERGÊNCIA: esta cópia não trata o formato brasileiro
// "DD/MM/AAAA" — "01/02/2026" cai no `Date.parse` final e vira
// 2 de janeiro (MM/DD), enquanto o `toTs` canônico devolve
// 1º de fevereiro; e strings numéricas ("123") devolvem o próprio
// número aqui, enquanto o canônico tenta `Date.parse` primeiro.
// Unificar mudaria expiração/criação de plano para esses formatos,
// então a implementação própria foi mantida de propósito.
export function toTsPlan(value) {
  if (!value) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 0 : value.getTime();
  }
  if (typeof value === "object") {
    if (typeof value.toMillis === "function") return Number(value.toMillis()) || 0;
    if (typeof value.seconds === "number") {
      return value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1e6);
    }
  }
  const n = Number(value);
  if (Number.isFinite(n) && n > 0) return n;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function isLifetimePlan(church) {
  if (!church || typeof church !== "object") return false;

  const hasLifetimeFlag = Boolean(
    church.acessoVitalicio ||
      church.vitalicio ||
      church.relatorioVitalicio
  );

  const expirationExplicitlyNull =
    Object.prototype.hasOwnProperty.call(church, "relatorioExpiraEm") &&
    church.relatorioExpiraEm === null;

  return hasLifetimeFlag || expirationExplicitlyNull;
}

export function getReportExpiryMs(church) {
  if (!church) return 0;
  const raw =
    church.relatorioExpiraEm ??
    church.expiraRelatorioEm ??
    church.liberadoRelatorioAte ??
    0;
  return toTsPlan(raw);
}

// Item 1 (28 Dez 2026) — o bloqueio de recursos (paywall) foi desligado:
// relatórios e demais recursos são livres para todos. O pagamento Pix de
// R$ 1,00 continua existindo e agora serve SÓ para remover os anúncios.
// "Pagamento ativo" (`relatorioExpiraEm` no futuro) passa a significar
// "anúncios removidos". Acesso vitalício também remove os anúncios.
// Igrejas criadas depois desta mudança não têm `relatorioExpiraEm`
// (só o webhook grava esse campo, ao confirmar um pagamento), então
// veem anúncios desde o primeiro dia; igrejas antigas seguem sem
// anúncios até o fim da janela de 90 dias que já tinham.
export function hasAdsRemoved(church, nowTs = Date.now()) {
  if (!church || typeof church !== "object") return false;
  if (isLifetimePlan(church)) return true;
  return getReportExpiryMs(church) > nowTs;
}

export function getChurchCreationForPlanMs(church) {
  if (!church) return 0;
  const candidate =
    church.createdAt ??
    church.criadoEm ??
    church.dataCriacao ??
    church.reg ??
    0;
  return toTsPlan(candidate);
}

/**
 * Avalia o status de liberação de relatórios da igreja.
 * Retorna:
 * - released: boolean
 * - mode: "VITALICIO" | "GRATIS_INICIAL" | "PAGO_ATIVO" | "BLOQUEADO"
 * - daysRemaining: number | null
 * - expiresAt: number | null
 */
export function evaluateChurchReportStatus(church, nowTs = Date.now()) {
  if (!church) {
    return {
      released: false,
      mode: "BLOQUEADO",
      daysRemaining: 0,
      expiresAt: null,
    };
  }

  if (isLifetimePlan(church)) {
    return {
      released: true,
      mode: "VITALICIO",
      daysRemaining: null,
      expiresAt: null,
    };
  }

  const expirationMs = getReportExpiryMs(church);
  const creationMs = getChurchCreationForPlanMs(church);

  if (expirationMs > 0) {
    if (expirationMs > nowTs) {
      const daysRemaining = Math.max(
        1,
        Math.ceil((expirationMs - nowTs) / MS_PER_DAY)
      );
      const hasPaidBefore = Boolean(
        church?.ultimoPagamentoRelatorioEm ||
          church?.valorUltimoPagamentoRelatorio
      );

      return {
        released: true,
        mode: hasPaidBefore ? "PAGO_ATIVO" : "GRATIS_INICIAL",
        daysRemaining,
        expiresAt: expirationMs,
      };
    }

    return {
      released: false,
      mode: "BLOQUEADO",
      daysRemaining: 0,
      expiresAt: expirationMs,
    };
  }

  if (creationMs > 0) {
    const freeEndMs = creationMs + INITIAL_FREE_DAYS * MS_PER_DAY;
    if (freeEndMs > nowTs) {
      return {
        released: true,
        mode: "GRATIS_INICIAL",
        daysRemaining: Math.max(1, Math.ceil((freeEndMs - nowTs) / MS_PER_DAY)),
        expiresAt: freeEndMs,
      };
    }
  }

  return {
    released: false,
    mode: "BLOQUEADO",
    daysRemaining: 0,
    expiresAt: null,
  };
}

/**
 * Calcula o novo timestamp de expiração ao liberar um pacote de dias a partir de `baseTs`.
 */
export function calculateNewReportExpiration(
  currentExpirationTs = 0,
  nowTs = Date.now(),
  days = REPORT_RELEASE_DAYS
) {
  const base = Math.max(
    toTsPlan(currentExpirationTs),
    Number(nowTs) || Date.now()
  );
  return (
    base + Math.max(1, Number(days) || REPORT_RELEASE_DAYS) * MS_PER_DAY
  );
}

/**
 * Correção 25 — versão canônica do antigo `PLAN_CONFIG.calculateInitialReportDueMs`
 * (`src/constants/appConfig.js`): fim do período gratuito inicial
 * (90 dias a partir de `baseMs`). Usado ao criar a igreja
 * (`IgrejaContext.criarIgreja` grava `relatorioExpiraEm` com este valor).
 * Matemática idêntica à antiga: `baseMs + 90 days`.
 */
export function calculateInitialReportExpiryMs(baseMs = Date.now()) {
  return Number(baseMs) + INITIAL_FREE_DAYS * MS_PER_DAY;
}

/**
 * Correção 25 — versão canônica do antigo `calculateExpirationDate`
 * (`src/utils/subscription.js`) e do ramo premium do webhook
 * (`functions/index.js`).
 *
 * COMPORTAMENTO PRESERVADO (não é o mesmo do pacote de relatórios!):
 * o plano premium recomeça SEMPRE de agora — MENSAL soma 30 days,
 * ANUAL soma 365 dias, qualquer outro valor cai no MENSAL — e NÃO
 * estende uma expiração premium ainda ativa. Os days são somados por
 * calendário (`setDate`), como antes, e não por milissegundos.
 *
 * DÚVIDA ABERTA (decisão de produto, não inventada aqui): renovar o
 * premium deveria estender a expiração ativa, como o pacote de
 * relatórios faz (`calculateNewReportExpiration`)? Hoje o servidor
 * NÃO estende: uma igreja premium com 20 dias restantes que renova o
 * MENSAL volta a ter 30 days (perde 20), enquanto a mesma renovação
 * no pacote de relatórios daria 20 + 15 = 35 days. Se o Wilson quiser
 * estender o premium também, a mudança tem que ser feita JUNTO no
 * webhook (`functions/index.js`, fora do escopo desta correção), que
 * é quem realmente grava `dataExpiracaoPremium`.
 */
export function calculateNewPremiumExpiration(planType, nowTs = Date.now()) {
  const agora = new Date(Number(nowTs) || Date.now());
  if (planType === "ANUAL") {
    agora.setDate(agora.getDate() + ANNUAL_PLAN_DAYS);
  } else {
    agora.setDate(agora.getDate() + MONTHLY_PLAN_DAYS);
  }
  return agora.getTime();
}

/**
 * Correção 25 — versão canônica do antigo `PLAN_CONFIG.verificarStatus`
 * (`src/constants/appConfig.js`): o mesmo status de
 * `evaluateChurchReportStatus`, mapeado para o formato
 * `{ isPremium, type, daysRemaining, statusText }` usado pelas telas
 * (`Membros.js`, `checkSubscriptionStatus` em `utils/subscription.js`).
 * O texto é montado a partir das constantes, mas é byte-idêntico ao
 * texto antigo ("90 days ... R$ 1,00 por 15 days ...").
 * Retorna:
 * - isPremium: boolean (relatórios liberados)
 * - type: "VITALICIO" | "TRIAL" | "PAGO" | "EXPIRADO"
 * - daysRemaining: number | null
 * - statusText: string
 */
export function evaluatePlanStatus(church, nowTs = Date.now()) {
  const reportStatus = evaluateChurchReportStatus(church, nowTs);
  return {
    isPremium: reportStatus.released,
    type:
      reportStatus.mode === "VITALICIO"
        ? "VITALICIO"
        : reportStatus.mode === "GRATIS_INICIAL"
        ? "TRIAL"
        : reportStatus.mode === "PAGO_ATIVO"
        ? "PAGO"
        : "EXPIRADO",
    daysRemaining: reportStatus.daysRemaining,
    statusText:
      reportStatus.mode === "VITALICIO"
        ? "Acesso vitalício"
        : reportStatus.released
        ? `Relatórios liberados · Restam ${reportStatus.daysRemaining} ${
            reportStatus.daysRemaining === 1 ? "dia" : "days"
          }.`
        : `${INITIAL_FREE_DAYS} days de relatório gratuito, após esse período será cobrado R$ ${PIX_REPORT_AMOUNT.toFixed(
            2
          ).replace(".", ",")} por ${REPORT_RELEASE_DAYS} days de geração de relatórios.`,
  };
}
