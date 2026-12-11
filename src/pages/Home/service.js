// src/services/homeService.js
import { dataDoItem, valorAReceberItem, valorAPagarItem } from "../../utils/financeiro";

export function noMes(ts, mes, ano) {
  if (!ts) return false;
  const d = new Date(ts);
  return d.getMonth() === mes && d.getFullYear() === ano;
}

export function entradasNoMes(item, mes, ano, limiteHoje) {
  if (item?.tipoMovimento !== "entrada") return 0;
  if (item?.tipo === "Saldo inicial") return 0;

  const lista = Array.isArray(item.valoresRecebidos) ? item.valoresRecebidos : [];
  if (lista.length > 0) {
    return lista.reduce((acc, r) => {
      const ts = Number(r.data || 0);
      if (ts && ts <= limiteHoje && noMes(ts, mes, ano)) {
        return acc + (Number(r.valor) || 0);
      }
      return acc;
    }, 0);
  }
  const ts = dataDoItem(item);
  if (ts && ts <= limiteHoje && noMes(ts, mes, ano)) {
    return Number(item.valorRecebidoTotal) || 0;
  }
  return 0;
}

export function saidasNoMes(item, mes, ano, limiteHoje) {
  if (item?.tipoMovimento !== "saida") return 0;

  const pagos = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
  if (pagos.length > 0) {
    return pagos.reduce((acc, p) => {
      const ts = Number(p.data || 0);
      if (ts && ts <= limiteHoje && noMes(ts, mes, ano)) {
        return acc + (Number(p.valor) || 0);
      }
      return acc;
    }, 0);
  }

  const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
  const pagas = parcelas.filter(
    (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
  );
  if (pagas.length > 0) {
    return pagas.reduce((acc, p) => {
      const ts = Number(p.dataPagamento || p.pagoEm || p.data || 0);
      if (ts && ts <= limiteHoje && noMes(ts, mes, ano)) {
        return acc + (Number(p.valor) || 0);
      }
      return acc;
    }, 0);
  }

  const ts = dataDoItem(item);
  if (ts && ts <= limiteHoje && noMes(ts, mes, ano)) {
    return Number(item.valorPagoTotal) || 0;
  }
  return 0;
}

export function inicioMediaDizimos(createdAt) {
  const d = new Date(Number(createdAt) || 0);
  if (!createdAt || isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth() + 1, 1, 0, 0, 0, 0);
}

export function mesesHorizonteProjecao(lista) {
  const agora = new Date();
  const agoraTs = agora.getTime();
  let maxTs = 0;

  for (const item of lista || []) {
    if (item?.tipoMovimento === "entrada") {
      const falta = valorAReceberItem(item);
      if (!(falta > 0.001)) continue;
      const ts = dataDoItem(item);
      if (ts && ts > agoraTs) maxTs = Math.max(maxTs, ts);
      continue;
    }

    if (item?.tipoMovimento !== "saida") continue;

    const falta = valorAPagarItem(item);
    if (!(falta > 0.001)) continue;

    const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
    let pegouParcela = false;

    for (const p of parcelas) {
      const aberta =
        p.status === "aberta" ||
        (p.status !== "paga" &&
          p.status !== "quitada" &&
          !p.pago &&
          !p.dataPagamento &&
          !p.pagoEm);

      if (!aberta) continue;
      const ts = Number(p.vencimento || p.data || 0);
      if (ts) {
        maxTs = Math.max(maxTs, ts);
        pegouParcela = true;
      }
    }

    if (pegouParcela) continue;
    if (item.tipo === "Sem Prazo" && !item.vencimento) continue;

    const ts = Number(item.vencimento || item.data || dataDoItem(item) || 0);
    if (ts && ts > agoraTs) maxTs = Math.max(maxTs, ts);
  }

  if (!maxTs) return 1;

  const fim = new Date(maxTs);
  const meses =
    (fim.getFullYear() - agora.getFullYear()) * 12 +
    (fim.getMonth() - agora.getMonth());

  return Math.max(1, meses);
}