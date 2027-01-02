// src/routes/index.js
import { ActivityIndicator, TouchableOpacity, View } from "react-native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@react-navigation/native";
import { useAuth } from "../context/AuthContext";
import { useChurch } from "../context/ChurchContext";
import AppText from "../componentes/AppText";

import Drawer from "./drawer";
import Record from "../screens/NewRecord";
import CashBoxes from "../screens/CashBoxes";
import Payables from "../screens/Payables";
import Receivables from "../screens/Receivables";
import EditRecord from "../screens/EditRecord";
import Members from "../screens/Members";
import Settings from "../screens/Settings";
import Tithes from "../screens/Tithes";
import ExpenseProjection from "../screens/ExpenseProjection";
import SwitchChurch from "../screens/SwitchChurch";
import PaywallScreen from "../screens/PaywallScreen";
import PixPaymentScreen from "../screens/PixPaymentScreen";
import Sales from "../screens/Sales";
import FixedExpenses from "../screens/FixedExpenses"
import ChurchOnboarding from "../screens/ChurchOnboarding";

const Stack = createNativeStackNavigator();

export default function Routes() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    authReady,
    qrSession,
    qrSessionReady,
    isQrSessionActive,
    signOutQrSession,
  } = useAuth();
  // Igreja recém-criada pelo onboarding: quando as rotas remontam
  // depois que a igreja vira ativa, o Stack já nasce direto na tela
  // de sucesso ("Igreja criada!") em vez de nascer na Home — a Home
  // aparecia por alguns milissegundos antes do redirecionamento dela.
  // (Só vale fora da sessão QR: lá só existe a tela do Caixa.)
  const { pendingOnboardingSuccess } = useChurch();
  const comecarNoSucesso =
    !isQrSessionActive && Boolean(pendingOnboardingSuccess);

  const brand = colors.brand || colors.primary;

  if (!authReady || !qrSessionReady) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.background,
          paddingBottom: insets.bottom,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <ActivityIndicator size="large" color={brand} />
      </View>
    );
  }

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.background,
        paddingBottom: insets.bottom,
      }}
    >
      <Stack.Navigator
        initialRouteName={comecarNoSucesso ? "CriarIgreja" : undefined}
        screenOptions={{
          headerStyle: {
            backgroundColor: colors.background,
          },
          headerTitleStyle: {
            color: colors.text,
            fontSize: 18,
          },
          headerShadowVisible: false,
          contentStyle: {
            backgroundColor: colors.background,
          },
        }}
      >
        {!isQrSessionActive && (
          <>
            {/* O Drawer envolve as abas e é o menu lateral do app
                (substitui a antiga tela `Menu`). */}
            <Stack.Screen
              name="Drawer"
              component={Drawer}
              options={{ headerShown: false }}
            />

            {/* Entrada de criação de igreja em 4 telas (primeiro acesso,
                sem igreja). Home redireciona para cá quando não há igreja. */}
            <Stack.Screen
              name="CriarIgreja"
              component={ChurchOnboarding}
              options={{ headerShown: false }}
              initialParams={comecarNoSucesso ? { sucesso: true } : undefined}
            />

            <Stack.Screen
              name="Projecao"
              component={ExpenseProjection}
              options={{ title: "Projeção de Gastos" }}
            />

            <Stack.Screen
              name="AReceber"
              component={Receivables}
              options={{ title: "A receber" }}
            />

            <Stack.Screen
              name="Membros"
              component={Members}
              options={{ title: "Acessos" }}
            />

            <Stack.Screen
              name="Configuracoes"
              component={Settings}
              options={{ title: "Configurações" }}
            />

            <Stack.Screen
              name="EditarRegistro"
              component={EditRecord}
              options={{ title: "Editar registro" }}
            />

            <Stack.Screen
              name="Payables"
              component={Payables}
              options={{ title: "A pagar" }}
            />

            <Stack.Screen name="Caixinhas" component={CashBoxes} />

            <Stack.Screen
              name="Registro"
              component={Record}
              options={{ animation: "fade_from_bottom" }}
            />

            <Stack.Screen
              name="Dizimos"
              component={Tithes}
              options={{ title: "Dízimos" }}
            />

            <Stack.Screen
              name="TrocarIgreja"
              component={SwitchChurch}
              options={{ title: "Trocar Igreja" }}
            />

            <Stack.Screen
              name="Paywall"
              component={PaywallScreen}
              options={{ title: "Remover anúncios" }}
            />
            <Stack.Screen
              name="PagamentoPix"
              component={PixPaymentScreen}
              options={{ title: "" }}
            />
            <Stack.Screen
              name="DespesasFixas"
              component={FixedExpenses}
              options={{ title: "Despesas Fixas" }}
            />
          </>
        )}

        <Stack.Screen
          name="Caixa"
          component={Sales}
          options={{
            title: isQrSessionActive
              ? qrSession?.nomeCaixa || "Caixa Vendas"
              : "Caixa Vendas",
            headerRight: isQrSessionActive
              ? () => (
                  <TouchableOpacity
                    onPress={signOutQrSession}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <AppText variant="medium" style={{ color: brand }}>
                      Sair
                    </AppText>
                  </TouchableOpacity>
                )
              : undefined,
          }}
        />
      </Stack.Navigator>
    </View>
  );
}