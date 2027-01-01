import InAppReview from 'react-native-in-app-review';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Regra (Wilson, 31 Dez 2026): pedir a avaliação na Play Store depois
// que o usuário inserir o terceiro registro. O pedido é feito uma
// única vez por aparelho — depois que aparece (ou que o Play decide
// não mostrar, pela cota dele), não pede de novo.
const REGISTROS_ATE_AVALIAR = 3;
const CHAVE_CONTAGEM = '@tig_avaliacao_registros';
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

// Conta um registro inserido com sucesso e, ao chegar no terceiro,
// pede a avaliação na Play Store. Não faz nada no iOS, nem se o
// pedido já foi feito antes. Não bloqueia quem chama (não precisa
// de `await`): um erro aqui nunca pode atrapalhar o salvamento.
export async function registrarRegistroInserido() {
  if (Platform.OS !== 'android') return;
  try {
    const jaPediu = await AsyncStorage.getItem(CHAVE_JA_PEDIU);
    if (jaPediu === '1') return;

    const atual = parseInt((await AsyncStorage.getItem(CHAVE_CONTAGEM)) || '0', 10) || 0;
    const proximo = atual + 1;
    await AsyncStorage.setItem(CHAVE_CONTAGEM, String(proximo));

    if (proximo >= REGISTROS_ATE_AVALIAR) {
      await AsyncStorage.setItem(CHAVE_JA_PEDIU, '1');
      requestGooglePlayReview();
    }
  } catch (e) {
    console.log('Avaliação: não foi possível contar o registro.', e);
  }
}