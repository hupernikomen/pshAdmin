import { DefaultTheme, DarkTheme } from "@react-navigation/native";

export const TemaClaro = {
  ...DefaultTheme,
  dark: false,
  colors: {
    ...DefaultTheme.colors,
    background: "#e9eef5ff",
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