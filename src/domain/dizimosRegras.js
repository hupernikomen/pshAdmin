/**
 * Regras puras de Dízimos (sem React, sem Firestore e sem dependência circular).
 */

export function arredDizimo(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

export function dataDoItemDizimo(item) {
  return Number(item?.data || item?.createdAt || item?.reg || 0) || 0;
}

export function isMovimentoDizimo(item) {
  if (!item || item.tipoMovimento !== "entrada") return false;
  const texto = String(item.tipo || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return texto.includes("dizimo");
}

export function inicioMediaDizimos(createdAt) {
  const d = new Date(Number(createdAt) || 0);
  if (!createdAt || Number.isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth() + 1, 1, 0, 0, 0, 0);
}

/**
 * Soma dízimos realizados em um mês/ano específicos até `limiteTs`.
 */
export function totalDizimosNoMes(lista, mes, ano, limiteTs) {
  return arredDizimo(
    (lista || []).reduce((acc, item) => {
      if (!isMovimentoDizimo(item)) return acc;

      const recebidos = Array.isArray(item.valoresRecebidos)
        ? item.valoresRecebidos
        : [];

      if (recebidos.length > 0) {
        const somaRecebidos = recebidos.reduce((s, r) => {
          const ts = Number(r?.data || 0);
          if (!ts || (limiteTs && ts > limiteTs)) return s;
          const dt = new Date(ts);
          if (dt.getMonth() === mes && dt.getFullYear() === ano) {
            return s + (Number(r?.valor) || 0);
          }
          return s;
        }, 0);
        return acc + somaRecebidos;
      }

      const ts = dataDoItemDizimo(item);
      if (!ts || (limiteTs && ts > limiteTs)) return acc;
      const dt = new Date(ts);
      if (dt.getMonth() === mes && dt.getFullYear() === ano) {
        return acc + (Number(item?.valorRecebidoTotal) || 0);
      }
      return acc;
    }, 0)
  );
}

/**
 * Calcula a média mensal de dízimos nos meses fechados anteriores ao mês/ano atual.
 */
export function calcularMediaDizimosFechados({
  lista,
  mesAtual,
  anoAtual,
  limiteTs,
  igrejaCreatedAt,
}) {
  const inicioMedia = inicioMediaDizimos(igrejaCreatedAt);

  if (inicioMedia) {
    const idxInicio = inicioMedia.getFullYear() * 12 + inicioMedia.getMonth();
    const idxAtual = anoAtual * 12 + mesAtual;
    const idxUltimoFechado = idxAtual - 1;
    const mesesFechados = idxUltimoFechado - idxInicio + 1;

    if (mesesFechados < 1) return 0;

    const fimUltimoFechado = new Date(
      Math.floor(idxUltimoFechado / 12),
      (idxUltimoFechado % 12) + 1,
      0,
      23,
      59,
      59,
      999
    ).getTime();

    const totalFechados = (lista || []).reduce((acc, item) => {
      if (!isMovimentoDizimo(item)) return acc;

      const recebidos = Array.isArray(item.valoresRecebidos)
        ? item.valoresRecebidos
        : [];

      if (recebidos.length > 0) {
        return (
          acc +
          recebidos.reduce((s, r) => {
            const ts = Number(r?.data || 0);
            if (!ts || (limiteTs && ts > limiteTs)) return s;
            if (ts < inicioMedia.getTime() || ts > fimUltimoFechado) return s;
            const dt = new Date(ts);
            const idx = dt.getFullYear() * 12 + dt.getMonth();
            if (idx >= idxInicio && idx <= idxUltimoFechado) {
              return s + (Number(r?.valor) || 0);
            }
            return s;
          }, 0)
        );
      }

      const ts = dataDoItemDizimo(item);
      if (!ts || (limiteTs && ts > limiteTs)) return acc;
      if (ts < inicioMedia.getTime() || ts > fimUltimoFechado) return acc;
      const dt = new Date(ts);
      const idx = dt.getFullYear() * 12 + dt.getMonth();
      if (idx >= idxInicio && idx <= idxUltimoFechado) {
        return acc + (Number(item?.valorRecebidoTotal) || 0);
      }
      return acc;
    }, 0);

    return arredDizimo(totalFechados / mesesFechados);
  }

  if (mesAtual >= 1) {
    let total = 0;
    for (let m = 0; m < mesAtual; m++) {
      total += totalDizimosNoMes(lista, m, anoAtual, limiteTs);
    }
    return arredDizimo(total / mesAtual);
  }

  return 0;
}