// src/componentes/Saldo.js
import { useEffect, useRef, useState } from "react";
import { View, TouchableOpacity, StyleSheet, Animated } from "react-native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useNavigation, useTheme } from "@react-navigation/native";
import { useIgreja } from "../context/IgrejaContext";
import AppText from "./AppText";
import ValorFormatado from "./ValorFormatado";

const ABAS = ["saldo", "caixinhas"];

export default function Saldo({
  saldoAtual,
  caixaGeral,
  emCaixinhas,
  saldoAnterior,
  qtdCaixinhas,
}) {
  const { colors } = useTheme();
  const { podeEditarFinanceiro } = useIgreja();
  const navigation = useNavigation();

  const [abaAtiva, setAbaAtiva] = useState("saldo");
  const [largura, setLargura] = useState(0);

  const slide = useRef(new Animated.Value(0)).current;

  const temPermissaoEscrita = podeEditarFinanceiro
    ? podeEditarFinanceiro()
    : true;
  const saldoEmAlta = (Number(saldoAtual) || 0) > (Number(saldoAnterior) || 0);
  const corTendencia = saldoEmAlta
    ? colors.entrada || "#16A34A"
    : colors.saida || colors.negativo || "#DC2626";

  useEffect(() => {
    if (!largura) return;
    const index = ABAS.indexOf(abaAtiva);
    Animated.spring(slide, {
      toValue: -index * largura,
      useNativeDriver: true,
      friction: 9,
      tension: 70,
    }).start();
  }, [abaAtiva, largura, slide]);

  return (
    <View style={styles.container}>
      <View style={[styles.tabsContainer, { backgroundColor: colors.suave }]}>
        {ABAS.map((aba) => {
          const ativo = abaAtiva === aba;
          const label = aba === "saldo" ? "Saldo" : "Caixinhas";

          return (
            <TouchableOpacity
              key={aba}
              style={[
                styles.tabItem,
                ativo && [
                  styles.tabActive,
                  { backgroundColor: colors.card, shadowColor: colors.text },
                ],
              ]}
              onPress={() => setAbaAtiva(aba)}
              activeOpacity={0.8}
            >
              <AppText
                variant={ativo ? "bold" : "regular"}
                style={[
                  styles.tabText,
                  { color: ativo ? colors.text : colors.muted },
                  ativo && styles.tabTextActive,
                ]}
              >
                {label}
              </AppText>
            </TouchableOpacity>
          );
        })}
      </View>

      <View
        style={[
          styles.viewportSombra,
          { backgroundColor: colors.card, shadowColor: colors.text },
        ]}
      >
      <View
        style={[styles.viewport, { backgroundColor: colors.card }]}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w && w !== largura) setLargura(w);
        }}
      >
        {largura > 0 && (
          <Animated.View
            style={{
              flexDirection: "row",
              width: largura * ABAS.length,
              transform: [{ translateX: slide }],
            }}
          >
            {/* SALDO (Aba 1) */}
            <View style={{ width: largura }}>
              <View style={styles.balanceCard}>
                <View style={styles.balanceTop}>
                  <View>
                    <View style={styles.labelRow}>
                      <AppText
                        variant="light"
                        style={[styles.balanceLabel, { color: colors.text }]}
                      >
                        Atual
                      </AppText>
                      <Ionicons
                        name={saldoEmAlta ? "trending-up" : "trending-down"}
                        size={15}
                        color={corTendencia}
                      />
                    </View>

                    <ValorFormatado
                      valor={caixaGeral}
                      variant="moeda"
                      ocultoSize="large"
                      ocultoStyle={{ marginVertical: 6 }}
                      appTextProps={{ variant: "semibold" }}
                      style={[styles.balanceValue, { color: colors.text }]}
                    />

                    <View
                      style={[
                        styles.caixaLivrePill,
                        { backgroundColor: colors.suave },
                      ]}
                    >
                      <AppText
                        variant="medium"
                        style={[styles.miniLabel, { color: colors.entrada }]}
                      >
                        Caixa livre sem caixinhas
                      </AppText>
                    </View>
                  </View>

                  {temPermissaoEscrita && (
                    <TouchableOpacity
                      onPress={() => navigation.navigate("Registro")}
                      style={[
                        styles.addBtn,
                        { backgroundColor: colors.principal },
                      ]}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="add" size={22} color="#fff" />
                    </TouchableOpacity>
                  )}
                </View>

                <View style={styles.balanceMiddle}>
                  <View
                    style={{
                      alignItems: "flex-end",
                      flexDirection: "row",
                      gap: 3,
                    }}
                  >
                    <AppText
                      variant="light"
                      style={[styles.miniLabel, { color: colors.muted }]}
                    >
                      Anterior
                    </AppText>
                    <ValorFormatado
                      valor={saldoAnterior}
                      variant="moeda"
                      ocultoSize="medium"
                      ocultoStyle={{ alignSelf: "flex-end" }}
                      appTextProps={{ variant: "medium" }}
                      style={[styles.miniValue, { color: colors.text }]}
                    />
                  </View>
                </View>
              </View>
            </View>

            {/* CAIXINHAS (Aba 2) */}
            <View style={{ width: largura }}>
              <View style={styles.balanceCard}>
                <View style={styles.balanceTop}>
                  <View>
                    <ValorFormatado
                      valor={emCaixinhas}
                      variant="moeda"
                      ocultoSize="large"
                      ocultoStyle={{ marginVertical: 6 }}
                      appTextProps={{ variant: "semibold" }}
                      style={[styles.balanceValue, { color: colors.text }]}
                    />
                  </View>

                  {temPermissaoEscrita && (
                    <TouchableOpacity
                      onPress={() => navigation.navigate("Caixinhas")}
                      style={[
                        styles.addBtn,
                        { backgroundColor: colors.principal },
                      ]}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="chevron-forward" size={22} color="#fff" />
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
                      {`${qtdCaixinhas || 0} ${
                        qtdCaixinhas === 1 ? "ativa" : "ativas"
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: {},
  tabsContainer: {
    flexDirection: "row",
    padding: 3,
    borderRadius: 999,
    marginBottom: 10,
    zIndex: 2,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 7,
    paddingHorizontal: 16,
    borderRadius: 999,
  },
  tabActive: {
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  tabText: {
    fontSize: 14,
  },
  tabTextActive: {
    opacity: 1,
  },
  // Sombra suave do cartão: fica no wrapper externo, porque o
  // `viewport` tem overflow hidden e cortaria a sombra no iOS.
  // A cor da sombra vem do tema (inline, colors.text).
  viewportSombra: {
    borderRadius: 22,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 3,
  },
  viewport: {
    overflow: "hidden",
    borderTopLeftRadius: 22,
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
  addBtn: {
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
    fontSize: 32,
    letterSpacing: -1,
  },
  miniLabel: {
    fontSize: 12,
  },
  miniValue: {
    fontSize: 12,
  },
  caixaLivrePill: {
    alignSelf: "flex-start",
    marginTop: 8,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
});