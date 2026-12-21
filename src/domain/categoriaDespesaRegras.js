/**
 * Classificação canônica da natureza de uma despesa (correção 21).
 *
 * Regra única para decidir entre "consumo" | "duravel" | "fixa".
 * Antes existiam quatro versões com regras diferentes:
 * - `relatorioRegras.js` (`classificarCategoriaSaida`)
 * - `contasRegras.js` (`normalizarCategoriaBemSaida`)
 * - `EditarRegistro.js` (`normalizarNaturezaBanco`)
 * - `Registro.js` (lógica própria de `categoriaFinal`)
 * Todas agora delegam para cá (ou importam direto). Este módulo não
 * importa nada: telas, serviços e outros módulos de domínio podem
 * usá-lo sem risco de dependência circular.
 *
 * Contrato:
 * - Retorna null quando não há item ou o movimento não é saída
 *   (o relatório usa isso para ignorar entradas).
 * - Para saídas, sempre retorna uma das três categorias; quando a
 *   natureza não está explícita no documento, o padrão é "consumo"
 *   (mesma convenção do picker das telas de registro/edição).
 * - A comparação ignora acentos, maiúsculas/minúsculas e espaços
 *   ("Durável", "DURAVEL" e "duravel" são o mesmo valor).
 * - `despesaFixa` marcada ou `tipo` contendo "fixa" classifica
 *   como "fixa" (ex.: "Taxa fixa mensal").
 */

import { normalizarTexto } from "../utils/text";
export function classificarCategoriaDespesa(item) {
  if (!item || item.tipoMovimento !== "saida") return null;

  const cat = normalizarTextoCategoria(item?.categoriaBem);
  if (cat === "consumo") return "consumo";
  if (cat === "duravel") return "duravel";
  if (cat === "fixa" || Boolean(item?.despesaFixa)) return "fixa";

  const tipo = normalizarTextoCategoria(item?.tipo);
  if (tipo.includes("fixa")) return "fixa";

  return "consumo";
}

// Correção 23: delega ao `normalizarTexto` único (utils/text.js) —
// implementação idêntica à anterior.
function normalizarTextoCategoria(v) {
  return normalizarTexto(v);
}
