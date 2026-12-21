/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para filtragem e formatação de Dízimos:
 * - Identifica se um registro financeiro corresponde a um dízimo.
 * - Filtra os recebimentos e transações por mês e ano selecionados.
 * - Aplica regras de privacidade para ocultar o nome dos dizimistas (global ou por papel de leitor).
 */
import { isMovimentoDizimo } from "../domain/dizimosRegras";
import { dataDoItem } from "../utils/financeiro";

// Correção 20: detecção única de dízimo. A canônica é `isMovimentoDizimo`
// (normaliza acentos e exige entrada); esta função só delega a ela para
// não tocar nos chamadores existentes.
export function isDizimo(item) {
  return isMovimentoDizimo(item);
}

export function montarDizimosDoMes(lista, mes, ano, ocultarNomesApp, ocultarNomesLeitores, isLeitor) {
  const linhas = [];

  (lista || []).forEach((item) => {
    if (item?.tipoMovimento !== "entrada") return;
    if (!isDizimo(item)) return;

    const recebidos = Array.isArray(item.valoresRecebidos)
      ? item.valoresRecebidos
      : [];

    const ocultarDizimista = ocultarNomesApp || (isLeitor && ocultarNomesLeitores);
    const descricaoOriginal = item.descricao || "Dízimo";
    const descricaoFinal = ocultarDizimista ? "Dízimo" : descricaoOriginal;

    if (recebidos.length > 0) {
      recebidos.forEach((r, idx) => {
        const ts = Number(r.data || item.data || 0);
        if (!ts) return;
        const d = new Date(ts);
        if (d.getMonth() !== mes || d.getFullYear() !== ano) return;
        linhas.push({
          rowId: `${item.id}_rec_${r.id || idx}`,
          id: item.id,
          descricao: descricaoFinal,
          ocultarDizimista,
          data: ts,
          valor: Number(r.valor) || 0,
        });
      });
      return;
    }

    const ts = dataDoItem(item);
    if (!ts) return;
    const d = new Date(ts);
    if (d.getMonth() !== mes || d.getFullYear() !== ano) return;

    linhas.push({
      rowId: item.id,
      id: item.id,
      descricao: descricaoFinal,
      ocultarDizimista,
      data: ts,
      valor: Number(item.valorRecebidoTotal || item.valorTotal) || 0,
    });
  });

  return linhas.sort((a, b) => (b.data || 0) - (a.data || 0));
}