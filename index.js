/**
 * @format
 */

// Tem que ser o primeiro import (antes de qualquer outro): é o que
// inicializa o Gesture Handler, sem o qual o Drawer não abre por gesto.
import 'react-native-gesture-handler';
import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import notifee, { EventType } from '@notifee/react-native';
import { registerBackgroundPushHandler } from './src/services/pushNotifications';

// 🔔 Push da aprovação de relatório: registra o handler de mensagens
// em segundo plano no topo do JS (fora de componente, como o FCM
// exige) — sem ele, a notificação que chega com o app fechado não
// é exibida. O registro do token e as mensagens em primeiro plano
// ficam em `setupPushNotifications` (chamado no login, em `App.js`).
registerBackgroundPushHandler();

// 🔔 Registra a tarefa em segundo plano do Notifee para evitar o aviso
notifee.onBackgroundEvent(async ({ type, detail }) => {
  if (type === EventType.PRESS) {
    console.log('Usuário clicou na notificação em background:', detail.notification);
  }
});

AppRegistry.registerComponent(appName, () => App);
