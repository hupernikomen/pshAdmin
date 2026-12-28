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
  // 28 Dez 2026 — o aviso de vencimento de anúncios foi removido:
  // o premium é para sempre (pagamento único de R$ 14,90), não há
  // data de vencimento para avisar.
};