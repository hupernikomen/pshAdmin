import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "../firebaseConnection";
import { parseNumero, tsDoDia } from "../utils/financeiro";
import { arred } from "../utils/money";
import { criarQrAcesso12h } from "./qrAcessoService";


const CHAVE_CAIXA_ATIVA = "@tig_caixa_ativa";
const CHAVE_CAIXA_CACHE = "@tig_caixa_aberto_cache";
const CHAVE_CONFIG_CAIXA_QR = "@tig_config_caixa_qr";
const PRAZO_DEPOIS_DIAS = 30;
const STATUS_CAIXA_ABERTO = "aberto";
const STATUS_CAIXA_AGUARDANDO_APROVACAO = "aguardando_aprovacao";

function limparTextoPix(texto, maxLen, fallback = "IGREJA") {
  const normalizado = String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 .\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

  const base = normalizado || fallback;
  return base.slice(0, maxLen);
}

function tlv(id, valor) {
  const str = String(valor ?? "");
  const tamanho = String(str.length).padStart(2, "0");
  return `${id}${tamanho}${str}`;
}

function crc16Ccitt(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

// Correção 23: delega ao `arred` único (utils/money.js) —
// implementação idêntica à anterior.
function arredondarDois(valor) {
  return arred(valor);
}

export function formatarMoedaBr(valor) {
  const num = Number(valor) || 0;
  return num.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

// CORREÇÃO 14 — delega ao parser único do app (`parseNumero`, em
// `src/utils/financeiro.js`): o parser próprio anterior fazia apenas
// `replace(',', '.')` sem tratar o milhar, então "1.234,56" virava
// "1.234.56" e `parseFloat` devolvia 1,23. `parseNumero` já trata o
// formato brasileiro (milhar com ponto, decimal com vírgula), devolve
// 0 para vazio/inválido e arredonda para 2 casas. A assinatura e o
// nome exportado são mantidos para não tocar nos chamadores.
export function parsePrecoInput(texto) {
  return parseNumero(texto);
}

export function normalizarSlugCaixa(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .toUpperCase();
}

export function montarChavesEscopoCaixa({
  igrejaId,
  caixaId = "",
  nomeCaixa = "",
  qrId = "",
}) {
  if (!igrejaId) {
    return { escopo: "", chaveAtiva: "", chaveCache: "" };
  }
  let escopo = "PADRAO";
  if (String(caixaId || "").trim()) {
    escopo = `ID_${normalizarSlugCaixa(caixaId)}`;
  } else if (String(nomeCaixa || "").trim()) {
    escopo = `NOME_${normalizarSlugCaixa(nomeCaixa)}`;
  } else if (String(qrId || "").trim()) {
    escopo = `QR_${normalizarSlugCaixa(qrId)}`;
  }
  return {
    escopo,
    chaveAtiva: `${CHAVE_CAIXA_ATIVA}_${igrejaId}_${escopo}`,
    chaveCache: `${CHAVE_CAIXA_CACHE}_${igrejaId}_${escopo}`,
  };
}

export function extrairTimestampRegistro(reg) {
  const raw =
    reg?.criadoEm ||
    reg?.createdAt ||
    reg?.dataHora ||
    reg?.data ||
    reg?.timestamp ||
    null;
  if (!raw) return 0;
  if (typeof raw === "number") return raw;
  if (typeof raw?.toMillis === "function") return raw.toMillis();
  if (typeof raw?.seconds === "number") return raw.seconds * 1000;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatarDataHoraRegistro(reg) {
  const ts = extrairTimestampRegistro(reg);
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function normalizarColecaoLancamento(colecao) {
  if (!colecao) return [];
  if (Array.isArray(colecao)) {
    return colecao.filter((item) => item && typeof item === "object");
  }
  if (typeof colecao === "object") {
    return Object.entries(colecao)
      .map(([id, item]) =>
        item && typeof item === "object" ? { id, ...item } : null
      )
      .filter(Boolean);
  }
  return [];
}

export function extrairValorRegistro(reg) {
  const candidato =
    reg?.total ?? reg?.valor ?? reg?.valorTotal ?? reg?.quantia ?? reg?.preco;
  if (typeof candidato === "number") return candidato;
  if (typeof candidato === "string") {
    return Number(parsePrecoInput(candidato).toFixed(2));
  }
  return 0;
}

export function somarListaLancamentos(colecao) {
  const lista = normalizarColecaoLancamento(colecao);
  const soma = lista.reduce(
    (acc, item) => acc + (extrairValorRegistro(item) || 0),
    0
  );
  return Number(Math.max(0, soma).toFixed(2));
}

export function caixaPossuiLancamentos(docCaixa) {
  if (
    !docCaixa ||
    typeof docCaixa !== "object" ||
    docCaixa.status !== STATUS_CAIXA_ABERTO
  ) {
    return false;
  }
  const especieItens = normalizarColecaoLancamento(docCaixa?.lancamentosEspecie);
  const pixItens = normalizarColecaoLancamento(docCaixa?.lancamentosPix);
  const depoisItens = normalizarColecaoLancamento(docCaixa?.lancamentosDepois);

  if (
    especieItens.length === 0 &&
    pixItens.length === 0 &&
    depoisItens.length === 0
  ) {
    return false;
  }

  const somaTotal =
    somarListaLancamentos(especieItens) +
    somarListaLancamentos(pixItens) +
    somarListaLancamentos(depoisItens);

  return somaTotal > 0;
}

export function caixaPossuiLancamentosParaAprovacao(docCaixa) {
  if (!docCaixa || typeof docCaixa !== "object") return false;
  const especieItens = normalizarColecaoLancamento(docCaixa?.lancamentosEspecie);
  const pixItens = normalizarColecaoLancamento(docCaixa?.lancamentosPix);
  const depoisItens = normalizarColecaoLancamento(docCaixa?.lancamentosDepois);

  const somaItens =
    somarListaLancamentos(especieItens) +
    somarListaLancamentos(pixItens) +
    somarListaLancamentos(depoisItens);
  const totalCampo = arredondarDois(docCaixa?.totalGeral);

  return Math.max(somaItens, totalCampo) > 0;
}

export function resumirItensRegistro(reg, forma) {
  if (Array.isArray(reg?.itens) && reg.itens.length > 0) {
    return reg.itens
      .map((entry) => {
        const nome = entry?.produto?.nome || entry?.nome || "Item";
        const qtd = Number(entry?.quantidade || entry?.qtd || 1);
        return qtd > 1 ? `${qtd}x ${nome}` : nome;
      })
      .join(", ");
  }
  if (reg?.descricao) return String(reg.descricao);
  if (reg?.observacao) return String(reg.observacao);
  if (reg?.nome) return String(reg.nome);
  if (forma === "pix") return "Recebimento via PIX";
  if (forma === "depois") return "Conta marcada para Depois";
  return "Recebimento em espécie";
}

export function extrairLancamentosCamposCaixa(docCaixa) {
  if (!caixaPossuiLancamentos(docCaixa)) {
    return [];
  }
  const origens = [
    { campo: "lancamentosEspecie", forma: "especie" },
    { campo: "lancamentosPix", forma: "pix" },
    { campo: "lancamentosDepois", forma: "depois" },
  ];

  const combinados = [];
  for (const { campo, forma } of origens) {
    const lista = normalizarColecaoLancamento(docCaixa?.[campo]);
    lista.forEach((item, idx) => {
      combinados.push({
        ...item,
        __rawItem: item,
        __campoOrigem: campo,
        __indiceOrigem: idx,
        __forma: forma,
        __valor: extrairValorRegistro(item),
        __ts: extrairTimestampRegistro(item),
        __idHistorico: String(
          item?.id || item?.vendaId || item?.codigo || `${campo}_${idx}`
        ),
      });
    });
  }

  return combinados.sort((a, b) => b.__ts - a.__ts);
}

export function removerItemDeColecao(colecao, itemAlvo) {
  const listaAtual = normalizarColecaoLancamento(colecao);
  let novaLista = [];
  let itemRemovido = itemAlvo?.__rawItem || null;

  if (Array.isArray(colecao)) {
    const idxAlvo =
      itemAlvo?.__indiceOrigem != null &&
      itemAlvo.__indiceOrigem >= 0 &&
      itemAlvo.__indiceOrigem < colecao.length
        ? itemAlvo.__indiceOrigem
        : colecao.findIndex(
            (entry) =>
              entry === itemAlvo?.__rawItem ||
              (entry?.id &&
                itemAlvo?.id &&
                String(entry.id) === String(itemAlvo.id))
          );

    if (idxAlvo >= 0) {
      itemRemovido = colecao[idxAlvo];
      novaLista = colecao.filter((_, i) => i !== idxAlvo);
    } else {
      novaLista = colecao.filter(
        (entry) =>
          !(
            entry?.id &&
            itemAlvo?.id &&
            String(entry.id) === String(itemAlvo.id)
          )
      );
    }
  } else if (colecao && typeof colecao === "object") {
    const mapaAtual = { ...colecao };
    const chaveObjeto = Object.keys(mapaAtual).find(
      (k) =>
        k === String(itemAlvo?.id || "") ||
        mapaAtual[k] === itemAlvo?.__rawItem ||
        (mapaAtual[k]?.id &&
          itemAlvo?.id &&
          String(mapaAtual[k].id) === String(itemAlvo.id))
    );
    if (chaveObjeto) {
      itemRemovido = mapaAtual[chaveObjeto];
      delete mapaAtual[chaveObjeto];
    }
    novaLista = mapaAtual;
  } else {
    novaLista = listaAtual.filter(
      (entry) =>
        !(
          entry?.id &&
          itemAlvo?.id &&
          String(entry.id) === String(itemAlvo.id)
        )
    );
  }

  return { novaLista, itemRemovido };
}

export async function limparCacheCaixaQr({ chaveCache, chaveAtiva }) {
  try {
    if (chaveCache) await AsyncStorage.removeItem(chaveCache);
    if (chaveAtiva) await AsyncStorage.removeItem(chaveAtiva);
  } catch {}
}

export async function buscarDocumentoCaixaQrPorId(caixaId) {
  const idLimpo = String(caixaId || "").trim();
  if (!idLimpo || !db) return null;

  try {
    const snap = await getDoc(doc(db, "caixasQr", idLimpo));
    if (!snap?.exists?.()) return null;
    const dados = snap.data() || {};
    if (!caixaPossuiLancamentos(dados)) return null;
    return {
      id: snap.id,
      ...dados,
    };
  } catch {
    return null;
  }
}

export async function excluirLancamentoHistoricoCaixaQr({
  item,
  fonteAtual,
  caixaIdAtual = "",
  nomeCaixaPadrao = "Caixa Vendas",
  chaveCache = "",
  chaveAtiva = "",
}) {
  const idAlvoCaixa = fonteAtual?.id || caixaIdAtual;
  if (!item || !idAlvoCaixa || !db) {
    throw new Error("Não foi possível identificar o lançamento para exclusão.");
  }

  const refAlvo = doc(db, "caixasQr", idAlvoCaixa);
  const snapAtual = await getDoc(refAlvo);
  if (!snapAtual.exists() || snapAtual.data()?.status !== STATUS_CAIXA_ABERTO) {
    throw new Error(
      "Este caixa já foi fechado e aguarda aprovação do tesoureiro ou admin."
    );
  }

  const campoOrigem = item.__campoOrigem;
  const { novaLista, itemRemovido } = removerItemDeColecao(
    fonteAtual?.[campoOrigem],
    item
  );

  const listaEspecieFinal =
    campoOrigem === "lancamentosEspecie"
      ? novaLista
      : fonteAtual?.lancamentosEspecie ?? [];
  const listaPixFinal =
    campoOrigem === "lancamentosPix"
      ? novaLista
      : fonteAtual?.lancamentosPix ?? [];
  const listaDepoisFinal =
    campoOrigem === "lancamentosDepois"
      ? novaLista
      : fonteAtual?.lancamentosDepois ?? [];

  const novoTotalEspecie = somarListaLancamentos(listaEspecieFinal);
  const novoTotalPix = somarListaLancamentos(listaPixFinal);
  const novoTotalDepois = somarListaLancamentos(listaDepoisFinal);
  const novoTotalGeral = Number(
    (novoTotalEspecie + novoTotalPix + novoTotalDepois).toFixed(2)
  );
  const semLancamentosRestantes =
    normalizarColecaoLancamento(listaEspecieFinal).length === 0 &&
    normalizarColecaoLancamento(listaPixFinal).length === 0 &&
    normalizarColecaoLancamento(listaDepoisFinal).length === 0;
  const caixaVazioOuInexistente = semLancamentosRestantes || novoTotalGeral <= 0;

  const agora = Date.now();
  const payloadUpdate = {
    [campoOrigem]: novaLista,
    nomeCaixa: nomeCaixaPadrao,
    totalEspecie: novoTotalEspecie,
    totalPix: novoTotalPix,
    totalDepois: novoTotalDepois,
    totalGeral: novoTotalGeral,
    atualizadoEm: agora,
    ...(caixaVazioOuInexistente
      ? {
          status: "fechado",
          fechadoEm: agora,
        }
      : {}),
  };

  await updateDoc(refAlvo, payloadUpdate);

  if (
    Array.isArray(fonteAtual?.[campoOrigem]) &&
    itemRemovido &&
    novaLista.length === fonteAtual[campoOrigem].length
  ) {
    await updateDoc(refAlvo, {
      [campoOrigem]: arrayRemove(itemRemovido),
    });
  }

  if (caixaVazioOuInexistente) {
    await limparCacheCaixaQr({ chaveCache, chaveAtiva });
    return { caixaVazio: true, docAtualizado: null };
  }

  const docAtualizado = fonteAtual
    ? {
        ...fonteAtual,
        ...payloadUpdate,
      }
    : null;

  if (docAtualizado) {
    await salvarCacheCaixaQr({
      chaveCache,
      chaveAtiva,
      caixa: docAtualizado,
    });
  }

  return { caixaVazio: false, docAtualizado };
}

export async function gerarQrConvidadoCaixa({
  igrejaId,
  igrejaNome = "Igreja",
  nomeCaixa = "Caixa Vendas",
  configPix,
  caixaIdAtual = "",
  caixaAbertoId = "",
  idExplicitado = "",
  criadoPorUid = null,
  criadoPorNome = "Tesouraria",
}) {
  const pendencias = await listarCaixasPendentesAprovacaoQr(igrejaId);
  if (pendencias.length > 0) {
    throw new Error(
      "Existe um caixa fechado aguardando aprovação do tesoureiro ou admin. Aguarde a baixa para abrir um novo caixa."
    );
  }

  const chaveLimpa = String(configPix?.chavePix || "").trim();
  if (!chaveLimpa) {
    throw new Error(
      "Configure a chave Pix da igreja em Configurações antes de gerar o QR."
    );
  }
  const recebedorLimpo = String(
    configPix?.nomeRecebedor || igrejaNome || ""
  ).trim();

  const agora = Date.now();
  const candidatoId = String(
    caixaIdAtual || caixaAbertoId || idExplicitado || ""
  ).trim();

  let caixaIdAlvo = candidatoId;
  if (candidatoId && db) {
    const snapCand = await getDoc(doc(db, "caixasQr", candidatoId));
    if (
      snapCand.exists() &&
      snapCand.data()?.status !== STATUS_CAIXA_ABERTO
    ) {
      caixaIdAlvo = `${gerarIdCaixaQr(igrejaId)}_${Math.random()
        .toString(36)
        .slice(2, 6)}`;
    }
  }
  if (!caixaIdAlvo) {
    caixaIdAlvo = `${gerarIdCaixaQr(igrejaId)}_${Math.random()
      .toString(36)
      .slice(2, 6)}`;
  }

  const passeQr = await criarQrAcesso12h({
    igrejaId,
    igrejaNome,
    criadoPorUid,
    criadoPorNome,
    rota: "PaginaQr",
    titulo: nomeCaixa,
  });

  await updateDoc(doc(db, "acessosQr", passeQr.qrId), {
    caixaId: caixaIdAlvo,
    nomeCaixa,
    chavePix: chaveLimpa,
    nomeRecebedor: recebedorLimpo || igrejaNome || "Igreja",
  });

  await setDoc(
    doc(db, "caixasQr", caixaIdAlvo),
    {
      igrejaId,
      igrejaNome,
      nomeCaixa,
      chavePix: chaveLimpa,
      nomeRecebedor: recebedorLimpo || igrejaNome || "Igreja",
      qrId: passeQr.qrId,
      status: STATUS_CAIXA_ABERTO,
      abertoEm: agora,
      atualizadoEm: agora,
    },
    { merge: true }
  );

  return {
    qrId: passeQr.qrId,
    payloadQr: passeQr.payloadQr,
    caixaId: caixaIdAlvo,
    nomeCaixa,
  };
}

export async function carregarConfigCaixaQr(igrejaId, qrId = "") {
  if (!igrejaId) return { configPadrao: null, metaAcesso: null };

  let configPadrao = null;
  try {
    const brutoLocal = await AsyncStorage.getItem(
      `${CHAVE_CONFIG_CAIXA_QR}_${igrejaId}`
    );
    if (brutoLocal) configPadrao = JSON.parse(brutoLocal);
  } catch {}

  try {
    const snap = await getDoc(doc(db, "configuracoesCaixaQr", igrejaId));
    if (snap.exists()) {
      configPadrao = { ...(configPadrao || {}), ...(snap.data() || {}) };
      await AsyncStorage.setItem(
        `${CHAVE_CONFIG_CAIXA_QR}_${igrejaId}`,
        JSON.stringify(configPadrao)
      );
    }
  } catch {}

  let metaAcesso = null;
  if (qrId) {
    try {
      const snapQr = await getDoc(doc(db, "acessosQr", qrId));
      if (snapQr.exists()) metaAcesso = snapQr.data() || null;
    } catch {}
  }

  return { configPadrao, metaAcesso };
}

export async function salvarCacheCaixaQr({ chaveCache, chaveAtiva, caixa }) {
  if (!chaveCache || !caixa?.id || caixa?.status !== STATUS_CAIXA_ABERTO) {
    return;
  }
  try {
    await AsyncStorage.setItem(chaveCache, JSON.stringify(caixa));
    if (chaveAtiva) {
      await AsyncStorage.setItem(chaveAtiva, caixa.id);
    }
  } catch {}
}

export async function lerCacheCaixaQr({
  igrejaId,
  idExplicitado = "",
  nomeCaixaConfigurado = "",
  chaveAtiva = "",
  chaveCache = "",
}) {
  if (!igrejaId) return { idSalvo: "", cacheCompativel: null };

  let idSalvo = "";
  let cacheCompativel = null;

  try {
    if (chaveCache) {
      const bruto = await AsyncStorage.getItem(chaveCache);
      if (bruto) {
        const cached = JSON.parse(bruto);
        const mesmoId = !idExplicitado || cached?.id === idExplicitado;
        const mesmoNome =
          !nomeCaixaConfigurado ||
          !cached?.nomeCaixa ||
          normalizarSlugCaixa(cached.nomeCaixa) ===
            normalizarSlugCaixa(nomeCaixaConfigurado);

        if (
          cached?.igrejaId === igrejaId &&
          cached?.status === STATUS_CAIXA_ABERTO &&
          mesmoId &&
          mesmoNome
        ) {
          cacheCompativel = cached;
          if (cached?.id) idSalvo = cached.id;
        } else {
          await limparCacheCaixaQr({ chaveCache, chaveAtiva });
        }
      }
    }

    if (!idSalvo && chaveAtiva) {
      const ativaSalva = (await AsyncStorage.getItem(chaveAtiva)) || "";
      if (ativaSalva && db) {
        const snapAtiva = await getDoc(doc(db, "caixasQr", ativaSalva));
        if (
          snapAtiva.exists() &&
          snapAtiva.data()?.status === STATUS_CAIXA_ABERTO
        ) {
          idSalvo = ativaSalva;
        } else {
          await limparCacheCaixaQr({ chaveCache, chaveAtiva });
        }
      }
    }
  } catch {}

  return { idSalvo, cacheCompativel };
}

async function resolverNomeCaixaLiberacaoQr(caixa) {
  if (caixa?.qrId) {
    try {
      const acessoSnap = await getDoc(doc(db, "acessosQr", caixa.qrId));
      if (acessoSnap.exists()) {
        const dadosAcesso = acessoSnap.data() || {};
        const nomeLiberacao = String(
          dadosAcesso.nomeCaixa || dadosAcesso.titulo || ""
        ).trim();
        if (nomeLiberacao) return nomeLiberacao;
      }
    } catch {}
  }

  return String(caixa?.nomeCaixa || caixa?.titulo || caixa?.id || "").trim();
}

export function gerarIdCaixaQr(igrejaId = "") {
  const sufixoIgreja = String(igrejaId || "QR")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(-4)
    .toUpperCase();
  const agora = new Date();
  const stamp = agora.toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `CAIXA-${stamp}-${sufixoIgreja || "GERAL"}-${rand}`;
}

export function gerarPayloadPix({
  valor = 0,
  chavePix = "",
  nomeRecebedor = "",
  cidade = "",
  txid = "QR1",
  configPix = null,
}) {
  const chave = String(chavePix || configPix?.chavePix || "").trim();
  if (!chave) {
    throw new Error(
    "Configure a chave Pix da igreja em Configurações antes de gerar o QR."
  );
  }

  const nomeLimpo = limparTextoPix(
    nomeRecebedor || configPix?.nomeRecebedor,
    25,
    "IGREJA"
  );
  const cidadeLimpa = limparTextoPix(
    cidade || configPix?.cidade,
    15,
    "SAO PAULO"
  );
  const txidLimpo = limparTextoPix(txid, 25, "QR1").replace(/\s+/g, "");

  const gui = tlv("00", "br.gov.bcb.pix");
  const chaveTlv = tlv("01", chave);
  const merchantAccountInfo = tlv("26", `${gui}${chaveTlv}`);

  const payloadFormatIndicator = tlv("00", "01");
  const merchantCategoryCode = tlv("52", "0000");
  const transactionCurrency = tlv("53", "986");

  const valorNum = Number(valor) || 0;
  const transactionAmount =
    valorNum > 0 ? tlv("54", valorNum.toFixed(2)) : "";

  const countryCode = tlv("58", "BR");
  const merchantName = tlv("59", nomeLimpo);
  const merchantCity = tlv("60", cidadeLimpa);
  const additionalDataField = tlv("62", tlv("05", txidLimpo || "QR1"));

  const semCrc = `${payloadFormatIndicator}${merchantAccountInfo}${merchantCategoryCode}${transactionCurrency}${transactionAmount}${countryCode}${merchantName}${merchantCity}${additionalDataField}6304`;
  const crc = crc16Ccitt(semCrc);

  return `${semCrc}${crc}`;
}

export async function listarProdutosQr(igrejaId) {
  if (!igrejaId) return [];
  const q = query(
    collection(db, "produtosQr"),
    where("igrejaId", "==", igrejaId),
    limit(100)
  );
  const snap = await getDocs(q);
  const itens = snap.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  }));
  return itens.sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0));
}

