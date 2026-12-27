/**
 * Regras puras de Caixinhas e Reserva de emergência (sem React, sem Firestore e sem ciclo).
 *
 * CORREÇÃO — saldo acumulado da caixinha no relatório mensal:
 * O relatório impresso mostrava, na seção "Reservas", apenas o valor
 * movimentado naquele mês (ex.: dez. = 70,00), em vez do saldo acumulado
 * até o fim do mês (ex.: dez. = 120,00).
 *
 * Causa: a versão anterior de `calculateCashBoxesUntilDate` reconstruía o
 * saldo do zero somando somente os registros de movimento
 * (`tipoMovimento === "caixinha"`) e descartava o `valor` guardado no
 * documento da caixinha — que é o saldo acumulado que o próprio app
 * mantém a cada depósito/retirada. Qualquer depósito sem um movimento
 * correspondente (ou com movimento que não casa por `cashBoxId`/nome)
 * sumia do saldo acumulado, e os fallbacks devolviam o valor atual
 * para qualquer mês.
 *
 * Correção: o saldo acumulado até o fim do período é calculado a partir
 * da fonte confiável que o app já mantém — o `valor` atual da caixinha —
 * subtraindo apenas os movimentos que aconteceram DEPOIS do fim do
 * período. Assim:
 *   nov. 50 + dez. 70 + jan. 0 + fev. 20  (valor atual = 140)
 *   - relatório de nov. = 140 - (70 + 20) = 50,00
 *   - relatório de dez. = 140 - 20        = 120,00
 *   - relatório de jan. = 140 - 20        = 120,00
 *   - relatório de fev. = 140             = 140,00
 * Retiradas futuras entram com sinal negativo e, portanto, são somadas
 * de volta (o dinheiro ainda estava na caixinha no fim do período).
 *
 * Nenhuma outra página precisa mudar: `src/screens/Reports.js` já passa
 * o histórico completo (`financeData`) e o fim do mês selecionado
 * (`intervalo.fim`), e `src/utils/reportPdf.js` já imprime o
 * `c.valor` recebido na seção "Reservas". Basta substituir este arquivo
 * em `src/domain/cashBoxRules.js`.
 */

import { monthKey } from "./monthKey";
import { roundCurrency } from "../utils/money";
import { normalizeText } from "../utils/text";

/** @typedef {import("./types").Registro} FinancialRecord */
/** @typedef {import("./types").Caixinha} CashBox */

export const EMERGENCY_RESERVE_NAME = "Reserva de emergência";

// Correção 23: delega ao `roundCurrency` único (utils/money.js) —
// implementação idêntica à anterior.
export function roundCashBox(v) {
  return roundCurrency(v);
}

// Correção 23: NÃO unificado com `toTs` (utils/dates.js).
// DIVERGÊNCIA: esta cópia não trata strings — "01/02/2026" ou
// "2026-02-01T00:00:00.000Z" caem no `Number(value)` final e viram 0,
// enquanto o `toTs` canônico as converte em timestamp. Unificar
// mudaria o comportamento para caixinhas/movimentos com data em
// string, então a implementação própria foi mantida de propósito.
export function toTsCashBox(value) {
  if (!value) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? 0 : value.getTime();
  if (typeof value === "object") {
    if (typeof value.toMillis === "function") return Number(value.toMillis()) || 0;
    if (typeof value.seconds === "number") {
      return value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1e6);
    }
  }
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Correção 23: delega ao `normalizeText` único (utils/text.js).
// O `v || ""` preserva o comportamento exato desta função para
// entradas falsy não-string (ex.: 0 virava "" aqui, enquanto o
// canônico com `??` devolveria "0"); para strings/undefined/null
// o resultado é idêntico.
export function normalizeCashBoxName(v) {
  return normalizeText(v || "");
}

/**
 * Chave do ciclo mensal da caixinha (`AAAA-MM`).
 * Delegada ao helper único `monthKey` (correção 18) — a saída é idêntica
 * à versão anterior, então os valores já persistidos em
 * `ultimoCicloReservaEmergencia` continuam válidos, sem migração.
 */
export function cashBoxMonthKey(data = new Date()) {
  return monthKey(data);
}

export function isEmergencyReserve(box) {
  if (!box) return false;
  return Boolean(box.naoExcluir) || box.nome === EMERGENCY_RESERVE_NAME;
}

export function isCashBoxMovement(item) {
  if (!item) return false;
  return (
    item.tipoMovimento === "caixinha" ||
    item.tipoRegistro === "caixinha" ||
    item.tipo === "Caixinha" ||
    Boolean(item.isCaixinha)
  );
}

export function calculateTotalReserved(cashBoxes) {
  const total = (cashBoxes || []).reduce(
    (acc, box) => acc + (Number(box?.valor) || 0),
    0
  );
  return roundCashBox(total);
}

