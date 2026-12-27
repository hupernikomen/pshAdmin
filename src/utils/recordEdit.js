// src/utils/recordEdit.js
//
// CORREÇÕES 6 e 12 — Regras de edição de registro, num único lugar.
// -----------------------------------------------------------------
// ANTES (correção 6): `EditarRegistro.js` importava um limite que
// nunca existiu aqui — a trava de tempo não bloqueava nada.
// ANTES (correção 12): o prazo de edição estava em quatro valores
// diferentes: 72h numa constante local de Transactions.js, 48h no
// `PLAN_CONFIG.TEMPO_EDICAO_RG`, 24h no fallback daqui e 24h nas
// mensagens da tela.
//
// DEPOIS: este arquivo é a ÚNICA fonte das regras de edição:
//   - prazo de tempo: só `PLAN_CONFIG.TEMPO_EDICAO_RG` (48 horas).
//     Para mudar o prazo, altere só o appConfig.
//   - últimos registros editáveis: só
//     `PLAN_CONFIG.ULTIMOS_REGISTROS_EDITAVEIS` (3 registros).
//     Para mudar a quantidade, altere só o appConfig.
//   - `canEditRecord()` é a única trava de tempo, usada pela
//     tela de edição e pela lista (Transactions.js).
//   - `getLatestEditableIds()` / `isAmongLatestEditable()`
//     são a única regra dos "últimos N registros", usadas pela lista
//     (para mostrar o botão Editar) e pela tela de edição (defesa em
//     profundidade, caso abram a tela direto com qualquer id).
//
// As mensagens das telas usam `getEditWindowHours()` e
// `getLatestEditableCount()`, então acompanham o appConfig
// automaticamente.
import { PLAN_CONFIG } from "../constants/appConfig";

const MS_PER_HOUR = 60 * 60 * 1000;

// Valores de segurança caso o appConfig não defina nada. Repetem
// exatamente os valores do appConfig (48h e 3 registros) — não são
// uma segunda fonte, só um fallback para não deixar a regra sem valor.
const DEFAULT_EDIT_WINDOW_MS = 48 * MS_PER_HOUR;
const DEFAULT_LATEST_EDITABLE = 3;

// Prazo único de edição, em milissegundos. Fonte: appConfig.
export function getEditLimitMs() {
  return PLAN_CONFIG?.TEMPO_EDICAO_RG || DEFAULT_EDIT_WINDOW_MS;
}

// Prazo único de edição, em horas (usado nas mensagens para o usuário).
export function getEditWindowHours() {
  return Math.round(getEditLimitMs() / MS_PER_HOUR);
}

// Quantidade única de últimos registros editáveis. Fonte: appConfig.
export function getLatestEditableCount() {
  const count = PLAN_CONFIG?.ULTIMOS_REGISTROS_EDITAVEIS;
  return Number.isFinite(count) && count > 0
    ? Math.floor(count)
    : DEFAULT_LATEST_EDITABLE;
}

// Converte número, Timestamp do Firestore, Date ou string em ms.
// (Number() direto num Timestamp dá NaN — por isso existe este helper.)
export function convertTimestampToMs(raw) {
  if (!raw && raw !== 0) return 0;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (typeof raw?.toMillis === "function") return raw.toMillis() || 0;
  if (typeof raw?.seconds === "number") {
    return raw.seconds * 1000 + Math.floor((raw.nanoseconds || 0) / 1e6);
  }
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? 0 : raw.getTime();
  }
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

// Timestamp de referência do registro (criação; a data do lançamento
// só entra como último recurso). Mesma ordem de campos usada pela
// lista do histórico (Transactions.js).
export function extractRecordTimestamp(item) {
  const recordCandidates = [
    item?.criadoEm,
    item?.createdAt,
    item?.registradoEm,
    item?.dataRegistro,
    item?.timestamp,
    item?.dataHora,
    item?.raw?.criadoEm,
    item?.raw?.createdAt,
    item?.raw?.registradoEm,
    item?.raw?.dataRegistro,
    item?.raw?.timestamp,
    item?.raw?.dataHora,
  ];

  for (const raw of recordCandidates) {
    const ms = convertTimestampToMs(raw);
    if (ms > 0) return ms;
  }

  return convertTimestampToMs(item?.data);
}

// Um movimento de caixinha (ou informativo) não é um registro editável.
export function isCashBoxMovement(item) {
  return (
    item?.tipoMovimento === "caixinha" ||
    item?.tipoMovimento === "informativo" ||
    item?.tipoRegistro === "caixinha" ||
    !!item?.isCaixinha
  );
}

// ÚNICA trava de tempo: o registro só pode ser editado/excluído
// dentro do prazo (48h) contado da criação.
export function canEditRecord(item) {
  const createdTs = extractRecordTimestamp(item);
  if (!createdTs) return false;
  const elapsedMs = Date.now() - createdTs;
  return elapsedMs >= 0 && elapsedMs <= getEditLimitMs();
}

// (pagamentos/parcelas), mas conta uma única vez: o que vale é o
// id do registro, não a linha.
export function getLatestEditableIds(
  rows,
  quantidade = getLatestEditableCount()
) {
  const count =
    Number.isFinite(quantidade) && quantidade > 0
      ? Math.floor(quantidade)
      : getLatestEditableCount();
  const ids = new Set();
  [...(rows || [])]
    .sort(
      (a, b) => extractRecordTimestamp(b) - extractRecordTimestamp(a)
    )
    .forEach((row) => {
      if (ids.size >= count) return;
      if (isCashBoxMovement(row)) return;
      const lineId = row?.id ?? row?.rowId;
      if (lineId) ids.add(lineId);
    });
  return ids;
}

// O registro está entre os N últimos registros editáveis?
export function isAmongLatestEditable(
  registroId,
  rows,
  quantidade = getLatestEditableCount()
) {
  if (!registroId) return false;
  return getLatestEditableIds(rows, quantidade).has(registroId);
}
