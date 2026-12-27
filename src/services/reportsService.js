import { isTithe } from "./tithesService";
import {
  roundCurrency,
  itemDate,
  endOfDayTs,
  toTs,
  realizedIncomeUntil,
  realizedExpenseUntil,
} from "../utils/financial";

export function selectInitialBalance(list) {
  const candidates = (list || []).filter(
    (i) => i?.tipo === "Saldo inicial"
  );
  if (candidates.length === 0) return null;
  // Correção 17: com dois documentos "Saldo inicial", a leitura não pode
  // depender da ordem da lista (o FinanceiroContext ordena por `reg` desc,
  // então `find` pegava o mais recente). O canônico é o MAIS ANTIGO, pela
  // data do documento (`data`/`createdAt`/`reg`, via `dataDoItem`); o
  // desempate por `reg` e por `id` só garante determinismo quando as datas
  // são iguais. É a mesma função usada pela tela de configurações, então
  // relatório e tela sempre leem o mesmo documento.
  return candidates.reduce((oldest, item) => {
    const itemTimestamp = itemDate(item);
    const oldestTimestamp = itemDate(oldest);
    if (itemTimestamp !== oldestTimestamp) return itemTimestamp < oldestTimestamp ? item : oldest;
    const itemReg = Number(item?.reg || 0) || 0;
    const oldestReg = Number(oldest?.reg || 0) || 0;
    if (itemReg !== oldestReg) return itemReg < oldestReg ? item : oldest;
    return String(item?.id || "") < String(oldest?.id || "")
      ? item
      : oldest;
  });
}

export function seedInitialBalance(list, church) {
  const item = selectInitialBalance(list);
  if (item) {
    return roundCurrency(
      Number(item.valorTotal) || Number(item.valorRecebidoTotal) || 0
    );
  }
  return roundCurrency(Number(church?.saldoInicial) || 0);
}

function ministryName(item) {
  const ministry = String(item?.ministerio || "").trim();
  return ministry || "Sem ministério";
}

function valueInRange(item, startTimestamp, cap, fnUntil) {
  if (cap < startTimestamp) return 0;
  const untilEnd = fnUntil(item, cap);
  const untilBefore = startTimestamp > 0 ? fnUntil(item, startTimestamp - 1) : 0;
  return Math.max(0, untilEnd - untilBefore);
}

