/**
 * Testes das regras puras de caixinhas — correção 32.
 *
 * Inclui o caso documentado no cabeçalho de `caixinhasRegras.js`:
 * nov. 50 + dez. 70 + jan. 0 + fev. 20 (valor atual 140) →
 * relatório de nov. = 50, dez. = 120, jan. = 120, fev. = 140.
 */
import {
  isReservaEmergencia,
  isMovimentoCaixinha,
  calcularTotalReservado,
  calcularCaixinhasAteData,
  obterLembreteReservaEmergencia,
  NOME_RESERVA_EMERGENCIA,
} from "../caixinhasRegras";

const D = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
const FIM = (y, m, d) => new Date(y, m - 1, d, 23, 59, 59, 999).getTime();

const MOV = (over) => ({
  tipoMovimento: "caixinha",
  tipoRegistro: "caixinha",
  isCaixinha: true,
  tipo: "Caixinha",
  acaoCaixinha: "guardar",
  valor: 0,
  valorTotal: 0,
  data: D(2026, 11, 10),
  reg: D(2026, 11, 10),
  createdAt: D(2026, 11, 10),
  ...over,
});

describe("isReservaEmergencia / isMovimentoCaixinha", () => {
  it("reserva é o nome padrão ou a flag naoExcluir", () => {
    expect(isReservaEmergencia({ nome: NOME_RESERVA_EMERGENCIA })).toBe(true);
    expect(isReservaEmergencia({ nome: "Férias", naoExcluir: true })).toBe(true);
    expect(isReservaEmergencia({ nome: "Férias" })).toBe(false);
    expect(isReservaEmergencia(null)).toBe(false);
  });

  it("movimento de caixinha por qualquer um dos marcadores", () => {
    expect(isMovimentoCaixinha({ tipoMovimento: "caixinha" })).toBe(true);
    expect(isMovimentoCaixinha({ tipoRegistro: "caixinha" })).toBe(true);
    expect(isMovimentoCaixinha({ tipo: "Caixinha" })).toBe(true);
    expect(isMovimentoCaixinha({ isCaixinha: true })).toBe(true);
    expect(isMovimentoCaixinha({ tipoMovimento: "entrada" })).toBe(false);
    expect(isMovimentoCaixinha(null)).toBe(false);
  });
});

describe("calcularTotalReservado", () => {
  it("soma os valores das caixinhas", () => {
    expect(
      calcularTotalReservado([
        { nome: "A", valor: 100.5 },
        { nome: "B", valor: 49.5 },
        { nome: "C" },
      ])
    ).toBe(150);
    expect(calcularTotalReservado([])).toBe(0);
  });
});

describe("calcularCaixinhasAteData — caso documentado (nov 50 / dez 120 / jan 120 / fev 140)", () => {
  const caixinhas = [
    { id: "cx1", nome: "Obras", valor: 140, createdAt: D(2026, 11, 1) },
  ];
  const registros = [
    MOV({ caixinhaId: "cx1", nomeCaixinha: "Obras", valor: 50, valorTotal: 50, data: D(2026, 11, 5), reg: D(2026, 11, 5) }),
    MOV({ caixinhaId: "cx1", nomeCaixinha: "Obras", valor: 70, valorTotal: 70, data: D(2026, 12, 10), reg: D(2026, 12, 10) }),
    MOV({ caixinhaId: "cx1", nomeCaixinha: "Obras", valor: 20, valorTotal: 20, data: D(2027, 2, 3), reg: D(2027, 2, 3) }),
  ];

  it("novembro = 50", () => {
    expect(calcularCaixinhasAteData(caixinhas, registros, FIM(2026, 11, 30))[0].valor).toBe(50);
  });
  it("dezembro = 120", () => {
    expect(calcularCaixinhasAteData(caixinhas, registros, FIM(2026, 12, 31))[0].valor).toBe(120);
  });
  it("janeiro (sem movimento) = 120", () => {
    expect(calcularCaixinhasAteData(caixinhas, registros, FIM(2027, 1, 31))[0].valor).toBe(120);
  });
  it("fevereiro = 140", () => {
    expect(calcularCaixinhasAteData(caixinhas, registros, FIM(2027, 2, 28))[0].valor).toBe(140);
  });
});

