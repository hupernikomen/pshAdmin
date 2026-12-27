/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Calcula a viabilidade de gastos futuros com base em Caixa Livre e comportamento
 * histórico por janela de dias de cada mês anterior, excluindo apenas bens duráveis
 * e considerando o restante das contas (incluindo despesas fixas no ciclo alvo):
 * - Ritmo de saídas do dia 1 até hoje vs. média histórica do mesmo recorte.
 * - Média histórica de entradas do dia selecionado até o fim daquele mês.
 * - Saídas esperadas do dia selecionado até o fim daquele mês (histórico não durável + fixas pendentes do ciclo).
 * - Diagnóstico de viabilidade (Saudável, Apertado ou Inviável) com detalhamento explícito.
 */
import { roundCurrency, itemDate, parseNumber } from "../utils/financial";
import { monthKey } from "../domain/monthKey";
import {
  enrichFixedExpense,
  isFixedExpensePaidInCycle,
} from "./fixedExpensesService";

export { parseNumber };

export function addOneMonth(d) {
  const x = new Date(d);
  x.setMonth(x.getMonth() + 1);
  return x;
}

export function lastDayOfMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

export function isDurableGood(item) {
  return item?.categoriaBem === "duravel";
}

export function filterOutDurableGoods(data) {
  if (!Array.isArray(data)) return [];
  return data.filter((record) => {
    const ehSaida = record?.tipoMovimento === "saida" || record?.tipo === "saida";
    if (!ehSaida) return true;
    return !isDurableGood(record);
  });
}

function getIncomeEntries(item) {
  if (
    !item ||
    item.tipoMovimento !== "entrada" ||
    item.tipo === "Saldo inicial"
  ) {
    return [];
  }
  const received = Array.isArray(item.valoresRecebidos)
    ? item.valoresRecebidos
    : [];
  if (received.length > 0) {
    return received
      .map((r) => ({
        data: Number(r.data || r.pagoEm || item.data || 0),
        valor: Number(r.valor) || 0,
      }))
      .filter((x) => x.data > 0 && x.valor > 0);
  }
  const ts = itemDate(item);
  const amount = Number(item.valorRecebidoTotal ?? item.valorTotal) || 0;
  if (ts > 0 && amount > 0) {
    return [{ data: ts, valor: amount }];
  }
  return [];
}

