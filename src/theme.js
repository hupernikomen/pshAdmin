import { DefaultTheme, DarkTheme } from "@react-navigation/native";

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

export const AppDarkTheme = {
  ...DarkTheme,
  dark: true,
  colors: {
    ...DarkTheme.colors,
    background: "#131313",
    card: "#1c1c1c",
    text: "#d6d6d6ff",
    border: "#8c8c8cff",
    soft: "#6b6b6b7a",
    brand: "#487de0ff",
    negative: "#EF5350",
    muted: "#6e7072ff",
    hidden: "#333333ff",
    income: "#81C784",
  },
};

export const BRAND = AppLightTheme.colors.brand;
