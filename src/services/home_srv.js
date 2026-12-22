/**
 * CORREÇÃO 28 — este arquivo NÃO é uma fachada de reexportação: ele contém
 * lógica própria da Home (totais do mês). A regra de
 * projeção `mesesHorizonteProjecao` vive em
 * `src/domain/despesasFuturasRegras.js` e deve ser importada direto de lá
 * (como `src/screens/Home.js` já faz) — não reexportá-la daqui.
 */
import {
  valorRealizadoEntradaAte,
  valorRealizadoSaidaAte,
} from "../utils/financeiro";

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
