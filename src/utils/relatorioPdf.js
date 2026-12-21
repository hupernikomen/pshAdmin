// src/utils/relatorioPdf.js
import { Platform } from "react-native";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import RNFS from "react-native-fs";
import Share from "react-native-share";
import { isDizimo } from "../services/dizimosService";
import { isMovimentoDizimo } from "../domain/dizimosRegras";
import { agruparParcelamentosPorMeses } from "../domain/despesasFuturasRegras";
import {
  classificarGrupoEntrada,
  classificarCategoriaSaida,
  mapearDizimosPorMeses,
} from "../domain/relatorioRegras";
import { chaveMes, indiceMesChave } from "../domain/chaveMes";
// CORREÇÃO 27 — MESES_CURTO vivia copiado aqui e em
// componentes/SeletorMesAno.js; MESES vem da mesma lista única.
import { MESES, MESES_CURTO } from "../constants/meses";

// Paleta inteiramente em Preto e Branco / Tons de Cinza
const C = {
  ink: rgb(0.12, 0.16, 0.2),
  muted: rgb(0.55, 0.58, 0.62),
  line: rgb(0.9, 0.91, 0.92),
  card: rgb(0.96, 0.965, 0.97),
  black: rgb(0.12, 0.16, 0.2),
};

function safe(t) {
  return String(t ?? "")
    .replace(/\u2013|\u2014/g, "-")
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201c|\u201d/g, '"')
    .replace(/\u2026/g, "...");
}

