/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Aprovação de relatório pelo Conselho Fiscal.
 *
 * - O tesoureiro (ou o admin) seleciona os meses na tela de
 *   Relatórios e pede a aprovação: o app gera o PDF daqueles meses,
 *   sobe uma cópia para o Storage
 *   (`relatorios/aprovacao-{aprovacaoId}.pdf`) e pede ao servidor
 *   (Cloud Function `pedirAprovacaoRelatorio`) que crie o pedido
 *   com status `pendente`. O PDF fica guardado para sempre — é o
 *   documento aprovado, congelado no momento do pedido: se o
 *   tesoureiro editar um lançamento depois, o documento aprovado
 *   não muda.
 * - O fiscal vê os pedidos pendentes e responde (aprova ou não
 *   aprova, com motivo) pela função `responderAprovacaoRelatorio`.
 *   O papel de fiscal é verificado NO SERVIDOR: as regras do
 *   Firestore não conseguem provar o papel (os documentos de
 *   membro têm IDs automáticos), então nenhum cliente escreve o
 *   status — só o servidor (ver `firestore.rules`:
 *   `aprovacoesRelatorio` tem `create, update: if false`).
 * - Cada reenvio depois de uma reprovação é um pedido NOVO, com
 *   PDF novo (os dados foram corrigidos); o pedido reprovado fica
 *   no histórico, com o motivo.
 * - O cancelamento de um pedido pendente apaga o documento e o
 *   arquivo (mesma ordem do `deleteShare`: o documento primeiro,
 *   para o pedido sumir na hora).
 *
 * O upload do PDF usa o mesmo caminho provado em `createShare`
 * (`sharedReportService.js`): arquivo temporário em base64 + fetch
 * → Blob + `uploadBytes`. O React Native não aceita Blob criado a
 * partir de ArrayBuffer/Uint8Array, e o SDK do Storage cria o Blob
 * internamente tanto para `uploadBytes(Uint8Array)` quanto para
 * `uploadString(base64)` — os dois quebram do mesmo jeito.
 */
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import { deleteObject, getDownloadURL, ref, uploadBytes } from "firebase/storage";
import RNFS from "react-native-fs";
import { auth, db, storage } from "../firebaseConnection";
import {
  REPORT_APPROVAL_REQUEST_BACKEND_URL,
  REPORT_APPROVAL_RESPOND_BACKEND_URL,
} from "../constants/appConfig";
import { openReportPdf } from "./sharedReportService";
import { uint8ArrayToBase64 } from "../utils/reportPdf";

// Status de um pedido de aprovação (única fonte dos valores — o
// servidor grava os mesmos).
export const STATUS_APROVACAO = {
  PENDENTE: "pendente",
  APROVADO: "aprovado",
  REPROVADO: "reprovado",
};

// Formata a chave "AAAA-MM" como "MM/AAAA" para exibição (mesmo
// formato do `formatMonthKey` da tela de Relatórios).
export function formatarMesAprovacao(key) {
  if (typeof key !== "string" || key.length !== 7) return key || "";
  return `${key.slice(5, 7)}/${key.slice(0, 4)}`;
}

// "2026-10, 2026-11" -> "10/2026, 11/2026".
export function formatarMesesAprovacao(meses) {
  if (!Array.isArray(meses) || meses.length === 0) return "";
  return [...meses].sort().map(formatarMesAprovacao).join(", ");
}

// Verdadeiro quando os dois arrays têm exatamente os mesmos meses
// (mesma quantidade, mesmos valores — a ordem não importa).
export function mesmoConjuntoDeMeses(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  const conjuntoB = new Set(b);
  return a.every((m) => conjuntoB.has(m));
}

// Meses "AAAA-MM" válidos (1 a 12, formato exato). O servidor valida
// de novo — isto aqui só evita chamar o servidor à toa.
function mesesValidos(meses) {
  return (
    Array.isArray(meses) &&
    meses.length >= 1 &&
    meses.length <= 12 &&
    meses.every((m) => typeof m === "string" && /^\d{4}-\d{2}$/.test(m))
  );
}

