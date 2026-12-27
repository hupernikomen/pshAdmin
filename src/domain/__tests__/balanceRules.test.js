/**
 * Testes das regras puras de saldo — correção 32.
 *
 * Cobrem `src/domain/balanceRules.js`. Valores fixos, sem depender do
 * dia de hoje: todo `limiteTs` é passado explicitamente.
 */
import {
  roundCurrency,
  realizedIncomeUntil,
  realizedExpenseUntil,
  calculateRealizedBalance,
  calculatePreviousMonthBalance,
  calculateAvailableBalance,
  calculateProjectedBalance,
} from "../balanceRules";

// Meio-dia local, para não cair no limite de fim de dia.
const D = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
const END = (y, m, d) => new Date(y, m - 1, d, 23, 59, 59, 999).getTime();

describe("roundCurrency", () => {
  it("arredonda para 2 casas", () => {
    expect(roundCurrency(10.126)).toBe(10.13);
    expect(roundCurrency(10.124)).toBe(10.12);
    expect(roundCurrency(100)).toBe(100);
  });

  it("trata entrada inválida como zero", () => {
    expect(roundCurrency(null)).toBe(0);
    expect(roundCurrency(undefined)).toBe(0);
    expect(roundCurrency("5.5")).toBe(5.5);
  });
});

describe("realizedIncomeUntil", () => {
  it("soma só os recebimentos até o limite", () => {
    const item = {
      tipoMovimento: "entrada",
      tipo: "Dízimo",
      valoresRecebidos: [
        { valor: 100, data: D(2026, 11, 10) },
        { valor: 50, data: D(2026, 12, 5) },
      ],
    };
    expect(realizedIncomeUntil(item, END(2026, 11, 30))).toBe(100);
    expect(realizedIncomeUntil(item, END(2026, 12, 31))).toBe(150);
  });

  it("sem recebimentos detalhados, usa valorRecebidoTotal", () => {
    const item = {
      tipoMovimento: "entrada",
      tipo: "Oferta",
      data: D(2026, 11, 10),
      valorRecebidoTotal: 80,
    };
    expect(realizedIncomeUntil(item, END(2026, 11, 30))).toBe(80);
    expect(realizedIncomeUntil(item, END(2026, 11, 9))).toBe(0);
  });

  it("ignora saldo inicial quando pedido", () => {
    const item = {
      tipoMovimento: "entrada",
      tipo: "Saldo inicial",
      data: D(2026, 1, 5),
      valorRecebidoTotal: 500,
    };
    expect(
      realizedIncomeUntil(item, END(2026, 12, 31), {
        includeInitialBalance: false,
      })
    ).toBe(0);
    expect(realizedIncomeUntil(item, END(2026, 12, 31))).toBe(500);
  });

  it("não-entrada retorna zero", () => {
    expect(
      realizedIncomeUntil(
        { tipoMovimento: "saida", valorRecebidoTotal: 10 },
        END(2026, 12, 31)
      )
    ).toBe(0);
  });
});

describe("realizedExpenseUntil", () => {
  it("soma só os pagamentos até o limite", () => {
    const item = {
      tipoMovimento: "saida",
      valoresPagos: [
        { valor: 200, data: D(2026, 11, 2) },
        { valor: 30, data: D(2026, 12, 2) },
      ],
    };
    expect(realizedExpenseUntil(item, END(2026, 11, 30))).toBe(200);
    expect(realizedExpenseUntil(item, END(2026, 12, 31))).toBe(230);
  });

  it("parcelas pagas contam pela data do pagamento", () => {
    const item = {
      tipoMovimento: "saida",
      parcelas: [
        { numero: 1, valor: 100, status: "paga", dataPagamento: D(2026, 10, 5) },
        { numero: 2, valor: 100, status: "aberta", vencimento: D(2026, 11, 5) },
      ],
    };
    expect(realizedExpenseUntil(item, END(2026, 12, 31))).toBe(100);
  });

  it("sem pagamentos nem parcelas, usa valorPagoTotal", () => {
    const item = {
      tipoMovimento: "saida",
      data: D(2026, 11, 10),
      valorPagoTotal: 75,
    };
    expect(realizedExpenseUntil(item, END(2026, 11, 30))).toBe(75);
  });
});

describe("calculateRealizedBalance", () => {
  it("entradas menos saídas até o limite", () => {
    const list = [
      { tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 11, 1), valorRecebidoTotal: 1000 },
      { tipoMovimento: "entrada", tipo: "Oferta", data: D(2026, 11, 8), valorRecebidoTotal: 200 },
      { tipoMovimento: "saida", tipo: "Conta", data: D(2026, 11, 9), valorPagoTotal: 350 },
      // Movimento de caixinha NÃO entra no saldo realizado.
      { tipoMovimento: "caixinha", tipo: "Caixinha", data: D(2026, 11, 10), valor: 100, valorTotal: 100 },
      // Entrada futura não conta até o limite de novembro.
      { tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 12, 10), valorRecebidoTotal: 500 },
    ];
    expect(calculateRealizedBalance(list, END(2026, 11, 30))).toBe(850);
    expect(calculateRealizedBalance(list, END(2026, 12, 31))).toBe(1350);
  });

  it("lista vazia é zero", () => {
    expect(calculateRealizedBalance([], END(2026, 11, 30))).toBe(0);
    expect(calculateRealizedBalance(null, END(2026, 11, 30))).toBe(0);
  });
});

describe("saldos derivados", () => {
  it("saldo anterior do mês desfaz o movimento do mês", () => {
    expect(calculatePreviousMonthBalance(1000, 400, 150)).toBe(750);
  });

  it("saldo disponível desconta o reservado", () => {
    expect(calculateAvailableBalance(1000, 250)).toBe(750);
    expect(calculateAvailableBalance(100, 250)).toBe(-150);
  });

  it("saldo projetado soma a receber e subtrai a pagar", () => {
    expect(calculateProjectedBalance(1000, 300, 120)).toBe(1180);
    expect(calculateProjectedBalance(1000)).toBe(1000);
  });
});