/**
 * Calcula o saldo de cada caixinha acumulado até `endTs` (fim de um mês/período).
 *
 * Regra: saldo até o fim do período = valor atual da caixinha
 *         - movimentos (depósitos "guardar" somam, retiradas "retirar"
 *           subtraem) com data DEPOIS de `endTs`.
 *
 * Isso é equivalente a somar o saldo inicial + todos os movimentos até
 * `endTs`, mas continua correto mesmo quando um depósito antigo não tem
 * registro de movimento (nesse caso a soma do zero perderia esse valor).
 * @param {CashBox[]} cashBoxes
 * @param {FinancialRecord[]} records - Histórico COMPLETO (os movimentos são
 *   casados por `cashBoxId` ou por `nomeCaixinha`/`caixinhaNome`).
 * @param {number} endTs - Fim do período em ms.
 * @returns {CashBox[]} Caixinhas com `valor` = saldo acumulado até `endTs`.
 */
export function calculateCashBoxesUntilDate(cashBoxes, records, endTs) {
  const cashBoxMovements = (records || []).filter(isCashBoxMovement);

  return (cashBoxes || []).map((box) => {
    const boxId = box?.id;
    const boxName = normalizeCashBoxName(box?.nome);

    const movements = cashBoxMovements.filter((m) => {
      if (boxId && m?.caixinhaId) return m.caixinhaId === boxId;
      const movementName = normalizeCashBoxName(
        m?.nomeCaixinha || m?.caixinhaNome || m?.nome
      );
      if (boxName && movementName === boxName) return true;
      const movementDesc = normalizeCashBoxName(m?.descricao);
      return Boolean(boxName && movementDesc.includes(boxName));
    });

    const currentBoxValue = roundCashBox(Number(box?.valor) || 0);
    const createdAtTs = toTsCashBox(box?.createdAt) || toTsCashBox(box?.reg);

    // CashBox criada depois do fim do período: saldo zero nesse relatório.
    if (createdAtTs > 0 && createdAtTs > endTs) {
      return { ...box, valor: 0 };
    }

    // Sem nenhum movimento registrado: não há como reconstruir os meses
    // passados — mantém o valor atual (comportamento anterior para esse
    // caso). Caixinhas novas já registram um movimento na criação quando
    // o valor inicial é maior que zero (ver `CriarCaixinha`).
    if (movements.length === 0) {
      return { ...box, valor: currentBoxValue };
    }

    let movementsAfterPeriod = 0;
    let movementsUntilPeriod = 0;
    let hadValidMovement = false;

    movements.forEach((m) => {
      const ts =
        toTsCashBox(m.data) ||
        toTsCashBox(m.reg) ||
        toTsCashBox(m.createdAt);
      const v = Math.abs(Number(m.valor ?? m.valorTotal) || 0);
      if (!v) return;

      hadValidMovement = true;
      const isWithdrawal =
        String(m.acaoCaixinha || "").toLowerCase() === "retirar";
      const sign = isWithdrawal ? -1 : 1;

      // Movimento sem data válida não pode ser posicionado no tempo:
      // conta como se já existisse no período (não é subtraído depois).
      if (!ts || ts <= endTs) {
        movementsUntilPeriod += sign * v;
      } else {
        movementsAfterPeriod += sign * v;
      }
    });

    if (!hadValidMovement) {
      return { ...box, valor: currentBoxValue };
    }

    // Saldo acumulado até o fim do período.
    let accumulatedBalance = roundCashBox(currentBoxValue - movementsAfterPeriod);

    // Se o valor guardado na caixinha estiver zerado/ausente mas houver
    // movimentos até o período, usa a soma dos movimentos como fallback.
    if (accumulatedBalance <= 0 && movementsAfterPeriod === 0 && movementsUntilPeriod > 0) {
      accumulatedBalance = roundCashBox(movementsUntilPeriod);
    }

    return {
      ...box,
      valor: roundCashBox(Math.max(0, accumulatedBalance)),
    };
  });
}

/**
 * Monta os dados do card/lembrete mensal da Reserva de emergência para a data de referência.
 * @param {CashBox[]} cashBoxes
 * @param {Date | number} [refDate]
 * @returns {{ id: string, cashBoxId: string, nome: string, scheduledDay: number, monthlyAmount: number, currentCycle: string } | null}
 */
export function getEmergencyReserveReminder(cashBoxes, refDate = new Date()) {
  const now = refDate instanceof Date ? refDate : new Date(refDate);
  if (Number.isNaN(now.getTime())) return null;

  const emergencyBox = (cashBoxes || []).find(isEmergencyReserve);
  if (!emergencyBox) return null;

  const scheduledDay = Number(emergencyBox.diaReservaEmergencia) || 0;
  const monthlyAmount = roundCashBox(
    Number(emergencyBox.valorMensalEmergencia) || 0
  );
  if (scheduledDay < 1 || scheduledDay > 31 || monthlyAmount <= 0) return null;

  const currentCycle = cashBoxMonthKey(now);
  if (emergencyBox.ultimoCicloReservaEmergencia === currentCycle) {
    return null;
  }

  if (now.getDate() < scheduledDay) return null;

  return {
    id: "reserva-emergencia-mensal",
    cashBoxId: emergencyBox.id,
    name: emergencyBox.nome || EMERGENCY_RESERVE_NAME,
    scheduledDay,
    monthlyAmount,
    currentCycle,
  };
}
