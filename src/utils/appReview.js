import InAppReview from 'react-native-in-app-review';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Regra (Wilson, 1 Jan 2027): pedir a avaliação na Play Store quando o
// usuário ENTRA no app e a igreja dele já tem registros suficientes.
// A contagem é da IGREJA (total de registros dela no Firestore), não
// do aparelho — então um membro que entra numa igreja com muitos
// registros vê o pedido logo na entrada, mesmo sem nunca ter inserido
// nada. O pedido volta a cada 45 registros (marcos 3, 48, 93, 138...),
// uma vez por membro em cada marco (por aparelho): a chave inclui o
// uid do usuário, então cada membro é perguntado.
// NÃO DÁ PARA SABER SE O USUÁRIO AVALIOU: a API do Play Store não
// informa se ele avaliou, dispensou, nem se o diálogo apareceu —
// o código nativo da lib diz isso ("The API does not indicate whether
// the user reviewed or not, or even whether the review dialog was
// shown"). Por isso o convite volta a cada marco mesmo que ele já
// tenha avaliado; a cota do próprio Google limita quantas vezes o
// diálogo realmente aparece.
// ANTES (31 Dez 2026): contava os registros inseridos NESTE aparelho
// (`@tig_avaliacao_registros`) e pedia ao chegar no terceiro — o que
// dependia do celular e não da igreja. A contagem por aparelho foi
// retirada; a chave antiga sem uid não é mais lida.
const REGISTROS_ATE_AVALIAR = 3;
const INTERVALO_REAVALIACAO = 45;
const CHAVE_MARCO = '@tig_avaliacao_marco';

export function requestGooglePlayReview() {
  if (Platform.OS !== 'android') return;

  InAppReview.isAvailable()
    .then((hasFlow) => {
      if (hasFlow) {
        InAppReview.RequestInAppReview()
          .then((result) => {
            console.log('Resultado da avaliação:', result);
          })
          .catch((error) => {
            console.log('Erro na avaliação:', error);
          });
      }
    })
    .catch((error) => {
      console.log('InAppReview indisponível:', error);
    });
}

// Verifica, na entrada do app, se a igreja do usuário chegou num
// marco para pedir a avaliação. Não faz nada no iOS, sem usuário, com
// poucos registros, nem se este membro já foi perguntado neste marco.
// Não bloqueia quem chama (não precisa de `await`): um erro aqui nunca
// pode atrapalhar a abertura da tela.
export async function verificarAvaliacaoAoEntrar(userId, totalRegistros) {
  if (Platform.OS !== 'android') return;
  if (!userId) return;
  const total = Number(totalRegistros) || 0;
  if (total < REGISTROS_ATE_AVALIAR) return;
  // Marco atual: 3, 48, 93, 138... (3 + 45 a cada vez).
  const marcoAtual =
    REGISTROS_ATE_AVALIAR +
    INTERVALO_REAVALIACAO *
      Math.floor((total - REGISTROS_ATE_AVALIAR) / INTERVALO_REAVALIACAO);
  try {
    const chaveMarco = `${CHAVE_MARCO}_${userId}`;
    const ultimoMarco = parseInt((await AsyncStorage.getItem(chaveMarco)) || '0', 10) || 0;
    if (marcoAtual <= ultimoMarco) return;

    await AsyncStorage.setItem(chaveMarco, String(marcoAtual));
    requestGooglePlayReview();
  } catch (e) {
    console.log('Avaliação: não foi possível verificar.', e);
  }
}
