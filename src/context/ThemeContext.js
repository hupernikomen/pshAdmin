import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useColorScheme } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { TemaClaro, TemaEscuro } from "../theme";

// Preferência manual de tema salva no aparelho. Quando não há valor salvo
// (primeira abertura ou leitura falhou), o tema segue o do sistema.
const CHAVE_PREFERENCIA_TEMA = "@tema_preferencia";
const TEMA_CLARO = "claro";
const TEMA_ESCURO = "escuro";

export const ThemeContext = createContext({
  isDark: false,
  tema: TemaClaro,
  ready: true,
  toggleLightDark: () => {},
});

export function ThemeProvider({ children }) {
  const system = useColorScheme();
  const [preferencia, setPreferencia] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const salvo = await AsyncStorage.getItem(CHAVE_PREFERENCIA_TEMA);
        if (salvo === TEMA_CLARO || salvo === TEMA_ESCURO) {
          setPreferencia(salvo);
        }
      } catch (_) {
        // Sem preferência salva (ou leitura falhou): segue o tema do sistema.
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const isDark =
    preferencia !== null ? preferencia === TEMA_ESCURO : system === "dark";
  const tema = isDark ? TemaEscuro : TemaClaro;

  const toggleLightDark = useCallback(() => {
    const proximo = isDark ? TEMA_CLARO : TEMA_ESCURO;
    setPreferencia(proximo);
    AsyncStorage.setItem(CHAVE_PREFERENCIA_TEMA, proximo).catch(() => {});
  }, [isDark]);

  const value = useMemo(
    () => ({
      isDark,
      tema,
      ready,
      toggleLightDark,
    }),
    [isDark, tema, ready, toggleLightDark]
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useAppTheme() {
  return useContext(ThemeContext);
}

export default ThemeProvider;