function normalizarBuscaMes(texto) {
  return String(texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function valorEntrada(item) {
  return Number(item.valorRecebidoTotal) || 0;
}

function valorSaida(item) {
  return Number(item.valorPagoTotal) || 0;
}

function diaDoRegistro(ts) {
  const n = Number(ts) || 0;
  if (!n) return "--";
  const d = new Date(n);
  if (isNaN(d.getTime())) return "--";
  return String(d.getDate()).padStart(2, "0");
}

function labelMovimento(item) {
  const desc = String(item.descricao || "").trim();
  if (desc) return desc;
  return String(item.tipo || "Movimento");
}

function valorMovimento(item) {
  if (item.tipoMovimento === "entrada") return valorEntrada(item);
  if (item.tipoMovimento === "saida") return valorSaida(item);
  return 0;
}

function moneyComSinal(fmt, v, tipo = "pos") {
  const num = Number(v) || 0;
  const textoFormatado = fmt.format(Math.abs(num));
  if (tipo === "neg" || num < 0) {
    return `- ${textoFormatado}`;
  }
  return `+ ${textoFormatado}`;
}

function valSemCifrao(fmt, v) {
  return fmt.format(Number(v) || 0);
}

function obterDataInicialDoPeriodo(labelPeriodo) {
  const agora = new Date();
  const matchAno = String(labelPeriodo || "").match(/\b(19|20)\d{2}\b/);
  const ano = matchAno ? parseInt(matchAno[0], 10) : agora.getFullYear();

  if (!labelPeriodo) {
    return { ano, mes: agora.getMonth() };
  }

  const texto = normalizarBuscaMes(labelPeriodo);

  // CORREÇÃO 27 — antes estas duas tabelas repetiam os nomes dos meses
  // (por extenso e abreviados, sem acento e em minúsculo, para casar com
  // o texto normalizado do período). Agora derivam da lista única de
  // constants/meses.js: os padrões gerados são idênticos aos literais
  // antigos (ex.: "Março" -> /\bmarco\b/, "Mar" -> /\bmar\b/).
  const mesesPorExtenso = MESES.map((nome, indice) => ({
    indice,
    padrao: new RegExp(`\\b${normalizarBuscaMes(nome)}\\b`),
  }));

  for (const item of mesesPorExtenso) {
    if (item.padrao.test(texto)) {
      return { ano, mes: item.indice };
    }
  }

  const mesesAbreviados = MESES_CURTO.map((nome, indice) => ({
    indice,
    padrao: new RegExp(`\\b${normalizarBuscaMes(nome)}\\b`),
  }));

  for (const item of mesesAbreviados) {
    if (item.padrao.test(texto)) {
      return { ano, mes: item.indice };
    }
  }

  return { ano, mes: agora.getMonth() };
}

function base64ToUint8Array(base64) {
  const binary =
    typeof atob === "function"
      ? atob(base64)
      : Buffer.from(base64, "base64").toString("binary");
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Conversão inversa de base64ToUint8Array, em JS puro (sem depender de
// btoa/atob/Buffer, que nem sempre existem no Hermes): transforma os
// bytes do PDF em base64 para o RNFS.writeFile.
const BASE64_ALFABETO =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function uint8ArrayToBase64(bytes) {
  let resultado = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplo = (b0 << 16) | (b1 << 8) | b2;
    resultado += BASE64_ALFABETO[(triplo >> 18) & 63];
    resultado += BASE64_ALFABETO[(triplo >> 12) & 63];
    resultado +=
      i + 1 < bytes.length ? BASE64_ALFABETO[(triplo >> 6) & 63] : "=";
    resultado += i + 2 < bytes.length ? BASE64_ALFABETO[triplo & 63] : "=";
  }
  return resultado;
}

async function embedUmaFonteAndroid(pdfDoc, nomeArquivo) {
  const relative = `fonts/${nomeArquivo}`;
  const b64 = await RNFS.readFileAssets(relative, "base64");
  if (!b64 || b64.length < 50) {
    throw new Error(`Arquivo inválido: ${relative}`);
  }
  const bytes = base64ToUint8Array(b64);
  return pdfDoc.embedFont(bytes, { subset: false });
}

async function embedUmaFonteIos(pdfDoc, nomeArquivo) {
  const candidatos = [
    `${RNFS.MainBundlePath}/fonts/${nomeArquivo}`,
    `${RNFS.MainBundlePath}/${nomeArquivo}`,
  ];
  for (const path of candidatos) {
    if (await RNFS.exists(path)) {
      const b64 = await RNFS.readFile(path, "base64");
      return pdfDoc.embedFont(base64ToUint8Array(b64), { subset: false });
    }
  }
  throw new Error(`Fonte iOS não encontrada: ${nomeArquivo}`);
}

async function embedUmaFonte(pdfDoc, nomeArquivo) {
  if (Platform.OS === "android") {
    return embedUmaFonteAndroid(pdfDoc, nomeArquivo);
  }
  return embedUmaFonteIos(pdfDoc, nomeArquivo);
}

async function carregarFontes(pdfDoc) {
  let font;
  try {
    font = await embedUmaFonte(pdfDoc, "Roboto-Regular.ttf");
  } catch (e) {
    const h = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const hb = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    return { font: h, fontMedium: hb, fontBold: hb };
  }

  let fontMedium = font;
  try {
    fontMedium = await embedUmaFonte(pdfDoc, "Roboto-Medium.ttf");
  } catch (e) {}

  let fontBold = fontMedium;
  try {
    fontBold = await embedUmaFonte(pdfDoc, "Roboto-Bold.ttf");
  } catch (e) {}

  return { font, fontMedium, fontBold };
}

function usuarioCancelouShare(err) {
  const msg = String(err?.message || err || "").toLowerCase();
  return (
    err?.userCancelled === true ||
    msg.includes("cancel") ||
    msg.includes("dismiss")
  );
}

// Gera o PDF do relatório mensal e devolve os bytes (Uint8Array), sem
// escrever arquivo nem abrir o Share. Usado pela partilha por QR, que
// junta os PDFs de vários meses num único documento antes de enviar.
export async function gerarRelatorioPDFBytes({
  nomeIgreja,
  labelPeriodo,
  resumo,
  historicoPeriodo,
  dadosFinancas,
  caixinhasList = [],
  formatoMoeda,
  nomeTesoureiro,
  ocultarNomesDoadores = true,
}) {
  const pdfDoc = await PDFDocument.create();
  const { font, fontMedium, fontBold } = await carregarFontes(pdfDoc);

  const pageWidth = 595;
  const pageHeight = 842;
  const margin = 36;
  const gapCol = 24;
  const colRightW = 165;
  const colLeftW = pageWidth - margin * 2 - gapCol - colRightW;
  const xLeft = margin;
  const xRight = margin + colLeftW + gapCol;
  const contentWidth = pageWidth - margin * 2;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let yLeft = pageHeight - margin;
  let yRight = pageHeight - margin;

  const pagesRef = () => pdfDoc.getPages();

  const headerTop = pageHeight - 20;
  const headerH = 50;
  const headerBottom = headerTop - headerH;

  page.drawLine({
    start: { x: margin, y: headerBottom - 5 },
    end: { x: pageWidth - margin, y: headerBottom - 5 },
    thickness: 0.6,
    color: C.line,
  });

  const headerPadX = margin;
  const leftBlockW = contentWidth * 0.58;
  const rightBlockX = headerPadX + leftBlockW + 12;
  const rightBlockW = contentWidth - leftBlockW - 12;

  let yH = headerTop - 6;
  page.drawText(safe("App Tig · Tesouraria Igrejas"), {
    x: headerPadX,
    y: yH,
    size: 8,
    font: fontMedium,
    color: C.muted,
    maxWidth: leftBlockW,
  });
  yH -= 16;
  page.drawText(safe(nomeIgreja || "Tesouraria"), {
    x: headerPadX,
    y: yH,
    size: 14,
    font: fontBold,
    color: C.ink,
    maxWidth: leftBlockW,
  });

  const periodoTxt = safe(labelPeriodo || "Período não informado");
  const tesoureiroTxt = safe(
    nomeTesoureiro ? `Emitido por ${nomeTesoureiro}` : "Emitido pelo app"
  );

  const drawRightLine = (text, size, fnt, color, y) => {
    const w = fnt.widthOfTextAtSize(text, size);
    page.drawText(text, {
      x: rightBlockX + rightBlockW - w,
      y,
      size,
      font: fnt,
      color,
    });
  };

  let yR = headerTop - 10;
  drawRightLine(periodoTxt, 9, fontBold, C.ink, yR);
  yR -= 14;
  drawRightLine(tesoureiroTxt, 8, fontMedium, C.muted, yR);

  const contentTop = headerBottom - 16;
  yLeft = contentTop;
  yRight = contentTop;

  const drawVLine = (p, topY) => {
    p.drawLine({
      start: { x: xRight - gapCol / 2, y: margin + 20 },
      end: { x: xRight - gapCol / 2, y: topY },
      thickness: 0.5,
      color: C.line,
    });
  };

  drawVLine(page, contentTop + 4);

  const novaPagina = () => {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    yLeft = pageHeight - margin;
    yRight = pageHeight - margin;
    drawVLine(page, pageHeight - margin);
  };

  const ensureLeft = (h) => {
    if (yLeft - h < margin + 28) novaPagina();
  };

  const sectionLeft = (titulo) => {
    ensureLeft(40);
    yLeft -= 12;

    page.drawText(safe(titulo), {
      x: xLeft,
      y: yLeft,
      size: 10,
      font: fontBold,
      color: C.ink,
    });
    yLeft -= 8;

    page.drawLine({
      start: { x: xLeft, y: yLeft },
      end: { x: xLeft + colLeftW, y: yLeft },
      thickness: 0.5,
      color: C.line,
    });
    yLeft -= 14;
  };

  const desenharObs = (textoObs, espacoTopo = 6) => {
    const obsMaxW = colLeftW * 0.8;
    const obsSize = 7;
    const lineH = 9.5;
    const palavras = safe(textoObs).split(/\s+/).filter(Boolean);
    const linhas = [];
    let linhaAtual = "";

    palavras.forEach((palavra) => {
      const teste = linhaAtual ? `${linhaAtual} ${palavra}` : palavra;
      if (font.widthOfTextAtSize(teste, obsSize) <= obsMaxW) {
        linhaAtual = teste;
      } else {
        if (linhaAtual) linhas.push(linhaAtual);
        linhaAtual = palavra;
      }
    });
    if (linhaAtual) linhas.push(linhaAtual);

    yLeft -= espacoTopo;
    ensureLeft(linhas.length * lineH + 8);

    linhas.forEach((linha, idx) => {
      page.drawText(linha, {
        x: xLeft,
        y: yLeft,
        size: obsSize,
        font,
        color: C.muted,
        maxWidth: obsMaxW,
      });
      if (idx < linhas.length - 1) yLeft -= lineH;
    });

    yLeft -= 14;
  };

  const drawCard = (
    x,
    top,
    w,
    h,
    label,
    valueText,
    valueColor,
    destaque = false
  ) => {
    page.drawRectangle({
      x,
      y: top - h,
      width: w,
      height: h,
      color: C.card,
    });
    page.drawText(safe(label), {
      x: x + 8,
      y: top - 12,
      size: 7,
      font,
      color: C.muted,
    });
    page.drawText(safe(valueText), {
      x: x + 8,
      y: top - 28,
      size: 9.5,
      font: destaque ? fontBold : fontMedium,
      color: valueColor || C.ink,
      maxWidth: w - 10,
    });
  };

  const listaTipo = (titulo, entries, tipoSinal = "pos") => {
    sectionLeft(titulo);
    if (!entries.length) {
      ensureLeft(14);
      page.drawText(safe("Sem dados."), {
        x: xLeft,
        y: yLeft,
        size: 8,
        font,
        color: C.muted,
      });
      yLeft -= 16;
      return;
    }
    entries.forEach(([tipo, total]) => {
      ensureLeft(15);
      page.drawText(safe(String(tipo)), {
        x: xLeft,
        y: yLeft,
        size: 8,
        font,
        color: C.ink,
        maxWidth: colLeftW - 72,
      });
      const val = moneyComSinal(formatoMoeda, total, tipoSinal);
      const vw = fontMedium.widthOfTextAtSize(val, 8);
      page.drawText(val, {
        x: xLeft + colLeftW - vw,
        y: yLeft,
        size: 8,
        font: fontMedium,
        color: C.black,
      });
      yLeft -= 14;
    });
    yLeft -= 8;
  };

  const caixas = Array.isArray(caixinhasList) ? caixinhasList : [];

  // 1. Resultado do período
  sectionLeft("Resultado do período");
  {
    const gap = 3;
    const cardH = 44;
    const cardW = (colLeftW - gap * 3) / 4;
    ensureLeft(cardH + 28);

    const saldoAnt = Number(resumo.saldoAnterior) || 0;
    // CORREÇÃO: o Saldo atual é o saldo total do período
    // (saldo anterior + entradas - saídas), sem subtrair as caixinhas.
    // Os valores reservados continuam sendo detalhados logo abaixo,
    // na seção "Reservas", e já fazem parte deste saldo.
    const saldoAtualBruto = Number(resumo.saldoAtual) || 0;

    const itens = [
      [
        "Saldo anterior",
        moneyComSinal(formatoMoeda, saldoAnt, saldoAnt >= 0 ? "pos" : "neg"),
        C.black,
        false,
      ],
      [
        "Entradas",
        moneyComSinal(formatoMoeda, resumo.entradas, "pos"),
        C.black,
        false,
      ],
      [
        "Saídas",
        moneyComSinal(formatoMoeda, resumo.saidas, "neg"),
        C.black,
        false,
      ],
      [
        "Saldo atual",
        moneyComSinal(
          formatoMoeda,
          saldoAtualBruto,
          saldoAtualBruto >= 0 ? "pos" : "neg"
        ),
        C.black,
        true,
      ],
    ];
    itens.forEach((k, i) => {
      const x = xLeft + i * (cardW + gap);
      drawCard(x, yLeft, cardW, cardH, k[0], k[1], k[2], k[3]);
    });
    yLeft -= cardH;

    desenharObs(
      "Obs.: O saldo atual inclui os valores reservados em Caixinhas e Reservas.",
      12
    );
  }

  // 1.1 Reservas (logo abaixo de Resultado do período)
  sectionLeft("Reservas");
  {
    if (caixas.length === 0) {
      ensureLeft(14);
      page.drawText(safe("Nenhuma caixinha cadastrada."), {
        x: xLeft,
        y: yLeft,
        size: 8,
        font,
        color: C.muted,
      });
      yLeft -= 16;
    } else {
      caixas.forEach((c) => {
        ensureLeft(15);
        const nomeCaixa = safe(c.nome || "Caixinha");
        const valorCaixa = Number(c.valor) || 0;
        const valStr = `+ ${valSemCifrao(formatoMoeda, valorCaixa)}`;

        page.drawText(nomeCaixa, {
          x: xLeft,
          y: yLeft,
          size: 8,
          font,
          color: C.ink,
          maxWidth: colLeftW - 72,
        });

        const vw = fontMedium.widthOfTextAtSize(valStr, 8);
        page.drawText(valStr, {
          x: xLeft + colLeftW - vw,
          y: yLeft,
          size: 8,
          font: fontMedium,
          color: C.black,
        });
        yLeft -= 14;
      });
      yLeft -= 8;
    }
  }

  // 2. Principais Entradas (Top 3 entre Dízimos, Ofertas, Campanhas, Vendas e Outros)
  const totaisEntradaGrupo = {
    dizimos: Number(resumo.dizimos) || 0,
    ofertas: 0,
    campanhas: 0,
    vendas: 0,
    outros: 0,
  };

  let somaClassificadaHistorico = 0;
  (historicoPeriodo || []).forEach((item) => {
    if (item.tipoMovimento !== "entrada") return;
    const val = valorEntrada(item);
    const grupo = classificarGrupoEntrada(item);
    if (grupo === "dizimos") {
      somaClassificadaHistorico += val;
    } else {
      totaisEntradaGrupo[grupo] += val;
    }
  });

  if (totaisEntradaGrupo.dizimos === 0 && somaClassificadaHistorico > 0) {
    totaisEntradaGrupo.dizimos = somaClassificadaHistorico;
  }

  const receitasPeriodo = Number(resumo.entradas) || 0;
  const totalConhecido =
    totaisEntradaGrupo.dizimos +
    totaisEntradaGrupo.ofertas +
    totaisEntradaGrupo.campanhas +
    totaisEntradaGrupo.vendas +
    totaisEntradaGrupo.outros;

  if (receitasPeriodo > totalConhecido) {
    totaisEntradaGrupo.outros += receitasPeriodo - totalConhecido;
  }

  const fmtPct = (v) =>
    `${v.toLocaleString("pt-BR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })}% das entradas`;

  const candidatosEntrada = [
    {
      key: "dizimos",
      nome: "Dízimos",
      subtitulo: null,
      total: totaisEntradaGrupo.dizimos,
    },
    {
      key: "ofertas",
      nome: "Ofertas",
      subtitulo: null,
      total: totaisEntradaGrupo.ofertas,
    },
    {
      key: "campanhas",
      nome: "Campanhas",
      subtitulo: null,
      total: totaisEntradaGrupo.campanhas,
    },
    {
      key: "vendas",
      nome: "Vendas",
      subtitulo: null,
      total: totaisEntradaGrupo.vendas,
    },
    {
      key: "outros",
      nome: "Outros",
      subtitulo: "Doações, etc",
      total: totaisEntradaGrupo.outros,
    },
  ];

  const top3Entradas = candidatosEntrada
    .sort((a, b) => b.total - a.total)
    .slice(0, 3);

  sectionLeft("Principais Entradas");
  {
    top3Entradas.forEach((entradaItem) => {
      const temSubtitulo = Boolean(entradaItem.subtitulo);
      ensureLeft(temSubtitulo ? 25 : 16);

      const pct =
        receitasPeriodo > 0 ? (entradaItem.total / receitasPeriodo) * 100 : 0;
      const textoLinha = `${entradaItem.nome}  -  ${fmtPct(pct)}`;

      page.drawText(safe(textoLinha), {
        x: xLeft,
        y: yLeft,
        size: 8,
        font,
        color: C.ink,
        maxWidth: colLeftW - 72,
      });

      const valStr = moneyComSinal(formatoMoeda, entradaItem.total, "pos");
      const vw = fontMedium.widthOfTextAtSize(valStr, 8);
      page.drawText(valStr, {
        x: xLeft + colLeftW - vw,
        y: yLeft,
        size: 8,
        font: fontMedium,
        color: C.black,
      });

      yLeft -= 11;

      if (temSubtitulo) {
        page.drawText(safe(entradaItem.subtitulo), {
          x: xLeft,
          y: yLeft,
          size: 7,
          font,
          color: C.muted,
          maxWidth: colLeftW - 72,
        });
        yLeft -= 11;
      }

      yLeft -= 4;
    });

    desenharObs(
      "Obs.: Valores não representam o total das entradas, apenas as 3 maiores entradas registradas no período.",
      8
    );
  }

  // 2.1 Tabela de Dízimos Totais (6 meses anteriores terminando no mês selecionado - 100% distribuído)
  sectionLeft("Dízimos Totais (Histórico 6 Meses)");
  {
    const { ano: anoSelecionado, mes: mesSelecionado } =
      obterDataInicialDoPeriodo(labelPeriodo);
    const listaMesesDizimos = [];

    for (let i = -5; i <= 0; i++) {
      const dAux = new Date(anoSelecionado, mesSelecionado + i, 1);
      listaMesesDizimos.push(chaveMes(dAux));
    }

    const listaHistoricoGeral = dadosFinancas || historicoPeriodo || [];
    const mapaDizimosMes = mapearDizimosPorMeses(
      listaHistoricoGeral,
      listaMesesDizimos
    );

    const colWidthVal = colLeftW / 6;

    ensureLeft(16);
    listaMesesDizimos.forEach((kMes, idx) => {
      const [anoStr] = kMes.split("-");
      const mIdx = indiceMesChave(kMes);
      const nomeMesCurto = MESES_CURTO[mIdx];
      const anoCurto = anoStr.slice(-2);
      const labelM = `${nomeMesCurto}/${anoCurto}`;

      const posX = xLeft + idx * colWidthVal;
      const wTxt = fontBold.widthOfTextAtSize(labelM, 7.5);
      page.drawText(labelM, {
        x: posX + (colWidthVal - wTxt) / 2,
        y: yLeft,
        size: 7.5,
        font: fontBold,
        color: C.muted,
      });
    });

    yLeft -= 12;
    page.drawLine({
      start: { x: xLeft, y: yLeft },
      end: { x: xLeft + colLeftW, y: yLeft },
      thickness: 0.3,
      color: C.line,
    });
    yLeft -= 12;

    ensureLeft(14);

    listaMesesDizimos.forEach((kMes, idx) => {
      const v = mapaDizimosMes[kMes] || 0;
      const valTxt = v > 0 ? `+ ${valSemCifrao(formatoMoeda, v)}` : "-";
      const posX = xLeft + idx * colWidthVal;
      const vw = fontMedium.widthOfTextAtSize(valTxt, 8);
      page.drawText(valTxt, {
        x: posX + (colWidthVal - vw) / 2,
        y: yLeft,
        size: 8,
        font: fontMedium,
        color: C.black,
      });
    });

    yLeft -= 18;
  }

  // 2.3 Seção: Consumo e Durável
  let totalConsumo = 0;
  let totalDuravel = 0;
  (historicoPeriodo || []).forEach((item) => {
    const cat = classificarCategoriaSaida(item);
    if (cat === "consumo") totalConsumo += valorSaida(item);
    if (cat === "duravel") totalDuravel += valorSaida(item);
  });

  listaTipo(
    "Bens de Consumo e Duráveis",
    [
      ["Consumo", totalConsumo],
      ["Duráveis", totalDuravel],
    ],
    "neg"
  );

  // 3. Despesas fixas
  let totalDespesasFixas = 0;
  (historicoPeriodo || []).forEach((item) => {
    if (classificarCategoriaSaida(item) !== "fixa") return;
    totalDespesasFixas += valorSaida(item);
  });

  listaTipo("Fixas", [["Total de saídas fixas", totalDespesasFixas]], "neg");

  // 4. Despesas por ministérios
  const porMinisterio =
    resumo.porMinisterioSaida && typeof resumo.porMinisterioSaida === "object"
      ? resumo.porMinisterioSaida
      : {};

  listaTipo(
    "Por ministérios",
    Object.entries(porMinisterio).sort((a, b) => b[1] - a[1]),
    "neg"
  );

  // 5. Parcelamentos (Mapeia a partir do mês selecionado)
  const listaCompleta = dadosFinancas || historicoPeriodo || [];
  const { ano: anoInicial, mes: mesInicial } =
    obterDataInicialDoPeriodo(labelPeriodo);
  const listaMesesChaves = [];

  for (let i = 0; i < 3; i++) {
    const dAux = new Date(anoInicial, mesInicial + i, 1);
    listaMesesChaves.push(chaveMes(dAux));
  }

  const mapaDescricaoMes = agruparParcelamentosPorMeses(
    listaCompleta,
    listaMesesChaves
  );

  sectionLeft("Parcelamentos");
  {
    const descricoes = Object.keys(mapaDescricaoMes);

    if (descricoes.length === 0) {
      ensureLeft(14);
      page.drawText(safe("Nenhum parcelamento pendente."), {
        x: xLeft,
        y: yLeft,
        size: 8,
        font,
        color: C.muted,
      });
      yLeft -= 16;
    } else {
      const colWidthVal = 48;
      const colWidthMais = 50;
      const colWidthDesc = colLeftW - (3 * colWidthVal + colWidthMais);

      ensureLeft(16);
      page.drawText(safe("Descrição"), {
        x: xLeft,
        y: yLeft,
        size: 7,
        font: fontBold,
        color: C.muted,
      });

      listaMesesChaves.forEach((kMes, idx) => {
        const [anoStr] = kMes.split("-");
        const mIdx = indiceMesChave(kMes);
        const nomeMesCurto = MESES_CURTO[mIdx];
        const anoCurto = anoStr.slice(-2);
        const labelM = `${nomeMesCurto}/${anoCurto}`;

        const posX = xLeft + colWidthDesc + idx * colWidthVal;
        const wTxt = fontBold.widthOfTextAtSize(labelM, 7);
        page.drawText(labelM, {
          x: posX + colWidthVal - wTxt,
          y: yLeft,
          size: 7,
          font: fontBold,
          color: C.muted,
        });
      });

      const posMaisX = xLeft + colWidthDesc + 3 * colWidthVal;
      const wMaisTxt = fontBold.widthOfTextAtSize("Restante", 7);
      page.drawText("Restante", {
        x: posMaisX + colWidthMais - wMaisTxt,
        y: yLeft,
        size: 7,
        font: fontBold,
        color: C.muted,
      });

      yLeft -= 12;

      page.drawLine({
        start: { x: xLeft, y: yLeft },
        end: { x: xLeft + colLeftW, y: yLeft },
        thickness: 0.3,
        color: C.line,
      });
      yLeft -= 12;

      descricoes.forEach((desc) => {
        ensureLeft(14);
        let nomeLimpo = safe(desc);
        if (nomeLimpo.length > 18) nomeLimpo = nomeLimpo.slice(0, 17) + ".";

        page.drawText(nomeLimpo, {
          x: xLeft,
          y: yLeft,
          size: 8,
          font,
          color: C.ink,
          maxWidth: colWidthDesc - 4,
        });

        listaMesesChaves.forEach((kMes, idx) => {
          const v = mapaDescricaoMes[desc].meses[kMes] || 0;
          const valTxt = v > 0 ? `- ${valSemCifrao(formatoMoeda, v)}` : "-";
          const posX = xLeft + colWidthDesc + idx * colWidthVal;
          const vw = fontMedium.widthOfTextAtSize(valTxt, 8);
          page.drawText(valTxt, {
            x: posX + colWidthVal - vw,
            y: yLeft,
            size: 8,
            font: fontMedium,
            color: C.black,
          });
        });

        const maisObj = mapaDescricaoMes[desc];
        const maisVal = maisObj.maisValor || 0;
        const maisTxt =
          maisVal > 0 ? `- ${valSemCifrao(formatoMoeda, maisVal)}` : "-";
        const vwMais = fontMedium.widthOfTextAtSize(maisTxt, 8);
        page.drawText(maisTxt, {
          x: posMaisX + colWidthMais - vwMais,
          y: yLeft,
          size: 8,
          font: fontMedium,
          color: C.black,
        });

        yLeft -= 14;
      });
      yLeft -= 8;
    }
  }

  // Coluna da direita (Movimentações do Período)
  const drawRightHeader = () => {
    yRight -= 2;
    page.drawText(safe("Movimentações"), {
      x: xRight,
      y: yRight,
      size: 10,
      font: fontBold,
      color: C.ink,
    });
    yRight -= 8;
    page.drawLine({
      start: { x: xRight, y: yRight },
      end: { x: xRight + colRightW, y: yRight },
      thickness: 0.5,
      color: C.line,
    });
    yRight -= 16;
  };

  page = pagesRef()[0];
  yRight = contentTop;
  drawRightHeader();

  const hist = (historicoPeriodo || []).filter((item) => {
    if (valorMovimento(item) <= 0) return false;
    if (
      ocultarNomesDoadores &&
      (isDizimo(item) || isMovimentoDizimo(item))
    ) {
      return false;
    }
    return true;
  });

  if (!hist.length) {
    page.drawText(safe("Nenhum lançamento."), {
      x: xRight,
      y: yRight,
      size: 8,
      font,
      color: C.muted,
    });
  } else {
    for (let i = 0; i < hist.length; i++) {
      const item = hist[i];
      const dia = diaDoRegistro(item.data);
      const lab = labelMovimento(item);
      const valor = valorMovimento(item);
      const isEnt = item.tipoMovimento === "entrada";
      const valorTxt = moneyComSinal(
        formatoMoeda,
        valor,
        isEnt ? "pos" : "neg"
      );

      if (yRight - 16 < margin + 22) {
        const all = pagesRef();
        const idx = all.indexOf(page);
        if (idx >= 0 && idx < all.length - 1) {
          page = all[idx + 1];
        } else {
          page = pdfDoc.addPage([pageWidth, pageHeight]);
          drawVLine(page, pageHeight - margin);
        }
        yRight = pageHeight - margin;
        drawRightHeader();
      }

      let nome = safe(`${dia} ${lab}`);
      if (nome.length > 25) nome = nome.slice(0, 24) + ".";

      page.drawText(nome, {
        x: xRight,
        y: yRight,
        size: 8,
        font,
        color: C.ink,
        maxWidth: colRightW - 56,
      });

      const vw = fontMedium.widthOfTextAtSize(valorTxt, 8);
      page.drawText(valorTxt, {
        x: xRight + colRightW - vw,
        y: yRight,
        size: 8,
        font: fontMedium,
        color: C.black,
      });

      yRight -= 14;
    }
  }

  const all = pagesRef();
  all.forEach((p, idx) => {
    p.drawText(
      safe(
        `Relatório financeiro gerado em ${new Date().toLocaleDateString(
          "pt-BR"
        )} ${new Date().toLocaleTimeString("pt-BR")}  ·  ${
          hist.length || 0
        } reg.  ·  ${idx + 1}/${all.length}`
      ),
      {
        x: margin,
        y: 14,
        size: 8,
        font,
        color: C.muted,
      }
    );
  });

  const bytes = await pdfDoc.save();
  if (!bytes || bytes.length === 0) {
    throw new Error("Falha ao gerar o conteúdo do PDF.");
  }
  return bytes;
}

// Fluxo antigo de compartilhamento: gera os bytes do PDF, escreve em
// arquivo e abre o Share. O comportamento é exatamente o de antes da
// extração de gerarRelatorioPDFBytes — mesmo nome de arquivo, mesmos
// parâmetros do Share e mesmo tratamento de cancelamento/erro (incluindo
// o fallback de copiar para Downloads).
export async function exportarRelatorioPDF({
  nomeIgreja,
  labelPeriodo,
  resumo,
  historicoPeriodo,
  dadosFinancas,
  caixinhasList = [],
  formatoMoeda,
  nomeTesoureiro,
  ocultarNomesDoadores = true,
}) {
  const bytes = await gerarRelatorioPDFBytes({
    nomeIgreja,
    labelPeriodo,
    resumo,
    historicoPeriodo,
    dadosFinancas,
    caixinhasList,
    formatoMoeda,
    nomeTesoureiro,
    ocultarNomesDoadores,
  });
  const base64 = uint8ArrayToBase64(bytes);
  if (!base64) throw new Error("Falha ao gerar o conteúdo do PDF.");

  const palavrasIgreja = String(nomeIgreja || "Igreja")
    .trim()
    .split(/\s+/);
  const ultimaPalavra = palavrasIgreja[palavrasIgreja.length - 1] || "Igreja";

  const igrejaSanitizada = String(ultimaPalavra)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();

  const { mes: mesPer } = obterDataInicialDoPeriodo(labelPeriodo);
  const mesAnoStr = `${MESES_CURTO[mesPer].toLowerCase()}`;

  const fileName = `relf.${igrejaSanitizada || "igreja"}${mesAnoStr}.pdf`;
  const cachePath = `${RNFS.CachesDirectoryPath}/${fileName}`;
  await RNFS.writeFile(cachePath, base64, "base64");
  const fileUrl = cachePath.startsWith("file://")
    ? cachePath
    : `file://${cachePath}`;

  try {
    await Share.open({
      title: "Relatório Financeiro",
      url: fileUrl,
      type: "application/pdf",
      showAppsToView: true,
      failOnCancel: true,
    });
  } catch (err) {
    if (usuarioCancelouShare(err)) {
      return fileName;
    }

    if (RNFS.DownloadDirectoryPath) {
      const downloadPath = `${RNFS.DownloadDirectoryPath}/${fileName}`;
      await RNFS.copyFile(cachePath, downloadPath);
      return fileName;
    }

    throw err;
  }

  return fileName;
}