import { db } from "../firebaseConnection";
import { normalizeText as normalizeTextBase } from "../utils/text";
import { parseNumber } from "../utils/financial";
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  query,
  where,
} from "firebase/firestore";

const COLLECTION = "despesasFixas";

// CORREÇÃO 24 — parser único de valor monetário: delega a `parseNumber`
// (`src/utils/financial.js`). O nome exportado é mantido para não tocar
// nos chamadores (`DespesasFixas.js`, `create/updateFixedExpense` e
// `enrichFixedExpense` aqui mesmo).
// Diferenças de comportamento corrigidas pela unificação:
// - "1.234.567,89" e "1.234.56" devolviam 0 (a regex de milhar só removia
//   um ponto); agora devolvem 1234567.89 e 123456.
// - "R$ 1.234,56" e "1 234,56" eram aceitos (a limpeza removia "R$" e
//   espaços) e agora devolvem 0 — nenhum chamador passa esse formato:
//   o campo é `decimal-pad` sem máscara, o pré-preenchimento é número
//   puro (`String(valor).replace(".", ",")`) e o Firestore guarda número.
export function parseFixedAmount(input) {
  return parseNumber(input);
}

export function normalizeDueDay(day) {
  const n = parseInt(day, 10);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(31, n));
}

export function startOfDayMs(data = new Date()) {
  const d = new Date(data);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// Correção 23: delega ao `normalizarTexto` único (utils/text.js).
// O `texto || ""` preserva o comportamento exato desta função para
// entradas falsy não-string (ex.: 0 virava "" aqui, enquanto o
// canônico com `??` devolveria "0"); para strings/undefined/null
// o resultado é idêntico.
function normalizeText(text) {
  return normalizeTextBase(text || "");
}

function extractExpensePaymentDates(item) {
  if (!item || item.tipoMovimento !== "saida") return [];

  const dates = [];
  const paidArray = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
  for (const p of paidArray) {
    const value = Number(p?.valor) || 0;
    const ts = Number(p?.data || p?.pagoEm || p?.dataPagamento || 0);
    if (value > 0 && ts > 0) dates.push(ts);
  }

  if (dates.length > 0) return dates;

  const paidTotal =
    Number(item.valorPagoTotal) ||
    (item.status === "quitada" || item.status === "paga"
      ? Number(item.valorTotal || item.valor || 0)
      : 0);

  const fallbackTimestamp = Number(
    item.data || item.ultimoPagamentoEm || item.createdAt || item.reg || 0
  );

  if (paidTotal > 0 && fallbackTimestamp > 0) {
    dates.push(fallbackTimestamp);
  }

  return dates;
}

export function isFixedExpensePaidInCycle(
  expenseDoc,
  targetDueDate,
  financeData = []
) {
  if (!expenseDoc || !targetDueDate || !Array.isArray(financeData)) {
    return false;
  }

  const targetDate = new Date(targetDueDate);
  if (Number.isNaN(targetDate.getTime())) return false;

  const targetYear = targetDate.getFullYear();
  const targetMonth = targetDate.getMonth();
  const normalizedFixedName = normalizeText(expenseDoc.nome);
  const fixedId = expenseDoc.id ? String(expenseDoc.id) : null;

  return financeData.some((entry) => {
    if (!entry || entry.tipoMovimento !== "saida") return false;

    const matchesById =
      Boolean(fixedId) &&
      (String(entry.despesaFixaId || "") === fixedId ||
        String(entry.origemContaId || "") === fixedId);

    const normalizedEntryDescription = normalizeText(
      entry.descricao || entry.nome || ""
    );
    const matchesByDescription =
      Boolean(normalizedFixedName) &&
      normalizedEntryDescription.length > 0 &&
      normalizedEntryDescription === normalizedFixedName;

    if (!matchesById && !matchesByDescription) return false;

    const paymentDates = extractExpensePaymentDates(entry);
    if (paymentDates.length === 0) return false;

    return paymentDates.some((ts) => {
      const paymentDate = new Date(Number(ts));
      if (Number.isNaN(paymentDate.getTime())) return false;
      return (
        paymentDate.getFullYear() === targetYear && paymentDate.getMonth() === targetMonth
      );
    });
  });
}

function createDateInMonth(year, monthIndex, desiredDay) {
  const date = new Date(year, monthIndex, 1);
  const lastDayOfMonth = new Date(
    date.getFullYear(),
    date.getMonth() + 1,
    0
  ).getDate();
  const effectiveDay = Math.min(desiredDay, lastDayOfMonth);
  const result = new Date(date.getFullYear(), date.getMonth(), effectiveDay);
  result.setHours(0, 0, 0, 0);
  return result;
}

export function calculateNextDueDate(
  dueDay,
  reference = new Date(),
  expenseDoc = null,
  financeData = []
) {
  const desiredDay = normalizeDueDay(dueDay);
  const baseDate = new Date(reference);
  baseDate.setHours(0, 0, 0, 0);

  const baseYear = baseDate.getFullYear();
  const baseMonth = baseDate.getMonth();

  // Dia menor que hoje -> já passou neste mês, vai para o mês seguinte.
  // Dia maior ou igual a hoje -> começa neste mês.
  let monthOffset = desiredDay < baseDate.getDate() ? 1 : 0;
  let target = createDateInMonth(baseYear, baseMonth + monthOffset, desiredDay);

  if (target.getTime() < baseDate.getTime()) {
    monthOffset += 1;
    target = createDateInMonth(baseYear, baseMonth + monthOffset, desiredDay);
  }

  if (expenseDoc && isFixedExpensePaidInCycle(expenseDoc, target, financeData)) {
    monthOffset += 1;
    target = createDateInMonth(baseYear, baseMonth + monthOffset, desiredDay);
  }

  return target;
}

export function calculateDaysUntilDue(dueDate, reference = new Date()) {
  const todayMs = startOfDayMs(reference);
  const targetMs = startOfDayMs(dueDate);
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.round((targetMs - todayMs) / msPerDay);
}

export function enrichFixedExpense(
  expenseDoc,
  reference = new Date(),
  financeData = []
) {
  const dueDay = normalizeDueDay(expenseDoc?.diaVencimento);
  const nextDueDate = calculateNextDueDate(
    dueDay,
    reference,
    expenseDoc,
    financeData
  );
  const daysRemaining = calculateDaysUntilDue(
    nextDueDate,
    reference
  );

  const amountNum = parseFixedAmount(expenseDoc?.valorFixo);
  const variableAmount =
    typeof expenseDoc?.valorVariavel === "boolean"
      ? expenseDoc.valorVariavel
      : amountNum <= 0;

  const expenseNature =
    expenseDoc?.categoriaBem === "duravel"
      ? "duravel"
      : expenseDoc?.categoriaBem === "fixa" || expenseDoc?.despesaFixa
      ? "fixa"
      : "consumo";

  return {
    ...expenseDoc,
    nome: String(expenseDoc?.nome || "").trim(),
    valorVariavel: variableAmount,
    valorFixo: variableAmount ? 0 : amountNum,
    diaVencimento: dueDay,
    categoriaBem: expenseNature,
    despesaFixa: true,
    ministerio: expenseDoc?.ministerio || "",
    observacao: expenseDoc?.observacao || "",
    ativo: expenseDoc?.ativo !== false,
    proximoVencimentoDate: nextDueDate,
    proximoVencimentoMs: nextDueDate.getTime(),
    diasRestantes: daysRemaining,
  };
}

export async function listFixedExpenses(churchId, financeData = []) {
  if (!churchId) return [];
  const q = query(collection(db, COLLECTION), where("igrejaId", "==", churchId));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) =>
      enrichFixedExpense({ id: d.id, ...d.data() }, new Date(), financeData)
    )
    .sort((a, b) => a.diasRestantes - b.diasRestantes);
}

