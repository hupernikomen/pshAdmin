/**
 * CORREÇÃO 28 — este arquivo NÃO é uma fachada de reexportação: ele contém
 * lógica própria da Home (totais do mês, pendências de hoje). A regra de
 * projeção `mesesHorizonteProjecao` vive em
 * `src/domain/despesasFuturasRegras.js` e deve ser importada direto de lá
 * (como `src/screens/Home.js` já faz) — não reexportá-la daqui.
 */
import {
  fimDoDiaTs,
  valorAReceberItem,
  valorAPagarItem,
  valorRealizadoEntradaAte,
  valorRealizadoSaidaAte,
} from "../utils/financeiro";

export function noMes(ts, mes, ano) {
  if (!ts) return false;
  const d = new Date(ts);
  return d.getMonth() === mes && d.getFullYear() === ano;
}

export function inicioDoMesTs(mes, ano) {
  return new Date(ano, mes, 1, 0, 0, 0, 0).getTime();
}

export function fimDoMesTs(mes, ano) {
  return new Date(ano, mes + 1, 0, 23, 59, 59, 999).getTime();
}

export function entradasNoMes(item, mes, ano, limiteHoje) {
  if (item?.tipoMovimento !== "entrada") return 0;
  if (item?.tipo === "Saldo inicial") return 0;

  const teto = Math.min(Number(limiteHoje) || 0, fimDoMesTs(mes, ano));
  const inicioMes = inicioDoMesTs(mes, ano);
  if (teto < inicioMes) return 0;

  const totalAteFimMes = valorRealizadoEntradaAte(item, teto);
  const totalAteAntesDoMes = valorRealizadoEntradaAte(item, inicioMes - 1);
  return Math.max(0, totalAteFimMes - totalAteAntesDoMes);
}

export function saidasNoMes(item, mes, ano, limiteHoje) {
  if (item?.tipoMovimento !== "saida") return 0;

  const teto = Math.min(Number(limiteHoje) || 0, fimDoMesTs(mes, ano));
  const inicioMes = inicioDoMesTs(mes, ano);
  if (teto < inicioMes) return 0;

  const totalAteFimMes = valorRealizadoSaidaAte(item, teto);
  const totalAteAntesDoMes = valorRealizadoSaidaAte(item, inicioMes - 1);
  return Math.max(0, totalAteFimMes - totalAteAntesDoMes);
}

export function inicioMediaDizimos(createdAt) {
  const d = new Date(Number(createdAt) || 0);
  if (!createdAt || isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth() + 1, 1, 0, 0, 0, 0);
}

export function obterPendenciasHoje(lista) {
  let aReceber = 0;
  let aPagar = 0;

  for (const item of lista || []) {
    aReceber += valorAReceberItem(item);
    aPagar += valorAPagarItem(item);
  }

  return {
    aReceber,
    aPagar,
    // Timestamp do fim do dia de hoje, o mesmo corte usado por
    // valorAReceberItem para definir a posição "de hoje".
    dataReferencia: fimDoDiaTs(),
  };
}