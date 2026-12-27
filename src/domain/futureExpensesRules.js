/**
 * Regras puras de Despesas Futuras, Parcelamentos e Projeção (sem React, sem Firestore e sem ciclo).
 *
 * Correção 26 — CANÔNICA de "a receber / a pagar (posição de hoje)":
 * `receivableItemValue`, `payableItemValue`, `pendingExpenseTotals` e
 * `isInstallmentOpen` são a única implementação desses conceitos. As
 * cópias em utils/financial.js viraram delegações finas para cá, e
 * domain/accountsRules.js usa `isInstallmentOpen` para montar a lista
 * de contas a pagar. Conceito DIFERENTE que continua separado:
 * - "lista de contas a receber" (tela A Receber, sem filtro de
 *   data): `calculateReceivableItemValue`, em domain/accountsRules.js.
 * (O conceito "até o fim do período" — `valorAReceberAte` /
 * `valorAPagarAte` em utils/financial.js — foi removido na
 * correção 30 por não ter chamadores.)
 */

import { monthKey } from "./monthKey";
import { roundCurrency } from "../utils/money";
import { endOfDayTs } from "../utils/dates";

/** @typedef {import("./types").Registro} Registro */
/** @typedef {import("./types").Parcela} Parcela */

// Correção 23: delega ao `roundCurrency` único (utils/money.js) —
// implementação idêntica à anterior.
export function roundExpense(v) {
  return roundCurrency(v);
}

// Correção 23: NÃO unificado com `itemDate` (utils/dates.js).
// DIVERGÊNCIA: mesma que `titheItemDate` — só `Number(...)`,
// então Timestamp do Firestore e strings de data viram 0 aqui
// (Date funciona, pois `Number(date)` é o timestamp), enquanto o
// canônico os converte em timestamp. Unificar mudaria as
// pendências/projeções, então a implementação própria foi mantida
// de propósito.
export function expenseItemDate(item) {
  return Number(item?.data || item?.createdAt || item?.reg || 0) || 0;
}

// Correção 23: delega ao `endOfDayTs` único (utils/dates.js) —
// implementação idêntica à anterior.
export function endOfDayExpenseTs(d = new Date()) {
  return endOfDayTs(d);
}

export function isInstallmentOpen(installment) {
  if (!installment) return false;
  if (installment.status === "paga" || installment.status === "quitada") return false;
  if (installment.pago || installment.dataPagamento || installment.pagoEm) return false;
  return installment.status === "aberta" || !installment.status;
}

/**
 * Valor pendente a pagar de uma saída (posição de hoje).
 *
 * Correção 26: canônica do conceito. Usada pelo FinanceiroContext
 * (saldo projetado da Home), por `pendingExpenseTotals`, por
 * `projectionHorizonMonths` e (via delegação) por
 * utils/financial.js.
 * @param {Registro} item
 * @returns {number} Falta a pagar (0 quando quitada ou sem pendência).
 */
export function payableItemValue(item) {
  if (item?.tipoMovimento !== "saida") return 0;
  if (item?.status === "quitada") return 0;

  const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
  if (parcelas.length > 0) {
    return roundExpense(
      parcelas.reduce((acc, p) => {
        if (isInstallmentOpen(p)) {
          return acc + (Number(p.valor) || 0);
        }
        return acc;
      }, 0)
    );
  }

  const total = Number(item.valorTotal) || 0;
  const pago = Number(item.valorPagoTotal) || 0;
  const missing = roundExpense(total - pago);
  return missing > 0 ? missing : 0;
}

/**
 * Valor a receber de uma entrada futura (data estritamente após o limite informado).
 *
 * Correção 26: canônica do conceito. Usada pelo FinanceiroContext
 * (saldo projetado da Home), por `pendingExpenseTotals`, por
 * `projectionHorizonMonths` e (via delegação) por
 * utils/financial.js. A data é lida com `expenseItemDate`
 * (só `Number(...)`, ver comentário acima) — Timestamp do
 * Firestore e string de data valem 0, ou seja, o lançamento não
 * conta como futuro. Divergência conhecida, mantida de propósito
 * desde a correção 23.
 * @param {Registro} item
 * @param {number} [limitTs] - Fim do dia de hoje em ms.
 * @returns {number} Falta a receber (0 quando não é entrada futura).
 */
export function receivableItemValue(item, limitTs = endOfDayExpenseTs()) {
  if (item?.tipoMovimento !== "entrada") return 0;
  if (item?.tipo === "Saldo inicial") return 0;

  const ts = expenseItemDate(item);
  if (!ts || ts <= limitTs) return 0;

  const total = Number(item.valorTotal) || 0;
  const recebido = Number(item.valorRecebidoTotal) || 0;
  const missing = roundExpense(total - recebido);
  return missing > 0 ? missing : 0;
}

