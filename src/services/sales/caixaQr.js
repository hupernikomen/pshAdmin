// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/sales_srv.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `sales_srv.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "../../firebaseConnection";
import { criarQrAcesso12h } from "../qrAcessoService";
import { arred } from "../../utils/money";
import {
  CHAVE_CAIXA_ATIVA,
  CHAVE_CAIXA_CACHE,
  CHAVE_CONFIG_CAIXA_QR,
  STATUS_CAIXA_ABERTO,
  STATUS_CAIXA_AGUARDANDO_APROVACAO,
} from "./caixaQrConstantes";
import { formatarMoedaBr } from "./formatacaoVendas";
import {
  caixaPossuiLancamentos,
  caixaPossuiLancamentosParaAprovacao,
  normalizarColecaoLancamento,
  removerItemDeColecao,
  somarListaLancamentos,
} from "./lancamentosCaixa";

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
          totalEspecie: arred(
            Number(baseAnterior.totalEspecie || 0) +
              (formaPagamento === "especie" ? total : 0)
          ),
          totalPix: arred(
            Number(baseAnterior.totalPix || 0) +
              (formaPagamento === "pix" ? total : 0)
          ),
          totalDepois: arred(
            Number(baseAnterior.totalDepois || 0) +
              (formaPagamento === "depois" ? total : 0)
          ),
          totalGeral: arred(totalAnterior + total),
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
  const totalGeral = arred(totalEspecie + totalPix + totalDepois);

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
