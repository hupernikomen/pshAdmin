/**
 * Testes das regras puras de contas a pagar/receber — correção 32.
 * Cobrem `src/domain/contasRegras.js`.
 */
import {
  normalizarCondicaoSaida,
  proximaParcelaAberta,
  podeBaixarParcela,
  temPrestacaoPaga,
  montarItensAPagar,
  calcularValorAReceberItem,
  montarItensAReceber,
} from "../contasRegras";

const D = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
const FIM = (y, m, d) => new Date(y, m - 1, d, 23, 59, 59, 999).getTime();

describe("normalizarCondicaoSaida", () => {
  it("parcelado por tipo, parcelas ou quantidade", () => {
    expect(normalizarCondicaoSaida({ tipo: "Parcelado" })).toBe("Parcelado");
    expect(normalizarCondicaoSaida({ parcelas: [{ valor: 10 }] })).toBe("Parcelado");
    expect(normalizarCondicaoSaida({ quantidadeParcelas: 3 })).toBe("Parcelado");
  });
  it("o resto é à vista", () => {
    expect(normalizarCondicaoSaida({ tipo: "À vista" })).toBe("À vista");
    expect(normalizarCondicaoSaida({})).toBe("À vista");
  });
});

describe("proximaParcelaAberta / podeBaixarParcela", () => {
  const item = {
    parcelas: [
      { numero: 1, valor: 100, status: "paga" },
      { numero: 2, valor: 100, status: "aberta" },
      { numero: 3, valor: 100, status: "aberta", dataPagamento: D(2026, 1, 1) },
    ],
  };
  it("pula a paga e a 'aberta' com dataPagamento", () => {
    expect(proximaParcelaAberta(item)).toMatchObject({ numero: 2 });
  });
  it("só a próxima parcela pode ser baixada", () => {
    expect(podeBaixarParcela({ ...item, isParcela: true, parcelaNumero: 2 })).toBe(true);
    expect(podeBaixarParcela({ ...item, isParcela: true, parcelaNumero: 3 })).toBe(false);
    expect(podeBaixarParcela({ isParcela: false })).toBe(true);
  });
});

describe("temPrestacaoPaga", () => {
  it("detecta pagamento por total ou por parcela", () => {
    expect(temPrestacaoPaga({ valorPagoTotal: 50 })).toBe(true);
    expect(temPrestacaoPaga({ parcelas: [{ status: "paga" }] })).toBe(true);
    expect(temPrestacaoPaga({ parcelas: [{ status: "aberta" }] })).toBe(false);
  });
});

describe("montarItensAPagar", () => {
  it("lista parcelas abertas e à vista com falta; ignora quitadas", () => {
    const lista = [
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
    const itens = montarItensAPagar(lista);
    expect(itens.map((i) => i.rowId)).toEqual(["b", "a_p2"]);
    expect(itens.find((i) => i.rowId === "a_p2")).toMatchObject({ isParcela: true, falta: 100, parcelaNumero: 2 });
    expect(itens.find((i) => i.rowId === "b")).toMatchObject({ isParcela: false, falta: 150 });
  });
});

describe("calcularValorAReceberItem / montarItensAReceber", () => {
  it("falta é total menos recebido", () => {
    expect(calcularValorAReceberItem({ tipoMovimento: "entrada", valorTotal: 500, valorRecebidoTotal: 200 })).toBe(300);
    expect(calcularValorAReceberItem({ tipoMovimento: "entrada", valorTotal: 500, valorRecebidoTotal: 500 })).toBe(0);
  });
  it("item antigo só com `valor` usa o fallback", () => {
    expect(calcularValorAReceberItem({ tipoMovimento: "entrada", valor: 80 })).toBe(80);
    expect(calcularValorAReceberItem({ tipoMovimento: "entrada", valor: 80, valorRecebidoTotal: 10 })).toBe(0);
  });
  it("saída não é a receber", () => {
    expect(calcularValorAReceberItem({ tipoMovimento: "saida", valorTotal: 500 })).toBe(0);
  });

  it("monta a lista ordenada e marca o futuro", () => {
    const lista = [
      { id: "fut", tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 12, 10), valorTotal: 400, valorRecebidoTotal: 100 },
      { id: "venc", tipoMovimento: "entrada", tipo: "Oferta", data: D(2026, 10, 10), valorTotal: 100, valorRecebidoTotal: 0 },
      { id: "ok", tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 11, 1), valorTotal: 50, valorRecebidoTotal: 50 },
    ];
    const itens = montarItensAReceber(lista, FIM(2026, 11, 30));
    expect(itens.map((i) => i.rowId)).toEqual(["venc", "fut"]);
    expect(itens[0]).toMatchObject({ falta: 100, isFuturo: false });
    expect(itens[1]).toMatchObject({ falta: 300, isFuturo: true });
  });
});
