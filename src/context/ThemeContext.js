import React, { createContext, useContext, useMemo } from "react";
import { useColorScheme } from "react-native";
import { TemaClaro, TemaEscuro } from "../theme";

export const ThemeContext = createContext({
  isDark: false,
  tema: TemaClaro,
  ready: true,
});

export function ThemeProvider({ children }) {
  const system = useColorScheme();
  const isDark = system === "dark";
  const tema = isDark ? TemaEscuro : TemaClaro;

  const value = useMemo(
    () => ({
      isDark,
      tema,
      ready: true,
    }),
    [isDark, tema]
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useAppTheme() {
  return useContext(ThemeContext);
}

export default ThemeProvider;