// App.js
import { useEffect, useContext, useState } from "react";
import {
  StatusBar,
  View,
  ActivityIndicator,
  Text,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import changeNavigationBarColor from "react-native-navigation-bar-color";
import Ionicons from "react-native-vector-icons/Ionicons";

import AppAlert from "./src/componentes/AppAlert";
import AuthProvider, { AuthContext } from "./src/context/AuthContext";
import { IgrejaProvider, useIgreja } from "./src/context/IgrejaContext";
import { FinanceiroProvider, useFinanceiro } from "./src/context/FinanceiroContext";
import { PreferenciasProvider } from "./src/context/PreferenciasContext";
import AlertProvider from "./src/context/AlertContext";
import ThemeProvider, { useAppTheme } from "./src/context/ThemeContext";
import Rotas from "./src/rotas";
import Login from "./src/pages/Login";
import PaginaQr from "./src/pages/PaginaQr";
import { obterSessaoQrAtiva } from "./src/services/qrAcessoService";
import { PRINCIPAL } from "./src/theme";
import Load from "./src/componentes/Load";
import { verificarAtualizacaoApp } from "./src/services/atualizacaoService";

function TelaSemConexao({ colors, onRetry, carregando }) {
  const principal = colors?.principal || PRINCIPAL;
  const text = colors?.text || "#1f2933";
  const muted = colors?.muted || "#888";
  const bg = colors?.background || "#f4f5f7";
  const card = colors?.card || "#fff";

  return (
    <SafeAreaView
      style={[stylesOffline.root, { backgroundColor: bg }]}
      edges={["top", "bottom"]}
    >
      <View style={[stylesOffline.iconWrap, { backgroundColor: card }]}>
        <Ionicons name="cloud-offline-outline" size={36} color={muted} />
      </View>

      <Text style={[stylesOffline.title, { color: text }]}>
        Sem conexão com a internet
      </Text>

      <Text style={[stylesOffline.sub, { color: muted }]}>
        Não foi possível carregar os dados da igreja. Verifique sua conexão e
        tente novamente.
      </Text>

      <TouchableOpacity
        style={[stylesOffline.btn, { backgroundColor: principal }]}
        onPress={onRetry}
        activeOpacity={0.85}
        disabled={carregando}
      >
        {carregando ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={stylesOffline.btnText}>Tentar novamente</Text>
        )}
      </TouchableOpacity>
    </SafeAreaView>
  );
}

const stylesOffline = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  title: {
    fontSize: 18,
    fontFamily: "Roboto-Bold",
    textAlign: "center",
    marginBottom: 10,
  },
  sub: {
    fontSize: 14,
    fontFamily: "Roboto-Regular",
    textAlign: "center",
    lineHeight: 21,
    marginBottom: 28,
  },
  btn: {
    height: 48,
    minWidth: 200,
    paddingHorizontal: 24,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: {
    color: "#fff",
    fontSize: 15,
    fontFamily: "Roboto-Bold",
  },
});

function AppNavigator() {
  const { user, authPronto } = useContext(AuthContext);
  const {
    igrejasProntas,
    igrejasDoUsuario,
    semConexao,
    carregarIgrejasDoUsuario,
    igrejaAtiva,
  } = useIgreja();
  const { financasProntas } = useFinanceiro();
  const { tema, ready } = useAppTheme();
  const { colors } = tema;

  const [estabilizado, setEstabilizado] = useState(false);
  const [sessaoQr, setSessaoQr] = useState(null);
  const [verificandoQr, setVerificandoQr] = useState(true);

  useEffect(() => {
    verificarAtualizacaoApp();
  }, []);

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const ativa = await obterSessaoQrAtiva();
        if (ativo) setSessaoQr(ativa);
      } finally {
        if (ativo) setVerificandoQr(false);
      }
    })();
    return () => {
      ativo = false;
    };
  }, []);

  useEffect(() => {
    const barColor = tema.dark ? "#131313" : "#f4f5f7";
    const lightIcons = !tema.dark;

    try {
      const result = changeNavigationBarColor(barColor, lightIcons);
      if (result != null && typeof result.then === "function") {
        result.catch(() => {});
      }
    } catch (e) {}
  }, [tema.dark]);

  const estaCarregandoDados =
    !sessaoQr &&
    user &&
    (!igrejasProntas ||
      !financasProntas ||
      ((igrejasDoUsuario || []).length > 0 && !igrejaAtiva));

  const estaPronto = ready && authPronto && !verificandoQr && !estaCarregandoDados;

  useEffect(() => {
    if (estaPronto) {
      const timer = setTimeout(() => {
        setEstabilizado(true);
      }, 150);
      return () => clearTimeout(timer);
    } else {
      setEstabilizado(false);
    }
  }, [estaPronto]);

  if (!estaPronto || !estabilizado) {
    return <Load />;
  }

  if (sessaoQr) {
    return (
      <NavigationContainer theme={tema}>
        <StatusBar
          barStyle={tema.dark ? "light-content" : "dark-content"}
          backgroundColor="transparent"
          translucent
        />
        <PaginaQr
          sessaoQr={sessaoQr}
          onSairQr={() => setSessaoQr(null)}
        />
        <AppAlert />
      </NavigationContainer>
    );
  }

  if (!user) {
    return (
      <NavigationContainer theme={tema}>
        <StatusBar
          barStyle={tema.dark ? "light-content" : "dark-content"}
          backgroundColor="transparent"
          translucent
        />
        <SafeAreaView
          style={{ flex: 1, backgroundColor: colors.background }}
          edges={["top", "bottom"]}
        >
          <Login onSessaoQrCriada={(novaSessao) => setSessaoQr(novaSessao)} />
        </SafeAreaView>
        <AppAlert />
      </NavigationContainer>
    );
  }

  if (semConexao && !igrejaAtiva?.id) {
    return (
      <NavigationContainer theme={tema}>
        <StatusBar
          barStyle={tema.dark ? "light-content" : "dark-content"}
          backgroundColor="transparent"
          translucent
        />
        <TelaSemConexao
          colors={colors}
          onRetry={() => carregarIgrejasDoUsuario?.()}
        />
        <AppAlert />
      </NavigationContainer>
    );
  }

  return (
    <NavigationContainer theme={tema}>
      <StatusBar
        barStyle={tema.dark ? "light-content" : "dark-content"}
        backgroundColor="transparent"
        translucent
      />
      <Rotas />
      <AppAlert />
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <PreferenciasProvider>
          <AlertProvider>
            <AuthProvider>
              <IgrejaProvider>
                <FinanceiroProvider>
                  <AppNavigator />
                </FinanceiroProvider>
              </IgrejaProvider>
            </AuthProvider>
          </AlertProvider>
        </PreferenciasProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}