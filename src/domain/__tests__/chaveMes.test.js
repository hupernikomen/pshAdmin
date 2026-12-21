/**
 * Testes do helper único de chave de mês — correção 32.
 * Cobrem `src/domain/chaveMes.js` (correção 18: formato `AAAA-MM`).
 */
import { chaveMes, indiceMesChave } from "../chaveMes";

describe("chaveMes", () => {
  it("Date usa getMonth()+1 com 2 dígitos", () => {
    expect(chaveMes(new Date(2026, 0, 15))).toBe("2026-01");
    expect(chaveMes(new Date(2026, 11, 31))).toBe("2026-12");
  });

  it("aceita timestamp em ms", () => {
    expect(chaveMes(new Date(2026, 4, 10, 12).getTime())).toBe("2026-05");
  });

  it("aceita Timestamp do Firestore (toMillis e seconds)", () => {
    expect(chaveMes({ toMillis: () => new Date(2026, 6, 4, 12).getTime() })).toBe("2026-07");
    expect(
      chaveMes({ seconds: Math.floor(new Date(2026, 2, 1, 12).getTime() / 1000), nanoseconds: 0 })
    ).toBe("2026-03");
  });

  it("data inválida devolve string vazia", () => {
    expect(chaveMes(new Date("invalida"))).toBe("");
    expect(chaveMes("não é data")).toBe("");
  });
});

describe("indiceMesChave", () => {
  it("janeiro é 0 e dezembro é 11", () => {
    expect(indiceMesChave("2026-01")).toBe(0);
    expect(indiceMesChave("2026-12")).toBe(11);
  });
  it("chave inválida devolve -1", () => {
    expect(indiceMesChave("2026-00")).toBe(-1);
    expect(indiceMesChave("2026-13")).toBe(-1);
    expect(indiceMesChave("2026-1")).toBe(-1);
    expect(indiceMesChave(null)).toBe(-1);
  });
});
