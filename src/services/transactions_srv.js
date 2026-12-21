// src/services/historicoService.js

// Correção 20: detecção única de dízimo — usa a função canônica
// `isMovimentoDizimo` (normaliza acentos, exige entrada) em vez da
// comparação exata `item.tipo === "Dízimo"`.
import { isMovimentoDizimo } from "../domain/dizimosRegras";
export function normalizarUri(uri) {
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

export function caminhoSemPrefixo(uri) {
  if (!uri) return null;
  return uri.replace("file://", "");
}

export function textoOrigem(item) {
  if (item.tipoMovimento !== "saida" && item.kind !== "pagamento") return null;

  if (item.origemPagamento === "caixinha") {
    return item.caixinhaNome || "Caixinha";
  }
  if (item.origemPagamento === "geral") {
    return "Caixa livre";
  }

  const pagos = item.valoresPagos || [];
  if (pagos.length > 0) {
    const ultimo = pagos[pagos.length - 1];
    if (ultimo?.origemPagamento === "caixinha") {
      return ultimo.caixinhaNome || "Caixinha";
    }
    if (ultimo?.origemPagamento === "geral") {
      return "Caixa livre";
    }
  }

  return null;
}

function ehSaidaParcelada(item, parcelas) {
  if (item?.tipoMovimento !== "saida") return false;
  if (Array.isArray(parcelas) && parcelas.length > 1) return true;
  if ((Number(item.quantidadeParcelas) || 0) > 1) return true;
  return false;
}

function normalizarSaldoAposRegistro(valor) {
  if (valor == null || valor === "") return null;
  const num = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(num) ? num : null;
}

function ehRegistroCaixinha(item) {
  return (
    item?.tipoMovimento === "caixinha" ||
    item?.tipoMovimento === "informativo" ||
    item?.tipoRegistro === "caixinha" ||
    !!item?.isCaixinha
  );
}

function normalizarAcaoCaixinha(item) {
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

function extrairNomeResponsavel(item) {
  const candidatos = [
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

  for (const c of candidatos) {
    if (typeof c === "string" && c.trim().length > 0) {
      return c.trim();
    }
  }
  return null;
}

function extrairIdResponsavel(item) {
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

export function montarLinhasHistorico(
  dadosFinancas,
  ocultarNomesApp,
  ocultarNomesLeitores,
  isLeitor
) {
  const linhas = [];

  (dadosFinancas || []).forEach((item) => {
    if (item.tipo === "Saldo inicial") return;

    const sortBase = Number(item.data || item.reg || item.createdAt || 0) || 0;
    const createdAtPai = Number(item.createdAt || item.reg || sortBase) || 0;
    const nomeUsuario = extrairNomeResponsavel(item);
    const idUsuario = extrairIdResponsavel(item);

    if (ehRegistroCaixinha(item)) {
      const acaoCaixinha = normalizarAcaoCaixinha(item);
      const nomeCaixinha =
        item.nomeCaixinha || item.caixinhaNome || item.caixinha || null;
      const valorCaixinha =
        Number(
          item.valor ?? item.valorTotal ?? item.quantia ?? item.preco ?? 0
        ) || 0;

      const descricaoCaixinha =
        item.descricao ||
        (acaoCaixinha === "retirar"
          ? nomeCaixinha
            ? `Retirada · ${nomeCaixinha}`
            : "Retirada da caixinha"
          : acaoCaixinha === "guardar"
          ? nomeCaixinha
            ? `Guardado · ${nomeCaixinha}`
            : "Guardado na caixinha"
          : nomeCaixinha
          ? `Caixinha · ${nomeCaixinha}`
          : "Movimento de caixinha");

      linhas.push({
        ...item,
        kind: "caixinha",
        rowId: item.id || `caixinha_${createdAtPai}`,
        tipoMovimento: "caixinha",
        isCaixinha: true,
        acaoCaixinha,
        nomeCaixinha,
        caixinhaNome: nomeCaixinha,
        caixinhaId: item.caixinhaId || null,
        descricao: descricaoCaixinha,
        data: sortBase,
        valor: valorCaixinha,
        valorTotal: valorCaixinha,
        observacao: item.observacao || null,
        nomeUsuario,
        idUsuario,
        reg: createdAtPai,
        sortKey: sortBase,
        createdAt: createdAtPai,
        parcelaNumero: null,
        parcelaTotal: null,
        ocultarDizimista: false,
      });
      return;
    }

    const statusGeral = item.status || "quitada";
    if (
      statusGeral === "aberta" &&
      (!item.valoresPagos || item.valoresPagos.length === 0) &&
      (!item.valoresRecebidos || item.valoresRecebidos.length === 0) &&
      (!item.parcelas || item.parcelas.length === 0)
    ) {
      return;
    }

    const pagos = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
    const recebidos = Array.isArray(item.valoresRecebidos)
      ? item.valoresRecebidos
      : [];
    const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
    const saldoRegistroNum = normalizarSaldoAposRegistro(
      item.saldoAposRegistro
    );

    const totalParcelasRaw =
      Number(item.quantidadeParcelas) ||
      (parcelas.length > 0 ? parcelas.length : 0);
    const isParcelada = totalParcelasRaw > 1;
    const totalParcelas = isParcelada ? totalParcelasRaw : null;

    const isDizimo = isMovimentoDizimo(item);
    const ocultarDizimista =
      isDizimo &&
      (Boolean(ocultarNomesApp) ||
        (Boolean(isLeitor) && Boolean(ocultarNomesLeitores)));

    let descricaoFinal = item.descricao || item.tipo || "Sem descrição";
    if (ocultarDizimista) {
      descricaoFinal = "Dízimo";
    }

    if (item.tipoMovimento === "saida" && pagos.length > 0) {
      pagos.forEach((p, idx) => {
        const tsPag = Number(p.data || sortBase) || sortBase;
        const nParc = isParcelada
          ? p.parcelaNumero != null
            ? p.parcelaNumero
            : idx + 1
          : null;

        linhas.push({
          kind: "pagamento",
          rowId: `${item.id}_pag_${p.id || idx}`,
          id: item.id,
          tipoMovimento: "saida",
          tipo: item.tipo || "Pagamento",
          categoriaBem: p.categoriaBem || item.categoriaBem || null,
          descricao: descricaoFinal,
          data: tsPag,
          valorTotal: Number(p.valor) || 0,
          valorPagoTotal: Number(p.valor) || 0,
          saldoAposRegistro:
            normalizarSaldoAposRegistro(p.saldoAposRegistro) ?? saldoRegistroNum,
          status: "quitada",
          observacao: item.observacao || null,
          origemPagamento: p.origemPagamento || item.origemPagamento || null,
          caixinhaNome: p.caixinhaNome || item.caixinhaNome || null,
          caixinhaId: p.caixinhaId || item.caixinhaId || null,
          nomeUsuario: extrairNomeResponsavel(p) || nomeUsuario,
          idUsuario: extrairIdResponsavel(p) || idUsuario,
          parcelaNumero: nParc,
          parcelaTotal: totalParcelas,
          registroPaiId: item.id,
          reg: createdAtPai,
          sortKey: tsPag,
          createdAt: createdAtPai,
          reciboUrl: item.reciboUrl || null,
          ocultarDizimista,
        });
      });
      return;
    }

    if (item.tipoMovimento === "saida" && parcelas.length > 0) {
      const pagas = parcelas.filter(
        (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
      );
      if (pagas.length > 0) {
        pagas.forEach((p, idx) => {
          const tsPag =
            Number(p.dataPagamento || p.pagoEm || p.data || sortBase) ||
            sortBase;
          linhas.push({
            kind: "pagamento",
            rowId: `${item.id}_parc_${p.numero || p.id || idx}`,
            id: item.id,
            tipoMovimento: "saida",
            tipo: item.tipo || "Pagamento",
            categoriaBem: p.categoriaBem || item.categoriaBem || null,
            descricao: descricaoFinal,
            data: tsPag,
            valorTotal: Number(p.valor) || 0,
            valorPagoTotal: Number(p.valor) || 0,
            saldoAposRegistro:
              normalizarSaldoAposRegistro(p.saldoAposRegistro) ??
              saldoRegistroNum,
            status: "quitada",
            observacao: item.observacao || null,
            origemPagamento: p.origemPagamento || item.origemPagamento || null,
            caixinhaNome: p.caixinhaNome || item.caixinhaNome || null,
            caixinhaId: p.caixinhaId || item.caixinhaId || null,
            nomeUsuario: extrairNomeResponsavel(p) || nomeUsuario,
            idUsuario: extrairIdResponsavel(p) || idUsuario,
            parcelaNumero: isParcelada
              ? p.numero != null
                ? p.numero
                : idx + 1
              : null,
            parcelaTotal: totalParcelas,
            registroPaiId: item.id,
            reg: createdAtPai,
            sortKey: tsPag,
            createdAt: createdAtPai,
            reciboUrl: item.reciboUrl || null,
            ocultarDizimista,
          });
        });
        return;
      }
    }

    if (ehSaidaParcelada(item, parcelas)) {
      return;
    }

    if (item.tipoMovimento === "entrada" && recebidos.length > 0) {
      recebidos.forEach((p, idx) => {
        const tsRec = Number(p.data || sortBase) || sortBase;
        linhas.push({
          kind: "recebimento",
          rowId: `${item.id}_rec_${p.id || idx}`,
          id: item.id,
          tipoMovimento: "entrada",
          tipo: item.tipo || "Recebimento",
          descricao: descricaoFinal,
          data: tsRec,
          observacao: item.observacao || null,
          valorTotal: Number(p.valor) || 0,
          valorRecebidoTotal: Number(p.valor) || 0,
          saldoAposRegistro:
            normalizarSaldoAposRegistro(p.saldoAposRegistro) ?? saldoRegistroNum,
          status: "quitada",
          nomeUsuario: extrairNomeResponsavel(p) || nomeUsuario,
          idUsuario: extrairIdResponsavel(p) || idUsuario,
          registroPaiId: item.id,
          reg: createdAtPai,
          sortKey: tsRec,
          createdAt: createdAtPai,
          reciboUrl: item.reciboUrl || null,
          ocultarDizimista,
        });
      });
      return;
    }

    if (statusGeral !== "quitada" && statusGeral !== "paga") {
      return;
    }

    linhas.push({
      ...item,
      kind: "registro",
      rowId: item.id,
      sortKey: sortBase,
      createdAt: createdAtPai,
      saldoAposRegistro: saldoRegistroNum,
      observacao: item.observacao || null,
      nomeUsuario,
      idUsuario,
      reg: createdAtPai,
      parcelaNumero: null,
      parcelaTotal: null,
      descricao: descricaoFinal,
      ocultarDizimista,
    });
  });

  return linhas.sort((a, b) => {
    const da = Number(a.sortKey || a.data || a.reg || 0) || 0;
    const db = Number(b.sortKey || b.data || b.reg || 0) || 0;
    if (db !== da) return db - da;
    return String(b.rowId || "").localeCompare(String(a.rowId || ""));
  });
}