// src/routes/index.js
import { ActivityIndicator, TouchableOpacity, View } from "react-native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@react-navigation/native";
import { useAuth } from "../context/AuthContext";
import AppText from "../componentes/AppText";

import Tabs from "./tabs";
import Registro from "../screens/Registro";
import Caixinhas from "../screens/Caixinhas";
import Payables from "../screens/Payables";
import AReceber from "../screens/AReceber";
import EditarRegistro from "../screens/EditarRegistro";
import Membros from "../screens/Membros";
import Settings from "../screens/Settings";
import Dizimos from "../screens/Dizimos";
import Projecao from "../screens/ProjecaoGastos";
import Menu from "../screens/Menu";
import TrocarIgreja from "../screens/TrocarIgreja";
import PaywallScreen from "../screens/PaywallScreen";
import PagamentoPixScreen from "../screens/PagamentoPixScreen";
import Sales from "../screens/Sales";
import CompartilharRelatorio from "../screens/CompartilharRelatorio";
import CriarProdutosVenda from "../screens/CriarProdutosVenda";
import DespesasFixas from "../screens/DespesasFixas"

const Stack = createNativeStackNavigator();

export default function Rotas() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    authPronto,
    sessaoQr,
    sessaoQrPronta,
    isSessaoQrAtiva,
    sairSessaoQr,
  } = useAuth();

  const principal = colors.principal || colors.primary;

  if (!authPronto || !sessaoQrPronta) {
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
        <ActivityIndicator size="large" color={principal} />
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
        {!isSessaoQrAtiva && (
          <>
            <Stack.Screen
              name="Tabs"
              component={Tabs}
              options={{ headerShown: false }}
            />

            <Stack.Screen
              name="Projecao"
              component={Projecao}
              options={{ title: "Projeção de Gastos" }}
            />

            <Stack.Screen
              name="Menu"
              component={Menu}
              options={{ headerShown: false, animation: "slide_from_left" }}
            />

            <Stack.Screen
              name="AReceber"
              component={AReceber}
              options={{ title: "A receber" }}
            />

            <Stack.Screen
              name="Membros"
              component={Membros}
              options={{ title: "Membros" }}
            />

            <Stack.Screen
              name="Configuracoes"
              component={Settings}
              options={{ title: "Configurações" }}
            />

            <Stack.Screen
              name="EditarRegistro"
              component={EditarRegistro}
              options={{ title: "Editar registro" }}
            />

            <Stack.Screen
              name="Payables"
              component={Payables}
              options={{ title: "A pagar" }}
            />

            <Stack.Screen name="Caixinhas" component={Caixinhas} />

            <Stack.Screen
              name="Registro"
              component={Registro}
              options={{ animation: "fade_from_bottom" }}
            />

            <Stack.Screen
              name="Dizimos"
              component={Dizimos}
              options={{ title: "Dízimos" }}
            />

            <Stack.Screen
              name="TrocarIgreja"
              component={TrocarIgreja}
              options={{ title: "Trocar Igreja" }}
            />

            <Stack.Screen
              name="CriarProdutosVenda"
              component={CriarProdutosVenda}
            />

            <Stack.Screen
              name="Paywall"
              component={PaywallScreen}
              options={{ title: "Assinatura" }}
            />
            <Stack.Screen
              name="PagamentoPix"
              component={PagamentoPixScreen}
              options={{ title: "Pagamento Pix" }}
            />
            <Stack.Screen
              name="DespesasFixas"
              component={DespesasFixas}
              options={{ title: "Despesas Fixas" }}
            />

            <Stack.Screen
              name="CompartilharRelatorio"
              component={CompartilharRelatorio}
              options={{ title: "Compartilhar relatório" }}
            />
          </>
        )}

        <Stack.Screen
          name="Caixa"
          component={Sales}
          options={{
            title: isSessaoQrAtiva
              ? sessaoQr?.nomeCaixa || "Caixa Vendas"
              : "Caixa Vendas",
            headerRight: isSessaoQrAtiva
              ? () => (
                  <TouchableOpacity
                    onPress={sairSessaoQr}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <AppText variant="medium" style={{ color: principal }}>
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