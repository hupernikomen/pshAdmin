/**
 * Regras puras de cálculo de saldo (sem React, sem Firestore e sem dependência circular).
 * Centraliza saldo realizado, saldo anterior, saldo disponível (caixa livre) e projeção.
 * A leitura de datas usa `paraTs` (utils/financeiro), que trata número, Date e
 * Timestamp do Firestore — nunca `Number()` direto em campo de data (correção 19).
 */

// Correção 23: `arred` vive em utils/money.js e `paraTs`/`fimDoDiaTs`/
// `dataDoItem` em utils/dates.js. Os nomes continuam exportados
// daqui (contasRegras.js, AReceber.js e Payables.js importam `arred`
// deste arquivo) e o comportamento é o mesmo de antes.
import { arred } from "../utils/money";
import { paraTs, fimDoDiaTs, dataDoItem } from "../utils/dates";

/** @typedef {import("./tipos").Registro} Registro */

export { arred, fimDoDiaTs, dataDoItem };

/**
 * Entradas realizadas até `limiteTs` (pela data de cada recebimento ou do item).
 * Ignora lançamentos de "Saldo inicial" quando tratados separadamente.
 * @param {Registro} item
 * @param {number} limiteTs - Fim do período em ms.
 * @param {{ incluirSaldoInicial?: boolean }} [opts]
 * @returns {number} Valor realizado (arredondado só no totalizador).
 */
export function valorRealizadoEntradaAte(item, limiteTs, { incluirSaldoInicial = true } = {}) {
  if (item?.tipoMovimento !== "entrada") return 0;
  if (!incluirSaldoInicial && item?.tipo === "Saldo inicial") return 0;

  const recebidos = Array.isArray(item.valoresRecebidos)
    ? item.valoresRecebidos
    : [];

  if (recebidos.length > 0) {
    return recebidos.reduce((acc, r) => {
      const ts = paraTs(r.data);
      if (ts && ts <= limiteTs) return acc + (Number(r.valor) || 0);
      return acc;
    }, 0);
  }

  const ts = dataDoItem(item);
  if (ts && ts <= limiteTs) return Number(item.valorRecebidoTotal) || 0;
  return 0;
}

/**
 * Saídas realizadas até `limiteTs` (pela data de cada pagamento ou parcela paga).
 * @param {Registro} item
 * @param {number} limiteTs - Fim do período em ms.
 * @returns {number} Valor realizado.
 */
export function valorRealizadoSaidaAte(item, limiteTs) {
  if (item?.tipoMovimento !== "saida") return 0;

  const pagos = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
  if (pagos.length > 0) {
    return pagos.reduce((acc, p) => {
      const ts = paraTs(p.data);
      if (ts && ts <= limiteTs) return acc + (Number(p.valor) || 0);
      return acc;
    }, 0);
  }

  const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
  const pagas = parcelas.filter(
    (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
  );
  if (pagas.length > 0) {
    return pagas.reduce((acc, p) => {
      const ts = paraTs(p.dataPagamento || p.pagoEm || p.data);
      if (ts && ts <= limiteTs) return acc + (Number(p.valor) || 0);
      return acc;
    }, 0);
  }

  const ts = dataDoItem(item);
  if (ts && ts <= limiteTs) return Number(item.valorPagoTotal) || 0;
  return 0;
}

/**
 * Saldo realizado acumulado até `limiteTs` (por padrão, fim do dia de hoje).
 * @param {Registro[]} lista - Histórico COMPLETO da igreja: limitar esta
 *   lista corrompe o saldo (ver `paginacaoHistorico.md`).
 * @param {number} [limiteTs] - Fim do período em ms.
 * @returns {number} Saldo realizado arredondado.
 */
export function calcularSaldoRealizado(lista, limiteTs = fimDoDiaTs()) {
  let total = 0;

  (lista || []).forEach((item) => {
    if (item?.tipoMovimento === "entrada") {
      total += valorRealizadoEntradaAte(item, limiteTs, {
        incluirSaldoInicial: true,
      });
    } else if (item?.tipoMovimento === "saida") {
      total -= valorRealizadoSaidaAte(item, limiteTs);
    }
  });

  return arred(total);
}

/**
 * Saldo anterior do mês a partir do saldo atual e das entradas/saídas do mês.
 * @param {number} saldoAtual
 * @param {number} entradasMes
 * @param {number} saidasMes
 * @returns {number}
 */
export function calcularSaldoAnteriorMes(saldoAtual, entradasMes, saidasMes) {
  return arred(
    (Number(saldoAtual) || 0) -
      (Number(entradasMes) || 0) +
      (Number(saidasMes) || 0)
  );
}

/**
 * Caixa livre (saldo realizado descontando o total reservado nas caixinhas).
 * @param {number} saldoRealizado
 * @param {number} totalReservado
 * @returns {number}
 */
export function calcularSaldoDisponivel(saldoRealizado, totalReservado) {
  return arred((Number(saldoRealizado) || 0) - (Number(totalReservado) || 0));
}

/**
 * Saldo projetado considerando contas a receber e a pagar.
 * @param {number} saldoBase
 * @param {number} [totalAReceber]
 * @param {number} [totalAPagar]
 * @returns {number}
 */
export function calcularSaldoProjetado(
  saldoBase,
  totalAReceber = 0,
  totalAPagar = 0
) {
  return arred(
    (Number(saldoBase) || 0) +
      (Number(totalAReceber) || 0) -
      (Number(totalAPagar) || 0)
  );
}