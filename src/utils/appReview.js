import InAppReview from 'react-native-in-app-review';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Regra (Wilson, 1 Jan 2027): pedir a avaliação na Play Store quando o
// usuário ENTRA no app e a igreja dele já tem registros suficientes.
// A contagem é da IGREJA (total de registros dela no Firestore), não
// do aparelho — então um membro que entra numa igreja com muitos
// registros vê o pedido logo na entrada, mesmo sem nunca ter inserido
// nada. O pedido é feito uma única vez por membro (por aparelho): a
// chave inclui o uid do usuário, então cada membro é perguntado.
// ANTES (31 Dez 2026): contava os registros inseridos NESTE aparelho
// (`@tig_avaliacao_registros`) e pedia ao chegar no terceiro — o que
// dependia do celular e não da igreja. A contagem por aparelho foi
// retirada; a chave antiga sem uid não é mais lida.
const REGISTROS_ATE_AVALIAR = 3;
const CHAVE_JA_PEDIU = '@tig_avaliacao_ja_pediu';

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

// Verifica, na entrada do app, se a igreja do usuário já tem
// registros suficientes para pedir a avaliação. Não faz nada no iOS,
// sem usuário, com poucos registros, nem se este membro já foi
// perguntado antes. Não bloqueia quem chama (não precisa de `await`):
// um erro aqui nunca pode atrapalhar a abertura da tela.
export async function verificarAvaliacaoAoEntrar(userId, totalRegistros) {
  if (Platform.OS !== 'android') return;
  if (!userId) return;
  if ((Number(totalRegistros) || 0) < REGISTROS_ATE_AVALIAR) return;
  try {
    const chaveJaPediu = `${CHAVE_JA_PEDIU}_${userId}`;
    const jaPediu = await AsyncStorage.getItem(chaveJaPediu);
    if (jaPediu === '1') return;

    await AsyncStorage.setItem(chaveJaPediu, '1');
    requestGooglePlayReview();
  } catch (e) {
    console.log('Avaliação: não foi possível verificar.', e);
  }
}
