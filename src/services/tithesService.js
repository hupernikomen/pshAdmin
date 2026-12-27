/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para filtragem e formatação de Dízimos:
 * - Identifica se um registro financeiro corresponde a um dízimo.
 * - Filtra os recebimentos e transações por mês e ano selecionados.
 * - Aplica regras de privacidade para ocultar o nome dos dizimistas (global ou por papel de leitor).
 */
import { isTitheMovement } from "../domain/titheRules";
import { itemDate } from "../utils/financial";

// Correção 20: detecção única de dízimo. A canônica é `isTitheMovement`
// (normaliza acentos e exige entrada); esta função só delega a ela para
// não tocar nos chamadores existentes.
export function isTithe(item) {
  return isTitheMovement(item);
}

export function buildMonthTithes(list, month, year, hideNamesInApp, hideNamesFromFiscal, isFiscal) {
  const rows = [];

  (list || []).forEach((item) => {
    if (item?.tipoMovimento !== "entrada") return;
    if (!isTithe(item)) return;

    const received = Array.isArray(item.valoresRecebidos)
      ? item.valoresRecebidos
      : [];

    const hideTither = hideNamesInApp || (isFiscal && hideNamesFromFiscal);
    const originalDescription = item.descricao || "Dízimo";
    const finalDescription = hideTither ? "Dízimo" : originalDescription;

    if (received.length > 0) {
      received.forEach((r, idx) => {
        const ts = Number(r.data || item.data || 0);
        if (!ts) return;
        const d = new Date(ts);
        if (d.getMonth() !== month || d.getFullYear() !== year) return;
        rows.push({
          rowId: `${item.id}_rec_${r.id || idx}`,
          id: item.id,
          descricao: finalDescription,
          ocultarDizimista: hideTither,
          data: ts,
          valor: Number(r.valor) || 0,
        });
      });
      return;
    }

    const ts = itemDate(item);
    if (!ts) return;
    const d = new Date(ts);
    if (d.getMonth() !== month || d.getFullYear() !== year) return;

    rows.push({
      rowId: item.id,
      id: item.id,
      descricao: finalDescription,
      ocultarDizimista: hideTither,
      data: ts,
      valor: Number(item.valorRecebidoTotal || item.valorTotal) || 0,
    });
  });

  return rows.sort((a, b) => (b.data || 0) - (a.data || 0));
}