// src/routes/index.js
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@react-navigation/native";

import Tabs from "./tabs";
import Registro from "../pages/Registro";
import Caixinhas from "../pages/Caixinhas";
import APagar from "../pages/APagar";
import AReceber from "../pages/AReceber";
import EditarRegistro from "../pages/EditarRegistro";
import Membros from "../pages/Membros";
import Configuracoes from "../pages/Configuracoes";
import Dizimos from "../pages/Dizimos";
import Projecao from "../pages/ProjecaoGastos";
import Menu from "../pages/Menu";
import TrocarIgreja from "../pages/TrocarIgreja";
import PaywallScreen from "../pages/PaywallScreen";
import StatusPlanoScreen from "../pages/StatusPlanoScreen";
import EscolherPlanoScreen from "../pages/EscolherPlanoScreen";
import DetalhePlanoScreen from "../pages/DetalhePlanoScreen";
import PagamentoPixScreen from "../pages/PagamentoPixScreen";
import GerarQrAcesso from "../pages/GerarQrAcesso";
import PaginaQr from "../pages/PaginaQr";

const Stack = createNativeStackNavigator();

export default function Rotas() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingBottom: insets.bottom }}>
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

        {/* <Stack.Screen
          name="Paywall"
          component={PaywallScreen}
          options={{ title: "Planos", animation: "slide_from_right" }}
        /> */}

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
          component={Configuracoes}
          options={{ title: "Configurações" }}
        />

        <Stack.Screen
          name="EditarRegistro"
          component={EditarRegistro}
          options={{ title: "Editar registro" }}
        />

        <Stack.Screen
          name="APagar"
          component={APagar}
          options={{ title: "A pagar" }}
        />

        <Stack.Screen
          name="Caixinhas"
          component={Caixinhas}
        />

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
          name="GerarQrAcesso"
          component={GerarQrAcesso}
          options={{ title: "QR Code de Acesso" }}
        />

        <Stack.Screen
          name="PaginaQr"
          component={PaginaQr}
          options={{ title: "QR Code de Acesso 2" }}
        />

        <Stack.Screen name="Paywall" component={PaywallScreen} options={{ title: "Assinatura" }} />
        <Stack.Screen name="StatusPlano" component={StatusPlanoScreen} options={{ title: "Status" }} />
        <Stack.Screen name="EscolherPlano" component={EscolherPlanoScreen} options={{ title: "Preços" }} />
        <Stack.Screen name="DetalhePlano" component={DetalhePlanoScreen} options={{ title: "Detalhamento" }} />
        <Stack.Screen name="PagamentoPix" component={PagamentoPixScreen} options={{ title: "Pagamento Pix" }} />
      </Stack.Navigator>
    </View>
  );
}