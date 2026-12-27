// src/services/notifications.js
import notifee, { TriggerType, RepeatFrequency } from '@notifee/react-native';
import { NOTIFICATIONS_CONFIG } from '../constants/notificationsConfig';

// Solicitar permissão de notificação
export async function requestNotificationPermission() {
  try {
    const settings = await notifee.requestPermission();
    return settings.authorizationStatus >= 1;
  } catch (e) {
    console.log('Erro ao solicitar permissão de notificação:', e);
    return false;
  }
}

/**
 * Agenda uma notificação (seja semanal por dia/hora ou única por timestamp exato)
 */
export async function scheduleSystemNotification(configKey, customTimestamp = null) {
  const config = NOTIFICATIONS_CONFIG[configKey];
  if (!config) {
    console.log(`Configuração de notificação "${configKey}" não encontrada.`);
    return;
  }

  const hasPermission = await requestNotificationPermission();
  if (!hasPermission) return;

  try {
    // Remove o agendamento anterior com esse ID para evitar duplicatas
    await notifee.cancelNotification(config.idUnico);

    let targetDate;

    if (customTimestamp) {
      targetDate = new Date(customTimestamp);
    } else if (config.diaSemana !== undefined) {
      const now = new Date();
      targetDate = new Date();
      targetDate.setHours(config.hora, config.minuto, 0, 0);

      let daysUntilTarget = config.diaSemana - now.getDay();
      if (
        daysUntilTarget < 0 ||
        (daysUntilTarget === 0 &&
          (now.getHours() > config.hora ||
            (now.getHours() === config.hora && now.getMinutes() >= config.minuto)))
      ) {
        daysUntilTarget += 7;
      }
      targetDate.setDate(now.getDate() + daysUntilTarget);
    }

    if (!targetDate || targetDate.getTime() <= Date.now()) {
      console.log(`A data alvo para "${config.titulo}" já passou ou é inválida.`);
      return;
    }

    // Configuração do gatilho com alarme exato para o Android
    const trigger = {
      type: TriggerType.TIMESTAMP,
      timestamp: targetDate.getTime(),
      alarmManager: {
        exact: true,
      },
      ...(config.repetirSemanalmente && { repeatFrequency: RepeatFrequency.WEEKLY }),
    };

    const channelId = await notifee.createChannel({
      id: 'canal-padrao-app',
      name: 'Avisos e Lembretes',
      importance: 4,
    });

    await notifee.createTriggerNotification(
      {
        id: config.idUnico,
        title: config.titulo,
        body: config.corpo,
        android: {
          channelId,
          pressAction: { id: 'default' },
        },
      },
      trigger,
    );

    console.log(`Sucesso! Notificação "${config.titulo}" agendada para: ${targetDate.toLocaleString()}`);
  } catch (e) {
    console.log('Erro ao agendar notificação:', e);
  }
}