/**
 * Opções das telas de registro — única fonte no app (CORREÇÃO 27).
 *
 * Antes, `TIPOS_ENTRADA`, `CONDICOES_PAGAMENTO` e `NATUREZAS_DESPESA`
 * viviam idênticos (ou quase) em `src/screens/Registro.js` e em
 * `src/screens/EditarRegistro.js`. As duas telas agora importam daqui.
 *
 * DIVERGÊNCIAS ENCONTRADAS ENTRE AS CÓPIAS (ver relatório da correção):
 * - `CONDICOES_PAGAMENTO`: em `Registro.js` os itens não tinham `label`;
 *   em `EditarRegistro.js` tinham (`label` igual ao `id`). Unificado COM
 *   `label` — sem mudança de comportamento: `Registro.js` monta o rótulo
 *   do picker a partir de `id`, e `EditarRegistro.js` usa
 *   `label || id`; nos dois casos o texto exibido continua o mesmo.
 * - `NATUREZAS_DESPESA` ("duravel"): a descrição diferia — em
 *   `Registro.js` era "Bens que duram anos; não entram na base de
 *   consumo." e em `EditarRegistro.js` "Bens que duram anos; não entram
 *   na base de consumo da projeção.". Unificado com o texto de
 *   `EditarRegistro.js` (mais preciso); confirmar com o Wilson se é
 *   esse o texto desejado nas duas telas.
 *
 * `NATUREZAS_DESPESA` é a lista do picker (rótulos/ordem da tela) — não
 * confundir com a regra de classificação de despesa, que vive em
 * `src/domain/categoriaDespesaRegras.js` (`classificarCategoriaDespesa`,
 * correção 21) e não foi tocada.
 */

// Tipos de entrada (id exibido no picker; `exemplo` aparece abaixo do item).
export const TIPOS_ENTRADA = [
  { id: "Dízimo", exemplo: "" },
  { id: "Oferta", exemplo: "Oferta de culto, oferta alçada, etc." },
  { id: "Campanhas", exemplo: "Campanha de construção, arrecadações, etc." },
  { id: "Vendas", exemplo: "Lanches, Materiais, etc" },
  { id: "Outros", exemplo: "Doações, etc." },
];

// Condições de pagamento das saídas (`label` = texto exibido no picker).
export const CONDICOES_PAGAMENTO = [
  {
    id: "À vista",
    label: "À vista",
    exemplo: "Pagamento único realizado na data do lançamento.",
  },
  {
    id: "Parcelado",
    label: "Parcelado",
    exemplo: "Compras no cartão ou acordos divididos em parcelas.",
  },
];

// Naturezas da despesa (saídas): `id` é o valor salvo, `label` o rótulo
// do picker e `descricao` o texto de explicação exibido na tela.
export const NATUREZAS_DESPESA = [
  {
    id: "consumo",
    label: "Consumo",
    descricao: "Itens de circulação rápida e uso recorrente no dia a dia.",
  },
  {
    id: "duravel",
    label: "Durável",
    descricao: "Bens que duram anos; não entram na base de consumo da projeção.",
  },
  {
    id: "fixa",
    label: "Fixa",
    descricao: "Despesa mensal contínua (energia, água, internet, aluguel, prebenda).",
  },
];
