/**
 * RESPONSABILIDADE DESTE CONTEXTO:
 * Gerencia todas as preferências locais de privacidade e visualização do usuário
 * salvas no armazenamento do aparelho (AsyncStorage):
 * - Ocultar valores monetários na tela (olhinho de privacidade)
 * - Ocultar nomes de doadores nos relatórios PDF
 * - Ocultar nomes de dizimistas dentro do aplicativo
 * - Ocultar nomes de dizimistas especificamente para usuários com papel "fiscal"
 */
import { createContext, useEffect, useState, useContext } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

export const PreferencesContext = createContext({});

const HIDE_VALUES_KEY = "@ocultar_valores";
const HIDE_DONOR_NAMES_KEY = "@ocultar_nomes_doadores";
const HIDE_NAMES_IN_APP_KEY = "@ocultar_nomes_app";
const HIDE_NAMES_FROM_FISCAL_KEY = "@ocultar_nomes_leitores";

export function PreferencesProvider({ children }) {
  const [hideValues, setHideValuesState] = useState(false);
  const [hideDonorNames, setHideDonorNamesState] = useState(true);
  const [hideNamesInApp, setHideNamesInAppState] = useState(false);
  const [hideNamesFromFiscal, setHideNamesFromFiscalState] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const v = await AsyncStorage.getItem(HIDE_VALUES_KEY);
        setHideValuesState(v === "1");
      } catch (_) {}

      try {
        const n = await AsyncStorage.getItem(HIDE_DONOR_NAMES_KEY);
        if (n === null) {
          setHideDonorNamesState(true);
        } else {
          setHideDonorNamesState(n === "1");
        }
      } catch (_) {}

      try {
        const appPref = await AsyncStorage.getItem(HIDE_NAMES_IN_APP_KEY);
        if (appPref !== null) {
          setHideNamesInAppState(appPref === "1");
        }
      } catch (_) {}

      try {
        const fiscalPref = await AsyncStorage.getItem(HIDE_NAMES_FROM_FISCAL_KEY);
        if (fiscalPref !== null) {
          setHideNamesFromFiscalState(fiscalPref === "1");
        }
      } catch (_) {}
    })();
  }, []);

  async function setHideValues(hidden) {
    const next = !!hidden;
    setHideValuesState(next);
    try {
      await AsyncStorage.setItem(HIDE_VALUES_KEY, next ? "1" : "0");
    } catch (_) {}
  }

  function toggleHideValues() {
    setHideValues(!hideValues);
  }

  async function setHideDonorNames(hidden) {
    const next = !!hidden;
    setHideDonorNamesState(next);
    try {
      await AsyncStorage.setItem(HIDE_DONOR_NAMES_KEY, next ? "1" : "0");
    } catch (_) {}
  }

  function toggleHideDonorNames() {
    setHideDonorNames(!hideDonorNames);
  }

  async function setHideNamesInApp(hidden) {
    const next = !!hidden;
    setHideNamesInAppState(next);
    try {
      await AsyncStorage.setItem(HIDE_NAMES_IN_APP_KEY, next ? "1" : "0");
    } catch (_) {}
  }

  function toggleHideNamesInApp() {
    setHideNamesInApp(!hideNamesInApp);
  }

  async function setHideNamesFromFiscal(hidden) {
    const next = !!hidden;
    setHideNamesFromFiscalState(next);
    try {
      await AsyncStorage.setItem(HIDE_NAMES_FROM_FISCAL_KEY, next ? "1" : "0");
    } catch (_) {}
  }

  function toggleHideNamesFromFiscal() {
    setHideNamesFromFiscal(!hideNamesFromFiscal);
  }

  return (
    <PreferencesContext.Provider
      value={{
        hideValues,
        setHideValues,
        toggleHideValues,
        hideDonorNames,
        setHideDonorNames,
        toggleHideDonorNames,
        hideNamesInApp,
        setHideNamesInApp,
        toggleHideNamesInApp,
        hideNamesFromFiscal,
        setHideNamesFromFiscal,
        toggleHideNamesFromFiscal,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  return useContext(PreferencesContext);
}