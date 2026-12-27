/**
 * Testes das regras puras de despesas futuras / pendências — correção 32.
 * Cobrem `src/domain/futureExpensesRules.js` (a canônica da correção 26).
 */
import {
  isInstallmentOpen,
  payableItemValue,
  receivableItemValue,
  pendingExpenseTotals,
  projectionHorizonMonths,
  groupInstallmentsByMonths,
} from "../futureExpensesRules";

const D = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
const END = (y, m, d) => new Date(y, m - 1, d, 23, 59, 59, 999).getTime();

describe("isInstallmentOpen", () => {
  it("aberta sem pagamento é aberta", () => {
    expect(isInstallmentOpen({ status: "aberta" })).toBe(true);
    expect(isInstallmentOpen({})).toBe(true);
  });
  it("paga/quitada ou com marca de pagamento não é aberta", () => {
    expect(isInstallmentOpen({ status: "paga" })).toBe(false);
    expect(isInstallmentOpen({ status: "quitada" })).toBe(false);
    expect(isInstallmentOpen({ status: "aberta", pago: true })).toBe(false);
    expect(isInstallmentOpen({ status: "aberta", dataPagamento: D(2026, 1, 1) })).toBe(false);
    expect(isInstallmentOpen({ status: "aberta", pagoEm: D(2026, 1, 1) })).toBe(false);
  });
  it("nulo não é aberto", () => {
    expect(isInstallmentOpen(null)).toBe(false);
  });
});

describe("payableItemValue", () => {
  it("parcelado soma só as parcelas abertas", () => {
    const item = {
      tipoMovimento: "saida",
      parcelas: [
        { numero: 1, valor: 100, status: "paga" },
        { numero: 2, valor: 100, status: "aberta" },
        { numero: 3, valor: 100, status: "aberta", dataPagamento: D(2026, 1, 1) },
      ],
    };
    expect(payableItemValue(item)).toBe(100);
  });

  it("à vista é total menos pago", () => {
    expect(payableItemValue({ tipoMovimento: "saida", valorTotal: 500, valorPagoTotal: 200 })).toBe(300);
    expect(payableItemValue({ tipoMovimento: "saida", valorTotal: 500, valorPagoTotal: 500 })).toBe(0);
    // Pago a mais não vira negativo.
    expect(payableItemValue({ tipoMovimento: "saida", valorTotal: 500, valorPagoTotal: 600 })).toBe(0);
  });

  it("quitada e entrada retornam zero", () => {
    expect(payableItemValue({ tipoMovimento: "saida", status: "quitada", valorTotal: 500 })).toBe(0);
    expect(payableItemValue({ tipoMovimento: "entrada", valorTotal: 500 })).toBe(0);
  });
});

describe("receivableItemValue", () => {
  it("entrada futura conta a falta", () => {
    const item = {
      tipoMovimento: "entrada",
      tipo: "Dízimo",
      data: D(2026, 12, 10),
      valorTotal: 400,
      valorRecebidoTotal: 150,
    };
    expect(receivableItemValue(item, END(2026, 11, 30))).toBe(250);
  });

  it("entrada de hoje ou passada não conta", () => {
    const item = {
      tipoMovimento: "entrada",
      data: D(2026, 11, 30),
      valorTotal: 400,
      valorRecebidoTotal: 0,
    };
    expect(receivableItemValue(item, END(2026, 11, 30))).toBe(0);
  });

  it("saldo inicial nunca conta como a receber", () => {
    const item = {
      tipoMovimento: "entrada",
      tipo: "Saldo inicial",
      data: D(2027, 1, 10),
      valorTotal: 1000,
      valorRecebidoTotal: 0,
    };
    expect(receivableItemValue(item, END(2026, 11, 30))).toBe(0);
  });
});

describe("pendingExpenseTotals", () => {
  it("soma a receber futuro e a pagar", () => {
    const list = [
      { tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 12, 10), valorTotal: 400, valorRecebidoTotal: 100 },
      { tipoMovimento: "saida", valorTotal: 300, valorPagoTotal: 100 },
      { tipoMovimento: "saida", status: "quitada", valorTotal: 999, valorPagoTotal: 0 },
    ];
    expect(pendingExpenseTotals(list, END(2026, 11, 30))).toEqual({
      totalReceivable: 300,
      totalPayable: 200,
    });
  });
});

describe("projectionHorizonMonths", () => {
  it("sem pendência, horizonte é 1", () => {
    expect(projectionHorizonMonths([], new Date(2026, 10, 15))).toBe(1);
  });

  it("parcela aberta 3 meses à frente → 3", () => {
    const list = [
      {
        tipoMovimento: "saida",
        parcelas: [{ numero: 1, valor: 100, status: "aberta", vencimento: D(2027, 2, 10) }],
      },
    ];
    expect(projectionHorizonMonths(list, new Date(2026, 10, 15))).toBe(3);
  });
});

describe("groupInstallmentsByMonths", () => {
  it("agrupa por descrição e mês; além do último mês vai para maisValor", () => {
    const list = [
      {
        tipoMovimento: "saida",
        descricao: "Geladeira",
        parcelas: [
          { numero: 1, valor: 500, status: "aberta", vencimento: D(2026, 11, 5) },
          { numero: 2, valor: 500, status: "aberta", vencimento: D(2026, 12, 5) },
          { numero: 3, valor: 500, status: "aberta", vencimento: D(2027, 3, 5) },
          { numero: 4, valor: 500, status: "paga", vencimento: D(2026, 10, 5) },
        ],
      },
    ];
    const out = groupInstallmentsByMonths(list, ["2026-11", "2026-12"]);
    expect(out["Geladeira"].months).toEqual({ "2026-11": 500, "2026-12": 500 });
    expect(out["Geladeira"].extraValue).toBe(500);
  });
});