export function realizedInRange(list, startTimestamp, endTimestamp) {
  const cap = Math.min(endTimestamp, endOfDayTs());
  let income = 0;
  let expenses = 0;
  let tithes = 0;
  const byIncomeType = {};
  const byExpenseType = {};
  const byExpenseMinistry = {};
  let count = 0;

  (list || []).forEach((item) => {
    if (item.tipo === "Saldo inicial") return;
    const type = item.tipo || "Outros";

    if (item.tipoMovimento === "entrada") {
      const incomeValue = valueInRange(
        item,
        startTimestamp,
        cap,
        realizedIncomeUntil
      );
      if (incomeValue > 0) {
        income += incomeValue;
        byIncomeType[type] = (byIncomeType[type] || 0) + incomeValue;
        if (isTithe(item)) tithes += incomeValue;
      }

      const received = Array.isArray(item.valoresRecebidos)
        ? item.valoresRecebidos
        : [];
      if (received.length > 0) {
        received.forEach((r) => {
          const ts = toTs(r.data);
          if (ts && ts >= startTimestamp && ts <= cap) count += 1;
        });
        return;
      }

      const ts = toTs(item.data) || itemDate(item);
      if (ts && ts >= startTimestamp && ts <= cap) count += 1;
      return;
    }

    if (item.tipoMovimento !== "saida") return;

    const expenseValue = valueInRange(
      item,
      startTimestamp,
      cap,
      realizedExpenseUntil
    );
    if (expenseValue > 0) {
      expenses += expenseValue;
      byExpenseType[type] = (byExpenseType[type] || 0) + expenseValue;
      const min = ministryName(item);
      byExpenseMinistry[min] = (byExpenseMinistry[min] || 0) + expenseValue;
    }

    const paid = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
    if (paid.length > 0) {
      paid.forEach((p) => {
        const ts = toTs(p.data);
        if (ts && ts >= startTimestamp && ts <= cap) count += 1;
      });
      return;
    }

    const installments = Array.isArray(item.parcelas) ? item.parcelas : [];
    const paidInstallments = installments.filter(
      (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
    );
    if (paidInstallments.length > 0) {
      paidInstallments.forEach((p) => {
        const ts = toTs(p.dataPagamento || p.pagoEm || p.data);
        if (ts && ts >= startTimestamp && ts <= cap) count += 1;
      });
      return;
    }

    const ts = toTs(item.data) || itemDate(item);
    if (ts && ts >= startTimestamp && ts <= cap) count += 1;
  });

  return {
    income: roundCurrency(income),
    expenses: roundCurrency(expenses),
    tithes: roundCurrency(tithes),
    byIncomeType,
    byExpenseType,
    byExpenseMinistry,
    count,
  };
}

export function accumulatedUntil(list, seed, untilTimestamp) {
  if (untilTimestamp < 0) return roundCurrency(seed);
  const movement = realizedInRange(list, 0, untilTimestamp);
  return roundCurrency(seed + movement.income - movement.expenses);
}

export function buildPeriodHistory(list, startTimestamp, endTimestamp) {
  const cap = Math.min(endTimestamp, endOfDayTs());
  const rows = [];

  (list || []).forEach((item) => {
    if (item.tipo === "Saldo inicial") return;
    const baseDescription = item.descricao || item.tipo || "Movimento";
    const type = item.tipo || "Outros";
    const expenseNature = item.categoriaBem || "";
    const isFixedExpense = Boolean(item.despesaFixa);
    const totalAmount = Number(item.valorTotal) || 0;
    const status = item.status || "";
    const originalInstallments = Array.isArray(item.parcelas) ? item.parcelas : [];

    if (item.tipoMovimento === "entrada") {
      const received = Array.isArray(item.valoresRecebidos)
        ? item.valoresRecebidos
        : [];
      if (received.length > 0) {
        received.forEach((r, idx) => {
          const ts = toTs(r.data);
          if (!ts || ts < startTimestamp || ts > cap) return;
          rows.push({
            id: `${item.id}_r_${idx}`,
            tipoMovimento: "entrada",
            tipo: type,
            categoriaBem: expenseNature,
            despesaFixa: false,
            descricao: baseDescription,
            data: ts,
            valorTotal: totalAmount,
            valorRecebidoTotal: Number(r.valor) || 0,
            valorPagoTotal: 0,
          });
        });
        return;
      }
      const ts = toTs(item.data) || itemDate(item);
      if (!ts || ts < startTimestamp || ts > cap) return;
      rows.push({
        id: item.id,
        tipoMovimento: "entrada",
        tipo: type,
        categoriaBem: expenseNature,
        despesaFixa: false,
        descricao: baseDescription,
        data: ts,
        valorTotal: totalAmount,
        valorRecebidoTotal: Number(item.valorRecebidoTotal) || 0,
        valorPagoTotal: 0,
      });
      return;
    }

    if (item.tipoMovimento !== "saida") return;

    const paid = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
    if (paid.length > 0) {
      paid.forEach((p, idx) => {
        const ts = toTs(p.data);
        if (!ts || ts < startTimestamp || ts > cap) return;
        const installmentSuffix =
          p.parcelaNumero != null ? ` (${p.parcelaNumero}ª parc.)` : "";
        rows.push({
          id: `${item.id}_p_${idx}`,
          tipoMovimento: "saida",
          tipo: type,
          categoriaBem: expenseNature,
          despesaFixa: isFixedExpense,
          descricao: `${baseDescription}${installmentSuffix}`,
          data: ts,
          valorTotal: totalAmount,
          status,
          parcelas: originalInstallments,
          valorRecebidoTotal: 0,
          valorPagoTotal: Number(p.valor) || 0,
        });
      });
      return;
    }

    const installments = Array.isArray(item.parcelas) ? item.parcelas : [];
    const paidInstallments = installments.filter(
      (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
    );
    if (paidInstallments.length > 0) {
      paidInstallments.forEach((p, idx) => {
        const ts = toTs(p.dataPagamento || p.pagoEm || p.data);
        if (!ts || ts < startTimestamp || ts > cap) return;
        rows.push({
          id: `${item.id}_parc_${p.numero || idx}`,
          tipoMovimento: "saida",
          tipo: type,
          categoriaBem: expenseNature,
          despesaFixa: isFixedExpense,
          descricao: `${baseDescription} (${p.numero || "?"}ª parc.)`,
          data: ts,
          valorTotal: totalAmount,
          status,
          parcelas: originalInstallments,
          valorRecebidoTotal: 0,
          valorPagoTotal: Number(p.valor) || 0,
        });
      });
      return;
    }

    const ts = toTs(item.data) || itemDate(item);
    if (!ts || ts < startTimestamp || ts > cap) return;
    rows.push({
      id: item.id,
      tipoMovimento: "saida",
      tipo: type,
      categoriaBem: expenseNature,
      despesaFixa: isFixedExpense,
      descricao: baseDescription,
      data: ts,
      valorTotal: totalAmount,
      status,
      parcelas: originalInstallments,
      valorRecebidoTotal: 0,
      valorPagoTotal: Number(item.valorPagoTotal) || 0,
    });
  });

  return rows.sort((a, b) => (a.data || 0) - (b.data || 0));
}

export function formatReportStatusMessage(reportStatus) {
  if (!reportStatus) return "";
  if (reportStatus.mode === "VITALICIO") return "Acesso vitalício";
  if (reportStatus.released) {
    const days = Number(reportStatus.daysRemaining || 0);
    return `${days} ${days === 1 ? "dia restante" : "dias restantes"} de liberação de relatórios.`;
  }
  return "Prazo encerrado. Toque em Liberar Relatório para liberar 15 dias por R$ 1,00 via Pix.";
}