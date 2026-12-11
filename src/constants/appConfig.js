export const PLAN_CONFIG = {
  VALOR_RELATORIO_PIX: 1.0,
  DIAS_GRATIS_INICIAIS: 90,
  DIAS_LIBERACAO_RELATORIO: 15,
  DIAS_EXCLUSAO_IGREJA: 7,

  // Limite de tempo para editar um registro (48 horas em milissegundos)
  TEMPO_EDICAO_RG: 48 * 60 * 60 * 1000,

  FREE_LIMITES: {
    LIMITE_HISTORICO: Infinity,
    PERMITE_CAIXINHAS: true,
    MAX_USUARIOS: Infinity,
    PERMITE_INSERIR_RECIBO: true,
  },

  PREMIUM_LOCK: {
    icon: "diamond-outline",
    size: 14,
    colorDark: "#FFB74D",
    colorLight: "#EF6C00",
  },

  ehAcessoVitalicio(igreja) {
    if (!igreja) return false;

    const temFlagVitalicio = Boolean(
      igreja.acessoVitalicio ||
        igreja.vitalicio ||
        igreja.relatorioVitalicio
    );

    const expiraEmExplicitamenteNulo =
      Object.prototype.hasOwnProperty.call(igreja, "relatorioExpiraEm") &&
      igreja.relatorioExpiraEm === null;

    return temFlagVitalicio || expiraEmExplicitamenteNulo;
  },

  obterDataExpiracaoMs(igreja) {
    if (!igreja) return 0;
    const raw = igreja.relatorioExpiraEm ?? 0;
    if (!raw) return 0;
    if (typeof raw === "number") return raw;
    if (typeof raw?.toMillis === "function") return raw.toMillis();
    if (raw instanceof Date) return raw.getTime();
    const parsed = Number(raw);
    if (!Number.isNaN(parsed)) return parsed;
    const dateParsed = Date.parse(raw);
    return Number.isNaN(dateParsed) ? 0 : dateParsed;
  },

  obterDataCriacaoIgrejaMs(igreja) {
    if (!igreja) return null;
    const candidato =
      igreja.createdAt ??
      igreja.criadoEm ??
      igreja.dataCriacao ??
      igreja.reg ??
      null;

    if (!candidato) return null;
    if (typeof candidato === "number") return candidato;
    if (typeof candidato?.toMillis === "function") return candidato.toMillis();
    if (candidato instanceof Date) return candidato.getTime();

    const parsed = Date.parse(candidato);
    return Number.isNaN(parsed) ? null : parsed;
  },

  calcularVencimentoInicialRelatorioMs(baseMs = Date.now()) {
    const msPorDia = 1000 * 60 * 60 * 24;
    return Number(baseMs) + PLAN_CONFIG.DIAS_GRATIS_INICIAIS * msPorDia;
  },

  /**
   * Retorna:
   * - liberado: boolean
   * - modo: "VITALICIO" | "GRATIS_INICIAL" | "PAGO_ATIVO" | "BLOQUEADO"
   * - diasRestantes: number | null
   * - expiraEm: number | null
   */
  verificarStatusRelatorio(igreja, agoraMs = Date.now()) {
    if (PLAN_CONFIG.ehAcessoVitalicio(igreja)) {
      return {
        liberado: true,
        modo: "VITALICIO",
        diasRestantes: null,
        expiraEm: null,
      };
    }

    const msPorDia = 1000 * 60 * 60 * 24;
    const expiracaoMs = PLAN_CONFIG.obterDataExpiracaoMs(igreja);
    const criacaoMs = PLAN_CONFIG.obterDataCriacaoIgrejaMs(igreja);

    if (expiracaoMs > 0) {
      if (expiracaoMs > agoraMs) {
        const diasRestantes = Math.max(
          1,
          Math.ceil((expiracaoMs - agoraMs) / msPorDia)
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

    if (criacaoMs) {
      const fimGratisMs =
        criacaoMs + PLAN_CONFIG.DIAS_GRATIS_INICIAIS * msPorDia;
      if (fimGratisMs > agoraMs) {
        return {
          liberado: true,
          modo: "GRATIS_INICIAL",
          diasRestantes: Math.max(
            1,
            Math.ceil((fimGratisMs - agoraMs) / msPorDia)
          ),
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
  },

  verificarStatus(igreja) {
    const rel = PLAN_CONFIG.verificarStatusRelatorio(igreja);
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
          : "90 dias de relatório gratuito, após esse período será cobrado R$ 1,00 por 15 dias de geração de relatórios.",
    };
  },
};