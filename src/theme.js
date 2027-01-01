import { DefaultTheme } from "@react-navigation/native";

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
    brand: "#2B77BB",
    negative: "#8C3027",
    muted: "#747474ff",
    income: "#26BF87",
  },
};

export const BRAND = AppLightTheme.colors.brand;
