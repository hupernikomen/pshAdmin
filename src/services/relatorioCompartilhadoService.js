/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Partilha de relatórios por QR code (visualização pública, só leitura).
 * - Cria uma partilha: sobe o PDF mesclado para o Storage e registra a
 *   partilha no Firestore com um shareId aleatório.
 * - Lista as partilhas ativas de uma igreja.
 * - Exclui uma partilha: apaga primeiro o documento (o link morre na
 *   hora) e depois o arquivo no Storage.
 * - Abre o PDF no visualizador do sistema, SEM criar partilha
 *   (`abrirRelatorioPdf`): só visualização local. Se o aparelho não
 *   tiver visualizador de PDF, abre o PDF no navegador
 *   (`abrirRelatorioPdfNaWeb`): o arquivo vai para um caminho fixo
 *   por usuário no Storage e é aberto pela URL de download — também
 *   sem partilha, e sem acumular arquivos (o mesmo arquivo é
 *   sobrescrito a cada uso).
 *
 * O link público é servido pela Cloud Function `verRelatorio`, que lê o
 * documento da partilha a cada acesso — se o documento não existir mais,
 * a página mostra "indisponível". Por isso a exclusão do documento vem
 * antes da exclusão do arquivo: o link morre no instante em que o
 * documento some, mesmo que o arquivo ainda exista por alguns segundos.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore";
