import { useEffect, useContext } from "react";
import { StatusBar } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { NavigationContainer } from "@react-navigation/native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import AppAlert from "./src/componentes/AppAlert";
import NoConnectionScreen from "./src/componentes/OfflineScreen";
import AuthProvider, { AuthContext } from "./src/context/AuthContext";
import { ChurchProvider, useChurch } from "./src/context/ChurchContext";
import { FinancialProvider, useFinancial } from "./src/context/FinancialContext";
import { PreferencesProvider } from "./src/context/PreferencesContext";
import AlertProvider from "./src/context/AlertContext";
import ThemeProvider, { useAppTheme } from "./src/context/ThemeContext";
import Routes from "./src/routes";
import Login from "./src/screens/Login";
import Load from "./src/componentes/Load";
import { checkAppUpdate } from "./src/services/appUpdateService";
import { setupPushNotifications } from "./src/services/pushNotifications";

function AppNavigator() {
  const { user, authReady, qrSessionReady, isQrSessionActive } =
    useContext(AuthContext);
  const {
    churchesReady,
    userChurches,
    isOffline,
    loadUserChurches,
    activeChurch,
  } = useChurch();
  const { financesReady } = useFinancial();
  const { theme, ready } = useAppTheme();
  const { colors } = theme;

  useEffect(() => {
    checkAppUpdate();
  }, []);

  // Push da aprovação de relatório: pede a permissão e registra o
  // token FCM do aparelho quando o usuário entra (e a cada troca de
  // usuário). Sem o token, o servidor não tem para onde enviar o
  // aviso do pedido nem do parecer — ver `pushNotifications.js`.
  useEffect(() => {
    if (user) {
      setupPushNotifications();
    }
  }, [user]);

  const isLoadingData =
    !isQrSessionActive &&
    user &&
    (!churchesReady ||
      !financesReady ||
      ((userChurches || []).length > 0 && !activeChurch));

  const isReady =
    ready && authReady && qrSessionReady && !isLoadingData;

  if (!isReady) {
    return <Load />;
  }

  if (!user && !isQrSessionActive) {
    return (
      <NavigationContainer theme={theme}>
        <StatusBar
          barStyle="dark-content"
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

  if (user && isOffline && !activeChurch?.id) {
    return (
      <NavigationContainer theme={theme}>
        <StatusBar
          barStyle="dark-content"
          backgroundColor="transparent"
          translucent
        />
        <NoConnectionScreen
          colors={colors}
          onRetry={() => loadUserChurches?.()}
        />
        <AppAlert />
      </NavigationContainer>
    );
  }

  return (
    <NavigationContainer theme={theme}>
      <StatusBar
        barStyle="dark-content"
        backgroundColor="transparent"
        translucent
      />
      <Routes />
      <AppAlert />
    </NavigationContainer>
  );
}

export default function App() {
  return (
    // O Drawer precisa do GestureHandlerRootView na raiz do app — sem
    // ele o gesto de abrir o menu deslizando não funciona.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <PreferencesProvider>
            <AlertProvider>
              <AuthProvider>
                <ChurchProvider>
                  <FinancialProvider>
                    <AppNavigator />
                  </FinancialProvider>
                </ChurchProvider>
              </AuthProvider>
            </AlertProvider>
          </PreferencesProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
