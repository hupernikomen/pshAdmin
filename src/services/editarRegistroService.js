/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para a edição e exclusão de registros financeiros:
 * - Realiza cálculos de arredondamento monetário e conversão de timestamps/datas.
 * - Ajusta e realinha listas de valores recebidos/pagos e parcelas quando o valor total é modificado.
 * - Mapeia as devoluções de valores para as Caixinhas em caso de exclusão do lançamento.
 * - Gerencia a remoção de recibos salvos no Firebase Storage.
 */
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { ref, deleteObject } from "firebase/storage";
import { db, storage } from "../firebaseConnection";
import { arred, parseNumero } from "../utils/financeiro";

export { arred, parseNumero };

export function tsParaDate(ts) {
  const n = Number(ts) || 0;
  const d = n ? new Date(n) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

export function formatarData(d) {
  if (!d) return "";
  return d.toLocaleDateString("pt-BR");
}

export function alinharDatasLista(lista, dataAntiga, dataNova) {
  if (!Array.isArray(lista) || lista.length === 0) return lista;
  if (lista.length === 1) {
    return [{ ...lista[0], data: dataNova }];
  }
  return lista.map((p) => {
    const ts = Number(p?.data || 0);
    if (!ts || ts === dataAntiga) return { ...p, data: dataNova };
    return p;
  });
}

export function alinharParcelasPagas(parcelas, dataAntiga, dataNova) {
  if (!Array.isArray(parcelas) || parcelas.length === 0) return parcelas;
  const pagas = parcelas.filter(
    (p) => p?.status === "paga" || p?.status === "quitada" || p?.pago
  );
  return parcelas.map((p) => {
    const paga = p?.status === "paga" || p?.status === "quitada" || p?.pago;
    if (!paga) return p;
    const ts = Number(p.dataPagamento || p.pagoEm || 0);
    const unica = pagas.length === 1;
    if (unica || !ts || ts === dataAntiga) {
      return { ...p, dataPagamento: dataNova, pagoEm: dataNova };
    }
    return p;
  });
}

export function recalcularParcelas(parcelasAntigas, novoValorTotal) {
  if (!Array.isArray(parcelasAntigas) || parcelasAntigas.length === 0) return [];
  const n = parcelasAntigas.length;
  const base = arred(novoValorTotal / n);

  return parcelasAntigas.map((p, index) => {
    const valorAjustado =
      index === n - 1 ? arred(novoValorTotal - base * (n - 1)) : base;
    return {
      ...p,
      valor: valorAjustado,
    };
  });
}

export function calcularSaldoLivreDisponivel(financeiroCtx) {
  const alvos = [
    financeiroCtx,
    financeiroCtx?.dadosFinancas,
    financeiroCtx?.resumo,
    financeiroCtx?.resumoFinanceiro,
  ];

  const chavesDiretas = [
    "saldoLivre",
    "saldoDisponivel",
    "saldoAtualLivre",
    "livre",
  ];

  for (const alvo of alvos) {
    if (!alvo || typeof alvo !== "object") continue;
    for (const chave of chavesDiretas) {
      const val = Number(alvo[chave]);
      if (Number.isFinite(val)) return arred(val);
    }
  }

  const dados = financeiroCtx?.dadosFinancas;
  if (dados && typeof dados === "object") {
    const entradas = Number(dados.totalEntradas ?? dados.entradas ?? NaN);
    const saidas = Number(dados.totalSaidas ?? dados.saidas ?? NaN);
    const reservado = Number(
      dados.totalCaixinhas ?? dados.saldoCaixinhas ?? dados.caixinhas ?? 0
    );
    if (Number.isFinite(entradas) && Number.isFinite(saidas)) {
      return arred(entradas - saidas - (Number.isFinite(reservado) ? reservado : 0));
    }
  }

  return null;
}

export function simularSaldoLivreAposEdicao(
  financeiroCtx,
  item,
  valorAnterior,
  novoValor
) {
  const saldoAtual = calcularSaldoLivreDisponivel(financeiroCtx);
  if (saldoAtual === null) {
    return { conhecido: false, saldoAtual: null, saldoProjetado: null };
  }

  const diferenca = arred(Number(novoValor || 0) - Number(valorAnterior || 0));
  let deltaSaldoLivre = 0;

  if (item?.tipoMovimento === "entrada") {
    deltaSaldoLivre = diferenca;
  } else if (item?.tipoMovimento === "saida") {
    deltaSaldoLivre = -diferenca;
  }

  const saldoProjetado = arred(saldoAtual + deltaSaldoLivre);
  return {
    conhecido: true,
    saldoAtual,
    saldoProjetado,
  };
}

export function montarDevolucoesCaixinha(item) {
  const map = new Map();
  const add = (cxId, valor) => {
    if (!cxId || !(valor > 0)) return;
    map.set(cxId, arred((map.get(cxId) || 0) + valor));
  };

  const pagos = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
  pagos.forEach((p) => {
    if (p?.origemPagamento === "caixinha" && p.caixinhaId) {
      add(p.caixinhaId, Number(p.valor) || 0);
    }
  });

  const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
  parcelas.forEach((p) => {
    if (
      p?.status === "paga" &&
      p?.origemPagamento === "caixinha" &&
      p.caixinhaId
    ) {
      const jaNoPagos = pagos.some(
        (vp) =>
          vp.parcelaNumero === p.numero &&
          vp.origemPagamento === "caixinha" &&
          vp.caixinhaId === p.caixinhaId
      );
      if (!jaNoPagos) {
        add(p.caixinhaId, Number(p.valor) || 0);
      }
    }
  });

  if (
    item.tipoMovimento === "saida" &&
    item.origemPagamento === "caixinha" &&
    item.caixinhaId &&
    pagos.length === 0
  ) {
    add(
      item.caixinhaId,
      Number(item.valorPagoTotal) || Number(item.valorTotal) || 0
    );
  }

  return map;
}

export async function devolverParaCaixinhas(itemAtual, DepositarNaCaixinha) {
  const devolucoes = montarDevolucoesCaixinha(itemAtual);
  if (devolucoes.size === 0) return;

  for (const [caixinhaId, valor] of devolucoes.entries()) {
    if (typeof DepositarNaCaixinha === "function") {
      await DepositarNaCaixinha(caixinhaId, valor);
    } else {
      const refDoc = doc(db, "caixinhas", caixinhaId);
      const snap = await getDoc(refDoc);
      if (!snap.exists()) continue;
      const atual = Number(snap.data().valor) || 0;
      await updateDoc(refDoc, {
        valor: arred(atual + valor),
        atualizadoEm: Date.now(),
      });
    }
  }
}

export async function removerReciboDoStorage(reciboUrl) {
  if (!reciboUrl || !storage) return;
  try {
    const decodedUrl = decodeURIComponent(reciboUrl);
    const startIndex = decodedUrl.indexOf("/o/");
    if (startIndex === -1) return;

    const endIndex = decodedUrl.indexOf("?");
    const pathWithO = decodedUrl.substring(
      startIndex + 3,
      endIndex !== -1 ? endIndex : undefined
    );

    if (pathWithO) {
      const imageRef = ref(storage, pathWithO);
      await deleteObject(imageRef);
    }
  } catch (e) {
    console.log(
      "Aviso: Não foi possível apagar o recibo do Storage ou ele já não existe.",
      e
    );
  }
}