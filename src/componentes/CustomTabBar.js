import { useEffect, useRef, useState } from "react";
import { useTheme } from "@react-navigation/native";
import {
  TouchableOpacity,
  View,
  StyleSheet,
  Animated,
} from "react-native";
import { Circle } from "lucide-react-native";

const TAB_SIZE = 56;
const PILL_SIZE = 52;

export default function CustomTabBar({
  state,
  descriptors,
  navigation,
}) {
  const { colors, dark } = useTheme();

  const brand = colors.brand;
  const card = colors.card;
  const inactiveIcon = dark ? "#9aa0a6" : "#777"

  // Inicializa a posição correta centralizada na aba ativa desde o início
  const slideX = useRef(
    new Animated.Value(state.index * TAB_SIZE)
  ).current;

  const [layouts, setLayouts] = useState({});

  useEffect(() => {
    const layout = layouts[state.index];
    
    // Calcula a posição exata centralizando a pílula no botão medido
    const toX = layout
      ? layout.x + (layout.width - PILL_SIZE) / 2
      : state.index * TAB_SIZE + (TAB_SIZE - PILL_SIZE) / 2;

    Animated.spring(slideX, {
      toValue: toX,
      useNativeDriver: true,
      friction: 8,
      tension: 120,
    }).start();
  }, [state.index, layouts]);

  function onLayoutTab(index, e) {
    const { x, width } = e.nativeEvent.layout;
    setLayouts((prev) => {
      if (prev[index]?.x === x && prev[index]?.width === width) return prev;
      return { ...prev, [index]: { x, width } };
    });
  }

  return (
    <Animated.View style={styles.container}>
      <View style={[styles.content, {
        backgroundColor: card,
        borderWidth: 5,
        borderColor: colors.background,
      }]}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.pill,
            {
              backgroundColor: brand,
              transform: [{ translateX: slideX }],
            },
          ]}
        />

        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const isFocused = state.index === index;
          // Ícone Lucide (componente, vindo de options.tabBarIcon).
          // Sem variante "preenchida" no Lucide: a aba ativa usa traço
          // mais grosso (2.25) no lugar do ícone cheio anterior.
          const TabIcon = options.tabBarIcon || Circle;

          const onPress = () => {
            const event = navigation.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });

            if (event.defaultPrevented) return;
            if (!isFocused) navigation.navigate(route.name);
          };

          return (
            <TouchableOpacity
              key={route.key}
              onPress={onPress}
              onLayout={(e) => onLayoutTab(index, e)}
              style={styles.buttonTab}
              activeOpacity={0.85}
            >
              <TabIcon
                size={24}
                color={isFocused ? "#fff" : inactiveIcon}
                strokeWidth={isFocused ? 2.25 : 1.75}
              />
            </TouchableOpacity>
          );
        })}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    position: "absolute",
    bottom: -10,
    marginBottom: 21,
    borderRadius: 35,
  },
  pill: {
    position: "absolute",
    left: -4, // Ajustado para compensar o padding do content container
    width: PILL_SIZE,
    height: PILL_SIZE,
    borderRadius: PILL_SIZE / 2,
    zIndex: 0,
  },
  buttonTab: {
    width: TAB_SIZE,
    height: TAB_SIZE,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1,
  },
});