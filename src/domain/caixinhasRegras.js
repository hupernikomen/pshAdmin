/**
 * Regras puras de Caixinhas e Reserva de emergência (sem React, sem Firestore e sem ciclo).
 *
 * CORREÇÃO — saldo acumulado da caixinha no relatório mensal:
 * O relatório impresso mostrava, na seção "Reservas", apenas o valor
 * movimentado naquele mês (ex.: dez. = 70,00), em vez do saldo acumulado
 * até o fim do mês (ex.: dez. = 120,00).
 *
 * Causa: a versão anterior de `calcularCaixinhasAteData` reconstruía o
 * saldo do zero somando somente os registros de movimento
 * (`tipoMovimento === "caixinha"`) e descartava o `valor` guardado no
 * documento da caixinha — que é o saldo acumulado que o próprio app
 * mantém a cada depósito/retirada. Qualquer depósito sem um movimento
 * correspondente (ou com movimento que não casa por `caixinhaId`/nome)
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
 * o histórico completo (`dadosFinancas`) e o fim do mês selecionado
 * (`intervalo.fim`), e `src/utils/relatorioPdf.js` já imprime o
 * `c.valor` recebido na seção "Reservas". Basta substituir este arquivo
 * em `src/domain/caixinhasRegras.js`.
 */

import { chaveMes } from "./chaveMes";
import { arred } from "../utils/money";
import { normalizarTexto } from "../utils/text";

/** @typedef {import("./tipos").Registro} Registro */
/** @typedef {import("./tipos").Caixinha} Caixinha */

export const NOME_RESERVA_EMERGENCIA = "Reserva de emergência";

// Correção 23: delega ao `arred` único (utils/money.js) —
// implementação idêntica à anterior.
export function arredCaixinha(v) {
  return arred(v);
}

