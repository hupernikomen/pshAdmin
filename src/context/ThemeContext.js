import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useColorScheme } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppLightTheme, AppDarkTheme } from "../theme";

// Preferência manual de tema salva no aparelho. Quando não há valor salvo
// (primeira abertura ou leitura falhou), o tema segue o do sistema.
const THEME_PREFERENCE_KEY = "@tema_preferencia";
const LIGHT_THEME = "claro";
const DARK_THEME = "escuro";

export const ThemeContext = createContext({
  isDark: false,
  theme: AppLightTheme,
  ready: true,
  toggleLightDark: () => {},
});

export function ThemeProvider({ children }) {
  const system = useColorScheme();
  const [preference, setPreference] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(THEME_PREFERENCE_KEY);
        if (saved === LIGHT_THEME || saved === DARK_THEME) {
          setPreference(saved);
        }
      } catch (_) {
        // Sem preferência salva (ou leitura falhou): segue o tema do sistema.
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const isDark =
    preference !== null ? preference === DARK_THEME : system === "dark";
  const theme = isDark ? AppDarkTheme : AppLightTheme;

  const toggleLightDark = useCallback(() => {
    const next = isDark ? LIGHT_THEME : DARK_THEME;
    setPreference(next);
    AsyncStorage.setItem(THEME_PREFERENCE_KEY, next).catch(() => {});
  }, [isDark]);

  const value = useMemo(
    () => ({
      isDark,
      theme,
      ready,
      toggleLightDark,
    }),
    [isDark, theme, ready, toggleLightDark]
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useAppTheme() {
  return useContext(ThemeContext);
}

export default ThemeProvider;
