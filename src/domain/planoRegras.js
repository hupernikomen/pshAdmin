/**
 * Regras puras de liberação de plano e relatórios (sem React e sem Firestore).
 *
 * CORREÇÃO 25 — este arquivo é a ÚNICA fonte da regra de plano/expiração.
 * ---------------------------------------------------------------------------
 * ANTES: a lógica vivia em quatro lugares que divergiam:
 *   - `src/constants/appConfig.js` (`PLAN_CONFIG.verificarStatusRelatorio`,
 *     `verificarStatus`, `ehAcessoVitalicio`, `obterDataExpiracaoMs`,
 *     `obterDataCriacaoIgrejaMs`, `calcularVencimentoInicialRelatorioMs`);
 *   - `src/utils/assinatura.js` (`calcularDataExpiracao`, 30/365 dias);
 *   - `src/services/paywallService.js` (`calcularNovaExpiracaoRelatorio` —
 *     removido já na correção 4, quando a liberação passou para o servidor);
 *   - aqui mesmo (`avaliarStatusRelatorioIgreja`,
 *     `calcularNovaExpiracaoRelatorio`).
 * A mesma igreja podia estar liberada num lugar e bloqueada em outro
 * (ex.: `appConfig` só lia `relatorioExpiraEm`, aqui também
 * `expiraRelatorioEm`/`liberadoRelatorioAte`; `appConfig` não entendia
 * Timestamp bruto `{seconds, nanoseconds}`, aqui sim).
 *
 * DEPOIS: todas as regras moram aqui. `appConfig` (PLAN_CONFIG),
 * `assinatura` e `paywallService` apenas delegam, mantendo os nomes
 * exportados e as assinaturas — nenhum chamador precisou mudar.
 *
 * O QUE NÃO FOI UNIFICADO (de propósito):
 *   - `paraTsPlano` continua divergente do `paraTs` canônico
 *     (`utils/dates.js`) — ver o comentário da correção 23 abaixo.
 *   - O webhook do Mercado Pago (`functions/index.js`, correção 4) tem
 *     lógica PRÓPRIA de expiração no servidor e NÃO foi alterado aqui:
 *     o pacote RELATORIO_15_DIAS estende a expiração ativa (igual a
 *     `calcularNovaExpiracaoRelatorio`), mas o plano premium MENSAL/ANUAL
 *     recomeça do zero (30/365 dias a partir de agora, sem estender).
 *     `calcularNovaExpiracaoPremium` abaixo preserva esse comportamento
 *     do servidor; mudar isso é decisão de produto e exigiria mudar o
 *     servidor junto — ver "DÚVIDA ABERTA" no fim deste arquivo.
 */

export const VALOR_RELATORIO_PIX = 1.0;
export const DIAS_GRATIS_INICIAIS = 90;
export const DIAS_LIBERACAO_RELATORIO = 15;
export const MS_POR_DIA = 1000 * 60 * 60 * 24;

// Duração dos planos premium (antes só em `utils/assinatura.js` e no
// webhook do servidor). MENSAL = 30 dias, ANUAL = 365 dias — NÃO confundir
// com DIAS_LIBERACAO_RELATORIO (15 dias, pacote de relatórios por R$ 1,00).
export const DIAS_PLANO_MENSAL = 30;
export const DIAS_PLANO_ANUAL = 365;

// Correção 23: NÃO unificado com `paraTs` (utils/dates.js).
// DIVERGÊNCIA: esta cópia não trata o formato brasileiro
// "DD/MM/AAAA" — "01/02/2026" cai no `Date.parse` final e vira
// 2 de janeiro (MM/DD), enquanto o `paraTs` canônico devolve
// 1º de fevereiro; e strings numéricas ("123") devolvem o próprio
// número aqui, enquanto o canônico tenta `Date.parse` primeiro.
// Unificar mudaria expiração/criação de plano para esses formatos,
// então a implementação própria foi mantida de propósito.
export function paraTsPlano(valor) {
  if (!valor) return 0;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : 0;
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? 0 : valor.getTime();
  }
  if (typeof valor === "object") {
    if (typeof valor.toMillis === "function") return Number(valor.toMillis()) || 0;
    if (typeof valor.seconds === "number") {
      return valor.seconds * 1000 + Math.floor((valor.nanoseconds || 0) / 1e6);
    }
  }
  const n = Number(valor);
  if (Number.isFinite(n) && n > 0) return n;
  const parsed = Date.parse(valor);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function isPlanoVitalicio(igreja) {
  if (!igreja || typeof igreja !== "object") return false;

  const temFlagVitalicio = Boolean(
    igreja.acessoVitalicio ||
      igreja.vitalicio ||
      igreja.relatorioVitalicio
  );

  const expiraEmExplicitamenteNulo =
    Object.prototype.hasOwnProperty.call(igreja, "relatorioExpiraEm") &&
    igreja.relatorioExpiraEm === null;

  return temFlagVitalicio || expiraEmExplicitamenteNulo;
}

