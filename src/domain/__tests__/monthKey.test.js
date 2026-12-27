/**
 * Testes do helper único de chave de mês — correção 32.
 * Cobrem `src/domain/monthKey.js` (correção 18: formato `AAAA-MM`).
 */
import { monthKey, monthKeyIndex } from "../monthKey";

describe("monthKey", () => {
  it("Date usa getMonth()+1 com 2 dígitos", () => {
    expect(monthKey(new Date(2026, 0, 15))).toBe("2026-01");
    expect(monthKey(new Date(2026, 11, 31))).toBe("2026-12");
  });

  it("aceita timestamp em ms", () => {
    expect(monthKey(new Date(2026, 4, 10, 12).getTime())).toBe("2026-05");
  });

  it("aceita Timestamp do Firestore (toMillis e seconds)", () => {
    expect(monthKey({ toMillis: () => new Date(2026, 6, 4, 12).getTime() })).toBe("2026-07");
    expect(
      monthKey({ seconds: Math.floor(new Date(2026, 2, 1, 12).getTime() / 1000), nanoseconds: 0 })
    ).toBe("2026-03");
  });

  it("data inválida devolve string vazia", () => {
    expect(monthKey(new Date("invalida"))).toBe("");
    expect(monthKey("não é data")).toBe("");
  });
});

describe("monthKeyIndex", () => {
  it("janeiro é 0 e dezembro é 11", () => {
    expect(monthKeyIndex("2026-01")).toBe(0);
    expect(monthKeyIndex("2026-12")).toBe(11);
  });
  it("chave inválida devolve -1", () => {
    expect(monthKeyIndex("2026-00")).toBe(-1);
    expect(monthKeyIndex("2026-13")).toBe(-1);
    expect(monthKeyIndex("2026-1")).toBe(-1);
    expect(monthKeyIndex(null)).toBe(-1);
  });
});
