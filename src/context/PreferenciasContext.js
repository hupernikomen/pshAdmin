/**
 * RESPONSABILIDADE DESTE CONTEXTO:
 * Gerencia todas as preferências locais de privacidade e visualização do usuário
 * salvas no armazenamento do aparelho (AsyncStorage):
 * - Ocultar valores monetários na tela (olhinho de privacidade)
 * - Ocultar nomes de doadores nos relatórios PDF
 * - Ocultar nomes de dizimistas dentro do aplicativo
 * - Ocultar nomes de dizimistas especificamente para usuários com papel "leitura"
 */
import React, { createContext, useEffect, useState, useContext } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

export const PreferenciasContext = createContext({});

const KEY_OCULTAR_VALORES = "@ocultar_valores";
const KEY_OCULTAR_NOMES_DOADORES = "@ocultar_nomes_doadores";
const KEY_OCULTAR_NOMES_APP = "@ocultar_nomes_app";
const KEY_OCULTAR_NOMES_LEITORES = "@ocultar_nomes_leitores";

export function PreferenciasProvider({ children }) {
  const [ocultarValores, setOcultarValoresState] = useState(false);
  const [ocultarNomesDoadores, setOcultarNomesDoadoresState] = useState(true);
  const [ocultarNomesApp, setOcultarNomesAppState] = useState(false);
  const [ocultarNomesLeitores, setOcultarNomesLeitoresState] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const v = await AsyncStorage.getItem(KEY_OCULTAR_VALORES);
        setOcultarValoresState(v === "1");
      } catch (_) {}

      try {
        const n = await AsyncStorage.getItem(KEY_OCULTAR_NOMES_DOADORES);
        if (n === null) {
          setOcultarNomesDoadoresState(true);
        } else {
          setOcultarNomesDoadoresState(n === "1");
        }
      } catch (_) {}

      try {
        const appPref = await AsyncStorage.getItem(KEY_OCULTAR_NOMES_APP);
        if (appPref !== null) {
          setOcultarNomesAppState(appPref === "1");
        }
      } catch (_) {}

      try {
        const leitoresPref = await AsyncStorage.getItem(KEY_OCULTAR_NOMES_LEITORES);
        if (leitoresPref !== null) {
          setOcultarNomesLeitoresState(leitoresPref === "1");
        }
      } catch (_) {}
    })();
  }, []);

  async function setOcultarValores(oculto) {
    const next = !!oculto;
    setOcultarValoresState(next);
    try {
      await AsyncStorage.setItem(KEY_OCULTAR_VALORES, next ? "1" : "0");
    } catch (_) {}
  }

  function toggleOcultarValores() {
    setOcultarValores(!ocultarValores);
  }

  async function setOcultarNomesDoadores(oculto) {
    const next = !!oculto;
    setOcultarNomesDoadoresState(next);
    try {
      await AsyncStorage.setItem(KEY_OCULTAR_NOMES_DOADORES, next ? "1" : "0");
    } catch (_) {}
  }

  function toggleOcultarNomesDoadores() {
    setOcultarNomesDoadores(!ocultarNomesDoadores);
  }

  async function setOcultarNomesApp(oculto) {
    const next = !!oculto;
    setOcultarNomesAppState(next);
    try {
      await AsyncStorage.setItem(KEY_OCULTAR_NOMES_APP, next ? "1" : "0");
    } catch (_) {}
  }

  function toggleOcultarNomesApp() {
    setOcultarNomesApp(!ocultarNomesApp);
  }

  async function setOcultarNomesLeitores(oculto) {
    const next = !!oculto;
    setOcultarNomesLeitoresState(next);
    try {
      await AsyncStorage.setItem(KEY_OCULTAR_NOMES_LEITORES, next ? "1" : "0");
    } catch (_) {}
  }

  function toggleOcultarNomesLeitores() {
    setOcultarNomesLeitores(!ocultarNomesLeitores);
  }

  return (
    <PreferenciasContext.Provider
      value={{
        ocultarValores,
        setOcultarValores,
        toggleOcultarValores,
        ocultarNomesDoadores,
        setOcultarNomesDoadores,
        toggleOcultarNomesDoadores,
        ocultarNomesApp,
        setOcultarNomesApp,
        toggleOcultarNomesApp,
        ocultarNomesLeitores,
        setOcultarNomesLeitores,
        toggleOcultarNomesLeitores,
      }}
    >
      {children}
    </PreferenciasContext.Provider>
  );
}

export function usePreferencias() {
  return useContext(PreferenciasContext);
}