export async function criarProdutoQr({
  igrejaId,
  igrejaNome = "",
  qrId = "",
  nome,
  preco,
}) {
  const nomeLimpo = String(nome || "").trim();
  const precoNum = Number(preco);

  if (!igrejaId) {
    throw new Error("Igreja do acesso QR não identificada.");
  }
  if (!nomeLimpo) {
    throw new Error("Informe o nome do produto.");
  }
  if (!Number.isFinite(precoNum) || precoNum <= 0) {
    throw new Error("Informe um preço válido maior que zero.");
  }

  const agora = Date.now();
  const docRef = await addDoc(collection(db, "produtosQr"), {
    igrejaId,
    igrejaNome,
    qrId,
    nome: nomeLimpo,
    preco: Number(precoNum.toFixed(2)),
    ativo: true,
    criadoEm: agora,
  });

  return {
    id: docRef.id,
    igrejaId,
    igrejaNome,
    qrId,
    nome: nomeLimpo,
    preco: Number(precoNum.toFixed(2)),
    ativo: true,
    criadoEm: agora,
  };
}

export async function excluirProdutoQr(produtoId) {
  if (!produtoId) return;
  await deleteDoc(doc(db, "produtosQr", produtoId));
}

export async function buscarCaixaAbertoQr({ igrejaId, caixaIdPreferencial = "" }) {
  if (!igrejaId) return null;

  if (caixaIdPreferencial) {
    const refPref = doc(db, "caixasQr", caixaIdPreferencial);
    const snapPref = await getDoc(refPref);
    if (
      snapPref.exists() &&
      snapPref.data()?.status === STATUS_CAIXA_ABERTO
    ) {
      return { id: snapPref.id, ...snapPref.data() };
    }
  }

  const q = query(
    collection(db, "caixasQr"),
    where("igrejaId", "==", igrejaId),
    where("status", "==", STATUS_CAIXA_ABERTO),
    limit(10)
  );
  const snap = await getDocs(q);
  if (snap.empty) return null;

  const ordenados = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((c) => c.status === STATUS_CAIXA_ABERTO)
    .sort((a, b) => (b.abertoEm || 0) - (a.abertoEm || 0));
  return ordenados[0] || null;
}

