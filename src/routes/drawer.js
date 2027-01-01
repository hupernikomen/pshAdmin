// src/routes/drawer.js
// Menu lateral (Drawer) do app — substitui a antiga tela `Menu`.
// O Drawer envolve as abas (Home, Histórico, Relatório): ele desliza
// por cima da tela e abre de 3 jeitos — tocando no avatar, no botão
// de menu do topo da Home, ou deslizando o dedo da borda esquerda.
// As telas do Stack (Projeção, Membros, Configurações...) continuam
// no Stack: os itens do menu navegam para elas e o Drawer fecha junto.
import { createDrawerNavigator } from "@react-navigation/drawer";
import { useTheme } from "@react-navigation/native";

import Tabs from "./tabs";
import DrawerContent from "../componentes/DrawerContent";

const Drawer = createDrawerNavigator();

export default function AppDrawer() {
  const { colors } = useTheme();

  return (
    <Drawer.Navigator
      drawerContent={(props) => <DrawerContent {...props} />}
      screenOptions={{
        headerShown: false,
        // O painel desliza por cima do conteúdo (o padrão do Drawer).
        drawerType: "front",
        drawerStyle: {
          backgroundColor: colors.background,
          width: "84%",
        },
        // Fundo escurecido atrás do painel, como no Menu antigo.
        overlayColor: "rgba(0, 0, 0, 0.45)",
        // Abrir deslizando o dedo da borda esquerda.
        swipeEnabled: true,
        swipeEdgeWidth: 32,
      }}
    >
      <Drawer.Screen name="Tabs" component={Tabs} />
    </Drawer.Navigator>
  );
}
