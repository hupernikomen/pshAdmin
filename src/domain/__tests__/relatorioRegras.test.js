/**
 * Testes das regras puras de relatório — correção 32.
 * Cobrem `src/domain/relatorioRegras.js`.
 */
import {
  classificarGrupoEntrada,
  classificarCategoriaSaida,
  mapearDizimosPorMeses,
} from "../relatorioRegras";

const D = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0, 0).getTime();

describe("classificarGrupoEntrada", () => {
  it("dízimo com ou sem acento", () => {
    expect(classificarGrupoEntrada({ tipoMovimento: "entrada", tipo: "Dízimo" })).toBe("dizimos");
    expect(classificarGrupoEntrada({ tipoMovimento: "entrada", tipo: "DIZIMO mensal" })).toBe("dizimos");
  });
  it("oferta, campanha e venda", () => {
    expect(classificarGrupoEntrada({ tipoMovimento: "entrada", tipo: "Oferta" })).toBe("ofertas");
    expect(classificarGrupoEntrada({ tipoMovimento: "entrada", tipo: "Campanha do telhado" })).toBe("campanhas");
    expect(classificarGrupoEntrada({ tipoMovimento: "entrada", tipo: "Venda de bolo" })).toBe("vendas");
  });
  it("outros e não-entrada", () => {
    expect(classificarGrupoEntrada({ tipoMovimento: "entrada", tipo: "Doação" })).toBe("outros");
    expect(classificarGrupoEntrada({ tipoMovimento: "saida", tipo: "Dízimo" })).toBe("outros");
    expect(classificarGrupoEntrada(null)).toBe("outros");
  });
});

describe("classificarCategoriaSaida", () => {
  it("saída sem natureza cai em consumo (não some do relatório)", () => {
    expect(classificarCategoriaSaida({ tipoMovimento: "saida", tipo: "Conta de luz" })).toBe("consumo");
  });
  it("fixa por tipo ou flag", () => {
    expect(classificarCategoriaSaida({ tipoMovimento: "saida", tipo: "Taxa fixa mensal" })).toBe("fixa");
    expect(classificarCategoriaSaida({ tipoMovimento: "saida", despesaFixa: true })).toBe("fixa");
  });
  it("durável por categoria", () => {
    expect(classificarCategoriaSaida({ tipoMovimento: "saida", categoriaBem: "duravel" })).toBe("duravel");
  });
  it("entrada não é saída", () => {
    expect(classificarCategoriaSaida({ tipoMovimento: "entrada", tipo: "Dízimo" })).toBeNull();
  });
});

describe("mapearDizimosPorMeses", () => {
  const lista = [
    { tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 5, 10), valorRecebidoTotal: 100 },
    { tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 5, 20), valorRecebidoTotal: 50 },
    { tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 6, 3), valorRecebidoTotal: 200 },
    { tipoMovimento: "entrada", tipo: "Oferta", data: D(2026, 5, 10), valorRecebidoTotal: 999 },
    { tipoMovimento: "saida", tipo: "Dízimo", data: D(2026, 5, 10), valorRecebidoTotal: 999 },
    { tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 7, 1), valorRecebidoTotal: 70 },
  ];

  it("soma por mês no formato AAAA-MM e ignora o resto", () => {
    expect(mapearDizimosPorMeses(lista, ["2026-05", "2026-06"])).toEqual({
      "2026-05": 150,
      "2026-06": 200,
    });
  });

  it("janeiro usa 01 (correção 18: getMonth()+1)", () => {
    const jan = [{ tipoMovimento: "entrada", tipo: "Dízimo", data: D(2026, 1, 15), valorRecebidoTotal: 40 }];
    expect(mapearDizimosPorMeses(jan, ["2026-01"])).toEqual({ "2026-01": 40 });
    // A chave errada "2026-00" não existe mais.
    expect(mapearDizimosPorMeses(jan, ["2026-00"])).toEqual({});
  });

  it("lista vazia devolve mapa vazio", () => {
    expect(mapearDizimosPorMeses([], ["2026-05"])).toEqual({});
  });
});