// Correção 23: NÃO unificado com `paraTs` (utils/dates.js).
// DIVERGÊNCIA: esta cópia não trata strings — "01/02/2026" ou
// "2026-02-01T00:00:00.000Z" caem no `Number(val)` final e viram 0,
// enquanto o `paraTs` canônico as converte em timestamp. Unificar
// mudaria o comportamento para caixinhas/movimentos com data em
// string, então a implementação própria foi mantida de propósito.
export function paraTsCaixinha(val) {
  if (!val) return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? 0 : val.getTime();
  if (typeof val === "object") {
    if (typeof val.toMillis === "function") return Number(val.toMillis()) || 0;
    if (typeof val.seconds === "number") {
      return val.seconds * 1000 + Math.floor((val.nanoseconds || 0) / 1e6);
    }
  }
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Correção 23: delega ao `normalizarTexto` único (utils/text.js).
// O `v || ""` preserva o comportamento exato desta função para
// entradas falsy não-string (ex.: 0 virava "" aqui, enquanto o
// canônico com `??` devolveria "0"); para strings/undefined/null
// o resultado é idêntico.
export function normalizarNomeCaixinha(v) {
  return normalizarTexto(v || "");
}

/**
 * Chave do ciclo mensal da caixinha (`AAAA-MM`).
 * Delegada ao helper único `chaveMes` (correção 18) — a saída é idêntica
 * à versão anterior, então os valores já persistidos em
 * `ultimoCicloReservaEmergencia` continuam válidos, sem migração.
 */
export function chaveMesCaixinha(data = new Date()) {
  return chaveMes(data);
}

export function isReservaEmergencia(cx) {
  if (!cx) return false;
  return Boolean(cx.naoExcluir) || cx.nome === NOME_RESERVA_EMERGENCIA;
}

export function isMovimentoCaixinha(item) {
  if (!item) return false;
  return (
    item.tipoMovimento === "caixinha" ||
    item.tipoRegistro === "caixinha" ||
    item.tipo === "Caixinha" ||
    Boolean(item.isCaixinha)
  );
}

export function calcularTotalReservado(caixinhas) {
  const total = (caixinhas || []).reduce(
    (acc, cx) => acc + (Number(cx?.valor) || 0),
    0
  );
  return arredCaixinha(total);
}

/**
 * Calcula o saldo de cada caixinha acumulado até `fimTs` (fim de um mês/período).
 *
 * Regra: saldo até o fim do período = valor atual da caixinha
 *         - movimentos (depósitos "guardar" somam, retiradas "retirar"
 *           subtraem) com data DEPOIS de `fimTs`.
 *
 * Isso é equivalente a somar o saldo inicial + todos os movimentos até
 * `fimTs`, mas continua correto mesmo quando um depósito antigo não tem
 * registro de movimento (nesse caso a soma do zero perderia esse valor).
 * @param {Caixinha[]} caixinhas
 * @param {Registro[]} registros - Histórico COMPLETO (os movimentos são
 *   casados por `caixinhaId` ou por `nomeCaixinha`/`caixinhaNome`).
 * @param {number} fimTs - Fim do período em ms.
 * @returns {Caixinha[]} Caixinhas com `valor` = saldo acumulado até `fimTs`.
 */
export function calcularCaixinhasAteData(caixinhas, registros, fimTs) {
  const movsCaixinha = (registros || []).filter(isMovimentoCaixinha);

  return (caixinhas || []).map((cx) => {
    const cxId = cx?.id;
    const cxNome = normalizarNomeCaixinha(cx?.nome);

    const movs = movsCaixinha.filter((m) => {
      if (cxId && m?.caixinhaId) return m.caixinhaId === cxId;
      const nomeM = normalizarNomeCaixinha(
        m?.nomeCaixinha || m?.caixinhaNome || m?.nome
      );
      if (cxNome && nomeM === cxNome) return true;
      const descM = normalizarNomeCaixinha(m?.descricao);
      return Boolean(cxNome && descM.includes(cxNome));
    });

    const valorAtualCx = arredCaixinha(Number(cx?.valor) || 0);
    const criadaEm = paraTsCaixinha(cx?.createdAt) || paraTsCaixinha(cx?.reg);

    // Caixinha criada depois do fim do período: saldo zero nesse relatório.
    if (criadaEm > 0 && criadaEm > fimTs) {
      return { ...cx, valor: 0 };
    }

    // Sem nenhum movimento registrado: não há como reconstruir os meses
    // passados — mantém o valor atual (comportamento anterior para esse
    // caso). Caixinhas novas já registram um movimento na criação quando
    // o valor inicial é maior que zero (ver `CriarCaixinha`).
    if (movs.length === 0) {
      return { ...cx, valor: valorAtualCx };
    }

    let movsDepoisDoPeriodo = 0;
    let movsAtePeriodo = 0;
    let teveMovValido = false;

    movs.forEach((m) => {
      const ts =
        paraTsCaixinha(m.data) ||
        paraTsCaixinha(m.reg) ||
        paraTsCaixinha(m.createdAt);
      const v = Math.abs(Number(m.valor ?? m.valorTotal) || 0);
      if (!v) return;

      teveMovValido = true;
      const ehRetirada =
        String(m.acaoCaixinha || "").toLowerCase() === "retirar";
      const sinal = ehRetirada ? -1 : 1;

      // Movimento sem data válida não pode ser posicionado no tempo:
      // conta como se já existisse no período (não é subtraído depois).
      if (!ts || ts <= fimTs) {
        movsAtePeriodo += sinal * v;
      } else {
        movsDepoisDoPeriodo += sinal * v;
      }
    });

    if (!teveMovValido) {
      return { ...cx, valor: valorAtualCx };
    }

    // Saldo acumulado até o fim do período.
    let saldoAcumulado = arredCaixinha(valorAtualCx - movsDepoisDoPeriodo);

    // Se o valor guardado na caixinha estiver zerado/ausente mas houver
    // movimentos até o período, usa a soma dos movimentos como fallback.
    if (saldoAcumulado <= 0 && movsDepoisDoPeriodo === 0 && movsAtePeriodo > 0) {
      saldoAcumulado = arredCaixinha(movsAtePeriodo);
    }

    return {
      ...cx,
      valor: arredCaixinha(Math.max(0, saldoAcumulado)),
    };
  });
}

/**
 * Monta os dados do card/lembrete mensal da Reserva de emergência para a data de referência.
 * @param {Caixinha[]} caixinhas
 * @param {Date | number} [dataRef]
 * @returns {{ id: string, caixinhaId: string, nome: string, diaAgendado: number, valorMensal: number, cicloAtual: string } | null}
 */
export function obterLembreteReservaEmergencia(caixinhas, dataRef = new Date()) {
  const agora = dataRef instanceof Date ? dataRef : new Date(dataRef);
  if (Number.isNaN(agora.getTime())) return null;

  const cxEmergencia = (caixinhas || []).find(isReservaEmergencia);
  if (!cxEmergencia) return null;

  const diaAgendado = Number(cxEmergencia.diaReservaEmergencia) || 0;
  const valorMensal = arredCaixinha(
    Number(cxEmergencia.valorMensalEmergencia) || 0
  );
  if (diaAgendado < 1 || diaAgendado > 31 || valorMensal <= 0) return null;

  const cicloAtual = chaveMesCaixinha(agora);
  if (cxEmergencia.ultimoCicloReservaEmergencia === cicloAtual) {
    return null;
  }

  if (agora.getDate() < diaAgendado) return null;

  return {
    id: "reserva-emergencia-mensal",
    caixinhaId: cxEmergencia.id,
    nome: cxEmergencia.nome || NOME_RESERVA_EMERGENCIA,
    diaAgendado,
    valorMensal,
    cicloAtual,
  };
}