import { deleteObject, getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { Linking } from "react-native";
import RNFS from "react-native-fs";
import FileViewer from "react-native-file-viewer";
import { db, storage } from "../firebaseConnection";
import { uint8ArrayToBase64 } from "../utils/relatorioPdf";

// URL pública da Cloud Function `verRelatorio` (página que exibe o PDF
// de uma partilha). O Wilson precisa colar aqui a URL que aparece na
// saída do `firebase deploy --only functions` — ela NÃO pode ser
// inventada nem adivinhada. Enquanto estiver vazia, a tela bloqueia a
// geração da partilha com um aviso.
export const BACKEND_VISUALIZACAO_URL = "https://us-central1-psh-admin-8c0f7.cloudfunctions.net/verRelatorio";

/**
 * Cria uma partilha de relatório.
 *
 * O shareId é o auto-ID do Firestore (`doc(collection(...)).id`): o app
 * não tem gerador de UUID e o auto-ID é aleatório e impossível de
 * adivinhar, o que é o que importa aqui — o link só é conhecido por
 * quem recebeu o QR code. O mesmo ID vira o nome do arquivo no
 * Storage, para o arquivo e o documento andarem sempre juntos.
 *
 * @param {object} params
 * @param {string} params.igrejaId - ID da igreja dona do relatório.
 * @param {string} params.criadoPor - UID de quem criou a partilha.
 * @param {string[]} params.meses - Chaves "AAAA-MM" cobertas, em ordem cronológica.
 * @param {Uint8Array} params.pdfBytes - Bytes do PDF (já mesclado, se vários meses).
 * @returns {Promise<{ shareId: string, url: string }>} ID da partilha e URL pública.
 */
export async function criarPartilha({ igrejaId, criadoPor, meses, pdfBytes }) {
  if (!BACKEND_VISUALIZACAO_URL) {
    throw new Error(
      "A URL de visualização ainda não foi configurada. Peça ao administrador para colar a URL pública da função verRelatorio em BACKEND_VISUALIZACAO_URL (src/services/relatorioCompartilhadoService.js) — ela aparece na saída do comando firebase deploy --only functions."
    );
  }
  if (!igrejaId) {
    throw new Error("Igreja não identificada: não é possível compartilhar o relatório.");
  }
  if (!Array.isArray(meses) || meses.length === 0) {
    throw new Error("Selecione ao menos um mês para compartilhar.");
  }
  if (!pdfBytes || pdfBytes.length === 0) {
    throw new Error("O PDF do relatório está vazio e não pode ser compartilhado.");
  }

  const shareId = doc(collection(db, "relatoriosCompartilhados")).id;
  const arquivoPath = `relatorios/${shareId}.pdf`;

  // Upload via arquivo temporário + fetch, NÃO via Uint8Array nem
  // via base64 direto no SDK. O React Native não aceita Blob criado
  // a partir de ArrayBuffer/Uint8Array ("Creating blobs from
  // 'ArrayBuffer' and 'ArrayBufferView' are not supported") e o SDK
  // do Storage cria o Blob internamente tanto para
  // uploadBytes(Uint8Array) quanto para uploadString(base64) — os
  // dois caminhos quebram do mesmo jeito. O único caminho que
  // funciona neste app é o mesmo dos recibos: Blob vindo de
  // fetch(uri). Por isso os bytes vão para um arquivo temporário em
  // base64, o fetch lê esse arquivo como Blob e o upload usa o Blob.
  // O arquivo temporário é apagado no final, com ou sem erro.
  const caminhoTemp = `${RNFS.CachesDirectoryPath}/relatorio-${shareId}.pdf`;
  const base64 = uint8ArrayToBase64(pdfBytes);
  await RNFS.writeFile(caminhoTemp, base64, "base64");
  let blob = null;
  try {
    const resp = await fetch(`file://${caminhoTemp}`);
    blob = await resp.blob();
    await uploadBytes(ref(storage, arquivoPath), blob, {
      contentType: "application/pdf",
    });
  } finally {
    if (blob && blob.close) blob.close();
    try {
      await RNFS.unlink(caminhoTemp);
    } catch (_) {}
  }

  await setDoc(doc(db, "relatoriosCompartilhados", shareId), {
    igrejaId,
    criadoPor: criadoPor || null,
    criadoEm: serverTimestamp(),
    meses,
    arquivoPath,
  });

  return {
    shareId,
    url: `${BACKEND_VISUALIZACAO_URL}/${shareId}`,
  };
}

/**
 * Abre o PDF do relatório no navegador, SEM criar partilha.
 *
 * Usado como fallback quando o aparelho não tem visualizador de PDF:
 * o Chrome (e os demais navegadores do celular) renderiza PDF
 * nativamente ao abrir uma URL. O arquivo vai para um caminho FIXO
 * por usuário (`relatorios/visualizar-{uid}.pdf`) e é sobrescrito a
 * cada uso — nunca acumula arquivos órfãos (no máximo 1 por usuário).
 *
 * O caminho cai dentro da regra existente do Storage
 * (`relatorios/{nomeArquivo}`: autenticado, até 10 MB, só `.pdf`).
 * A URL de download vem com token (`getDownloadURL`), então o
 * navegador abre sem precisar de login.
 *
 * Upload pelo mesmo padrão que já funciona em `criarPartilha`:
 * arquivo temporário em base64 + fetch → Blob + `uploadBytes` com
 * `contentType: "application/pdf"`.
 *
 * @param {Uint8Array} pdfBytes - Bytes do PDF (já mesclado, se vários meses).
 * @param {string} uid - UID do usuário (define o caminho fixo no Storage).
 * @returns {Promise<void>}
 */
export async function abrirRelatorioPdfNaWeb(pdfBytes, uid) {
  if (!pdfBytes || pdfBytes.length === 0) {
    throw new Error("O PDF do relatório está vazio e não pode ser visualizado.");
  }
  if (!uid) {
    throw new Error(
      "Usuário não identificado: não foi possível abrir o relatório no navegador."
    );
  }

  const arquivoPath = `relatorios/visualizar-${uid}.pdf`;
  const caminhoTemp = `${RNFS.CachesDirectoryPath}/relatorio-visualizar-upload.pdf`;
  const base64 = uint8ArrayToBase64(pdfBytes);
  await RNFS.writeFile(caminhoTemp, base64, "base64");
  let blob = null;
  try {
    const resp = await fetch(`file://${caminhoTemp}`);
    blob = await resp.blob();
    await uploadBytes(ref(storage, arquivoPath), blob, {
      contentType: "application/pdf",
    });
    const url = await getDownloadURL(ref(storage, arquivoPath));
    await Linking.openURL(url);
  } catch (e) {
    console.log("Erro ao abrir PDF na web:", e);
    throw new Error(
      "Não foi possível abrir o PDF no navegador. Verifique sua conexão com a internet e tente novamente."
    );
  } finally {
    if (blob && blob.close) blob.close();
    try {
      await RNFS.unlink(caminhoTemp);
    } catch (_) {}
  }
}

/**
 * Abre o PDF do relatório no visualizador de PDF do sistema, SEM criar
 * partilha: nada vai para o Storage ou para o Firestore, e a vaga do
 * 1 link não é consumida.
 *
 * POR QUE `react-native-file-viewer` E NÃO `Linking.openURL("file://...")`:
 * desde o Android 7.0 (API 24) passar uma URI `file://` para outro app
 * lança `FileUriExposedException` e derruba o app — e este app tem
 * `targetSdkVersion = 36`. O `Linking.openURL` do React Native monta
 * um `ACTION_VIEW` com a URI crua, sem FileProvider e sem a flag de
 * permissão de leitura, então não serve para abrir arquivo local. O
 * FileViewer converte o caminho para `content://` pelo FileProvider
 * dele (declarado no manifesto da biblioteca, com `cache-path`
 * cobrindo o diretório de cache) e concede a leitura temporária ao
 * visualizador. O `<queries>` para `ACTION_VIEW` + `application/pdf`
 * em `android/app/src/main/AndroidManifest.xml` é o que permite ao
 * Android 11+ encontrar o visualizador instalado.
 *
 * Se o aparelho NÃO tiver visualizador de PDF (o caso mais comum é o
 * celular sem nenhum app que responda a `ACTION_VIEW` para PDF — o
 * Chrome, por exemplo, renderiza PDF de URL mas não se registra como
 * visualizador de arquivo), o FileViewer rejeita com "No app
 * associated with this mime type" e o PDF abre NO NAVEGADOR
 * (`abrirRelatorioPdfNaWeb`), também sem criar partilha. Só se as
 * duas tentativas falharem é que o erro aparece — dizendo que nem o
 * visualizador nem o navegador conseguiram abrir.
 *
 * O arquivo temporário é apagado quando o visualizador é fechado
 * (`onDismiss`): apagar logo após a abertura seria uma corrida, pois
 * o visualizador lê o arquivo depois de abrir. Se o app for fechado
 * antes disso, o arquivo fica no cache (o sistema limpa o cache
 * quando precisa) e é sobrescrito na próxima visualização — o nome é
 * fixo de propósito.
 *
 * @param {Uint8Array} pdfBytes - Bytes do PDF (já mesclado, se vários meses).
 * @param {string} [uid] - UID do usuário (só usado pelo fallback na web).
 * @returns {Promise<void>}
 */
export async function abrirRelatorioPdf(pdfBytes, uid) {
  if (!pdfBytes || pdfBytes.length === 0) {
    throw new Error("O PDF do relatório está vazio e não pode ser visualizado.");
  }

  const caminhoTemp = `${RNFS.CachesDirectoryPath}/relatorio-visualizar.pdf`;
  const base64 = uint8ArrayToBase64(pdfBytes);
  await RNFS.writeFile(caminhoTemp, base64, "base64");
  try {
    await FileViewer.open(caminhoTemp, {
      showOpenWithDialog: false,
      onDismiss: async () => {
        try {
          await RNFS.unlink(caminhoTemp);
        } catch (_) {}
      },
    });
  } catch (e) {
    // O visualizador do sistema falhou (em geral: nenhum app de PDF
    // instalado no aparelho). Tenta abrir no navegador antes de
    // desistir — sem criar partilha.
    console.log(
      "Visualizador do sistema falhou, tentando abrir o PDF na web:",
      e?.message || e
    );
    try {
      await RNFS.unlink(caminhoTemp);
    } catch (_) {}
    if (!uid) {
      throw new Error(
        "Não foi possível abrir o PDF. Verifique se há um visualizador de PDF instalado no aparelho."
      );
    }
    try {
      await abrirRelatorioPdfNaWeb(pdfBytes, uid);
    } catch (eWeb) {
      console.log("Fallback na web também falhou:", eWeb?.message || eWeb);
      throw new Error(
        "Não foi possível abrir o PDF no visualizador do aparelho nem no navegador. Verifique sua conexão com a internet e tente novamente."
      );
    }
  }
}

/**
 * Lista as partilhas de uma igreja, da mais recente para a mais antiga.
 *
 * A ordenação é feita NO CLIENTE (por `criadoEm` decrescente) para não
 * exigir índice composto no Firestore — a consulta é só o filtro por
 * `igrejaId`, que não precisa de índice.
 *
 * @param {string} igrejaId - ID da igreja.
 * @returns {Promise<Array<{ shareId: string, meses: string[], criadoEm: number, criadoPor: string|null, arquivoPath: string }>>}
 *   `criadoEm` é um timestamp em ms (0 quando o documento ainda não tem
 *   o valor do servidor).
 */
export async function listarPartilhas(igrejaId) {
  if (!igrejaId) return [];

  const snap = await getDocs(
    query(
      collection(db, "relatoriosCompartilhados"),
      where("igrejaId", "==", igrejaId)
    )
  );

  const lista = [];
  snap.forEach((d) => {
    const dados = d.data() || {};
    const ts = dados.criadoEm;
    const criadoEmMs =
      ts && typeof ts.toMillis === "function" ? ts.toMillis() : 0;
    lista.push({
      shareId: d.id,
      meses: Array.isArray(dados.meses) ? dados.meses : [],
      criadoEm: criadoEmMs,
      criadoPor: dados.criadoPor || null,
      arquivoPath: dados.arquivoPath || `relatorios/${d.id}.pdf`,
    });
  });

  lista.sort((a, b) => b.criadoEm - a.criadoEm);
  return lista;
}

/**
 * Exclui uma partilha.
 *
 * Apaga PRIMEIRO o documento da partilha — é isso que mata o link, pois
 * a página `verRelatorio` consulta o documento a cada acesso. Depois
 * apaga o arquivo no Storage; se essa segunda exclusão falhar, só
 * registra no console e continua, porque o link já está morto.
 *
 * @param {{ shareId: string, arquivoPath: string }} partilha - Partilha a excluir.
 * @returns {Promise<boolean>} `true` ao concluir.
 */
export async function excluirPartilha(partilha) {
  const shareId = partilha?.shareId;
  if (!shareId) {
    throw new Error("Partilha não identificada: não é possível excluir.");
  }

  await deleteDoc(doc(db, "relatoriosCompartilhados", shareId));

  const arquivoPath = partilha.arquivoPath || `relatorios/${shareId}.pdf`;
  try {
    await deleteObject(ref(storage, arquivoPath));
  } catch (e) {
    console.log("Partilha excluída, mas o arquivo não pôde ser apagado:", e);
  }

  return true;
}