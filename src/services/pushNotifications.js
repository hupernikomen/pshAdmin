/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Notificações push (Firebase Cloud Messaging) da aprovação de
 * relatório — o aviso que atravessa de um celular para o outro.
 *
 * - O fiscal é avisado quando chega um pedido de aprovação; o
 *   tesoureiro e o admin são avisados quando sai o parecer. O
 *   envio em si é feito pelo servidor (trigger do Firestore em
 *   `aprovacoesRelatorio`, em `functions/index.js`): ele procura
 *   os membros DAQUELA igreja e manda só para os tokens deles —
 *   ninguém de outra igreja recebe nada.
 * - O que este arquivo faz no app:
 *   1. Pede a permissão de notificação e registra o token FCM do
 *      aparelho em `usuarios/{uid}` (`fcmTokens`, com
 *      `arrayUnion` — o mesmo token não é gravado duas vezes, e
 *      um usuário com dois aparelhos tem os dois tokens).
 *      Chamado no login (`App.js`); o refresh do token também é
 *      registrado, para o token não ficar velho sem ninguém saber.
 *   2. Mostra a notificação quando ela chega com o app aberto
 *      (`onMessage`, em primeiro plano) e quando chega com o app
 *      em segundo plano (`setBackgroundMessageHandler`, registrado
 *      no `index.js`, no topo do JS — fora de componente, como o
 *      FCM exige). Nos dois casos a exibição é pelo Notifee, no
 *      canal próprio `aprovacoes-relatorio`, para não se misturar
 *      com os lembretes locais (`canal-padrao-app`).
 * - Tocar na notificação só abre o app (sem navegação profunda —
 *   fora do escopo desta entrega).
 *
 * ANTES DESTA ENTREGA não existia push entre usuários: o
 * `notifications.js` só agenda lembretes locais (Notifee) e nenhum
 * token era salvo em lugar nenhum. Por isso esta é a parte que
 * mais precisa de teste no celular do Wilson: o token só existe
 * num aparelho real com o app instalado a partir desta versão.
 */
// API modular do @react-native-firebase/messaging v27: não existe mais
// export default — `import messaging from ...` devolve `undefined` e
// `messaging()` quebra a abertura do app ("undefined is not a function").
// Usa-se `getMessaging()` + as funções nomeadas.
import {
  AuthorizationStatus,
  getMessaging,
  getToken,
  onMessage,
  onTokenRefresh,
  requestPermission,
  setBackgroundMessageHandler,
} from "@react-native-firebase/messaging";
import notifee, { AndroidImportance } from "@notifee/react-native";
import { arrayUnion, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db } from "../firebaseConnection";

// Canal próprio das aprovações (separado do `canal-padrao-app`
// dos lembretes locais, para o usuário poder silenciar um sem
// silenciar o outro).
const CANAL_APROVACOES = "aprovacoes-relatorio";

// Mostra uma notificação de aprovação pelo Notifee (mesmo caminho
// no primeiro plano e no segundo plano).
export async function showApprovalPushNotification({ title, body, data }) {
  try {
    const channelId = await notifee.createChannel({
      id: CANAL_APROVACOES,
      name: "Aprovações de relatório",
      importance: AndroidImportance.HIGH,
    });

    await notifee.displayNotification({
      title: title || "Tig",
      body: body || "",
      data: data || {},
      android: {
        channelId,
        pressAction: { id: "default" },
      },
    });
  } catch (e) {
    console.log("Erro ao mostrar notificação de aprovação:", e);
  }
}

// Registra o handler de mensagens em segundo plano. Tem que ser
// chamado no topo do JS (`index.js`), antes do `AppRegistry` — o
// FCM exige o registro fora de qualquer componente.
export function registerBackgroundPushHandler() {
  try {
    setBackgroundMessageHandler(getMessaging(), async (remoteMessage) => {
      const notification = remoteMessage?.notification || {};
      await showApprovalPushNotification({
        title: notification.title || "Tig",
        body: notification.body || "",
        data: remoteMessage?.data || {},
      });
    });
  } catch (e) {
    // O push nunca pode travar a abertura do app: sem ele, só não há
    // notificação entre celulares — o fluxo de aprovação segue normal.
    console.log(
      "Push: não foi possível registrar o handler de segundo plano:",
      e
    );
  }
}

// Grava o token FCM do aparelho no documento do usuário
// (`usuarios/{uid}`). Só o próprio usuário escreve no próprio
// documento (ver `firestore.rules`: só `fcmTokens` e
// `atualizadoEm` são permitidos) — o servidor lê os tokens daqui
// para enviar as notificações (Admin SDK, sem passar pelas regras).
async function savePushToken(token) {
  const uid = auth?.currentUser?.uid;
  if (!uid || !token) return;

  await setDoc(
    doc(db, "usuarios", uid),
    {
      fcmTokens: arrayUnion(String(token)),
      atualizadoEm: serverTimestamp(),
    },
    { merge: true }
  );
}

// Pede a permissão, registra o token atual, passa a ouvir o refresh
// do token e as mensagens em primeiro plano. Chamado no login
// (`App.js`). Não quebra o app se o usuário negar a permissão ou
// se o token falhar — só registra no console e segue sem push.
export async function setupPushNotifications() {
  try {
    const messaging = getMessaging();
    const status = await requestPermission(messaging);
    const enabled =
      status === AuthorizationStatus.AUTHORIZED ||
      status === AuthorizationStatus.PROVISIONAL;
    if (!enabled) {
      console.log("Push: permissão de notificação negada pelo usuário.");
      return false;
    }

    const token = await getToken(messaging);
    if (token) {
      try {
        await savePushToken(token);
      } catch (e) {
        console.log("Push: não foi possível gravar o token:", e);
      }
    }

    // O token pode mudar (reinstalação, limpeza de dados): quando
    // mudar, grava o novo sem esperar o próximo login.
    onTokenRefresh(messaging, async (newToken) => {
      try {
        await savePushToken(newToken);
      } catch (e) {
        console.log("Push: não foi possível gravar o token renovado:", e);
      }
    });

    // Mensagem com o app aberto: o FCM não mostra nada sozinho —
    // a exibição é pelo Notifee, igual ao segundo plano.
    onMessage(messaging, async (remoteMessage) => {
      const notification = remoteMessage?.notification || {};
      await showApprovalPushNotification({
        title: notification.title || "Tig",
        body: notification.body || "",
        data: remoteMessage?.data || {},
      });
    });

    return true;
  } catch (e) {
    console.log("Erro ao configurar notificações push:", e);
    return false;
  }
}
