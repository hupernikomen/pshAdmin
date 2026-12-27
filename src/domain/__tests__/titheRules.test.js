/**
 * Testes das regras puras de dízimos — correção 32.
 * Cobrem `src/domain/titheRules.js`.
 */
import {
  isTitheMovement,
  totalTithesInMonth,
  calculateClosedMonthsTitheAverage,
  titheAverageStart,
} from "../titheRules";

const D = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
const END = (y, m, d) => new Date(y, m - 1, d, 23, 59, 59, 999).getTime();

const tithe = (over) => ({
  tipoMovimento: "entrada",
  tipo: "Dízimo",
  data: D(2026, 5, 10),
  valorRecebidoTotal: 100,
  ...over,
});

describe("isTitheMovement", () => {
  it("aceita com/sem acento e qualquer caixa", () => {
    expect(isTitheMovement(tithe())).toBe(true);
    expect(isTitheMovement(tithe({ tipo: "DIZIMO" }))).toBe(true);
    expect(isTitheMovement(tithe({ tipo: "Dízimo mensal" }))).toBe(true);
  });
  it("rejeita outros tipos, saídas e nulo", () => {
    expect(isTitheMovement(tithe({ tipo: "Oferta" }))).toBe(false);
    expect(isTitheMovement(tithe({ tipoMovimento: "saida" }))).toBe(false);
    expect(isTitheMovement(null)).toBe(false);
  });
});

describe("totalTithesInMonth", () => {
  it("soma os recebimentos do mês (mês 0-based, como getMonth)", () => {
    const list = [
      tithe({ valoresRecebidos: [{ valor: 100, data: D(2026, 5, 10) }, { valor: 50, data: D(2026, 6, 2) }] }),
      tithe({ data: D(2026, 5, 20), valorRecebidoTotal: 30 }),
      tithe({ tipo: "Oferta", data: D(2026, 5, 1), valorRecebidoTotal: 999 }),
    ];
    expect(totalTithesInMonth(list, 4, 2026, END(2026, 12, 31))).toBe(130);
    expect(totalTithesInMonth(list, 5, 2026, END(2026, 12, 31))).toBe(50);
  });

  it("respeita o limitTs", () => {
    const list = [tithe({ data: D(2026, 5, 20), valorRecebidoTotal: 30 })];
    expect(totalTithesInMonth(list, 4, 2026, END(2026, 5, 15))).toBe(0);
  });
});

describe("titheAverageStart", () => {
  it("começa no mês seguinte à criação da igreja", () => {
    const inicio = titheAverageStart(D(2026, 1, 15));
    expect(inicio.getFullYear()).toBe(2026);
    expect(inicio.getMonth()).toBe(1); // fevereiro
    expect(inicio.getDate()).toBe(1);
  });
  it("sem data, null", () => {
    expect(titheAverageStart(null)).toBeNull();
    expect(titheAverageStart(undefined)).toBeNull();
  });
});

describe("calculateClosedMonthsTitheAverage", () => {
  it("média dos meses fechados desde a criação (fev–mai = 250)", () => {
    const list = [
      tithe({ data: D(2026, 2, 10), valorRecebidoTotal: 100 }),
      tithe({ data: D(2026, 3, 10), valorRecebidoTotal: 200 }),
      tithe({ data: D(2026, 4, 10), valorRecebidoTotal: 300 }),
      tithe({ data: D(2026, 5, 10), valorRecebidoTotal: 400 }),
      // Mês atual (junho) não entra na média.
      tithe({ data: D(2026, 6, 10), valorRecebidoTotal: 9999 }),
      // Antes da criação da média (janeiro) não entra.
      tithe({ data: D(2026, 1, 10), valorRecebidoTotal: 9999 }),
    ];
    expect(
      calculateClosedMonthsTitheAverage({
        list,
        currentMonth: 5, // junho, 0-based
        currentYear: 2026,
        limitTs: END(2026, 6, 30),
        churchCreatedAt: D(2026, 1, 15),
      })
    ).toBe(250);
  });

  it("sem createdAt, média dos meses do ano até o mês atual", () => {
    const list = [
      tithe({ data: D(2026, 1, 10), valorRecebidoTotal: 100 }),
      tithe({ data: D(2026, 2, 10), valorRecebidoTotal: 200 }),
      tithe({ data: D(2026, 3, 10), valorRecebidoTotal: 300 }),
    ];
    expect(
      calculateClosedMonthsTitheAverage({
        list,
        currentMonth: 3, // abril, 0-based → meses fechados: jan, fev, mar
        currentYear: 2026,
        limitTs: END(2026, 12, 31),
        churchCreatedAt: null,
      })
    ).toBe(200);
  });

  it("sem meses fechados, zero", () => {
    expect(
      calculateClosedMonthsTitheAverage({
        list: [tithe()],
        currentMonth: 0,
        currentYear: 2026,
        limitTs: END(2026, 12, 31),
        churchCreatedAt: null,
      })
    ).toBe(0);
  });
});