export async function obterOuCriarCaixaAberto({
  igrejaId,
  igrejaNome = "",
  qrId = "",
  caixaIdPreferencial = "",
}) {
  if (!igrejaId) return null;

  const pendencias = await listarCaixasPendentesAprovacaoQr(igrejaId);
  if (pendencias.length > 0) {
    throw new Error(
      "Existe um caixa fechado aguardando aprovação do tesoureiro ou admin. Aguarde a baixa para continuar."
    );
  }

  if (caixaIdPreferencial) {
    const snapPref = await getDoc(doc(db, "caixasQr", caixaIdPreferencial));
    if (snapPref.exists()) {
      const dadosPref = snapPref.data() || {};
      if (dadosPref.status === STATUS_CAIXA_ABERTO) {
        return { id: snapPref.id, ...dadosPref };
      }
      if (
        dadosPref.status === STATUS_CAIXA_AGUARDANDO_APROVACAO ||
        dadosPref.status === "aprovado" ||
        dadosPref.status === "rejeitado"
      ) {
        throw new Error(
          "Este caixa já foi encerrado e aguarda ou concluiu a aprovação do tesoureiro ou admin."
        );
      }
    }
  }

  const existente = await buscarCaixaAbertoQr({ igrejaId });
  if (existente && existente.status === STATUS_CAIXA_ABERTO) {
    return existente;
  }

  const novoId = gerarIdCaixaQr(igrejaId);
  const agora = Date.now();
  const novoCaixa = {
    igrejaId,
    igrejaNome,
    qrId,
    status: STATUS_CAIXA_ABERTO,
    abertoEm: agora,
    fechadoEm: null,
    lancamentosEspecie: [],
    lancamentosPix: [],
    lancamentosDepois: [],
    totalEspecie: 0,
    totalPix: 0,
    totalDepois: 0,
    totalGeral: 0,
  };

  await setDoc(doc(db, "caixasQr", novoId), novoCaixa);
  return { id: novoId, ...novoCaixa };
}

