/**
 * Regras puras de liberação de plano e relatórios (sem React e sem Firestore).
 */

export const VALOR_RELATORIO_PIX = 1.0;
export const DIAS_GRATIS_INICIAIS = 90;
export const DIAS_LIBERACAO_RELATORIO = 15;
export const MS_POR_DIA = 1000 * 60 * 60 * 24;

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