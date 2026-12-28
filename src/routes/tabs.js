import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { ArrowUpDown, GalleryVertical, ReceiptText } from 'lucide-react-native';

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
          tabBarIcon: GalleryVertical,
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
          tabBarIcon: ReceiptText,
          headerShown: false,
        }}
      />
    </Tab.Navigator>
  );
}