describe("calcularCaixinhasAteData — outros casos", () => {
  it("retirada depois do período é somada de volta", () => {
    const caixinhas = [{ id: "cx1", nome: "Obras", valor: 70, createdAt: D(2026, 1, 1) }];
    const registros = [
      MOV({ caixinhaId: "cx1", valor: 100, valorTotal: 100, data: D(2026, 1, 10), reg: D(2026, 1, 10) }),
      MOV({ caixinhaId: "cx1", acaoCaixinha: "retirar", valor: 30, valorTotal: 30, data: D(2026, 3, 5), reg: D(2026, 3, 5) }),
    ];
    // Em fev: valor atual 70 - (-30 da retirada de março) = 100.
    expect(calcularCaixinhasAteData(caixinhas, registros, FIM(2026, 2, 28))[0].valor).toBe(100);
    // Em mar: 70.
    expect(calcularCaixinhasAteData(caixinhas, registros, FIM(2026, 3, 31))[0].valor).toBe(70);
  });

  it("caixinha criada depois do período vale zero", () => {
    const caixinhas = [{ id: "cx1", nome: "Nova", valor: 90, createdAt: D(2026, 12, 15) }];
    expect(calcularCaixinhasAteData(caixinhas, [], FIM(2026, 11, 30))[0].valor).toBe(0);
  });

  it("casa movimento pelo nome sinônimo (caixinhaNome) quando não há id", () => {
    const caixinhas = [{ nome: "Missões", valor: 60, createdAt: D(2026, 1, 1) }];
    const registros = [
      MOV({ caixinhaNome: "Missões", valor: 60, valorTotal: 60, data: D(2026, 1, 10), reg: D(2026, 1, 10) }),
      MOV({ caixinhaNome: "Missões", valor: 40, valorTotal: 40, data: D(2026, 5, 10), reg: D(2026, 5, 10) }),
    ];
    // Valor atual 60, mas houve depósito de 40 depois de abril → saldo em abril = 20.
    expect(calcularCaixinhasAteData(caixinhas, registros, FIM(2026, 4, 30))[0].valor).toBe(20);
  });

  it("sem movimentos, mantém o valor atual", () => {
    const caixinhas = [{ id: "cx1", nome: "Só saldo", valor: 33, createdAt: D(2026, 1, 1) }];
    expect(calcularCaixinhasAteData(caixinhas, [], FIM(2026, 6, 30))[0].valor).toBe(33);
  });
});

describe("obterLembreteReservaEmergencia", () => {
  const reserva = (over) => ({
    id: "res",
    nome: NOME_RESERVA_EMERGENCIA,
    naoExcluir: true,
    diaReservaEmergencia: 10,
    valorMensalEmergencia: 100,
    ultimoCicloReservaEmergencia: null,
    ...over,
  });

  it("devolve o lembrete quando chegou o dia e o ciclo está aberto", () => {
    const r = obterLembreteReservaEmergencia([reserva()], new Date(2026, 10, 15));
    expect(r).toMatchObject({ caixinhaId: "res", diaAgendado: 10, valorMensal: 100, cicloAtual: "2026-11" });
  });

  it("nada antes do dia agendado", () => {
    expect(obterLembreteReservaEmergencia([reserva()], new Date(2026, 10, 5))).toBeNull();
  });

  it("nada quando o ciclo já foi registrado", () => {
    expect(
      obterLembreteReservaEmergencia(
        [reserva({ ultimoCicloReservaEmergencia: "2026-11" })],
        new Date(2026, 10, 15)
      )
    ).toBeNull();
  });

  it("nada sem reserva configurada (dia ou valor inválido)", () => {
    expect(obterLembreteReservaEmergencia([reserva({ diaReservaEmergencia: 0 })], new Date(2026, 10, 15))).toBeNull();
    expect(obterLembreteReservaEmergencia([reserva({ valorMensalEmergencia: 0 })], new Date(2026, 10, 15))).toBeNull();
    expect(obterLembreteReservaEmergencia([], new Date(2026, 10, 15))).toBeNull();
  });
});
