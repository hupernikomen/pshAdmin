/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Calcula a viabilidade de gastos futuros com base em Caixa Livre e comportamento
 * histórico por janela de dias de cada mês anterior:
 * - Ritmo de saídas do dia 1 até hoje vs. média histórica do mesmo recorte.
 * - Média histórica de entradas do dia selecionado até o fim daquele mês.
 * - Média histórica de saídas do dia selecionado até o fim daquele mês.
 * - Diagnóstico de viabilidade (Saudável, Apertado ou Inviável) com detalhamento explícito.
 */
import { arred, dataDoItem } from "../utils/financeiro";

export function parseNumero(txt) {
  if (txt === null || txt === undefined) return 0;
  let s = String(txt).trim();
  if (!s) return 0;
  if (s.includes(",") && s.includes(".")) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  } else if (s.includes(".")) {
    const parts = s.split(".");
    if (!(parts.length === 2 && parts[1].length <= 2)) {
      s = s.replace(/\./g, "");
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function maisUmMes(d) {
  const x = new Date(d);
  x.setMonth(x.getMonth() + 1);
  return x;
}

export function ultimoDiaDoMes(ano, mes) {
  return new Date(ano, mes + 1, 0).getDate();
}

function getLancamentosEntrada(item) {
  if (!item || item.tipoMovimento !== "entrada" || item.tipo === "Saldo inicial") {
    return [];
  }
  const recebidos = Array.isArray(item.valoresRecebidos)
    ? item.valoresRecebidos
    : [];
  if (recebidos.length > 0) {
    return recebidos
      .map((r) => ({
        data: Number(r.data || r.pagoEm || item.data || 0),
        valor: Number(r.valor) || 0,
      }))
      .filter((x) => x.data > 0 && x.valor > 0);
  }
  const ts = dataDoItem(item);
  const valor = Number(item.valorRecebidoTotal ?? item.valorTotal) || 0;
  if (ts > 0 && valor > 0) {
    return [{ data: ts, valor }];
  }
  return [];
}

function getLancamentosSaida(item) {
  if (!item || item.tipoMovimento !== "saida" || item.tipo === "Saldo inicial") {
    return [];
  }
  const pagos = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
  if (pagos.length > 0) {
    return pagos
      .map((p) => ({
        data: Number(p.data || p.pagoEm || item.data || 0),
        valor: Number(p.valor) || 0,
      }))
      .filter((x) => x.data > 0 && x.valor > 0);
  }
  const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
  const pagas = parcelas.filter(
    (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
  );
  if (pagas.length > 0) {
    return pagas
      .map((p) => ({
        data: Number(p.dataPagamento || p.pagoEm || p.data || item.data || 0),
        valor: Number(p.valor) || 0,
      }))
      .filter((x) => x.data > 0 && x.valor > 0);
  }
  const ts = dataDoItem(item);
  const valor = Number(item.valorPagoTotal) || 0;
  if (ts > 0 && valor > 0) {
    return [{ data: ts, valor }];
  }
  return [];
}

function listarMesesAnteriores(dadosFinancas, igrejaAtiva, anoRef, mesRef) {
  const agora = new Date();
  const mesAtual = agora.getMonth();
  const anoAtual = agora.getFullYear();

  const mesesSet = new Set();

  (dadosFinancas || []).forEach((item) => {
    const entradas = getLancamentosEntrada(item);
    const saidas = getLancamentosSaida(item);
    [...entradas, ...saidas].forEach((ev) => {
      const d = new Date(ev.data);
      const a = d.getFullYear();
      const m = d.getMonth();
      const anteriorAoAlvo = a < anoRef || (a === anoRef && m < mesRef);
      const anteriorAoHoje = a < anoAtual || (a === anoAtual && m < mesAtual);
      if (anteriorAoAlvo && anteriorAoHoje) {
        mesesSet.add(`${a}-${String(m + 1).padStart(2, "0")}`);
      }
    });
  });

  if (igrejaAtiva?.createdAt) {
    const criado = new Date(Number(igrejaAtiva.createdAt));
    if (!isNaN(criado.getTime())) {
      let a = criado.getFullYear();
      let m = criado.getMonth();
      while (a < anoRef || (a === anoRef && m < mesRef)) {
        if (a < anoAtual || (a === anoAtual && m < mesAtual)) {
          mesesSet.add(`${a}-${String(m + 1).padStart(2, "0")}`);
        }
        m += 1;
        if (m > 11) {
          m = 0;
          a += 1;
        }
      }
    }
  }

  return Array.from(mesesSet)
    .sort()
    .map((key) => {
      const [anoStr, mesStr] = key.split("-");
      return { ano: Number(anoStr), mes: Number(mesStr) - 1, key };
    });
}

function somaSaidasNoIntervalo(dadosFinancas, ano, mes, diaIni, diaFim) {
  const ultimoDia = ultimoDiaDoMes(ano, mes);
  const ini = Math.max(1, Math.min(diaIni, ultimoDia));
  const fim = Math.max(ini, Math.min(diaFim, ultimoDia));

  let total = 0;
  (dadosFinancas || []).forEach((item) => {
    getLancamentosSaida(item).forEach((ev) => {
      const d = new Date(ev.data);
      if (d.getFullYear() === ano && d.getMonth() === mes) {
        const dia = d.getDate();
        if (dia >= ini && dia <= fim) {
          total += ev.valor;
        }
      }
    });
  });
  return arred(total);
}

function somaEntradasNoIntervalo(dadosFinancas, ano, mes, diaIni, diaFim) {
  const ultimoDia = ultimoDiaDoMes(ano, mes);
  const ini = Math.max(1, Math.min(diaIni, ultimoDia));
  const fim = Math.max(ini, Math.min(diaFim, ultimoDia));

  let total = 0;
  (dadosFinancas || []).forEach((item) => {
    getLancamentosEntrada(item).forEach((ev) => {
      const d = new Date(ev.data);
      if (d.getFullYear() === ano && d.getMonth() === mes) {
        const dia = d.getDate();
        if (dia >= ini && dia <= fim) {
          total += ev.valor;
        }
      }
    });
  });
  return arred(total);
}

export function analisarViabilidadeGasto({
  dadosFinancas,
  caixaLivre,
  igrejaAtiva,
  dataAlvo,
  valorGastoPlanejado = 0,
}) {
  const agora = new Date();
  const anoAtual = agora.getFullYear();
  const mesAtual = agora.getMonth();
  const diaHoje = agora.getDate();

  const alvo = dataAlvo instanceof Date && !isNaN(dataAlvo.getTime()) ? dataAlvo : agora;
  const anoAlvo = alvo.getFullYear();
  const mesAlvo = alvo.getMonth();
  const diaAlvo = alvo.getDate();

  const mesmoMesAtual = anoAlvo === anoAtual && mesAlvo === mesAtual;
  const ultimoDiaAlvo = ultimoDiaDoMes(anoAlvo, mesAlvo);

  // Para meses futuros, avalia do início do mês até o último dia; no mês atual, do dia alvo até o fim do mês
  const diaInicioJanelaRestante = mesmoMesAtual ? diaAlvo : 1;
  const diaFimJanelaRestante = ultimoDiaAlvo;

  const mesesHistoricos = listarMesesAnteriores(
    dadosFinancas,
    igrejaAtiva,
    anoAlvo,
    mesAlvo
  );
  const qtdMesesBase = mesesHistoricos.length;

  // 1. Ritmo de gastos do dia 1 até hoje (média histórica vs. gasto real do mês atual)
  const gastoAtualAteHoje = somaSaidasNoIntervalo(
    dadosFinancas,
    anoAtual,
    mesAtual,
    1,
    diaHoje
  );

  let somaHistoricaAteHoje = 0;
  let somaHistoricaEntradasRestantes = 0;
  let somaHistoricaSaidasRestantes = 0;

  mesesHistoricos.forEach(({ ano, mes }) => {
    somaHistoricaAteHoje += somaSaidasNoIntervalo(
      dadosFinancas,
      ano,
      mes,
      1,
      diaHoje
    );
    somaHistoricaEntradasRestantes += somaEntradasNoIntervalo(
      dadosFinancas,
      ano,
      mes,
      diaInicioJanelaRestante,
      diaFimJanelaRestante
    );
    somaHistoricaSaidasRestantes += somaSaidasNoIntervalo(
      dadosFinancas,
      ano,
      mes,
      diaInicioJanelaRestante,
      diaFimJanelaRestante
    );
  });

  const mediaGastosAteHoje =
    qtdMesesBase > 0 ? arred(somaHistoricaAteHoje / qtdMesesBase) : 0;
  const mediaEntradasRestantes =
    qtdMesesBase > 0 ? arred(somaHistoricaEntradasRestantes / qtdMesesBase) : 0;
  const mediaSaidasRestantes =
    qtdMesesBase > 0 ? arred(somaHistoricaSaidasRestantes / qtdMesesBase) : 0;

  const diferencaRitmoAteHoje = arred(mediaGastosAteHoje - gastoAtualAteHoje);
  const ritmoAcelerado = gastoAtualAteHoje > mediaGastosAteHoje && qtdMesesBase > 0;

  const caixaLivreBase = arred(Number(caixaLivre) || 0);
  const gastoPlanejado = arred(Math.max(0, Number(valorGastoPlanejado) || 0));

  const saldoSemNovoGasto = arred(
    caixaLivreBase + mediaEntradasRestantes - mediaSaidasRestantes
  );
  const saldoEstimadoFimMes = arred(saldoSemNovoGasto - gastoPlanejado);

  const margemSeguranca = arred(Math.max(50, mediaEntradasRestantes * 0.2));

  let status = "saudavel";
  let tituloStatus = "Saudável";
  let resumoStatus =
    "O gasto cabe no caixa livre projetado até o fim do mês com margem de segurança.";

  if (saldoEstimadoFimMes < 0) {
    status = "inviavel";
    tituloStatus = "Inviável";
    resumoStatus =
      "Com base no caixa livre e no histórico do período até o fim do mês, o saldo ficaria negativo.";
  } else if (saldoEstimadoFimMes < margemSeguranca || ritmoAcelerado) {
    status = "apertado";
    tituloStatus = "Viável, mas apertado";
    resumoStatus = ritmoAcelerado
      ? "Fecha no azul, porém os gastos até hoje já estão acima da média histórica para esta altura do mês."
      : "Fecha no azul, mas consome boa parte da folga esperada até o fim do mês.";
  }

  return {
    mesmoMesAtual,
    anoAlvo,
    mesAlvo,
    diaAlvo,
    diaHoje,
    diaInicioJanelaRestante,
    diaFimJanelaRestante,
    qtdMesesBase,
    caixaLivreBase,
    gastoAtualAteHoje,
    mediaGastosAteHoje,
    diferencaRitmoAteHoje,
    ritmoAcelerado,
    mediaEntradasRestantes,
    mediaSaidasRestantes,
    gastoPlanejado,
    saldoSemNovoGasto,
    saldoEstimadoFimMes,
    margemSeguranca,
    status,
    tituloStatus,
    resumoStatus,
  };
}