function getExpenseEntries(item) {
  if (
    !item ||
    item.tipoMovimento !== "saida" ||
    item.tipo === "Saldo inicial" ||
    isDurableGood(item)
  ) {
    return [];
  }
  const paid = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
  if (paid.length > 0) {
    return paid
      .map((p) => ({
        data: Number(p.data || p.pagoEm || item.data || 0),
        valor: Number(p.valor) || 0,
      }))
      .filter((x) => x.data > 0 && x.valor > 0);
  }
  const installments = Array.isArray(item.parcelas) ? item.parcelas : [];
  const paidInstallments = installments.filter(
    (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
  );
  if (paidInstallments.length > 0) {
    return paidInstallments
      .map((p) => ({
        data: Number(p.dataPagamento || p.pagoEm || p.data || item.data || 0),
        valor: Number(p.valor) || 0,
      }))
      .filter((x) => x.data > 0 && x.valor > 0);
  }
  const ts = itemDate(item);
  const amount = Number(item.valorPagoTotal) || 0;
  if (ts > 0 && amount > 0) {
    return [{ data: ts, valor: amount }];
  }
  return [];
}

function listPreviousMonths(financeData, activeChurch, refYear, refMonth) {
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();

  const monthSet = new Set();

  (financeData || []).forEach((item) => {
    const incomeEntries = getIncomeEntries(item);
    const expenseEntries = getExpenseEntries(item);
    [...incomeEntries, ...expenseEntries].forEach((ev) => {
      const d = new Date(ev.data);
      const a = d.getFullYear();
      const m = d.getMonth();
      const beforeTarget = a < refYear || (a === refYear && m < refMonth);
      const beforeToday = a < currentYear || (a === currentYear && m < currentMonth);
      if (beforeTarget && beforeToday) {
        monthSet.add(monthKey(new Date(a, m, 1)));
      }
    });
  });

  if (activeChurch?.createdAt) {
    const created = new Date(Number(activeChurch.createdAt));
    if (!Number.isNaN(created.getTime())) {
      let a = created.getFullYear();
      let m = created.getMonth();
      while (a < refYear || (a === refYear && m < refMonth)) {
        if (a < currentYear || (a === currentYear && m < currentMonth)) {
          monthSet.add(monthKey(new Date(a, m, 1)));
        }
        m += 1;
        if (m > 11) {
          m = 0;
          a += 1;
        }
      }
    }
  }

  return Array.from(monthSet)
    .sort()
    .map((key) => {
      const [anoStr, mesStr] = key.split("-");
      return { year: Number(anoStr), month: Number(mesStr) - 1, key };
    });
}

function sumExpensesInRange(financeData, year, month, startDay, endDay) {
  const lastDay = lastDayOfMonth(year, month);
  const start = Math.max(1, Math.min(startDay, lastDay));
  const end = Math.max(start, Math.min(endDay, lastDay));

  let total = 0;
  (financeData || []).forEach((item) => {
    getExpenseEntries(item).forEach((ev) => {
      const d = new Date(ev.data);
      if (d.getFullYear() === year && d.getMonth() === month) {
        const day = d.getDate();
        if (day >= start && day <= end) {
          total += ev.valor;
        }
      }
    });
  });
  return roundCurrency(total);
}

function sumIncomeInRange(financeData, year, month, startDay, endDay) {
  const lastDay = lastDayOfMonth(year, month);
  const start = Math.max(1, Math.min(startDay, lastDay));
  const end = Math.max(start, Math.min(endDay, lastDay));

  let total = 0;
  (financeData || []).forEach((item) => {
    getIncomeEntries(item).forEach((ev) => {
      const d = new Date(ev.data);
      if (d.getFullYear() === year && d.getMonth() === month) {
        const day = d.getDate();
        if (day >= start && day <= end) {
          total += ev.valor;
        }
      }
    });
  });
  return roundCurrency(total);
}

function calculatePendingFixedInWindow({
  fixedExpenses,
  financeData,
  targetYear,
  targetMonth,
  windowStartDay,
  windowEndDay,
}) {
  if (!Array.isArray(fixedExpenses) || fixedExpenses.length === 0) {
    return 0;
  }

  const lastDay = lastDayOfMonth(targetYear, targetMonth);
  const start = Math.max(1, Math.min(windowStartDay, lastDay));
  const end = Math.max(start, Math.min(windowEndDay, lastDay));

  let fixedTotal = 0;

  fixedExpenses.forEach((fx) => {
    if (!fx || fx.ativo === false || isDurableGood(fx)) return;
    const enriched = enrichFixedExpense(
      fx,
      new Date(targetYear, targetMonth, start),
      financeData || []
    );
    const fixedDay = enriched.diaVencimento;
    if (fixedDay < start || fixedDay > end) return;

    const candidateDateInTargetMonth = new Date(
      targetYear,
      targetMonth,
      Math.min(fixedDay, lastDay)
    );
    const alreadyPaid = isFixedExpensePaidInCycle(
      enriched,
      candidateDateInTargetMonth,
      financeData || []
    );
    if (alreadyPaid) return;

    const fixedAmount = Number(enriched.valorFixo) || 0;
    if (fixedAmount > 0) {
      fixedTotal += fixedAmount;
    }
  });

  return roundCurrency(fixedTotal);
}

export function analyzeExpenseFeasibility({
  financeData,
  fixedExpenses = [],
  freeCash,
  activeChurch,
  targetDate,
  plannedExpenseAmount = 0,
}) {
  const dataWithoutDurables = filterOutDurableGoods(financeData);

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const todayDay = now.getDate();

  const target =
    targetDate instanceof Date && !Number.isNaN(targetDate.getTime())
      ? targetDate
      : now;
  const targetYear = target.getFullYear();
  const targetMonth = target.getMonth();
  const targetDay = target.getDate();

  const isCurrentMonth = targetYear === currentYear && targetMonth === currentMonth;
  const targetLastDay = lastDayOfMonth(targetYear, targetMonth);

  const remainingWindowStartDay = isCurrentMonth ? targetDay : 1;
  const remainingWindowEndDay = targetLastDay;

  const historicalMonths = listPreviousMonths(
    dataWithoutDurables,
    activeChurch,
    targetYear,
    targetMonth
  );
  const baseMonthCount = historicalMonths.length;

  const spendingSoFarToday = sumExpensesInRange(
    dataWithoutDurables,
    currentYear,
    currentMonth,
    1,
    todayDay
  );

  let historicalSumToToday = 0;
  let historicalRemainingIncomeSum = 0;
  let historicalRemainingExpenseSum = 0;

  historicalMonths.forEach(({ year, month }) => {
    historicalSumToToday += sumExpensesInRange(
      dataWithoutDurables,
      year,
      month,
      1,
      todayDay
    );
    historicalRemainingIncomeSum += sumIncomeInRange(
      dataWithoutDurables,
      year,
      month,
      remainingWindowStartDay,
      remainingWindowEndDay
    );
    historicalRemainingExpenseSum += sumExpensesInRange(
      dataWithoutDurables,
      year,
      month,
      remainingWindowStartDay,
      remainingWindowEndDay
    );
  });

  const averageSpendingToToday =
    baseMonthCount > 0 ? roundCurrency(historicalSumToToday / baseMonthCount) : 0;
  const averageRemainingIncome =
    baseMonthCount > 0 ? roundCurrency(historicalRemainingIncomeSum / baseMonthCount) : 0;
  const averageHistoricalRemainingExpenses =
    baseMonthCount > 0 ? roundCurrency(historicalRemainingExpenseSum / baseMonthCount) : 0;

  const pendingFixedExpensesRemaining = calculatePendingFixedInWindow({
    fixedExpenses,
    financeData: dataWithoutDurables,
    targetYear,
    targetMonth,
    windowStartDay: remainingWindowStartDay,
    windowEndDay: remainingWindowEndDay,
  });

  const averageRemainingExpenses = roundCurrency(
    averageHistoricalRemainingExpenses + pendingFixedExpensesRemaining
  );

  const paceDifferenceToToday = roundCurrency(averageSpendingToToday - spendingSoFarToday);
  const acceleratedPace =
    spendingSoFarToday > averageSpendingToToday && baseMonthCount > 0;

  const baseFreeCash = roundCurrency(Number(freeCash) || 0);
  const plannedExpense = roundCurrency(Math.max(0, Number(plannedExpenseAmount) || 0));

  const balanceWithoutNewExpense = roundCurrency(
    baseFreeCash + averageRemainingIncome - averageRemainingExpenses
  );
  const estimatedEndOfMonthBalance = roundCurrency(balanceWithoutNewExpense - plannedExpense);

  const safetyMargin = roundCurrency(Math.max(50, averageRemainingIncome * 0.2));

  let status = "saudavel";
  let statusTitle = "Saudável";
  let statusSummary =
    "O gasto cabe no caixa livre projetado até o fim do mês com margem de segurança.";

  if (estimatedEndOfMonthBalance < 0) {
    status = "inviavel";
    statusTitle = "Inviável";
    statusSummary =
      "Com base no caixa livre e no histórico do período até o fim do mês, o saldo ficaria negativo.";
  } else if (estimatedEndOfMonthBalance < safetyMargin || acceleratedPace) {
    status = "apertado";
    statusTitle = "Viável, mas apertado";
    statusSummary = acceleratedPace
      ? "Fecha no azul, porém os gastos até hoje já estão acima da média histórica para esta altura do mês."
      : "Fecha no azul, mas consome boa parte da folga esperada até o fim do mês.";
  }

  return {
    isCurrentMonth,
    targetYear,
    targetMonth,
    targetDay,
    todayDay,
    remainingWindowStartDay,
    remainingWindowEndDay,
    baseMonthCount,
    baseFreeCash,
    spendingSoFarToday,
    averageSpendingToToday,
    paceDifferenceToToday,
    acceleratedPace,
    averageRemainingIncome,
    averageHistoricalRemainingExpenses,
    pendingFixedExpensesRemaining,
    averageRemainingExpenses,
    plannedExpense,
    balanceWithoutNewExpense,
    estimatedEndOfMonthBalance,
    safetyMargin,
    status,
    statusTitle,
    statusSummary,
  };
}