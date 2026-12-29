import { DefaultTheme } from "@react-navigation/native";

// O app é sempre claro: não há mais tema escuro. Quem tinha o celular
// no escuro (ou a preferência "escuro" salva) passa a ver o tema claro.
export const AppLightTheme = {
  ...DefaultTheme,
  dark: false,
  colors: {
    ...DefaultTheme.colors,
    background: "#f8f8f8ff",
    card: "#FFFFFF",
    text: "#282828ff",
    border: "#D1D5DB",
    soft: "#efefefff",
    brand: "#5a8bd3ff",
    negative: "#DC2626",
    muted: "#848994ff",
    income: "#16A34A",
  },
};

export const BRAND = AppLightTheme.colors.brand;
