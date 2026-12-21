/**
 * Testes das regras puras de despesas futuras / pendências — correção 32.
 * Cobrem `src/domain/despesasFuturasRegras.js` (a canônica da correção 26).
 */
import {
  isParcelaAberta,
  valorAPagarItem,
  valorAReceberItem,
  totaisPendentesDespesas,
  mesesHorizonteProjecao,
  agruparParcelamentosPorMeses,
} from "../despesasFuturasRegras";

const D = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
const FIM = (y, m, d) => new Date(y, m - 1, d, 23, 59, 59, 999).getTime();

describe("isParcelaAberta", () => {
  it("aberta sem pagamento é aberta", () => {
    expect(isParcelaAberta({ status: "aberta" })).toBe(true);
    expect(isParcelaAberta({})).toBe(true);
  });
  it("paga/quitada ou com marca de pagamento não é aberta", () => {
    expect(isParcelaAberta({ status: "paga" })).toBe(false);
    expect(isParcelaAberta({ status: "quitada" })).toBe(false);
    expect(isParcelaAberta({ status: "aberta", pago: true })).toBe(false);
    expect(isParcelaAberta({ status: "aberta", dataPagamento: D(2026, 1, 1) })).toBe(false);
    expect(isParcelaAberta({ status: "aberta", pagoEm: D(2026, 1, 1) })).toBe(false);
  });
  it("nulo não é aberto", () => {
    expect(isParcelaAberta(null)).toBe(false);
  });
});

describe("valorAPagarItem", () => {
  it("parcelado soma só as parcelas abertas", () => {
    const item = {
      tipoMovimento: "saida",
      parcelas: [
        { numero: 1, valor: 100, status: "paga" },
        { numero: 2, valor: 100, status: "aberta" },
        { numero: 3, valor: 100, status: "aberta", dataPagamento: D(2026, 1, 1) },
      ],
    };
    expect(valorAPagarItem(item)).toBe(100);
  });

  it("à vista é total menos pago", () => {
    expect(valorAPagarItem({ tipoMovimento: "saida", valorTotal: 500, valorPagoTotal: 200 })).toBe(300);
    expect(valorAPagarItem({ tipoMovimento: "saida", valorTotal: 500, valorPagoTotal: 500 })).toBe(0);
    // Pago a mais não vira negativo.
    expect(valorAPagarItem({ tipoMovimento: "saida", valorTotal: 500, valorPagoTotal: 600 })).toBe(0);
  });

  it("quitada e entrada retornam zero", () => {
    expect(valorAPagarItem({ tipoMovimento: "saida", status: "quitada", valorTotal: 500 })).toBe(0);
    expect(valorAPagarItem({ tipoMovimento: "entrada", valorTotal: 500 })).toBe(0);
  });
});

describe("valorAReceberItem", () => {
  it("entrada futura conta a falta", () => {
    const item = {
      tipoMovimento: "entrada",
      tipo: "Dízimo",
      data: D(2026, 12, 10),
      valorTotal: 400,
      valorRecebidoTotal: 150,
    };
    expect(valorAReceberItem(item, FIM(2026, 11, 30))).toBe(250);
  });

  it("entrada de hoje ou passada não conta", () => {
    const item = {
      tipoMovimento: "entrada",
      data: D(2026, 11, 30),
      valorTotal: 400,
      valorRecebidoTotal: 0,
    };
    expect(valorAReceberItem(item, FIM(2026, 11, 30))).toBe(0);
  });

  it("saldo inicial nunca conta como a receber", () => {
    const item = {
      tipoMovimento: "entrada",
      tipo: "Saldo inicial",
      data: D(2027, 1, 10),
      valorTotal: 1000,
      valorRecebidoTotal: 0,
    };
    expect(valorAReceberItem(item, FIM(2026, 11, 30))).toBe(0);
  });
});

describe("totaisPendentesDespesas", () => {
  it("soma a receber futuro e a pagar", () => {
    const lista = [
      { tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 12, 10), valorTotal: 400, valorRecebidoTotal: 100 },
      { tipoMovimento: "saida", valorTotal: 300, valorPagoTotal: 100 },
      { tipoMovimento: "saida", status: "quitada", valorTotal: 999, valorPagoTotal: 0 },
    ];
    expect(totaisPendentesDespesas(lista, FIM(2026, 11, 30))).toEqual({
      totalAReceber: 300,
      totalAPagar: 200,
    });
  });
});

describe("mesesHorizonteProjecao", () => {
  it("sem pendência, horizonte é 1", () => {
    expect(mesesHorizonteProjecao([], new Date(2026, 10, 15))).toBe(1);
  });

  it("parcela aberta 3 meses à frente → 3", () => {
    const lista = [
      {
        tipoMovimento: "saida",
        parcelas: [{ numero: 1, valor: 100, status: "aberta", vencimento: D(2027, 2, 10) }],
      },
    ];
    expect(mesesHorizonteProjecao(lista, new Date(2026, 10, 15))).toBe(3);
  });
});

describe("agruparParcelamentosPorMeses", () => {
  it("agrupa por descrição e mês; além do último mês vai para maisValor", () => {
    const lista = [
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
    const out = agruparParcelamentosPorMeses(lista, ["2026-11", "2026-12"]);
    expect(out["Geladeira"].meses).toEqual({ "2026-11": 500, "2026-12": 500 });
    expect(out["Geladeira"].maisValor).toBe(500);
  });
});
