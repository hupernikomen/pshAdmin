// constants/appConfig.js

export const PLAN_CONFIG = {
  PRECO_MES: 2.40,
  PRECO_ANUAL: 14.4,
  DIAS_TRIAL_GRATUITO: 90,
  DIAS_EXCLUSAO_IGREJA: 7,

  // ⏱️ Limite de tempo para editar um registro (ex: 48 horas em milissegundos)
  TEMPO_EDICAO_RG: 48 * 60 * 60 * 1000,

  FREE_LIMITES: {
    LIMITE_HISTORICO: Infinity,
    PERMITE_CAIXINHAS: true,
    MAX_USUARIOS: Infinity,
    PERMITE_GERAR_RELATORIO: false,
    PERMITE_INSERIR_RECIBO: false,
  },

  PREMIUM_LIMITES: {
    LIMITE_HISTORICO: Infinity,
    PERMITE_CAIXINHAS: true,
    MAX_USUARIOS: Infinity,
    PERMITE_GERAR_RELATORIO: true,
    PERMITE_INSERIR_RECIBO: true,
  },

  PREMIUM_LOCK: {
    icon: "diamond-outline",
    size: 14,
    colorDark: "#FFB74D",
    colorLight: "#EF6C00",
  },

  /**
   * REGRA CENTRALIZADA DE ACESSO / RECURSOS LIBERADOS
   * 1. Vitalício: isPremium true, dataExpiracaoPremium null/0
   * 2. Pago / Trial Ativo: isPremium true, dataExpiracaoPremium > agora
   * 3. Expirado / Sem acesso: bloqueia apenas Geração de Relatório e Recibos
   */
  verificarStatus(igreja) {
    const dataExpiracao = igreja?.dataExpiracaoPremium
      ? Number(igreja.dataExpiracaoPremium)
      : 0;
    const agora = Date.now();
    const isFlagTrue = !!igreja?.isPremium;

    const ehVitalicio = isFlagTrue && !dataExpiracao;
    const ehValidoNoFuturo = isFlagTrue && dataExpiracao > agora;
    const estaExpirado = dataExpiracao > 0 && dataExpiracao <= agora;

    if (estaExpirado || (!ehVitalicio && !ehValidoNoFuturo)) {
      return {
        isPremium: false,
        tipo: "EXPIRADO",
        diasRestantes: 0,
        textoStatus:
          "Geração de relatórios e recibos bloqueados. Os demais recursos do app são gratuitos e sempre serão.",
      };
    }

    if (ehVitalicio) {
      return {
        isPremium: true,
        tipo: "VITALICIO",
        diasRestantes: null,
        textoStatus: "Acesso Vitalício",
      };
    }

    const diferencaMs = dataExpiracao - agora;
    const diasRestantes = Math.ceil(diferencaMs / (1000 * 60 * 60 * 24));

    const createdAt = igreja?.createdAt ? Number(igreja.createdAt) : agora;
    const idadeIgrejaDias = (agora - createdAt) / (1000 * 60 * 60 * 24);
    const ehTrial =
      idadeIgrejaDias <= PLAN_CONFIG.DIAS_TRIAL_GRATUITO + 1 &&
      diasRestantes <= PLAN_CONFIG.DIAS_TRIAL_GRATUITO;

    return {
      isPremium: true,
      tipo: ehTrial ? "TRIAL" : "PAGO",
      diasRestantes,
      textoStatus: ehTrial
        ? `Restam ${diasRestantes} ${
            diasRestantes === 1 ? "dia" : "dias"
          }.`
        : `Recursos Liberados Ativos · Restam ${diasRestantes} ${
            diasRestantes === 1 ? "dia" : "dias"
          }.`,
    };
  },
};