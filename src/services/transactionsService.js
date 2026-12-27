// src/services/transactionsService.js

// Correção 20: detecção única de dízimo — usa a função canônica
// `isMovimentoDizimo` (normaliza acentos, exige entrada) em vez da
// comparação exata `item.tipo === "Dízimo"`.
import { isTitheMovement } from "../domain/titheRules";
export function normalizeUri(uri) {
  if (!uri) return null;
  if (
    uri.startsWith("file://") ||
    uri.startsWith("content://") ||
    uri.startsWith("http")
  ) {
    return uri;
  }
  return `file://${uri}`;
}

export function pathWithoutPrefix(uri) {
  if (!uri) return null;
  return uri.replace("file://", "");
}

export function originText(item) {
  if (item.tipoMovimento !== "saida" && item.kind !== "pagamento") return null;

  if (item.origemPagamento === "caixinha") {
    return item.caixinhaNome || "Caixinha";
  }
  if (item.origemPagamento === "geral") {
    return "Caixa livre";
  }

  const paid = item.valoresPagos || [];
  if (paid.length > 0) {
    const last = paid[paid.length - 1];
    if (last?.origemPagamento === "caixinha") {
      return last.caixinhaNome || "Caixinha";
    }
    if (last?.origemPagamento === "geral") {
      return "Caixa livre";
    }
  }

  return null;
}

function isInstallmentExpense(item, installments) {
  if (item?.tipoMovimento !== "saida") return false;
  if (Array.isArray(installments) && installments.length > 1) return true;
  if ((Number(item.quantidadeParcelas) || 0) > 1) return true;
  return false;
}

function normalizeBalanceAfterRecord(value) {
  if (value == null || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

function isCashBoxRecord(item) {
  return (
    item?.tipoMovimento === "caixinha" ||
    item?.tipoMovimento === "informativo" ||
    item?.tipoRegistro === "caixinha" ||
    !!item?.isCaixinha
  );
}

function normalizeCashBoxAction(item) {
  const raw = String(
    item?.acaoCaixinha || item?.direcao || item?.acao || ""
  )
    .trim()
    .toLowerCase();
  if (raw === "retirar" || raw === "retirada" || raw === "saque") {
    return "retirar";
  }
  if (raw === "guardar" || raw === "deposito" || raw === "depósito") {
    return "guardar";
  }
  return null;
}

function extractResponsibleName(item) {
  const candidates = [
    item?.nomeUsuario,
    item?.usuarioNome,
    item?.criadoPorNome,
    item?.responsavelNome,
    item?.autorNome,
    item?.nomeAutor,
    item?.nomeCriador,
    item?.raw?.nomeUsuario,
    item?.raw?.usuarioNome,
    item?.raw?.criadoPorNome,
    item?.raw?.responsavelNome,
    item?.raw?.autorNome,
    item?.raw?.nomeAutor,
    item?.raw?.nomeCriador,
  ];

  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) {
      return c.trim();
    }
  }
  return null;
}

function extractResponsibleId(item) {
  return (
    item?.idUsuario ||
    item?.usuarioId ||
    item?.criadoPor ||
    item?.uid ||
    item?.raw?.idUsuario ||
    item?.raw?.usuarioId ||
    item?.raw?.criadoPor ||
    item?.raw?.uid ||
    null
  );
}

