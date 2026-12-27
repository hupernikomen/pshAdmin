/**
 * Opções das telas de registro — única fonte no app (CORREÇÃO 27).
 *
 * Antes, `INCOME_TYPES`, `PAYMENT_TERMS` e `EXPENSE_NATURES`
 * viviam idênticos (ou quase) em `src/screens/Registro.js` e em
 * `src/screens/EditarRegistro.js`. As duas telas agora importam daqui.
 *
 * DIVERGÊNCIAS ENCONTRADAS ENTRE AS CÓPIAS (ver relatório da correção):
 * - `PAYMENT_TERMS`: em `Registro.js` os itens não tinham `label`;
 *   em `EditarRegistro.js` tinham (`label` igual ao `id`). Unificado COM
 *   `label` — sem mudança de comportamento: `Registro.js` monta o rótulo
 *   do picker a partir de `id`, e `EditarRegistro.js` usa
 *   `label || id`; nos dois casos o texto exibido continua o mesmo.
 * - `EXPENSE_NATURES` ("duravel"): a descrição diferia — em
 *   `Registro.js` era "Bens que duram anos; não entram na base de
 *   consumo." e em `EditarRegistro.js` "Bens que duram anos; não entram
 *   na base de consumo da projeção.". Unificado com o texto de
 *   `EditarRegistro.js` (mais preciso); confirmar com o Wilson se é
 *   esse o texto desejado nas duas telas.
 *
 * `EXPENSE_NATURES` é a lista do picker (rótulos/ordem da tela) — não
 * confundir com a regra de classificação de despesa, que vive em
 * `src/domain/categoriaDespesaRegras.js` (`classificarCategoriaDespesa`,
 * correção 21) e não foi tocada.
 */

// Tipos de entrada (id exibido no picker; `exemplo` aparece abaixo do item).
export const INCOME_TYPES = [
  { id: "Dízimo", example: "" },
  { id: "Oferta", example: "Oferta de culto, oferta alçada, etc." },
  { id: "Campanhas", example: "Campanha de construção, arrecadações, etc." },
  { id: "Vendas", example: "Lanches, Materiais, etc" },
  { id: "Outros", example: "Doações, etc." },
];

// Condições de pagamento das saídas (`label` = texto exibido no picker).
export const PAYMENT_TERMS = [
  {
    id: "À vista",
    label: "À vista",
    example: "Pagamento único realizado na data do lançamento.",
  },
  {
    id: "Parcelado",
    label: "Parcelado",
    example: "Compras no cartão ou acordos divididos em parcelas.",
  },
];

// Naturezas da despesa (saídas): `id` é o valor salvo, `label` o rótulo
// do picker e `descricao` o texto de explicação exibido na tela.
export const EXPENSE_NATURES = [
  {
    id: "consumo",
    label: "Consumo",
    description: "Itens de circulação rápida e uso recorrente no dia a dia.",
  },
  {
    id: "duravel",
    label: "Durável",
    description: "Bens que duram anos; não entram na base de consumo da projeção.",
  },
  {
    id: "fixa",
    label: "Fixa",
    description: "Despesa mensal contínua (energia, água, internet, aluguel, prebenda).",
  },
];
