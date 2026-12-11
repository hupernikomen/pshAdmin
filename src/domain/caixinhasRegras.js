/**
 * Regras puras de Caixinhas e Reserva de emergência (sem React, sem Firestore e sem ciclo).
 */

export const NOME_RESERVA_EMERGENCIA = "Reserva de emergência";

export function arredCaixinha(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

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

export function normalizarNomeCaixinha(v) {
  return String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export function chaveMesCaixinha(data = new Date()) {
  const d = data instanceof Date ? data : new Date(data);
  if (Number.isNaN(d.getTime())) return "";
  const ano = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  return `${ano}-${mes}`;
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
 * Soma depósitos ("guardar") e subtrai retiradas ("retirar") com data <= `fimTs`.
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

    if (criadaEm > 0 && criadaEm > fimTs) {
      return { ...cx, valor: 0 };
    }

    if (movs.length === 0) {
      return { ...cx, valor: valorAtualCx };
    }

    let saldoAcumulado = 0;
    let teveMovValido = false;

    movs.forEach((m) => {
      const ts =
        paraTsCaixinha(m.data) ||
        paraTsCaixinha(m.reg) ||
        paraTsCaixinha(m.createdAt);
      if (ts > 0 && ts > fimTs) return;

      const v = Math.abs(Number(m.valor ?? m.valorTotal) || 0);
      if (!v) return;

      teveMovValido = true;
      const ehRetirada =
        String(m.acaoCaixinha || "").toLowerCase() === "retirar";
      saldoAcumulado += ehRetirada ? -v : v;
    });

    if (!teveMovValido) {
      return { ...cx, valor: valorAtualCx };
    }

    return {
      ...cx,
      valor: arredCaixinha(Math.max(0, saldoAcumulado)),
    };
  });
}

/**
 * Monta os dados do card/lembrete mensal da Reserva de emergência para a data de referência.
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