export function buildHistoryRows(
  financeData,
  hideNamesInApp,
  hideNamesFromFiscal,
  isFiscal
) {
  const rows = [];

  (financeData || []).forEach((item) => {
    if (item.tipo === "Saldo inicial") return;

    const sortBase = Number(item.data || item.reg || item.createdAt || 0) || 0;
    const parentCreatedAt = Number(item.createdAt || item.reg || sortBase) || 0;
    const userName = extractResponsibleName(item);
    const userId = extractResponsibleId(item);

    if (isCashBoxRecord(item)) {
      const cashBoxAction = normalizeCashBoxAction(item);
      const cashBoxName =
        item.nomeCaixinha || item.caixinhaNome || item.caixinha || null;
      const cashBoxAmount =
        Number(
          item.valor ?? item.valorTotal ?? item.quantia ?? item.preco ?? 0
        ) || 0;

      const cashBoxDescription =
        item.descricao ||
        (cashBoxAction === "retirar"
          ? cashBoxName
            ? `Retirada · ${cashBoxName}`
            : "Retirada da caixinha"
          : cashBoxAction === "guardar"
          ? cashBoxName
            ? `Guardado · ${cashBoxName}`
            : "Guardado na caixinha"
          : cashBoxName
          ? `Caixinha · ${cashBoxName}`
          : "Movimento de caixinha");

      rows.push({
        ...item,
        kind: "caixinha",
        rowId: item.id || `caixinha_${parentCreatedAt}`,
        tipoMovimento: "caixinha",
        isCaixinha: true,
        acaoCaixinha: cashBoxAction,
        nomeCaixinha: cashBoxName,
        caixinhaNome: cashBoxName,
        caixinhaId: item.caixinhaId || null,
        descricao: cashBoxDescription,
        data: sortBase,
        valor: cashBoxAmount,
        valorTotal: cashBoxAmount,
        observacao: item.observacao || null,
        nomeUsuario: userName,
        idUsuario: userId,
        reg: parentCreatedAt,
        sortKey: sortBase,
        createdAt: parentCreatedAt,
        parcelaNumero: null,
        parcelaTotal: null,
        ocultarDizimista: false,
      });
      return;
    }

    const overallStatus = item.status || "quitada";
    if (
      overallStatus === "aberta" &&
      (!item.valoresPagos || item.valoresPagos.length === 0) &&
      (!item.valoresRecebidos || item.valoresRecebidos.length === 0) &&
      (!item.parcelas || item.parcelas.length === 0)
    ) {
      return;
    }

    const paid = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
    const received = Array.isArray(item.valoresRecebidos)
      ? item.valoresRecebidos
      : [];
    const installments = Array.isArray(item.parcelas) ? item.parcelas : [];
    const recordBalanceNum = normalizeBalanceAfterRecord(
      item.saldoAposRegistro
    );

    const rawInstallmentCount =
      Number(item.quantidadeParcelas) ||
      (installments.length > 0 ? installments.length : 0);
    const isInstallment = rawInstallmentCount > 1;
    const installmentCount = isInstallment ? rawInstallmentCount : null;

    const isTithe = isTitheMovement(item);
    const hideTither =
      isTithe &&
      (Boolean(hideNamesInApp) ||
        (Boolean(isFiscal) && Boolean(hideNamesFromFiscal)));

    let finalDescription = item.descricao || item.tipo || "Sem descrição";
    if (hideTither) {
      finalDescription = "Dízimo";
    }

    if (item.tipoMovimento === "saida" && paid.length > 0) {
      paid.forEach((p, idx) => {
        const paymentTimestamp = Number(p.data || sortBase) || sortBase;
        const installmentNumber = isInstallment
          ? p.parcelaNumero != null
            ? p.parcelaNumero
            : idx + 1
          : null;

        rows.push({
          kind: "pagamento",
          rowId: `${item.id}_pag_${p.id || idx}`,
          id: item.id,
          tipoMovimento: "saida",
          tipo: item.tipo || "Pagamento",
          categoriaBem: p.categoriaBem || item.categoriaBem || null,
          descricao: finalDescription,
          data: paymentTimestamp,
          valorTotal: Number(p.valor) || 0,
          valorPagoTotal: Number(p.valor) || 0,
          saldoAposRegistro:
            normalizeBalanceAfterRecord(p.saldoAposRegistro) ?? recordBalanceNum,
          status: "quitada",
          observacao: item.observacao || null,
          origemPagamento: p.origemPagamento || item.origemPagamento || null,
          caixinhaNome: p.caixinhaNome || item.caixinhaNome || null,
          caixinhaId: p.caixinhaId || item.caixinhaId || null,
          nomeUsuario: extractResponsibleName(p) || userName,
          idUsuario: extractResponsibleId(p) || userId,
          parcelaNumero: installmentNumber,
          parcelaTotal: installmentCount,
          registroPaiId: item.id,
          reg: parentCreatedAt,
          sortKey: paymentTimestamp,
          createdAt: parentCreatedAt,
          reciboUrl: item.reciboUrl || null,
          ocultarDizimista: hideTither,
        });
      });
      return;
    }

    if (item.tipoMovimento === "saida" && installments.length > 0) {
      const paidInstallments = installments.filter(
        (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
      );
      if (paidInstallments.length > 0) {
        paidInstallments.forEach((p, idx) => {
          const paymentTimestamp =
            Number(p.dataPagamento || p.pagoEm || p.data || sortBase) ||
            sortBase;
          rows.push({
            kind: "pagamento",
            rowId: `${item.id}_parc_${p.numero || p.id || idx}`,
            id: item.id,
            tipoMovimento: "saida",
            tipo: item.tipo || "Pagamento",
            categoriaBem: p.categoriaBem || item.categoriaBem || null,
            descricao: finalDescription,
            data: paymentTimestamp,
            valorTotal: Number(p.valor) || 0,
            valorPagoTotal: Number(p.valor) || 0,
            saldoAposRegistro:
              normalizeBalanceAfterRecord(p.saldoAposRegistro) ??
              recordBalanceNum,
            status: "quitada",
            observacao: item.observacao || null,
            origemPagamento: p.origemPagamento || item.origemPagamento || null,
            caixinhaNome: p.caixinhaNome || item.caixinhaNome || null,
            caixinhaId: p.caixinhaId || item.caixinhaId || null,
            nomeUsuario: extractResponsibleName(p) || userName,
            idUsuario: extractResponsibleId(p) || userId,
            parcelaNumero: isInstallment
              ? p.numero != null
                ? p.numero
                : idx + 1
              : null,
            parcelaTotal: installmentCount,
            registroPaiId: item.id,
            reg: parentCreatedAt,
            sortKey: paymentTimestamp,
            createdAt: parentCreatedAt,
            reciboUrl: item.reciboUrl || null,
            ocultarDizimista: hideTither,
          });
        });
        return;
      }
    }

    if (isInstallmentExpense(item, installments)) {
      return;
    }

    if (item.tipoMovimento === "entrada" && received.length > 0) {
      received.forEach((p, idx) => {
        const receiptTimestamp = Number(p.data || sortBase) || sortBase;
        rows.push({
          kind: "recebimento",
          rowId: `${item.id}_rec_${p.id || idx}`,
          id: item.id,
          tipoMovimento: "entrada",
          tipo: item.tipo || "Recebimento",
          descricao: finalDescription,
          data: receiptTimestamp,
          observacao: item.observacao || null,
          valorTotal: Number(p.valor) || 0,
          valorRecebidoTotal: Number(p.valor) || 0,
          saldoAposRegistro:
            normalizeBalanceAfterRecord(p.saldoAposRegistro) ?? recordBalanceNum,
          status: "quitada",
          nomeUsuario: extractResponsibleName(p) || userName,
          idUsuario: extractResponsibleId(p) || userId,
          registroPaiId: item.id,
          reg: parentCreatedAt,
          sortKey: receiptTimestamp,
          createdAt: parentCreatedAt,
          reciboUrl: item.reciboUrl || null,
          ocultarDizimista: hideTither,
        });
      });
      return;
    }

    if (overallStatus !== "quitada" && overallStatus !== "paga") {
      return;
    }

    rows.push({
      ...item,
      kind: "registro",
      rowId: item.id,
      sortKey: sortBase,
      createdAt: parentCreatedAt,
      saldoAposRegistro: recordBalanceNum,
      observacao: item.observacao || null,
      nomeUsuario: userName,
      idUsuario: userId,
      reg: parentCreatedAt,
      parcelaNumero: null,
      parcelaTotal: null,
      descricao: finalDescription,
      ocultarDizimista: hideTither,
    });
  });

  return rows.sort((a, b) => {
    const dateA = Number(a.sortKey || a.data || a.reg || 0) || 0;
    const dateB = Number(b.sortKey || b.data || b.reg || 0) || 0;
    if (dateB !== dateA) return dateB - dateA;
    return String(b.rowId || "").localeCompare(String(a.rowId || ""));
  });
}