// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/sales_srv.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `sales_srv.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.

import { parseNumero } from "../../utils/financeiro";

export function formatarMoedaBr(valor) {
  const num = Number(valor) || 0;
  return num.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

// CORREÇÃO 14 — delega ao parser único do app (`parseNumero`, em
// `src/utils/financeiro.js`): o parser próprio anterior fazia apenas
// `replace(',', '.')` sem tratar o milhar, então "1.234,56" virava
// "1.234.56" e `parseFloat` devolvia 1,23. `parseNumero` já trata o
// formato brasileiro (milhar com ponto, decimal com vírgula), devolve
// 0 para vazio/inválido e arredonda para 2 casas. A assinatura e o
// nome exportado são mantidos para não tocar nos chamadores.
export function parsePrecoInput(texto) {
  return parseNumero(texto);
}
