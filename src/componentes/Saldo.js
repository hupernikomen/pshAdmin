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
    <View style={[styles.container, { backgroundColor: colors.card }]}>
      <View
        style={styles.viewport}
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
                  <View style={styles.balanceCol}>
                    <View style={styles.labelRow}>
                      <AppText
                        variant="semibold"
                        style={[styles.balanceLabel, { color: colors.muted }]}
                      >
                        LIVRE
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
                      style={[styles.balanceValue, { color: colors.text }]}
                    />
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

                {/* Linha do total (só quando há caixinhas) — versão da
                    main do Wilson (51902db1): rótulo "Livre + Caixinhas"
                    e valor `saldoAtual`, não o "Anterior" antigo. */}
                {!!emCaixinhas && (
                  <View style={styles.totalRow}>
                    <AppText
                      variant="light"
                      style={[styles.miniLabel, { color: colors.muted }]}
                    >
                      Livre + Caixinhas
                    </AppText>
                    <ValorFormatado
                      valor={saldoAtual}
                      variant="moeda"
                      ocultoSize="medium"
                      ocultoStyle={{ alignSelf: "flex-end" }}
                      appTextProps={{ variant: "light" }}
                      style={[styles.miniValue, { color: colors.muted }]}
                    />
                  </View>
                )}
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

      <View style={[styles.segControl, { backgroundColor: colors.suave }]}>
        {ABAS.map((aba) => {
          const ativo = abaAtiva === aba;
          const label =
            aba === "saldo" ? "Saldo" : `Caixinhas · ${qtdCaixinhas || 0}`;

          return (
            <TouchableOpacity
              key={aba}
              style={[
                styles.segItem,
                ativo && [
                  styles.segItemActive,
                  { backgroundColor: colors.card },
                ],
              ]}
              onPress={() => setAbaAtiva(aba)}
              activeOpacity={0.8}
            >
              <AppText
                variant={ativo ? "bold" : "regular"}
                style={[
                  styles.segText,
                  { color: ativo ? colors.text : colors.muted },
                ]}
              >
                {label}
              </AppText>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 22,
    padding: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 24,
    elevation: 3,
  },
  viewport: {
    overflow: "hidden",
  },
  segControl: {
    flexDirection: "row",
    borderRadius: 999,
    padding: 3,
    marginTop: 14,
  },
  segItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 7,
    borderRadius: 999,
  },
  segItemActive: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 2,
  },
  segText: {
    fontSize: 12,
  },
  balanceCard: {
    gap: 12,
  },
  balanceTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  balanceCol: {
    flex: 1,
    gap: 4,
  },
  balanceMiddle: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
  },
  // Linha do total "Livre + Caixinhas" (só quando há caixinhas).
  totalRow: {
    marginTop: 12,
    alignItems: "flex-start",
    gap: 2,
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
    letterSpacing: 0.4,
  },
  balanceValue: {
    fontSize: 34,
    letterSpacing: -0.5,
  },
  miniLabel: {
    fontSize: 12,
  },
  miniValue: {
    fontSize: 12,
  },
});