export async function createFixedExpense(payload) {
  const now = Date.now();
  const variableAmount = Boolean(payload.valorVariavel);
  const docData = {
    igrejaId: payload.igrejaId,
    idUsuario: payload.idUsuario || null,
    nome: String(payload.nome || "").trim(),
    valorVariavel: variableAmount,
    valorFixo: variableAmount ? 0 : parseFixedAmount(payload.valorFixo),
    diaVencimento: normalizeDueDay(payload.diaVencimento),
    categoriaBem: payload.categoriaBem === "duravel" ? "duravel" : "fixa",
    despesaFixa: true,
    ministerio: payload.ministerio || "",
    observacao: String(payload.observacao || "").trim(),
    ativo: payload.ativo !== false,
    createdAt: now,
    updatedAt: now,
  };
  const ref = await addDoc(collection(db, COLLECTION), docData);
  return enrichFixedExpense({ id: ref.id, ...docData });
}

export async function updateFixedExpense(id, payload) {
  const variableAmount =
    payload.valorVariavel !== undefined ? Boolean(payload.valorVariavel) : undefined;

  const updatedData = {
    ...(payload.nome !== undefined ? { nome: String(payload.nome).trim() } : {}),
    ...(variableAmount !== undefined ? { valorVariavel: variableAmount } : {}),
    ...(payload.valorFixo !== undefined
      ? { valorFixo: variableAmount ? 0 : parseFixedAmount(payload.valorFixo) }
      : {}),
    ...(payload.diaVencimento !== undefined
      ? { diaVencimento: normalizeDueDay(payload.diaVencimento) }
      : {}),
    ...(payload.categoriaBem !== undefined
      ? {
          categoriaBem:
            payload.categoriaBem === "duravel" ? "duravel" : "fixa",
        }
      : {}),
    ...(payload.ministerio !== undefined
      ? { ministerio: payload.ministerio || "" }
      : {}),
    ...(payload.observacao !== undefined
      ? { observacao: String(payload.observacao).trim() }
      : {}),
    ...(payload.ativo !== undefined ? { ativo: Boolean(payload.ativo) } : {}),
    updatedAt: Date.now(),
  };

  await updateDoc(doc(db, COLLECTION, id), updatedData);
}

export async function deleteFixedExpense(id) {
  await deleteDoc(doc(db, COLLECTION, id));
}
