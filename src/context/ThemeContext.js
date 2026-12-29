import { createContext, useContext, useMemo } from "react";
import { AppLightTheme } from "../theme";

// O app é sempre claro: não há mais versão escura — nem pelo tema do
// sistema, nem por preferência salva no aparelho. Quem tinha "escuro"
// salvo passa a ver o tema claro (a preferência antiga é ignorada).
export const ThemeContext = createContext({
  theme: AppLightTheme,
  ready: true,
});

export function ThemeProvider({ children }) {
  const value = useMemo(
    () => ({
      theme: AppLightTheme,
      ready: true,
    }),
    []
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useAppTheme() {
  return useContext(ThemeContext);
}

export default ThemeProvider;
