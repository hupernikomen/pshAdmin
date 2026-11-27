// src/componentes/Saldo.js
import { useEffect, useRef, useState } from "react";
import { View, TouchableOpacity, StyleSheet, Animated } from "react-native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useNavigation, useTheme } from "@react-navigation/native";
import { usePreferencias } from "../context/PreferenciasContext";
import { useIgreja } from "../context/IgrejaContext";
import { FONTES } from "../constants/fontes";
import AppText from "./AppText";
import ValorOculto from "./ValorOculto";

const ABAS = ["saldo", "caixinhas"];
const CARD_HEIGHT = 145;

export default function Saldo({
  saldoAtual,
  caixaGeral,
  emCaixinhas,
  saldoAnterior,
  qtdCaixinhas,
}) {
  const { colors } = useTheme();
  const { formatoMoeda, ocultarValores } = usePreferencias();
  const { podeEditarFinanceiro } = useIgreja();
  const navigation = useNavigation();

  const [abaAtiva, setAbaAtiva] = useState("saldo");
  const [largura, setLargura] = useState(0);

  const slide = useRef(new Animated.Value(0)).current;

  const formatarNumero = (v) =>
    formatoMoeda
      ? formatoMoeda.format(Math.abs(Number(v) || 0))
      : Math.abs(Number(v) || 0).toFixed(2).replace(".", ",");

  const fmt = (v) => {
    const num = Number(v) || 0;
    const prefixo = num < 0 ? "-R$ " : "R$ ";
    return `${prefixo}${formatarNumero(num)}`;
  };

  const fmtComSinal = (v) => {
    const num = Number(v) || 0;
    const sinal = num < 0 ? "-" : "+";
    return `${sinal}${formatarNumero(num)}`;
  };

  const temPermissaoEscrita = podeEditarFinanceiro ? podeEditarFinanceiro() : true;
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
      <View style={styles.tabsContainer}>
        {ABAS.map((aba) => {
          const ativo = abaAtiva === aba;
          const label = aba === "saldo" ? "Saldo" : "Caixinhas";

          return (
            <TouchableOpacity
              key={aba}
              style={[
                styles.tabItem,
                ativo && [styles.tabActive, { backgroundColor: colors.card }],
              ]}
              onPress={() => setAbaAtiva(aba)}
              activeOpacity={0.8}
            >
              <AppText
                variant={ativo ? "bold" : "regular"}
                style={[
                  styles.tabText,
                  { color: colors.text },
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

                    {ocultarValores ? (
                      <ValorOculto size="large" style={{ marginVertical: 6 }} />
                    ) : (
                      <AppText
                        variant="bold"
                        style={[styles.balanceValue, { color: colors.text }]}
                      >
                        {fmt(saldoAtual)}
                      </AppText>
                    )}
                  </View>

                  {temPermissaoEscrita && (
                    <TouchableOpacity
                      onPress={() => navigation.navigate("Registro")}
                      style={[styles.addBtn, { backgroundColor: colors.principal }]}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="add" size={22} color="#fff" />
                    </TouchableOpacity>
                  )}
                </View>

                <View style={styles.balanceMiddle}>
                  <View style={{ alignItems: "flex-start" }}>
                    <AppText
                      variant="light"
                      style={[styles.miniLabel, { color: colors.text }]}
                    >
                      Anterior
                    </AppText>
                    {ocultarValores ? (
                      <ValorOculto size="medium" style={{ alignSelf: "flex-end" }} />
                    ) : (
                      <AppText
                        variant="medium"
                        style={[styles.miniValue, { color: colors.text }]}
                      >
                        {fmtComSinal(saldoAnterior)}
                      </AppText>
                    )}
                  </View>

                  <View>
                    <AppText
                      variant="light"
                      style={[styles.miniLabel, { color: colors.text }]}
                    >
                      Caixa livre
                    </AppText>
                    {ocultarValores ? (
                      <ValorOculto size="medium" />
                    ) : (
                      <AppText
                        variant="medium"
                        style={[styles.miniValue, { color: colors.text }]}
                      >
                        {fmtComSinal(caixaGeral)}
                      </AppText>
                    )}
                  </View>
                </View>
              </View>
            </View>

            {/* CAIXINHAS (Aba 2) */}
            <View style={{ width: largura }}>
              <View style={styles.balanceCard}>
                <View style={styles.balanceTop}>
                  <View>
                    <AppText
                      variant="light"
                      style={[styles.balanceLabel, { color: colors.text }]}
                    >
                      Total em Caixinhas
                    </AppText>
                    {ocultarValores ? (
                      <ValorOculto size="large" style={{ marginVertical: 6 }} />
                    ) : (
                      <AppText
                        variant="bold"
                        style={[styles.balanceValue, { color: colors.text }]}
                      >
                        {fmt(emCaixinhas)}
                      </AppText>
                    )}
                  </View>

                  {temPermissaoEscrita && (
                    <TouchableOpacity
                      onPress={() => navigation.navigate("Caixinhas")}
                      style={[styles.addBtn, { backgroundColor: colors.principal }]}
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
                      variant="medium"
                      style={[styles.miniValue, { color: colors.text }]}
                    >
                      {qtdCaixinhas || 0} ativas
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
    fontFamily: FONTES.regular,
  },
  tabTextActive: {
    fontFamily: FONTES.bold,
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
    height: CARD_HEIGHT,
    padding: 18,
    justifyContent: "space-between",
  },
  balanceTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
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
    fontFamily: FONTES.light,
  },
  balanceValue: {
    fontSize: 24,
    fontFamily: FONTES.bold,
    letterSpacing: -1,
    marginTop: 2,
  },
  miniLabel: {
    fontSize: 12,
    fontFamily: FONTES.light,
    marginBottom: 3,
  },
  miniValue: {
    fontSize: 13,
    fontFamily: FONTES.medium,
  },
});