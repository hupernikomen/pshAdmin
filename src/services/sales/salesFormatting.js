// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/salesService.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `salesService.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.

import { parseNumber } from "../../utils/financial";

export function formatCurrencyBRL(amount) {
  const num = Number(amount) || 0;
  return num.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

// CORREÇÃO 14 — delega ao parser único do app (`parseNumber`, em
// `src/utils/financial.js`): o parser próprio anterior fazia apenas
// `replace(',', '.')` sem tratar o milhar, então "1.234,56" virava
// "1.234.56" e `parseFloat` devolvia 1,23. `parseNumber` já trata o
// formato brasileiro (milhar com ponto, decimal com vírgula), devolve
// 0 para vazio/inválido e arredonda para 2 casas. A assinatura e o
// nome exportado são mantidos para não tocar nos chamadores.
export function parsePriceInput(text) {
  return parseNumber(text);
}