export async function registrarVendaNoCaixaQr({
  igrejaId,
  igrejaNome = "",
  qrId = "",
  caixaId = "",
  itensCesta = [],
  total = 0,
  formaPagamento = "especie",
  nomeComprador = "",
}) {
  const totalNum = Number(total);
  if (!igrejaId) {
    throw new Error("Igreja não identificada para registrar a venda.");
  }
  if (!Array.isArray(itensCesta) || itensCesta.length === 0) {
    throw new Error("Adicione pelo menos um produto na cesta.");
  }
  if (!Number.isFinite(totalNum) || totalNum <= 0) {
    throw new Error("O valor total deve ser maior que zero.");
  }

  const compradorLimpo = String(nomeComprador || "").trim();
  if (formaPagamento === "depois" && !compradorLimpo) {
    throw new Error(
      "Informe o nome do comprador para registrar como Pagar Depois."
    );
  }

  const caixaAtual = await obterOuCriarCaixaAberto({
    igrejaId,
    igrejaNome,
    qrId,
    caixaIdPreferencial: caixaId,
  });

  if (!caixaAtual || caixaAtual.status !== STATUS_CAIXA_ABERTO) {
    throw new Error(
      "Não é possível lançar vendas em um caixa fechado aguardando aprovação."
    );
  }

  const valorArredondado = Number(totalNum.toFixed(2));
  const agora = Date.now();

  const resumoItens = itensCesta.map((entry) => ({
    produtoId: entry.produto.id,
    nome: entry.produto.nome,
    precoUnitario: Number(entry.produto.preco) || 0,
    quantidade: Number(entry.quantidade) || 1,
    subtotal: Number(
      (
        (Number(entry.produto.preco) || 0) * (Number(entry.quantidade) || 1)
      ).toFixed(2)
    ),
  }));

  const lancamento = {
    id: `LANC-${agora}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
    formaPagamento,
    nomeComprador: formaPagamento === "depois" ? compradorLimpo : null,
    itens: resumoItens,
    total: valorArredondado,
    criadoEm: agora,
  };

  const campoArray =
    formaPagamento === "pix"
      ? "lancamentosPix"
      : formaPagamento === "depois"
      ? "lancamentosDepois"
      : "lancamentosEspecie";

  const campoTotal =
    formaPagamento === "pix"
      ? "totalPix"
      : formaPagamento === "depois"
      ? "totalDepois"
      : "totalEspecie";

  const caixaRef = doc(db, "caixasQr", caixaAtual.id);
  await updateDoc(caixaRef, {
    [campoArray]: arrayUnion(lancamento),
    [campoTotal]: increment(valorArredondado),
    totalGeral: increment(valorArredondado),
    atualizadoEm: agora,
  });

  const snapAtualizado = await getDoc(caixaRef);
  return {
    caixaId: caixaAtual.id,
    lancamento,
    caixa: snapAtualizado.exists()
      ? { id: snapAtualizado.id, ...snapAtualizado.data() }
      : null,
  };
}

export async function fecharVendaCaixaQr({
  igrejaId,
  igrejaNome,
  qrId,
  caixaAberto,
  idExplicitado = "",
  caixaIdAtual = "",
  itensCesta = [],
  total = 0,
  formaPagamento = "especie",
  nomeComprador = "",
  nomeCaixaExibicao = "Caixa",
}) {
  const compradorTrim = String(nomeComprador || "").trim();
  const itensNormalizados = itensCesta.map((entry) => ({
    ...entry,
    produto: entry.produto?.avulso
      ? { ...entry.produto, id: "avulso", nome: "Valor avulso" }
      : entry.produto,
  }));

  const idPreferencialValido =
    caixaAberto && caixaAberto.status === STATUS_CAIXA_ABERTO
      ? caixaAberto.id
      : "";

  const caixaGarantido = await obterOuCriarCaixaAberto({
    igrejaId,
    igrejaNome,
    qrId,
    caixaIdPreferencial: idPreferencialValido,
  });

  const resultado = await registrarVendaNoCaixaQr({
    igrejaId,
    igrejaNome,
    qrId,
    caixaId: caixaGarantido?.id || "",
    itensCesta: itensNormalizados,
    total,
    formaPagamento,
    nomeComprador: formaPagamento === "depois" ? compradorTrim : "",
  });

  const baseAnterior =
    caixaAberto && caixaAberto.status === STATUS_CAIXA_ABERTO
      ? caixaAberto
      : caixaGarantido || {};
  const totalAnterior = Number(baseAnterior.totalGeral || 0);
  const caixaRetornado = resultado?.caixa;
  const totalRetornado = Number(caixaRetornado?.totalGeral || 0);

  const caixaAtualizado =
    caixaRetornado && totalRetornado > totalAnterior
      ? { ...caixaRetornado, status: STATUS_CAIXA_ABERTO }
      : {
          ...baseAnterior,
          ...(caixaRetornado || {}),
          id: caixaRetornado?.id || caixaGarantido?.id || baseAnterior.id,
          status: STATUS_CAIXA_ABERTO,
          totalEspecie: arredondarDois(
            Number(baseAnterior.totalEspecie || 0) +
              (formaPagamento === "especie" ? total : 0)
          ),
          totalPix: arredondarDois(
            Number(baseAnterior.totalPix || 0) +
              (formaPagamento === "pix" ? total : 0)
          ),
          totalDepois: arredondarDois(
            Number(baseAnterior.totalDepois || 0) +
              (formaPagamento === "depois" ? total : 0)
          ),
          totalGeral: arredondarDois(totalAnterior + total),
        };

  const formaLabel =
    formaPagamento === "pix"
      ? "PIX"
      : formaPagamento === "depois"
      ? `Pagar Depois · ${compradorTrim}`
      : "Espécie";

  return {
    caixaAtualizado,
    mensagemConfirmacao: `${formatarMoedaBr(total)} (${formaLabel}).`,
  };
}

export async function encerrarCaixaParaAprovacaoQr({
  caixaAberto,
  caixaIdAtual = "",
  igrejaId = "",
  igrejaNome = "",
  qrId = "",
  nomeCaixaPadrao = "Caixa Vendas",
  chaveCache = "",
  chaveAtiva = "",
  encerradoPorUid = null,
  encerradoPorNome = null,
}) {
  const idAlvo = String(caixaAberto?.id || caixaIdAtual || "").trim();
  if (!idAlvo || !db) {
    throw new Error("Não há caixa aberto com lançamentos para encerrar.");
  }

  const refCaixa = doc(db, "caixasQr", idAlvo);
  const snapAtual = await getDoc(refCaixa);
  if (snapAtual.exists() && snapAtual.data()?.status !== STATUS_CAIXA_ABERTO) {
    throw new Error("Este caixa já foi encerrado.");
  }

  const dadosAtuais = snapAtual.exists()
    ? { id: snapAtual.id, ...snapAtual.data() }
    : { id: idAlvo, ...(caixaAberto || {}) };

  const totalEspecie = somarListaLancamentos(dadosAtuais.lancamentosEspecie);
  const totalPix = somarListaLancamentos(dadosAtuais.lancamentosPix);
  const totalDepois = somarListaLancamentos(dadosAtuais.lancamentosDepois);
  const totalGeral = arredondarDois(totalEspecie + totalPix + totalDepois);

  if (totalGeral <= 0) {
    throw new Error("Adicione ao menos um lançamento antes de fechar o caixa.");
  }

  const agora = Date.now();
  const payloadEncerramento = {
    igrejaId: dadosAtuais.igrejaId || igrejaId,
    igrejaNome: dadosAtuais.igrejaNome || igrejaNome,
    qrId: dadosAtuais.qrId || qrId || "",
    nomeCaixa: nomeCaixaPadrao,
    status: STATUS_CAIXA_AGUARDANDO_APROVACAO,
    fechadoEm: agora,
    encerradoEm: agora,
    encerradoPorUid: encerradoPorUid || null,
    encerradoPorNome: encerradoPorNome || null,
    totalEspecie,
    totalPix,
    totalDepois,
    totalGeral,
    atualizadoEm: agora,
  };

  await updateDoc(refCaixa, payloadEncerramento);
  await limparCacheCaixaQr({ chaveCache, chaveAtiva });

  return {
    caixaEncerrado: {
      ...dadosAtuais,
      ...payloadEncerramento,
    },
  };
}

export async function listarCaixasPendentesAprovacaoQr(igrejaId) {
  if (!igrejaId) return [];

  const q = query(
    collection(db, "caixasQr"),
    where("igrejaId", "==", igrejaId),
    where("status", "==", STATUS_CAIXA_AGUARDANDO_APROVACAO),
    limit(20)
  );
  const snap = await getDocs(q);
  if (snap.empty) return [];

  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((c) => caixaPossuiLancamentosParaAprovacao(c))
    .sort(
      (a, b) =>
        (b.encerradoEm || b.atualizadoEm || b.abertoEm || 0) -
        (a.encerradoEm || a.atualizadoEm || a.abertoEm || 0)
    );
}

export async function buscarCaixaPendenteAprovacaoQr(igrejaId) {
  const candidatos = await listarCaixasPendentesAprovacaoQr(igrejaId);
  return candidatos[0] || null;
}

export async function aprovarOuRejeitarCaixaQr({
  caixa,
  acao = "confirmar",
  userId = null,
}) {
  if (!caixa?.id || !caixa?.igrejaId) {
    throw new Error("Caixa inválido para aprovação.");
  }

  const agora = Date.now();
  const caixaRef = doc(db, "caixasQr", caixa.id);

  if (acao === "rejeitar") {
    // CORREÇÃO 7 — a rejeição verifica o status dentro da transação:
    // um caixa já aprovado não pode mais ser excluído, e rejeitar um
    // caixa que já foi excluído não dá erro (idempotente).
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(caixaRef);
      if (!snap.exists()) {
        return { status: "rejeitado", totalConfirmado: 0, qtdDepois: 0 };
      }
      if (snap.data()?.status === "aprovado") {
        throw new Error("Caixa já aprovado e lançado no financeiro.");
      }
      tx.delete(caixaRef);
      return { status: "rejeitado", totalConfirmado: 0, qtdDepois: 0 };
    });
  }

  const dataHoje = new Date(agora);
  const dataHojeTs = tsDoDia(dataHoje);
  const dataPrazo30Dias = new Date(
    dataHoje.getFullYear(),
    dataHoje.getMonth(),
    dataHoje.getDate() + PRAZO_DEPOIS_DIAS
  );
  const dataPrazo30DiasTs = tsDoDia(dataPrazo30Dias);

  // Nome resolvido ANTES da transação (lê `acessosQr`, fora dela).
  const nomeRefCaixa = await resolverNomeCaixaLiberacaoQr(caixa);

  // CORREÇÃO 7 — a aprovação inteira (lançamento de entrada, contas
  // "A receber" e marcação do caixa como aprovado) acontece numa única
  // transação, lendo o status atual do caixa dentro dela: aprovar o
  // mesmo caixa duas vezes não duplica os lançamentos — a segunda
  // chamada só devolve o resultado da primeira, sem escrever nada.
  return await runTransaction(db, async (tx) => {
    const snap = await tx.get(caixaRef);
    if (!snap.exists()) {
      throw new Error("Caixa não encontrado para aprovação.");
    }

    const dados = snap.data() || {};

    if (dados.status === "aprovado") {
      const totalJa = arredondarDois(
        arredondarDois(dados.totalEspecie) + arredondarDois(dados.totalPix)
      );
      const qtdDepoisJa = (
        Array.isArray(dados.lancamentosDepois) ? dados.lancamentosDepois : []
      ).filter((l) => arredondarDois(l?.total) > 0).length;
      return {
        status: "aprovado",
        totalConfirmado: totalJa,
        qtdDepois: qtdDepoisJa,
        jaAprovado: true,
      };
    }

    if (dados.status !== STATUS_CAIXA_AGUARDANDO_APROVACAO) {
      throw new Error("Caixa não está aguardando aprovação.");
    }

    // Totais lidos do documento atualizado do banco, não do objeto
    // recebido (que pode estar desatualizado).
    const totalEspecie = arredondarDois(dados.totalEspecie);
    const totalPix = arredondarDois(dados.totalPix);
    const totalConfirmado = arredondarDois(totalEspecie + totalPix);
    const lancamentosDepois = Array.isArray(dados.lancamentosDepois)
      ? dados.lancamentosDepois
      : [];

    if (totalConfirmado > 0) {
      const detalhesForma = [
        totalEspecie > 0
          ? `Espécie ${totalEspecie.toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            })}`
          : null,
        totalPix > 0
          ? `PIX ${totalPix.toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            })}`
          : null,
      ]
        .filter(Boolean)
        .join(" + ");

      tx.set(doc(collection(db, "registros")), {
        igrejaId: dados.igrejaId || caixa.igrejaId,
        idUsuario: userId,
        tipoMovimento: "entrada",
        tipo: "Vendas",
        descricao: `Fechamento de ${nomeRefCaixa}`,
        observacao: `${detalhesForma}`,
        valorTotal: totalConfirmado,
        valorRecebidoTotal: totalConfirmado,
        valoresRecebidos: [
          {
            id: `cx_${caixa.id}_${agora}`,
            valor: totalConfirmado,
            data: dataHojeTs,
          },
        ],
        status: "quitada",
        origemCaixaQrId: caixa.id,
        data: dataHojeTs,
        reg: agora,
        createdAt: agora,
      });
    }

    let qtdDepoisCriados = 0;
    for (let idx = 0; idx < lancamentosDepois.length; idx++) {
      const lanc = lancamentosDepois[idx] || {};
      const valorLanc = arredondarDois(lanc.total);
      if (valorLanc <= 0) continue;

      const comprador = String(lanc.nomeComprador || "Comprador").trim();
      const resumoItens =
        Array.isArray(lanc.itens) && lanc.itens.length > 0
          ? lanc.itens.map((it) => `${it.quantidade || 1}x ${it.nome}`).join(", ")
          : "Venda caixa QR";

      const tsItem = agora + idx + 1;
      tx.set(doc(collection(db, "registros")), {
        igrejaId: dados.igrejaId || caixa.igrejaId,
        idUsuario: userId,
        tipoMovimento: "entrada",
        tipo: "A receber",
        descricao: `${comprador} · ${resumoItens}`,
        nomeComprador: comprador,
        valorTotal: valorLanc,
        valorRecebidoTotal: 0,
        valoresRecebidos: [],
        status: "aberta",
        origemCaixaQrId: caixa.id,
        origemLancamentoId: lanc.id || null,
        data: dataPrazo30DiasTs,
        reg: tsItem,
        createdAt: tsItem,
      });
      qtdDepoisCriados += 1;
    }

    tx.update(caixaRef, {
      status: "aprovado",
      aprovadoEm: agora,
      aprovadoPor: userId,
      atualizadoEm: agora,
    });

    return {
      status: "aprovado",
      totalConfirmado,
      qtdDepois: qtdDepoisCriados,
    };
  });
}
