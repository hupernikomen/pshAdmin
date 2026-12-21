/**
 * Abertura da galeria para foto de recibo — única implementação no app
 * (CORREÇÃO 27).
 *
 * Antes, `escolherDaGaleria` era copiado igual em `src/screens/Registro.js`
 * e em `src/screens/EditarRegistro.js`, com uma única diferença no final:
 * `Registro.js` guardava a URI em `reciboUri` e `EditarRegistro.js` em
 * `novoReciboUri` (e limpava o marcador de remoção do recibo). Por isso
 * esta função só abre a galeria e devolve a URI escolhida — cada tela
 * continua aplicando o resultado aos seus próprios estados, no seu
 * `escolherDaGaleria` local, que virou um invólucro fino.
 *
 * Retorno:
 * - `string` com a URI da foto escolhida;
 * - `null` quando o usuário cancela, a galeria devolve erro ou não há
 *   foto (mesmo comportamento de antes: nesses casos a tela não faz nada);
 * - lança exceção quando o `launchImageLibrary` falha — a tela captura e
 *   mostra o alerta "Não foi possível abrir a galeria.", como antes.
 */
import { launchImageLibrary } from "react-native-image-picker";

export async function escolherImagemDaGaleria() {
  const result = await launchImageLibrary({
    mediaType: "photo",
    quality: 0.3,
    maxWidth: 1200,
    maxHeight: 1200,
    selectionLimit: 1,
  });
  if (result.didCancel || result.errorCode) return null;
  const asset = result.assets?.[0];
  if (!asset?.uri) return null;
  return asset.uri;
}