export function obterExpiracaoRelatorioMs(igreja) {
  if (!igreja) return 0;
  const raw =
    igreja.relatorioExpiraEm ??
    igreja.expiraRelatorioEm ??
    igreja.liberadoRelatorioAte ??
    0;
  return paraTsPlano(raw);
}

export function obterCriacaoIgrejaPlanoMs(igreja) {
  if (!igreja) return 0;
  const candidato =
    igreja.createdAt ??
    igreja.criadoEm ??
    igreja.dataCriacao ??
    igreja.reg ??
    0;
  return paraTsPlano(candidato);
}

/**
 * Avalia o status de liberação de relatórios da igreja.
 * Retorna:
 * - liberado: boolean
 * - modo: "VITALICIO" | "GRATIS_INICIAL" | "PAGO_ATIVO" | "BLOQUEADO"
 * - diasRestantes: number | null
 * - expiraEm: number | null
 */
export function avaliarStatusRelatorioIgreja(igreja, agoraTs = Date.now()) {
  if (!igreja) {
    return {
      liberado: false,
      modo: "BLOQUEADO",
      diasRestantes: 0,
      expiraEm: null,
    };
  }

  if (isPlanoVitalicio(igreja)) {
    return {
      liberado: true,
      modo: "VITALICIO",
      diasRestantes: null,
      expiraEm: null,
    };
  }

  const expiracaoMs = obterExpiracaoRelatorioMs(igreja);
  const criacaoMs = obterCriacaoIgrejaPlanoMs(igreja);

  if (expiracaoMs > 0) {
    if (expiracaoMs > agoraTs) {
      const diasRestantes = Math.max(
        1,
        Math.ceil((expiracaoMs - agoraTs) / MS_POR_DIA)
      );
      const jaTevePagamento = Boolean(
        igreja?.ultimoPagamentoRelatorioEm ||
          igreja?.valorUltimoPagamentoRelatorio
      );

      return {
        liberado: true,
        modo: jaTevePagamento ? "PAGO_ATIVO" : "GRATIS_INICIAL",
        diasRestantes,
        expiraEm: expiracaoMs,
      };
    }

    return {
      liberado: false,
      modo: "BLOQUEADO",
      diasRestantes: 0,
      expiraEm: expiracaoMs,
    };
  }

  if (criacaoMs > 0) {
    const fimGratisMs = criacaoMs + DIAS_GRATIS_INICIAIS * MS_POR_DIA;
    if (fimGratisMs > agoraTs) {
      return {
        liberado: true,
        modo: "GRATIS_INICIAL",
        diasRestantes: Math.max(1, Math.ceil((fimGratisMs - agoraTs) / MS_POR_DIA)),
        expiraEm: fimGratisMs,
      };
    }
  }

  return {
    liberado: false,
    modo: "BLOQUEADO",
    diasRestantes: 0,
    expiraEm: null,
  };
}

/**
 * Calcula o novo timestamp de expiração ao liberar um pacote de dias a partir de `baseTs`.
 */
export function calcularNovaExpiracaoRelatorio(
  expiraAtualTs = 0,
  agoraTs = Date.now(),
  dias = DIAS_LIBERACAO_RELATORIO
) {
  const base = Math.max(
    paraTsPlano(expiraAtualTs),
    Number(agoraTs) || Date.now()
  );
  return (
    base + Math.max(1, Number(dias) || DIAS_LIBERACAO_RELATORIO) * MS_POR_DIA
  );
}

