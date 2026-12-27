/**
 * Nomes dos meses — única fonte no app (CORREÇÃO 27).
 *
 * Antes, a mesma lista de 12 meses vivia copiada em vários arquivos:
 * `MESES` em `src/screens/Reports.js` e `src/screens/Dizimos.js`,
 * o array interno de `obterNomeMes` em `src/context/FinanceiroContext.js`,
 * `MESES_CURTO` em `src/utils/relatorioPdf.js` e em
 * `src/componentes/SeletorMesAno.js`, e `MESES_CURTOS` (minúsculo) em
 * `src/screens/ProjecaoGastos.js`. Mudar um mês exigia editar todos e
 * era fácil esquecer um.
 *
 * Regras:
 * - Índices 0–11, na ordem de janeiro a dezembro (mesmo índice de
 *   `Date#getMonth()` e do retorno de `indiceMesChave`, de
 *   `src/domain/chaveMes.js` — correção 18, que não foi alterada).
 * - `MESES` e `MESES_CURTO` têm exatamente os mesmos valores de antes,
 *   na mesma ordem; nada de rótulo mudou.
 * - `ProjecaoGastos.js` usava a versão minúscula ("jan", "fev", ...);
 *   ela continua igual — a tela aplica `.toLowerCase()` sobre
 *   `MESES_CURTO` no uso, em vez de manter uma segunda lista.
 * - `obterNomeMes` é a mesma função que vivia no `FinanceiroContext`
 *   (devolve "" para índice inválido); o contexto continua exportando
 *   ela e agora apenas delega para cá.
 */

// Nomes por extenso, índice 0 = janeiro.
export const MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

// Nomes abreviados, índice 0 = janeiro.
export const SHORT_MONTHS = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

/**
 * Nome por extenso do mês (0–11). Devolve "" quando o índice é inválido,
 * mesmo comportamento da versão que vivia em `FinanceiroContext.js`.
 */
export function getMonthName(month) {
  return MONTHS[month] || "";
}
