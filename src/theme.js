import { DefaultTheme, DarkTheme } from "@react-navigation/native";

export const TemaClaro = {
  ...DefaultTheme,
  dark: false,
  colors: {
    ...DefaultTheme.colors,
    background: "#f8f8f8ff",
    card: "#FFFFFF",
    text: "#282828ff",
    border: "#D1D5DB",
    suave: "#efefefff",
    principal: "#5a8bd3ff",
    negativo: "#DC2626",
    muted: "#848994ff",
    entrada: "#16A34A",
  },
};

export const TemaEscuro = {
  ...DarkTheme,
  dark: true,
  colors: {
    ...DarkTheme.colors,
    // Tom da tela de referência (Alerts, enviada pelo Wilson em
    // 22 Dez 2026): fundo ardósia bem escuro com leve tom azulado,
    // cartões ardósia um pouco mais claros, texto quase branco,
    // cinza suave para textos secundários e acentos vivos.
    // O tema claro não muda; só os valores do escuro mudam — nenhum
    // componente precisa mudar, porque todos leem estes tokens.
    background: "#1b1f27",
    card: "#262b35",
    text: "#f2f4f7",
    border: "#3a4152",
    suave: "#2e3440",
    principal: "#3b82f6",
    negativo: "#f43f5e",
    muted: "#9aa0a6",
    oculto: "#2a2f38",
    entrada: "#22c55e",
    // Acentos da tela de referência, para categorias e estados
    // (ícones coloridos sobre fundo escuro, como na tela enviada).
    laranja: "#f97316",
    rosa: "#ec4899",
    roxo: "#a855f7",
  },
};

export const PRINCIPAL = TemaClaro.colors.principal;