/**
 * Totais pendentes de hoje (Home / FinanceiroContext).
 *
 * Correção 26: canônica do conceito. É esta que o
 * FinanceiroContext chama para `totalReceivable` / `totalPayable` /
 * `projectedBalance` da Home.
 * @param {Registro[]} list - Histórico COMPLETO da igreja.
 * @param {number} [todayLimit] - Fim do dia de hoje em ms.
 * @returns {{ totalReceivable: number, totalPayable: number }}
 */
export function pendingExpenseTotals(list, todayLimit = endOfDayExpenseTs()) {
  let receivable = 0;
  let payable = 0;

  (list || []).forEach((item) => {
    receivable += receivableItemValue(item, todayLimit);
    payable += payableItemValue(item);
  });

  return {
    totalReceivable: roundExpense(receivable),
    totalPayable: roundExpense(payable),
  };
}

/**
 * Calcula quantos meses à frente existem pendências (a receber ou a pagar).
 */
export function projectionHorizonMonths(list, refDate = new Date()) {
  const now = refDate instanceof Date ? refDate : new Date(refDate);
  const nowTs = now.getTime();
  let maxTs = 0;

  for (const item of list || []) {
    if (item?.tipoMovimento === "entrada") {
      const missing = receivableItemValue(item, nowTs);
      if (!(missing > 0.001)) continue;
      const ts = expenseItemDate(item);
      if (ts && ts > nowTs) maxTs = Math.max(maxTs, ts);
      continue;
    }

    if (item?.tipoMovimento !== "saida") continue;

    const missing = payableItemValue(item);
    if (!(missing > 0.001)) continue;

    const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
    let tookInstallment = false;

    for (const p of parcelas) {
      if (!isInstallmentOpen(p)) continue;
      const ts = Number(p?.vencimento || p?.data || 0);
      if (ts) {
        maxTs = Math.max(maxTs, ts);
        tookInstallment = true;
      }
    }

    if (tookInstallment) continue;
    if (item.tipo === "Sem Prazo" && !item.vencimento) continue;

    const ts = Number(
      item.vencimento || item.data || expenseItemDate(item) || 0
    );
    if (ts && ts > nowTs) maxTs = Math.max(maxTs, ts);
  }

  if (!maxTs) return 1;

  const fim = new Date(maxTs);
  const months =
    (fim.getFullYear() - now.getFullYear()) * 12 +
    (fim.getMonth() - now.getMonth());

  return Math.max(1, months);
}

/**
 * Agrupa parcelamentos e saídas pendentes por descrição ao longo de `mesesChaves`
 * (ex.: ["2026-11", "2026-12", ...]) e acumula o restante após o último mês.
 */
export function groupInstallmentsByMonths(list, mesesChaves = []) {
  const descriptionMonthMap = {};
  const lastMonthKey = mesesChaves[mesesChaves.length - 1] || "";

  function ensureEntry(desc) {
    if (!descriptionMonthMap[desc]) {
      descriptionMonthMap[desc] = { months: {}, extraValue: 0 };
    }
    return descriptionMonthMap[desc];
  }

  (list || []).forEach((item) => {
    if (item?.tipoMovimento !== "saida") return;
    const desc = String(item?.descricao || item?.tipo || "Despesa").trim();
    const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];

    if (parcelas.length > 0) {
      parcelas.forEach((p) => {
        if (!isInstallmentOpen(p)) return;
        const ts = Number(p?.vencimento || p?.data || 0);
        if (!ts) return;
        const dt = new Date(ts);
        if (Number.isNaN(dt.getTime())) return;

        const monthKeyStr = monthKey(dt);
        const entry = ensureEntry(desc);
        const installmentValue = Number(p?.valor) || 0;

        if (mesesChaves.includes(monthKeyStr)) {
          entry.months[monthKeyStr] = roundExpense(
            (entry.months[monthKeyStr] || 0) + installmentValue
          );
        } else if (lastMonthKey && monthKeyStr > lastMonthKey) {
          entry.extraValue = roundExpense(entry.extraValue + installmentValue);
        }
      });
      return;
    }

    const total = Number(item?.valorTotal) || 0;
    const pago = Number(item?.valorPagoTotal) || 0;
    const pendente = roundExpense(total - pago);
    if (pendente > 0 && item?.status !== "quitada") {
      const ts = Number(item?.data || expenseItemDate(item) || 0);
      if (!ts) return;
      const dt = new Date(ts);
      if (Number.isNaN(dt.getTime())) return;

      const monthKeyStr = monthKey(dt);
      const entry = ensureEntry(desc);

      if (mesesChaves.includes(monthKeyStr)) {
        entry.months[monthKeyStr] = roundExpense((entry.months[monthKeyStr] || 0) + pendente);
      } else if (lastMonthKey && monthKeyStr > lastMonthKey) {
        entry.extraValue = roundExpense(entry.extraValue + pendente);
      }
    }
  });

  return descriptionMonthMap;
}
