// src/componentes/Balance.js
import { useEffect, useRef, useState } from "react";
import { View, TouchableOpacity, StyleSheet, Animated } from "react-native";
import { ChevronRight, Plus, TrendingDown, TrendingUp } from "lucide-react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import { useChurch } from "../context/ChurchContext";
import AppText from "./AppText";
import FormattedValue from "./FormattedValue";

const TABS = ["balance", "cashBoxes"];

export default function Balance({
  currentBalance,
  freeCash,
  inCashBoxes,
  previousBalance,
  cashBoxCount,
}) {
  const { colors } = useTheme();
  const { canEditFinances } = useChurch();
  const navigation = useNavigation();

  const [activeTab, setActiveTab] = useState("balance");
  const [width, setWidth] = useState(0);

  const slide = useRef(new Animated.Value(0)).current;

  const hasWritePermission = canEditFinances
    ? canEditFinances()
    : true;
  const balanceRising = (Number(currentBalance) || 0) > (Number(previousBalance) || 0);
  const trendColor = balanceRising
    ? colors.income || "#16A34A"
    : colors.expense || colors.negative || "#DC2626";

  useEffect(() => {
    if (!width) return;
    const index = TABS.indexOf(activeTab);
    Animated.spring(slide, {
      toValue: -index * width,
      useNativeDriver: true,
      friction: 9,
      tension: 70,
    }).start();
  }, [activeTab, width, slide]);

  return (
    <View style={styles.container}>
      <View style={styles.tabsContainer}>
        {TABS.map((tab) => {
          const active = activeTab === tab;
          const label = tab === "balance" ? "Saldo" : "Caixinhas";

          return (
            <TouchableOpacity
              key={tab}
              style={[
                styles.tabItem,
                active && [styles.tabActive, { backgroundColor: colors.card }],
              ]}
              onPress={() => setActiveTab(tab)}
              activeOpacity={0.8}
            >
              <AppText
                variant={active ? "bold" : "regular"}
                style={[
                  styles.tabText,
                  { color: active ? colors.text : colors.soft },
                  active && styles.tabTextActive,
                ]}
              >
                {label}
              </AppText>
            </TouchableOpacity>
          );
        })}
      </View>

      <View
        style={[styles.viewport, { backgroundColor: colors.card }]}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w && w !== width) setWidth(w);
        }}
      >
        {width > 0 && (
          <Animated.View
            style={{
              flexDirection: "row",
              width: width * TABS.length,
              transform: [{ translateX: slide }],
            }}
          >
            {/* SALDO (Aba 1) */}
            <View style={{ width: width }}>
              <View style={styles.balanceCard}>
                <View style={styles.balanceTop}>
                  <View>
                    <View style={styles.labelRow}>
                      <AppText
                        variant="light"
                        style={[styles.balanceLabel, { color: colors.text }]}
                      >
                        Livre
                      </AppText>
                      {balanceRising ? (
                        <TrendingUp
                          size={15}
                          color={trendColor}
                          strokeWidth={1.75}
                        />
                      ) : (
                        <TrendingDown
                          size={15}
                          color={trendColor}
                          strokeWidth={1.75}
                        />
                      )}
                    </View>

                    <FormattedValue
                      value={freeCash}
                      variant="currency"
                      hiddenSize="large"
                      hiddenStyle={{ marginVertical: 6 }}
                      style={[styles.balanceValue, { color: colors.text }]}
                    />

                  </View>

                  {hasWritePermission && (
                    <TouchableOpacity
                      onPress={() => navigation.navigate("Registro")}
                      style={[
                        styles.addButton,
                        { backgroundColor: colors.brand },
                      ]}
                      activeOpacity={0.8}
                    >
                      <Plus size={22} color="#fff" strokeWidth={1.75} />
                    </TouchableOpacity>
                  )}
                </View>

                {!!inCashBoxes ? <View style={styles.balanceMiddle}>
                  <View
                    style={{
                      alignItems: "flex-start",
                    }}
                  >
                    <AppText
                      variant="light"
                      style={[styles.miniLabel, { color: colors.text }]}
                    >
                     Livre + Caixinhas
                    </AppText>
                    <FormattedValue
                      value={currentBalance}
                      variant="currency"
                      hiddenSize="medium"
                      hiddenStyle={{ alignSelf: "flex-end" }}
                      appTextProps={{ variant: "light" }}
                      style={[styles.miniValue, { color: colors.text }]}
                    />
                  </View>
                </View>: null}
              </View>
            </View>

            {/* CAIXINHAS (Aba 2) */}
            <View style={{ width: width }}>
              <View style={styles.balanceCard}>
                <View style={styles.balanceTop}>
                  <View>
                    <FormattedValue
                      value={inCashBoxes}
                      variant="currency"
                      hiddenSize="large"
                      hiddenStyle={{ marginVertical: 6 }}
                      style={[styles.balanceValue, { color: colors.text }]}
                    />
                  </View>

                  {hasWritePermission && (
                    <TouchableOpacity
                      onPress={() => navigation.navigate("Caixinhas")}
                      style={[
                        styles.addButton,
                        { backgroundColor: colors.brand },
                      ]}
                      activeOpacity={0.8}
                    >
                      <ChevronRight size={22} color="#fff" strokeWidth={1.75} />
                    </TouchableOpacity>
                  )}
                </View>

                <View style={styles.balanceMiddle}>
                  <View>
                    <AppText
                      variant="light"
                      style={[styles.miniLabel, { color: colors.text }]}
                    >
                      Qtd. Caixinhas
                    </AppText>
                    <AppText
                      variant="light"
                      style={[styles.miniValue, { color: colors.text }]}
                    >
                      {`${cashBoxCount || 0} ${
                        cashBoxCount === 1 ? "ativa" : "ativas"
                      }`}
                    </AppText>
                  </View>
                </View>
              </View>
            </View>
          </Animated.View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {},
  tabsContainer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 4,
    zIndex: 2,
  },
  tabItem: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    backgroundColor: "transparent",
  },
  tabActive: {
    shadowColor: "transparent",
    elevation: 0,
  },
  tabText: {
    fontSize: 14,
  },
  tabTextActive: {
    opacity: 1,
  },
  viewport: {
    overflow: "hidden",
    borderTopLeftRadius: 0,
    borderTopRightRadius: 22,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    zIndex: 1,
  },
  balanceCard: {
    padding: 18,
    gap: 7,
  },
  balanceTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  balanceMiddle: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
  },
  addButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  balanceLabel: {
    fontSize: 12,
  },
  balanceValue: {
    fontSize: 26,
    letterSpacing: -1,
  },
  miniLabel: {
    fontSize: 12,
  },
  miniValue: {
    fontSize: 12,
  },
});
