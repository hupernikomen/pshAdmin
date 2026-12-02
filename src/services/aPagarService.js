/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para a gestão de despesas "A Pagar":
 * - Mapeia e organiza os itens pendentes e parcelas em aberto.
 * - Calcula devoluções de valores para caixinhas em caso de estorno/exclusão.
 * - Valida ordem de pagamento de parcelas e verifica prestações já quitadas.
 */
import { arred } from "../utils/financeiro";
export { montarDevolucoesCaixinha } from "./editarRegistroService";

export function proximaParcelaAberta(item) {
  const parcelas = Array.isArray(item?.parcelas) ? item.parcelas : [];
  const abertas = parcelas
    .filter((p) => p.status === "aberta" || !p.status)
    .sort((a, b) => (Number(a.numero) || 0) - (Number(b.numero) || 0));
  return abertas[0] || null;
}

export function podeBaixarParcela(item) {
  if (!item?.isParcela) return true;
  const proxima = proximaParcelaAberta(item);
  if (!proxima) return true;
  return Number(proxima.numero) === Number(item.parcelaNumero);
}

export function temPrestacaoPaga(item) {
  const pagoTotal = Number(item.valorPagoTotal) || 0;
  if (pagoTotal > 0) return true;

  const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
  return parcelas.some(
    (p) => p.status === "paga" || p.status === "quitada" || !!p.pagoEm
  );
}

export function montarItensAPagar(dadosFinancas) {
  const lista = [];

  (dadosFinancas || []).forEach((i) => {
    if (i.tipoMovimento !== "saida") return;
    if (i.status === "quitada") return;

    const parcelas = Array.isArray(i.parcelas) ? i.parcelas : [];

    if (parcelas.length > 0) {
      parcelas.forEach((p) => {
        if (p.status !== "aberta") return;
        lista.push({
          ...i,
          isParcela: true,
          rowId: `${i.id}_p${p.numero}`,
          parcelaNumero: p.numero,
          parcelaTotal: i.quantidadeParcelas || parcelas.length,
          falta: arred(p.valor),
          vencimento: p.vencimento,
          parcelaRef: p,
        });
      });
      return;
    }

    const total = Number(i.valorTotal) || 0;
    const pago = Number(i.valorPagoTotal) || 0;
    if (total > pago) {
      lista.push({
        ...i,
        isParcela: false,
        rowId: i.id,
        falta: arred(total - pago),
      });
    }
  });

  return lista.sort((a, b) => {
    const da = a.vencimento || a.data || 0;
    const db_ = b.vencimento || b.data || 0;
    return da - db_;
  });
}