function paraMs(valor) {
  if (!valor) return 0;
  if (typeof valor === "number") return valor;
  if (typeof valor.toMillis === "function") return valor.toMillis();
  return 0;
}

// Normaliza um documento de `aprovacoesRelatorio` para o formato
// usado pela tela (timestamps sempre em ms, campos sempre presentes).
export function normalizarAprovacao(docSnap) {
  const data = docSnap.data() || {};
  return {
    aprovacaoId: docSnap.id,
    igrejaId: data.igrejaId || null,
    meses: Array.isArray(data.meses) ? [...data.meses].sort() : [],
    arquivoPath: data.arquivoPath || null,
    criadoPor: data.criadoPor || null,
    criadoPorNome: data.criadoPorNome || "",
    criadoEm: paraMs(data.criadoEm),
    status: data.status || STATUS_APROVACAO.PENDENTE,
    aprovadoPor: data.aprovadoPor || null,
    aprovadoPorNome: data.aprovadoPorNome || "",
    aprovadoEm: paraMs(data.aprovadoEm),
    reprovadoPor: data.reprovadoPor || null,
    reprovadoPorNome: data.reprovadoPorNome || "",
    reprovadoEm: paraMs(data.reprovadoEm),
    motivoReprovacao: data.motivoReprovacao || "",
  };
}

async function obterIdToken() {
  const user = auth?.currentUser || null;
  if (!user) {
    throw new Error("Faça login para pedir a aprovação do relatório.");
  }
  return user.getIdToken();
}

// Chama uma função de aprovação no servidor (mesmo padrão do
// `deleteChurchPermanently`, em `src/utils/church.js`): POST com o
// ID token no header `Authorization: Bearer`. O servidor responde
// 401 sem token, 403 sem o papel certo, 400/404/409 com `{ erro }`.
async function chamarFuncaoAprovacao(url, corpo) {
  if (!url) {
    throw new Error(
      "Serviço de aprovação não configurado no servidor. Publique as funções e preencha a URL em `src/constants/appConfig.js`."
    );
  }

  const token = await obterIdToken();

  const response = await fetch(url.replace(/\/+$/, ""), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(corpo),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      data?.erro || "Não foi possível falar com o servidor de aprovação."
    );
  }

  return data;
}

// Sobe os bytes do PDF para o Storage (mesmo padrão do `createShare`:
// arquivo temporário em base64 + fetch → Blob). O arquivo temporário
// é apagado no final, com ou sem erro.
async function enviarPdfAprovacao(pdfBytes, filePath, tempFileName) {
  const tempPath = `${RNFS.CachesDirectoryPath}/${tempFileName}`;
  const base64 = uint8ArrayToBase64(pdfBytes);
  await RNFS.writeFile(tempPath, base64, "base64");
  let blob = null;
  try {
    const resp = await fetch(`file://${tempPath}`);
    blob = await resp.blob();
    await uploadBytes(ref(storage, filePath), blob, {
      contentType: "application/pdf",
    });
  } finally {
    if (blob && blob.close) blob.close();
    try {
      await RNFS.unlink(tempPath);
    } catch (_) {}
  }
}

/**
 * Pede a aprovação do relatório dos meses informados.
 *
 * 1. Gera o ID do pedido no app (auto-ID do Firestore, como o
 *    `createShare` faz com o shareId) — o mesmo ID vira o nome do
 *    arquivo no Storage, para o arquivo e o documento andarem
 *    sempre juntos.
 * 2. Sobe o PDF (já gerado pela tela, com o mesmo cálculo da
 *    partilha e do Visualizar) para
 *    `relatorios/aprovacao-{aprovacaoId}.pdf`.
 * 3. Pede ao servidor que crie o documento com status `pendente`
 *    (o servidor valida o papel de quem pede e que não há outro
 *    pedido pendente para os mesmos meses).
 *
 * Se o passo 3 falhar depois do upload, o PDF fica órfão no
 * Storage (mesma limitação conhecida das partilhas) — o pedido
 * não é criado e nada é aprovado.
 *
 * @param {object} params
 * @param {string} params.churchId - ID da igreja dona do relatório.
 * @param {string[]} params.months - Chaves "AAAA-MM" cobertas, em ordem cronológica.
 * @param {Uint8Array} params.pdfBytes - Bytes do PDF (já mesclado, se vários meses).
 * @param {string} params.criadoPorNome - Nome de quem pede (displayName ou e-mail).
 * @returns {Promise<object>} O pedido criado, normalizado.
 */
