/**
 * Testes das regras puras de dízimos — correção 32.
 * Cobrem `src/domain/dizimosRegras.js`.
 */
import {
  isMovimentoDizimo,
  totalDizimosNoMes,
  calcularMediaDizimosFechados,
  inicioMediaDizimos,
} from "../dizimosRegras";

const D = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
const FIM = (y, m, d) => new Date(y, m - 1, d, 23, 59, 59, 999).getTime();

const dizimo = (over) => ({
  tipoMovimento: "entrada",
  tipo: "Dízimo",
  data: D(2026, 5, 10),
  valorRecebidoTotal: 100,
  ...over,
});

describe("isMovimentoDizimo", () => {
  it("aceita com/sem acento e qualquer caixa", () => {
    expect(isMovimentoDizimo(dizimo())).toBe(true);
    expect(isMovimentoDizimo(dizimo({ tipo: "DIZIMO" }))).toBe(true);
    expect(isMovimentoDizimo(dizimo({ tipo: "Dízimo mensal" }))).toBe(true);
  });
  it("rejeita outros tipos, saídas e nulo", () => {
    expect(isMovimentoDizimo(dizimo({ tipo: "Oferta" }))).toBe(false);
    expect(isMovimentoDizimo(dizimo({ tipoMovimento: "saida" }))).toBe(false);
    expect(isMovimentoDizimo(null)).toBe(false);
  });
});

describe("totalDizimosNoMes", () => {
  it("soma os recebimentos do mês (mês 0-based, como getMonth)", () => {
    const lista = [
      dizimo({ valoresRecebidos: [{ valor: 100, data: D(2026, 5, 10) }, { valor: 50, data: D(2026, 6, 2) }] }),
      dizimo({ data: D(2026, 5, 20), valorRecebidoTotal: 30 }),
      dizimo({ tipo: "Oferta", data: D(2026, 5, 1), valorRecebidoTotal: 999 }),
    ];
    expect(totalDizimosNoMes(lista, 4, 2026, FIM(2026, 12, 31))).toBe(130);
    expect(totalDizimosNoMes(lista, 5, 2026, FIM(2026, 12, 31))).toBe(50);
  });

  it("respeita o limiteTs", () => {
    const lista = [dizimo({ data: D(2026, 5, 20), valorRecebidoTotal: 30 })];
    expect(totalDizimosNoMes(lista, 4, 2026, FIM(2026, 5, 15))).toBe(0);
  });
});

describe("inicioMediaDizimos", () => {
  it("começa no mês seguinte à criação da igreja", () => {
    const inicio = inicioMediaDizimos(D(2026, 1, 15));
    expect(inicio.getFullYear()).toBe(2026);
    expect(inicio.getMonth()).toBe(1); // fevereiro
    expect(inicio.getDate()).toBe(1);
  });
  it("sem data, null", () => {
    expect(inicioMediaDizimos(null)).toBeNull();
    expect(inicioMediaDizimos(undefined)).toBeNull();
  });
});

describe("calcularMediaDizimosFechados", () => {
  it("média dos meses fechados desde a criação (fev–mai = 250)", () => {
    const lista = [
      dizimo({ data: D(2026, 2, 10), valorRecebidoTotal: 100 }),
      dizimo({ data: D(2026, 3, 10), valorRecebidoTotal: 200 }),
      dizimo({ data: D(2026, 4, 10), valorRecebidoTotal: 300 }),
      dizimo({ data: D(2026, 5, 10), valorRecebidoTotal: 400 }),
      // Mês atual (junho) não entra na média.
      dizimo({ data: D(2026, 6, 10), valorRecebidoTotal: 9999 }),
      // Antes da criação da média (janeiro) não entra.
      dizimo({ data: D(2026, 1, 10), valorRecebidoTotal: 9999 }),
    ];
    expect(
      calcularMediaDizimosFechados({
        lista,
        mesAtual: 5, // junho, 0-based
        anoAtual: 2026,
        limiteTs: FIM(2026, 6, 30),
        igrejaCreatedAt: D(2026, 1, 15),
      })
    ).toBe(250);
  });

  it("sem createdAt, média dos meses do ano até o mês atual", () => {
    const lista = [
      dizimo({ data: D(2026, 1, 10), valorRecebidoTotal: 100 }),
      dizimo({ data: D(2026, 2, 10), valorRecebidoTotal: 200 }),
      dizimo({ data: D(2026, 3, 10), valorRecebidoTotal: 300 }),
    ];
    expect(
      calcularMediaDizimosFechados({
        lista,
        mesAtual: 3, // abril, 0-based → meses fechados: jan, fev, mar
        anoAtual: 2026,
        limiteTs: FIM(2026, 12, 31),
        igrejaCreatedAt: null,
      })
    ).toBe(200);
  });

  it("sem meses fechados, zero", () => {
    expect(
      calcularMediaDizimosFechados({
        lista: [dizimo()],
        mesAtual: 0,
        anoAtual: 2026,
        limiteTs: FIM(2026, 12, 31),
        igrejaCreatedAt: null,
      })
    ).toBe(0);
  });
});
