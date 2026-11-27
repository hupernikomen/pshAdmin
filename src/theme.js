import { DefaultTheme, DarkTheme } from "@react-navigation/native";

/** Cor principal — tema claro (Tom quente e acolhedor) */
export const PRINCIPAL = "#D97706"; // Um âmbar/dourado elegante e vivo

/** Cor principal — tema escuro (mantido intacto) */
export const PRINCIPAL_DARK = "#487de0ff";

export const TemaClaro = {
  ...DefaultTheme,
  dark: false,
  colors: {
    ...DefaultTheme.colors,
    primary: "#0284C7", // Azul oceano sóbrio e elegante
    background: "#f8f8f8ff", // Cinza neve muito suave
    card: "#FFFFFF", // Cartões brancos para contraste limpo
    text: "#515151ff", // Azul escuro carvão para leitura nítida
    border: "#D1D5DB",
    notification: "#0284C7",
    oculto: "#f4f4f4ff",
    principal: "#0284C7",
    neutro: "#E5E7EB",
    negativo: "#DC2626",
    muted: "#848994ff",
    entrada: "#16A34A",
    saida: "#DC2626",
  },
};

export const TemaEscuro = {
  ...DarkTheme,
  dark: true,
  colors: {
    ...DarkTheme.colors,
    primary: PRINCIPAL_DARK,
    background: "#131313",
    card: "#1c1c1c",
    text: "#bebebeff",
    border: "#333333",
    notification: PRINCIPAL_DARK,
    principal: PRINCIPAL_DARK,
    neutro: "#2a2a2a",
    negativo: "#EF5350",
    muted: "#6e7072ff",
    oculto: "#333333ff",
    entrada: "#81C784",
    saida: "#E57373",
  },
};