export async function pedirAprovacao({
  churchId,
  months,
  pdfBytes,
  criadoPorNome,
}) {
  if (!churchId) {
    throw new Error("Igreja não identificada: não é possível pedir a aprovação.");
  }
  if (!mesesValidos(months)) {
    throw new Error("Selecione ao menos um mês para pedir a aprovação.");
  }
  if (!pdfBytes || pdfBytes.length === 0) {
    throw new Error("O PDF do relatório está vazio e não pode ser enviado para aprovação.");
  }

  const sortedMonths = [...months].sort();
  const aprovacaoId = doc(collection(db, "aprovacoesRelatorio")).id;
  const filePath = `relatorios/aprovacao-${aprovacaoId}.pdf`;

  await enviarPdfAprovacao(
    pdfBytes,
    filePath,
    `report-aprovacao-${aprovacaoId}.pdf`
  );

  const data = await chamarFuncaoAprovacao(
    REPORT_APPROVAL_REQUEST_BACKEND_URL,
    {
      aprovacaoId,
      igrejaId: churchId,
      meses: sortedMonths,
      arquivoPath: filePath,
      criadoPorNome: criadoPorNome || "",
    }
  );

  if (!data || !data.ok) {
    throw new Error(
      data?.erro || "Não foi possível enviar o pedido de aprovação."
    );
  }

  return {
    aprovacaoId,
    igrejaId: churchId,
    meses: sortedMonths,
    arquivoPath: filePath,
    criadoPor: data.criadoPor || null,
    criadoPorNome: data.criadoPorNome || criadoPorNome || "",
    criadoEm: data.criadoEm || Date.now(),
    status: STATUS_APROVACAO.PENDENTE,
    aprovadoPor: null,
    aprovadoPorNome: "",
    aprovadoEm: 0,
    reprovadoPor: null,
    reprovadoPorNome: "",
    reprovadoEm: 0,
    motivoReprovacao: "",
  };
}

/**
 * Responde a um pedido de aprovação (só o Conselheiro Fiscal).
 *
 * @param {object} params
 * @param {string} params.aprovacaoId - ID do pedido.
 * @param {"aprovado"|"reprovado"} params.decisao - O parecer.
 * @param {string} [params.motivo] - Obrigatório quando `decisao` é "reprovado": o motivo que o tesoureiro vai ver para corrigir.
 * @returns {Promise<object>} O pedido atualizado, normalizado.
 */
export async function responderAprovacao({ aprovacaoId, decisao, motivo }) {
  if (!aprovacaoId) {
    throw new Error("Pedido não identificado: não é possível responder.");
  }
  if (decisao !== STATUS_APROVACAO.APROVADO && decisao !== STATUS_APROVACAO.REPROVADO) {
    throw new Error("Decisão inválida: escolha aprovar ou não aprovar.");
  }
  if (decisao === STATUS_APROVACAO.REPROVADO && !String(motivo || "").trim()) {
    throw new Error("Informe o motivo para o tesoureiro corrigir o relatório.");
  }

  const data = await chamarFuncaoAprovacao(
    REPORT_APPROVAL_RESPOND_BACKEND_URL,
    {
      aprovacaoId,
      decisao,
      motivo: String(motivo || "").trim(),
    }
  );

  if (!data || !data.ok || !data.aprovacao) {
    throw new Error(
      data?.erro || "Não foi possível registrar o parecer."
    );
  }

  const a = data.aprovacao;
  return {
    aprovacaoId: a.aprovacaoId || aprovacaoId,
    igrejaId: a.igrejaId || null,
    meses: Array.isArray(a.meses) ? [...a.meses].sort() : [],
    arquivoPath: a.arquivoPath || null,
    criadoPor: a.criadoPor || null,
    criadoPorNome: a.criadoPorNome || "",
    criadoEm: a.criadoEm || 0,
    status: a.status || decisao,
    aprovadoPor: a.aprovadoPor || null,
    aprovadoPorNome: a.aprovadoPorNome || "",
    aprovadoEm: a.aprovadoEm || 0,
    reprovadoPor: a.reprovadoPor || null,
    reprovadoPorNome: a.reprovadoPorNome || "",
    reprovadoEm: a.reprovadoEm || 0,
    motivoReprovacao: a.motivoReprovacao || "",
  };
}

