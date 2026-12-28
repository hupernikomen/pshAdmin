// src/constants/notificacoesConfig.js
export const NOTIFICATIONS_CONFIG = {
  LEMBRETE_CULTO: {
    uniqueId: 'lembrete-culto-semanal',
    title: 'Lembrete',
    body: 'Não se esqueça de atualizar os lançamentos e o caixa da igreja.',
    weekday: 1, // 1 = Segunda-feira
    hour: 9,
    minute: 0,
    repeatWeekly: true,
  },
  AVISO_VENCIMENTO_PLANO: {
    uniqueId: 'aviso-vencimento-plano',
    title: 'Remoção de anúncios vencendo',
    body: 'A remoção de anúncios vence em breve. Faça um novo pagamento de R$ 1,00 para continuar sem anúncios.',
    repeatWeekly: false,
  },
};