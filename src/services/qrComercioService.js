// src/services/qrComercioService.js
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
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
import { db } from "../firebaseConnection";
import { tsDoDia } from "../utils/financeiro";

export const CONFIG_PIX_TESTE = {
  chavePix: "saints.gestor@gmail.com",
  nomeRecebedor: "IGREJA BATISTA NO PSH",
  cidade: "TERESINA",
  descricaoPadrao: "VENDAS IGREJA",
};

const PRAZO_DEPOIS_DIAS = 30;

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

function arredondarDois(valor) {
  return Math.round((Number(valor) || 0) * 100) / 100;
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
  chavePix = CONFIG_PIX_TESTE.chavePix,
  nomeRecebedor = CONFIG_PIX_TESTE.nomeRecebedor,
  cidade = CONFIG_PIX_TESTE.cidade,
  txid = "QR1",
  configPix = CONFIG_PIX_TESTE,
}) {
  const chave = String(chavePix || configPix?.chavePix || "").trim();
  if (!chave) {
    throw new Error("Chave Pix de teste não configurada.");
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
    if (snapPref.exists() && snapPref.data()?.status === "aberto") {
      return { id: snapPref.id, ...snapPref.data() };
    }
  }

  const q = query(
    collection(db, "caixasQr"),
    where("igrejaId", "==", igrejaId),
    where("status", "==", "aberto"),
    limit(10)
  );
  const snap = await getDocs(q);
  if (snap.empty) return null;

  const ordenados = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.abertoEm || 0) - (a.abertoEm || 0));
  return ordenados[0];
}

export async function obterOuCriarCaixaAberto({
  igrejaId,
  igrejaNome = "",
  qrId = "",
  caixaIdPreferencial = "",
}) {
  if (!igrejaId) return null;

  const existente = await buscarCaixaAbertoQr({
    igrejaId,
    caixaIdPreferencial,
  });
  if (existente) {
    return existente;
  }

  const novoId = caixaIdPreferencial || gerarIdCaixaQr(igrejaId);
  const agora = Date.now();
  const novoCaixa = {
    igrejaId,
    igrejaNome,
    qrId,
    status: "aberto",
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

export async function listarCaixasPendentesAprovacaoQr(igrejaId) {
  if (!igrejaId) return [];

  const q = query(
    collection(db, "caixasQr"),
    where("igrejaId", "==", igrejaId),
    where("status", "==", "aberto"),
    limit(20)
  );
  const snap = await getDocs(q);
  if (snap.empty) return [];

  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((c) => arredondarDois(c.totalGeral) > 0)
    .sort(
      (a, b) =>
        (b.atualizadoEm || b.abertoEm || 0) - (a.atualizadoEm || a.abertoEm || 0)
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
    await updateDoc(caixaRef, {
      status: "rejeitado",
      rejeitadoEm: agora,
      rejeitadoPor: userId,
      atualizadoEm: agora,
    });
    return { status: "rejeitado", totalConfirmado: 0, qtdDepois: 0 };
  }

  const totalEspecie = arredondarDois(caixa.totalEspecie);
  const totalPix = arredondarDois(caixa.totalPix);
  const totalConfirmado = arredondarDois(totalEspecie + totalPix);
  const lancamentosDepois = Array.isArray(caixa.lancamentosDepois)
    ? caixa.lancamentosDepois
    : [];

  const dataHoje = new Date(agora);
  const dataHojeTs = tsDoDia(dataHoje);
  const dataPrazo30Dias = new Date(
    dataHoje.getFullYear(),
    dataHoje.getMonth(),
    dataHoje.getDate() + PRAZO_DEPOIS_DIAS
  );
  const dataPrazo30DiasTs = tsDoDia(dataPrazo30Dias);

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

    const nomeRefCaixa = await resolverNomeCaixaLiberacaoQr(caixa);

    await addDoc(collection(db, "registros"), {
      igrejaId: caixa.igrejaId,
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
    await addDoc(collection(db, "registros"), {
      igrejaId: caixa.igrejaId,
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

  await updateDoc(caixaRef, {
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
}