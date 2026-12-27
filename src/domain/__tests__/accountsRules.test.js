/**
 * Testes das regras puras de contas a pagar/receber — correção 32.
 * Cobrem `src/domain/accountsRules.js`.
 */
import {
  normalizeExpenseCondition,
  nextOpenInstallment,
  canSettleInstallment,
  hasPaidInstallment,
  buildPayablesItems,
  calculateReceivableItemValue,
  buildReceivablesItems,
} from "../accountsRules";

const D = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
const END = (y, m, d) => new Date(y, m - 1, d, 23, 59, 59, 999).getTime();

describe("normalizeExpenseCondition", () => {
  it("parcelado por tipo, parcelas ou quantidade", () => {
    expect(normalizeExpenseCondition({ tipo: "Parcelado" })).toBe("Parcelado");
    expect(normalizeExpenseCondition({ parcelas: [{ valor: 10 }] })).toBe("Parcelado");
    expect(normalizeExpenseCondition({ quantidadeParcelas: 3 })).toBe("Parcelado");
  });
  it("o resto é à vista", () => {
    expect(normalizeExpenseCondition({ tipo: "À vista" })).toBe("À vista");
    expect(normalizeExpenseCondition({})).toBe("À vista");
  });
});

describe("nextOpenInstallment / canSettleInstallment", () => {
  const item = {
    parcelas: [
      { numero: 1, valor: 100, status: "paga" },
      { numero: 2, valor: 100, status: "aberta" },
      { numero: 3, valor: 100, status: "aberta", dataPagamento: D(2026, 1, 1) },
    ],
  };
  it("pula a paga e a 'aberta' com dataPagamento", () => {
    expect(nextOpenInstallment(item)).toMatchObject({ numero: 2 });
  });
  it("só a próxima parcela pode ser baixada", () => {
    expect(canSettleInstallment({ ...item, isParcela: true, parcelaNumero: 2 })).toBe(true);
    expect(canSettleInstallment({ ...item, isParcela: true, parcelaNumero: 3 })).toBe(false);
    expect(canSettleInstallment({ isParcela: false })).toBe(true);
  });
});

describe("hasPaidInstallment", () => {
  it("detecta pagamento por total ou por parcela", () => {
    expect(hasPaidInstallment({ valorPagoTotal: 50 })).toBe(true);
    expect(hasPaidInstallment({ parcelas: [{ status: "paga" }] })).toBe(true);
    expect(hasPaidInstallment({ parcelas: [{ status: "aberta" }] })).toBe(false);
  });
});

describe("buildPayablesItems", () => {
  it("lista parcelas abertas e à vista com falta; ignora quitadas", () => {
    const list = [
      {
        id: "a",
        tipoMovimento: "saida",
        descricao: "Geladeira",
        parcelas: [
          { numero: 1, valor: 100, status: "paga", vencimento: D(2026, 10, 5) },
          { numero: 2, valor: 100, status: "aberta", vencimento: D(2026, 11, 5) },
        ],
      },
      { id: "b", tipoMovimento: "saida", descricao: "Luz", valorTotal: 200, valorPagoTotal: 50, data: D(2026, 11, 1) },
      { id: "c", tipoMovimento: "saida", descricao: "Quitado", status: "quitada", valorTotal: 500, valorPagoTotal: 0 },
      { id: "d", tipoMovimento: "entrada", descricao: "Dízimo", valorTotal: 500 },
    ];
    const items = buildPayablesItems(list);
    expect(items.map((i) => i.rowId)).toEqual(["b", "a_p2"]);
    expect(items.find((i) => i.rowId === "a_p2")).toMatchObject({ isParcela: true, falta: 100, parcelaNumero: 2 });
    expect(items.find((i) => i.rowId === "b")).toMatchObject({ isParcela: false, falta: 150 });
  });
});

describe("calculateReceivableItemValue / buildReceivablesItems", () => {
  it("falta é total menos recebido", () => {
    expect(calculateReceivableItemValue({ tipoMovimento: "entrada", valorTotal: 500, valorRecebidoTotal: 200 })).toBe(300);
    expect(calculateReceivableItemValue({ tipoMovimento: "entrada", valorTotal: 500, valorRecebidoTotal: 500 })).toBe(0);
  });
  it("item antigo só com `valor` usa o fallback", () => {
    expect(calculateReceivableItemValue({ tipoMovimento: "entrada", valor: 80 })).toBe(80);
    expect(calculateReceivableItemValue({ tipoMovimento: "entrada", valor: 80, valorRecebidoTotal: 10 })).toBe(0);
  });
  it("saída não é a receber", () => {
    expect(calculateReceivableItemValue({ tipoMovimento: "saida", valorTotal: 500 })).toBe(0);
  });

  it("monta a lista ordenada e marca o futuro", () => {
    const list = [
      { id: "fut", tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 12, 10), valorTotal: 400, valorRecebidoTotal: 100 },
      { id: "venc", tipoMovimento: "entrada", tipo: "Oferta", data: D(2026, 10, 10), valorTotal: 100, valorRecebidoTotal: 0 },
      { id: "ok", tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 11, 1), valorTotal: 50, valorRecebidoTotal: 50 },
    ];
    const items = buildReceivablesItems(list, END(2026, 11, 30));
    expect(items.map((i) => i.rowId)).toEqual(["venc", "fut"]);
    expect(items[0]).toMatchObject({ falta: 100, isFuturo: false });
    expect(items[1]).toMatchObject({ falta: 300, isFuturo: true });
  });
});