/**
 * Correção 25 — versão canônica do antigo `PLAN_CONFIG.calcularVencimentoInicialRelatorioMs`
 * (`src/constants/appConfig.js`): fim do período gratuito inicial
 * (90 dias a partir de `baseMs`). Usado ao criar a igreja
 * (`IgrejaContext.criarIgreja` grava `relatorioExpiraEm` com este valor).
 * Matemática idêntica à antiga: `baseMs + 90 dias`.
 */
export function calcularVencimentoInicialRelatorioMs(baseMs = Date.now()) {
  return Number(baseMs) + DIAS_GRATIS_INICIAIS * MS_POR_DIA;
}

/**
 * Correção 25 — versão canônica do antigo `calcularDataExpiracao`
 * (`src/utils/assinatura.js`) e do ramo premium do webhook
 * (`functions/index.js`).
 *
 * COMPORTAMENTO PRESERVADO (não é o mesmo do pacote de relatórios!):
 * o plano premium recomeça SEMPRE de agora — MENSAL soma 30 dias,
 * ANUAL soma 365 dias, qualquer outro valor cai no MENSAL — e NÃO
 * estende uma expiração premium ainda ativa. Os dias são somados por
 * calendário (`setDate`), como antes, e não por milissegundos.
 *
 * DÚVIDA ABERTA (decisão de produto, não inventada aqui): renovar o
 * premium deveria estender a expiração ativa, como o pacote de
 * relatórios faz (`calcularNovaExpiracaoRelatorio`)? Hoje o servidor
 * NÃO estende: uma igreja premium com 20 dias restantes que renova o
 * MENSAL volta a ter 30 dias (perde 20), enquanto a mesma renovação
 * no pacote de relatórios daria 20 + 15 = 35 dias. Se o Wilson quiser
 * estender o premium também, a mudança tem que ser feita JUNTO no
 * webhook (`functions/index.js`, fora do escopo desta correção), que
 * é quem realmente grava `dataExpiracaoPremium`.
 */
export function calcularNovaExpiracaoPremium(tipoPlano, agoraTs = Date.now()) {
  const agora = new Date(Number(agoraTs) || Date.now());
  if (tipoPlano === "ANUAL") {
    agora.setDate(agora.getDate() + DIAS_PLANO_ANUAL);
  } else {
    agora.setDate(agora.getDate() + DIAS_PLANO_MENSAL);
  }
  return agora.getTime();
}

/**
 * Correção 25 — versão canônica do antigo `PLAN_CONFIG.verificarStatus`
 * (`src/constants/appConfig.js`): o mesmo status de
 * `avaliarStatusRelatorioIgreja`, mapeado para o formato
 * `{ isPremium, tipo, diasRestantes, textoStatus }` usado pelas telas
 * (`Membros.js`, `verificarStatusAssinatura` em `utils/assinatura.js`).
 * O texto é montado a partir das constantes, mas é byte-idêntico ao
 * texto antigo ("90 dias ... R$ 1,00 por 15 dias ...").
 * Retorna:
 * - isPremium: boolean (relatórios liberados)
 * - tipo: "VITALICIO" | "TRIAL" | "PAGO" | "EXPIRADO"
 * - diasRestantes: number | null
 * - textoStatus: string
 */
export function avaliarStatusPlano(igreja, agoraTs = Date.now()) {
  const rel = avaliarStatusRelatorioIgreja(igreja, agoraTs);
  return {
    isPremium: rel.liberado,
    tipo:
      rel.modo === "VITALICIO"
        ? "VITALICIO"
        : rel.modo === "GRATIS_INICIAL"
        ? "TRIAL"
        : rel.modo === "PAGO_ATIVO"
        ? "PAGO"
        : "EXPIRADO",
    diasRestantes: rel.diasRestantes,
    textoStatus:
      rel.modo === "VITALICIO"
        ? "Acesso vitalício"
        : rel.liberado
        ? `Relatórios liberados · Restam ${rel.diasRestantes} ${
            rel.diasRestantes === 1 ? "dia" : "dias"
          }.`
        : `${DIAS_GRATIS_INICIAIS} dias de relatório gratuito, após esse período será cobrado R$ ${VALOR_RELATORIO_PIX.toFixed(
            2
          ).replace(".", ",")} por ${DIAS_LIBERACAO_RELATORIO} dias de geração de relatórios.`,
  };
}
