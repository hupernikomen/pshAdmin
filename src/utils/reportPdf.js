// src/utils/reportPdf.js
import { Platform } from "react-native";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import RNFS from "react-native-fs";
import { isTithe } from "../services/tithesService";
import { isTitheMovement } from "../domain/titheRules";
import { groupInstallmentsByMonths } from "../domain/futureExpensesRules";
import {
  classifyIncomeGroup,
  classifyExitCategory,
  mapTithesByMonths,
} from "../domain/reportRules";
import { monthKey, monthKeyIndex } from "../domain/monthKey";
// CORREÇÃO 27 — SHORT_MONTHS vivia copiado aqui e em
// componentes/MonthYearPicker.js; MONTHS vem da mesma lista única.
import { MONTHS, SHORT_MONTHS } from "../constants/months";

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

function normalizeMonthSearch(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function incomeValue(item) {
  return Number(item.valorRecebidoTotal) || 0;
}

function expenseValue(item) {
  return Number(item.valorPagoTotal) || 0;
}

function recordDay(ts) {
  const n = Number(ts) || 0;
  if (!n) return "--";
  const d = new Date(n);
  if (isNaN(d.getTime())) return "--";
  return String(d.getDate()).padStart(2, "0");
}

function movementLabel(item) {
  const desc = String(item.descricao || "").trim();
  if (desc) return desc;
  return String(item.tipo || "Movimento");
}

function movementValue(item) {
  if (item.tipoMovimento === "entrada") return incomeValue(item);
  if (item.tipoMovimento === "saida") return expenseValue(item);
  return 0;
}

function signedMoney(fmt, v, type = "pos") {
  const num = Number(v) || 0;
  const textoFormatado = fmt.format(Math.abs(num));
  if (type === "neg" || num < 0) {
    return `- ${textoFormatado}`;
  }
  return `+ ${textoFormatado}`;
}

function valueWithoutSymbol(fmt, v) {
  return fmt.format(Number(v) || 0);
}

function getPeriodStartDate(periodLabel) {
  const agora = new Date();
  const yearMatch = String(periodLabel || "").match(/\b(19|20)\d{2}\b/);
  const year = yearMatch ? parseInt(yearMatch[0], 10) : agora.getFullYear();

  if (!periodLabel) {
    return { year, month: agora.getMonth() };
  }

  const text = normalizeMonthSearch(periodLabel);

  // CORREÇÃO 27 — antes estas duas tabelas repetiam os nomes dos meses
  // (por extenso e abreviados, sem acento e em minúsculo, para casar com
  // o texto normalizado do período). Agora derivam da lista única de
  // constants/meses.js: os padrões gerados são idênticos aos literais
  // antigos (ex.: "Março" -> /\bmarco\b/, "Mar" -> /\bmar\b/).
  const fullMonths = MONTHS.map((nome, indice) => ({
    indice,
    padrao: new RegExp(`\\b${normalizeMonthSearch(nome)}\\b`),
  }));

  for (const item of fullMonths) {
    if (item.padrao.test(text)) {
      return { year, month: item.indice };
    }
  }

  const shortMonths = SHORT_MONTHS.map((nome, indice) => ({
    indice,
    padrao: new RegExp(`\\b${normalizeMonthSearch(nome)}\\b`),
  }));

  for (const item of shortMonths) {
    if (item.padrao.test(text)) {
      return { year, month: item.indice };
    }
  }

  return { year, month: agora.getMonth() };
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
const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function uint8ArrayToBase64(bytes) {
  let result = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    result += BASE64_ALPHABET[(triple >> 18) & 63];
    result += BASE64_ALPHABET[(triple >> 12) & 63];
    result +=
      i + 1 < bytes.length ? BASE64_ALPHABET[(triple >> 6) & 63] : "=";
    result += i + 2 < bytes.length ? BASE64_ALPHABET[triple & 63] : "=";
  }
  return result;
}

async function embedFontAndroid(pdfDoc, nomeArquivo) {
  const relative = `fonts/${nomeArquivo}`;
  const b64 = await RNFS.readFileAssets(relative, "base64");
  if (!b64 || b64.length < 50) {
    throw new Error(`Arquivo inválido: ${relative}`);
  }
  const bytes = base64ToUint8Array(b64);
  return pdfDoc.embedFont(bytes, { subset: false });
}

async function embedFontIos(pdfDoc, nomeArquivo) {
  const candidates = [
    `${RNFS.MainBundlePath}/fonts/${nomeArquivo}`,
    `${RNFS.MainBundlePath}/${nomeArquivo}`,
  ];
  for (const path of candidates) {
    if (await RNFS.exists(path)) {
      const b64 = await RNFS.readFile(path, "base64");
      return pdfDoc.embedFont(base64ToUint8Array(b64), { subset: false });
    }
  }
  throw new Error(`Fonte iOS não encontrada: ${nomeArquivo}`);
}

async function embedFont(pdfDoc, nomeArquivo) {
  if (Platform.OS === "android") {
    return embedFontAndroid(pdfDoc, nomeArquivo);
  }
  return embedFontIos(pdfDoc, nomeArquivo);
}

async function loadFonts(pdfDoc) {
  let font;
  try {
    font = await embedFont(pdfDoc, "Roboto-Regular.ttf");
  } catch (e) {
    const h = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const hb = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    return { font: h, fontMedium: hb, fontBold: hb };
  }

  let fontMedium = font;
  try {
    fontMedium = await embedFont(pdfDoc, "Roboto-Medium.ttf");
  } catch (e) {}

  let fontBold = fontMedium;
  try {
    fontBold = await embedFont(pdfDoc, "Roboto-Bold.ttf");
  } catch (e) {}

  return { font, fontMedium, fontBold };
}

// Gera o PDF do relatório mensal e devolve os bytes (Uint8Array), sem
// escrever arquivo nem abrir o Share. Usado pela partilha por QR, que
// junta os PDFs de vários meses num único documento antes de enviar.
export async function generateReportPdfBytes({
  churchName,
  periodLabel,
  summary,
  periodHistory,
  financeData,
  cashBoxesList = [],
  currencyFormatter,
  treasurerName,
  hideDonorNames = true,
}) {
  const pdfDoc = await PDFDocument.create();
  const { font, fontMedium, fontBold } = await loadFonts(pdfDoc);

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
  page.drawText(safe(churchName || "Tesouraria"), {
    x: headerPadX,
    y: yH,
    size: 14,
    font: fontBold,
    color: C.ink,
    maxWidth: leftBlockW,
  });

  const periodText = safe(periodLabel || "Período não informado");
  const treasurerText = safe(
    treasurerName ? `Emitido por ${treasurerName}` : "Emitido pelo app"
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
  drawRightLine(periodText, 9, fontBold, C.ink, yR);
  yR -= 14;
  drawRightLine(treasurerText, 8, fontMedium, C.muted, yR);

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

  const newPage = () => {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    yLeft = pageHeight - margin;
    yRight = pageHeight - margin;
    drawVLine(page, pageHeight - margin);
  };

  const ensureLeft = (h) => {
    if (yLeft - h < margin + 28) newPage();
  };

  const sectionLeft = (title) => {
    ensureLeft(40);
    yLeft -= 12;

    page.drawText(safe(title), {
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

  const drawNote = (noteText, topSpace = 6) => {
    const noteMaxW = colLeftW * 0.8;
    const noteSize = 7;
    const lineH = 9.5;
    const words = safe(noteText).split(/\s+/).filter(Boolean);
    const lines = [];
    let currentLine = "";

    words.forEach((word) => {
      const test = currentLine ? `${currentLine} ${word}` : word;
      if (font.widthOfTextAtSize(test, noteSize) <= noteMaxW) {
        currentLine = test;
      } else {
        if (currentLine) lines.push(currentLine);
        currentLine = word;
      }
    });
    if (currentLine) lines.push(currentLine);

    yLeft -= topSpace;
    ensureLeft(lines.length * lineH + 8);

    lines.forEach((linha, idx) => {
      page.drawText(linha, {
        x: xLeft,
        y: yLeft,
        size: noteSize,
        font,
        color: C.muted,
        maxWidth: noteMaxW,
      });
      if (idx < lines.length - 1) yLeft -= lineH;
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

  const listByType = (title, entries, signType = "pos") => {
    sectionLeft(title);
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
    entries.forEach(([type, total]) => {
      ensureLeft(15);
      page.drawText(safe(String(type)), {
        x: xLeft,
        y: yLeft,
        size: 8,
        font,
        color: C.ink,
        maxWidth: colLeftW - 72,
      });
      const amount = signedMoney(currencyFormatter, total, signType);
      const vw = fontMedium.widthOfTextAtSize(amount, 8);
      page.drawText(amount, {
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

  const boxes = Array.isArray(cashBoxesList) ? cashBoxesList : [];

  // 1. Resultado do período
  sectionLeft("Resultado do período");
  {
    const gap = 3;
    const cardH = 44;
    const cardW = (colLeftW - gap * 3) / 4;
    ensureLeft(cardH + 28);

    const previousBalance = Number(summary.previousBalance) || 0;
    // CORREÇÃO: o Saldo atual é o saldo total do período
    // (saldo anterior + entradas - saídas), sem subtrair as caixinhas.
    // Os valores reservados continuam sendo detalhados logo abaixo,
    // na seção "Reservas", e já fazem parte deste saldo.
    const currentGrossBalance = Number(summary.currentBalance) || 0;

    const items = [
      [
        "Saldo anterior",
        signedMoney(currencyFormatter, previousBalance, previousBalance >= 0 ? "pos" : "neg"),
        C.black,
        false,
      ],
      [
        "Entradas",
        signedMoney(currencyFormatter, summary.income, "pos"),
        C.black,
        false,
      ],
      [
        "Saídas",
        signedMoney(currencyFormatter, summary.expenses, "neg"),
        C.black,
        false,
      ],
      [
        "Saldo atual",
        signedMoney(
          currencyFormatter,
          currentGrossBalance,
          currentGrossBalance >= 0 ? "pos" : "neg"
        ),
        C.black,
        true,
      ],
    ];
    items.forEach((k, i) => {
      const x = xLeft + i * (cardW + gap);
      drawCard(x, yLeft, cardW, cardH, k[0], k[1], k[2], k[3]);
    });
    yLeft -= cardH;

    drawNote(
      "Obs.: O saldo atual inclui os valores reservados em Caixinhas e Reservas.",
      12
    );
  }

  // 1.1 Reservas (logo abaixo de Resultado do período)
  sectionLeft("Reservas");
  {
    if (boxes.length === 0) {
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
      boxes.forEach((c) => {
        ensureLeft(15);
        const boxName = safe(c.nome || "Caixinha");
        const boxValue = Number(c.valor) || 0;
        const valueStr = `+ ${valueWithoutSymbol(currencyFormatter, boxValue)}`;

        page.drawText(boxName, {
          x: xLeft,
          y: yLeft,
          size: 8,
          font,
          color: C.ink,
          maxWidth: colLeftW - 72,
        });

        const vw = fontMedium.widthOfTextAtSize(valueStr, 8);
        page.drawText(valueStr, {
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
  const incomeGroupTotals = {
    dizimos: Number(summary.tithes) || 0,
    ofertas: 0,
    campanhas: 0,
    vendas: 0,
    outros: 0,
  };

  let classifiedHistorySum = 0;
  (periodHistory || []).forEach((item) => {
    if (item.tipoMovimento !== "entrada") return;
    const amount = incomeValue(item);
    const grupo = classifyIncomeGroup(item);
    if (grupo === "dizimos") {
      classifiedHistorySum += amount;
    } else {
      incomeGroupTotals[grupo] += amount;
    }
  });

  if (incomeGroupTotals.dizimos === 0 && classifiedHistorySum > 0) {
    incomeGroupTotals.dizimos = classifiedHistorySum;
  }

  const periodIncome = Number(summary.income) || 0;
  const knownTotal =
    incomeGroupTotals.dizimos +
    incomeGroupTotals.ofertas +
    incomeGroupTotals.campanhas +
    incomeGroupTotals.vendas +
    incomeGroupTotals.outros;

  if (periodIncome > knownTotal) {
    incomeGroupTotals.outros += periodIncome - knownTotal;
  }

  const formatPct = (v) =>
    `${v.toLocaleString("pt-BR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })}% das entradas`;

  const incomeCandidates = [
    {
      key: "dizimos",
      nome: "Dízimos",
      subtitulo: null,
      total: incomeGroupTotals.dizimos,
    },
    {
      key: "ofertas",
      nome: "Ofertas",
      subtitulo: null,
      total: incomeGroupTotals.ofertas,
    },
    {
      key: "campanhas",
      nome: "Campanhas",
      subtitulo: null,
      total: incomeGroupTotals.campanhas,
    },
    {
      key: "vendas",
      nome: "Vendas",
      subtitulo: null,
      total: incomeGroupTotals.vendas,
    },
    {
      key: "outros",
      nome: "Outros",
      subtitulo: "Doações, etc",
      total: incomeGroupTotals.outros,
    },
  ];

  const top3Income = incomeCandidates
    .sort((a, b) => b.total - a.total)
    .slice(0, 3);

  sectionLeft("Principais Entradas");
  {
    top3Income.forEach((incomeItem) => {
      const hasSubtitle = Boolean(incomeItem.subtitulo);
      ensureLeft(hasSubtitle ? 25 : 16);

      const pct =
        periodIncome > 0 ? (incomeItem.total / periodIncome) * 100 : 0;
      const lineText = `${incomeItem.nome}  -  ${formatPct(pct)}`;

      page.drawText(safe(lineText), {
        x: xLeft,
        y: yLeft,
        size: 8,
        font,
        color: C.ink,
        maxWidth: colLeftW - 72,
      });

      const valueStr = signedMoney(currencyFormatter, incomeItem.total, "pos");
      const vw = fontMedium.widthOfTextAtSize(valueStr, 8);
      page.drawText(valueStr, {
        x: xLeft + colLeftW - vw,
        y: yLeft,
        size: 8,
        font: fontMedium,
        color: C.black,
      });

      yLeft -= 11;

      if (hasSubtitle) {
        page.drawText(safe(incomeItem.subtitulo), {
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

    drawNote(
      "Obs.: Valores não representam o total das entradas, apenas as 3 maiores entradas registradas no período.",
      8
    );
  }

  // 2.1 Tabela de Dízimos Totais (6 meses anteriores terminando no mês selecionado - 100% distribuído)
  sectionLeft("Dízimos Totais (Histórico 6 Meses)");
  {
    const { year: selectedYear, month: selectedMonth } =
      getPeriodStartDate(periodLabel);
    const titheMonthList = [];

    for (let i = -5; i <= 0; i++) {
      const dAux = new Date(selectedYear, selectedMonth + i, 1);
      titheMonthList.push(monthKey(dAux));
    }

    const generalHistoryList = financeData || periodHistory || [];
    const titheMonthMap = mapTithesByMonths(
      generalHistoryList,
      titheMonthList
    );

    const colWidthVal = colLeftW / 6;

    ensureLeft(16);
    titheMonthList.forEach((monthKeyStr, idx) => {
      const [yearStr] = monthKeyStr.split("-");
      const monthIdx = monthKeyIndex(monthKeyStr);
      const shortMonthName = SHORT_MONTHS[monthIdx];
      const shortYear = yearStr.slice(-2);
      const monthLabel = `${shortMonthName}/${shortYear}`;

      const posX = xLeft + idx * colWidthVal;
      const textWidth = fontBold.widthOfTextAtSize(monthLabel, 7.5);
      page.drawText(monthLabel, {
        x: posX + (colWidthVal - textWidth) / 2,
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

    titheMonthList.forEach((monthKeyStr, idx) => {
      const v = titheMonthMap[monthKeyStr] || 0;
      const valTxt = v > 0 ? `+ ${valueWithoutSymbol(currencyFormatter, v)}` : "-";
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
  let totalConsumption = 0;
  let totalDurable = 0;
  (periodHistory || []).forEach((item) => {
    const cat = classifyExitCategory(item);
    if (cat === "consumo") totalConsumption += expenseValue(item);
    if (cat === "duravel") totalDurable += expenseValue(item);
  });

  listByType(
    "Bens de Consumo e Duráveis",
    [
      ["Consumo", totalConsumption],
      ["Duráveis", totalDurable],
    ],
    "neg"
  );

  // 3. Despesas fixas
  let totalFixedExpenses = 0;
  (periodHistory || []).forEach((item) => {
    if (classifyExitCategory(item) !== "fixa") return;
    totalFixedExpenses += expenseValue(item);
  });

  listByType("Fixas", [["Total de saídas fixas", totalFixedExpenses]], "neg");

  // 4. Despesas por ministérios
  const byMinistry =
    summary.byExpenseMinistry && typeof summary.byExpenseMinistry === "object"
      ? summary.byExpenseMinistry
      : {};

  listByType(
    "Por ministérios",
    Object.entries(byMinistry).sort((a, b) => b[1] - a[1]),
    "neg"
  );

  // 5. Parcelamentos (Mapeia a partir do mês selecionado)
  const fullList = financeData || periodHistory || [];
  const { year: startYear, month: startMonth } =
    getPeriodStartDate(periodLabel);
  const monthKeyList = [];

  for (let i = 0; i < 3; i++) {
    const dAux = new Date(startYear, startMonth + i, 1);
    monthKeyList.push(monthKey(dAux));
  }

  const descriptionMonthMap = groupInstallmentsByMonths(
    fullList,
    monthKeyList
  );

  sectionLeft("Parcelamentos");
  {
    const descriptions = Object.keys(descriptionMonthMap);

    if (descriptions.length === 0) {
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
      const extraColWidth = 50;
      const descColWidth = colLeftW - (3 * colWidthVal + extraColWidth);

      ensureLeft(16);
      page.drawText(safe("Descrição"), {
        x: xLeft,
        y: yLeft,
        size: 7,
        font: fontBold,
        color: C.muted,
      });

      monthKeyList.forEach((monthKeyStr, idx) => {
        const [yearStr] = monthKeyStr.split("-");
        const monthIdx = monthKeyIndex(monthKeyStr);
        const shortMonthName = SHORT_MONTHS[monthIdx];
        const shortYear = yearStr.slice(-2);
        const monthLabel = `${shortMonthName}/${shortYear}`;

        const posX = xLeft + descColWidth + idx * colWidthVal;
        const textWidth = fontBold.widthOfTextAtSize(monthLabel, 7);
        page.drawText(monthLabel, {
          x: posX + colWidthVal - textWidth,
          y: yLeft,
          size: 7,
          font: fontBold,
          color: C.muted,
        });
      });

      const extraPosX = xLeft + descColWidth + 3 * colWidthVal;
      const extraTextWidth = fontBold.widthOfTextAtSize("Restante", 7);
      page.drawText("Restante", {
        x: extraPosX + extraColWidth - extraTextWidth,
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

      descriptions.forEach((desc) => {
        ensureLeft(14);
        let cleanName = safe(desc);
        if (cleanName.length > 18) cleanName = cleanName.slice(0, 17) + ".";

        page.drawText(cleanName, {
          x: xLeft,
          y: yLeft,
          size: 8,
          font,
          color: C.ink,
          maxWidth: descColWidth - 4,
        });

        monthKeyList.forEach((monthKeyStr, idx) => {
          const v = descriptionMonthMap[desc].months[monthKeyStr] || 0;
          const valTxt = v > 0 ? `- ${valueWithoutSymbol(currencyFormatter, v)}` : "-";
          const posX = xLeft + descColWidth + idx * colWidthVal;
          const vw = fontMedium.widthOfTextAtSize(valTxt, 8);
          page.drawText(valTxt, {
            x: posX + colWidthVal - vw,
            y: yLeft,
            size: 8,
            font: fontMedium,
            color: C.black,
          });
        });

        const extraObj = descriptionMonthMap[desc];
        const extraValue = extraObj.extraValue || 0;
        const maisTxt =
          extraValue > 0 ? `- ${valueWithoutSymbol(currencyFormatter, extraValue)}` : "-";
        const vwMais = fontMedium.widthOfTextAtSize(maisTxt, 8);
        page.drawText(maisTxt, {
          x: extraPosX + extraColWidth - vwMais,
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

  const hist = (periodHistory || []).filter((item) => {
    if (movementValue(item) <= 0) return false;
    if (
      hideDonorNames &&
      (isTithe(item) || isTitheMovement(item))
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
      const day = recordDay(item.data);
      const itemLabel = movementLabel(item);
      const value = movementValue(item);
      const isIncome = item.tipoMovimento === "entrada";
      const valueText = signedMoney(
        currencyFormatter,
        value,
        isIncome ? "pos" : "neg"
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

      let nome = safe(`${day} ${itemLabel}`);
      if (nome.length > 25) nome = nome.slice(0, 24) + ".";

      page.drawText(nome, {
        x: xRight,
        y: yRight,
        size: 8,
        font,
        color: C.ink,
        maxWidth: colRightW - 56,
      });

      const vw = fontMedium.widthOfTextAtSize(valueText, 8);
      page.drawText(valueText, {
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
