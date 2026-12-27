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
    title: 'Seu plano está vencendo',
    body: 'Seu acesso Premium vence em breve. Renove agora para não perder os recursos exclusivos.',
    repeatWeekly: false,
  },
};