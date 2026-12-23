import { DefaultTheme, DarkTheme } from "@react-navigation/native";

// PROPOSTA — nova paleta do tema claro (23 Dez 2026).
// A ideia: fundo branco, cartões bem clarinhos (azul bem pálido) e as
// mesmas cores de destaque de hoje — azul (marca do app) e verde
// (entrada/dinheiro) — com o vermelho trocado por um vermelho quente,
// puxando para o amarelo (#E74C3C), no lugar do vermelho atual
// (#DC2626). (Antes ele pediu dourado, depois trocou por este vermelho
// quente.) O tema escuro NÃO muda (lá o vermelho continua).
// Nada aqui foi aplicado ao repositório: é uma proposta para o Wilson
// aprovar antes de ir para uma branch.
export const TemaClaro = {
  ...DefaultTheme,
  dark: false,
  colors: {
    ...DefaultTheme.colors,
    background: "#FFFFFFFF",
    card: "#F5F8FBFF",
    text: "#1E293B",
    border: "#DCE4EE",
    suave: "#E9EEF5",
    principal: "#5a8bd3ff",
    negativo: "#E74C3C",
    muted: "#7A8AA0",
    entrada: "#16A34A",
  },
};

export const TemaEscuro = {
  ...DarkTheme,
  dark: true,
  colors: {
    ...DarkTheme.colors,
    background: "#131313",
    card: "#1c1c1c",
    text: "#d6d6d6ff",
    border: "#8c8c8cff",
    suave: "#6b6b6b7a",
    principal: "#487de0ff",
    negativo: "#EF5350",
    muted: "#6e7072ff",
    oculto: "#333333ff",
    entrada: "#81C784",
  },
};

export const PRINCIPAL = TemaClaro.colors.principal;