/**
 * Escuta os pedidos de aprovação de uma igreja em tempo real, do
 * mais recente para o mais antigo.
 *
 * A ordenação é feita NO CLIENTE (por `criadoEm` decrescente) para
 * não exigir índice composto no Firestore — a consulta é só o
 * filtro por `igrejaId`, que não precisa de índice (mesmo padrão
 * do `listShares`).
 *
 * @param {string} churchId - ID da igreja.
 * @param {(aprovacoes: Array<object>) => void} onChange - Chamado com a lista atualizada.
 * @param {(erro: Error) => void} [onError] - Chamado se a escuta falhar.
 * @returns {() => void} Função para cancelar a escuta.
 */
export function ouvirAprovacoes(churchId, onChange, onError) {
  if (!churchId) {
    onChange([]);
    return () => {};
  }

  return onSnapshot(
    query(
      collection(db, "aprovacoesRelatorio"),
      where("igrejaId", "==", churchId)
    ),
    (snap) => {
      const list = [];
      snap.forEach((d) => list.push(normalizarAprovacao(d)));
      list.sort((a, b) => b.criadoEm - a.criadoEm);
      onChange(list);
    },
    (e) => {
      console.log("Erro ao escutar aprovações de relatório:", e);
      if (onError) onError(e);
    }
  );
}

/**
 * Abre o PDF GUARDADO de um pedido de aprovação (o documento
 * congelado no momento do pedido — NÃO regenera o PDF a partir
 * dos dados atuais).
 *
 * Baixa os bytes pela URL de download do Storage e abre no
 * visualizador do sistema com o mesmo `openReportPdf` do
 * Visualizar normal (com o mesmo fallback para o navegador quando
 * o aparelho não tem visualizador de PDF).
 *
 * @param {object} aprovacao - Pedido normalizado (com `arquivoPath`).
 * @param {string} [uid] - UID do usuário (só usado pelo fallback na web).
 * @returns {Promise<void>}
 */
export async function abrirPdfAprovacao(aprovacao, uid) {
  const filePath = aprovacao?.arquivoPath || null;
  if (!filePath) {
    throw new Error("Este pedido não tem PDF guardado para visualizar.");
  }

  const url = await getDownloadURL(ref(storage, filePath));
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error("Não foi possível baixar o PDF guardado do relatório.");
  }
  const buffer = await resp.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  await openReportPdf(bytes, uid);
}

/**
 * Cancela um pedido pendente (só quem criou).
 *
 * Apaga PRIMEIRO o documento — é isso que tira o pedido da tela
 * do fiscal na hora — e depois o arquivo no Storage; se essa
 * segunda exclusão falhar, só registra no console e continua,
 * porque o pedido já está cancelado (mesma ordem do `deleteShare`).
 *
 * @param {object} aprovacao - Pedido normalizado (com `aprovacaoId` e `arquivoPath`).
 * @returns {Promise<boolean>} `true` ao concluir.
 */
export async function cancelarPedido(aprovacao) {
  const aprovacaoId = aprovacao?.aprovacaoId;
  if (!aprovacaoId) {
    throw new Error("Pedido não identificado: não é possível cancelar.");
  }

  await deleteDoc(doc(db, "aprovacoesRelatorio", aprovacaoId));

  const filePath = aprovacao.arquivoPath || `relatorios/aprovacao-${aprovacaoId}.pdf`;
  try {
    await deleteObject(ref(storage, filePath));
  } catch (e) {
    console.log("Pedido cancelado, mas o arquivo não pôde ser apagado:", e);
  }

  return true;
}
