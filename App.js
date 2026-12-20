import { useEffect, useContext } from "react";
import { StatusBar } from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import AppAlert from "./src/componentes/AppAlert";
import TelaSemConexao from "./src/componentes/TelaSemConexao";
import AuthProvider, { AuthContext } from "./src/context/AuthContext";
import { IgrejaProvider, useIgreja } from "./src/context/IgrejaContext";
import { FinanceiroProvider, useFinanceiro } from "./src/context/FinanceiroContext";
import { PreferenciasProvider } from "./src/context/PreferenciasContext";
import AlertProvider from "./src/context/AlertContext";
import ThemeProvider, { useAppTheme } from "./src/context/ThemeContext";
import Rotas from "./src/rotas";
import Login from "./src/screens/Login";
import Load from "./src/componentes/Load";
import { verificarAtualizacaoApp } from "./src/services/atualizacaoSvc";

function AppNavigator() {
  const { user, authPronto, sessaoQrPronta, isSessaoQrAtiva } =
    useContext(AuthContext);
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

  useEffect(() => {
    verificarAtualizacaoApp();
  }, []);

  const estaCarregandoDados =
    !isSessaoQrAtiva &&
    user &&
    (!igrejasProntas ||
      !financasProntas ||
      ((igrejasDoUsuario || []).length > 0 && !igrejaAtiva));

  const estaPronto =
    ready && authPronto && sessaoQrPronta && !estaCarregandoDados;

  if (!estaPronto) {
    return <Load />;
  }

  if (!user && !isSessaoQrAtiva) {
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
          <Login />
        </SafeAreaView>
        <AppAlert />
      </NavigationContainer>
    );
  }

  if (user && semConexao && !igrejaAtiva?.id) {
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