import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { ArrowUpDown, PlayingCardsFan, SquareText } from 'lucide-react-native';

import TabBar from '../componentes/CustomTabBar';

import Home from '../screens/Home';
import Reports from '../screens/Reports';
import Transactions from '../screens/Transactions';
import { useTheme } from '@react-navigation/native';

const Tab = createBottomTabNavigator();

export default function Tabs() {
  const { colors } = useTheme();

  return (
    <Tab.Navigator
      initialRouteName="Home"
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        // Abas sob demanda: só a Home monta na abertura; Histórico e
        // Relatório montam na primeira visita. (Já é o padrão do
        // React Navigation 7, mas fica explícito aqui.)
        lazy: true,
        headerStyle: {
          backgroundColor: colors.background,
        },
        headerTitleStyle: {
          color: colors.text,
          fontSize: 18,
        },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }}
    >
      <Tab.Screen
        name="Home"
        component={Home}
        options={{
          tabBarIcon: PlayingCardsFan,
          headerShown: false,
        }}
        />
      <Tab.Screen
        name="Histórico"
        component={Transactions}
        options={{
          tabBarIcon: ArrowUpDown,
          headerShown: false,
        }}
        />
      <Tab.Screen
        name="Relatório Financeiro"
        component={Reports}
        options={{
          tabBarIcon: SquareText,
          headerShown: false,
        }}
      />
    </Tab.Navigator>
  );
}