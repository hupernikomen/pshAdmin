import React from "react";
import { View, ScrollView, StyleSheet, TouchableOpacity } from "react-native";
import { useTheme, useNavigation } from "@react-navigation/native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { PLAN_CONFIG } from "../constants/appConfig";
import AppText from "../componentes/AppText";

function fmtValor(valor) {
  return `R$ ${Number(valor || 0)
    .toFixed(2)
    .replace(".", ",")}`;
}

export default function EscolherPlanoScreen({ route }) {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const surface = dark ? "#2a2a2a" : colors.neutro || "#f4f5f7";

  const valorMes = PLAN_CONFIG.PRECO_MES;
  const valorAnual = PLAN_CONFIG.PRECO_ANUAL;

  function irParaDetalhe(tipoPlano) {
    navigation.navigate("DetalhePlano", {
      plano: tipoPlano,
      emailUsuario: route?.params?.emailUsuario,
      nomeIgreja: route?.params?.nomeIgreja,
    });
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: bg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <AppText variant="medium" style={[styles.secaoLabel, { color: muted }]}>
        Planos disponíveis
      </AppText>

      <AppText variant="regular" style={[styles.explicacao, { color: muted }]}>
        Seu prazo ativo encerrou. Escolha uma das opções abaixo para conferir os
        benefícios e liberar relatórios em PDF e recibos. Os demais recursos
        continuam gratuitos.
      </AppText>

      <View style={styles.listaBotoes}>
        <TouchableOpacity
          style={[styles.btnPlano, { backgroundColor: card }]}
          onPress={() => irParaDetalhe("MENSAL")}
          activeOpacity={0.8}
        >
          <View style={[styles.iconeBox, { backgroundColor: surface }]}>
            <Ionicons name="calendar-outline" size={18} color={muted} />
          </View>

          <View style={styles.infoCol}>
            <AppText variant="bold" style={[styles.nomePlano, { color: text }]}>
              Mensal
            </AppText>
            <AppText variant="regular" style={[styles.cicloTxt, { color: muted }]}>
              Válido por 30 dias
            </AppText>
          </View>

          <View style={styles.precoCol}>
            <AppText variant="bold" style={[styles.valorTxt, { color: text }]}>
              {fmtValor(valorMes)}
            </AppText>
            <Ionicons name="chevron-forward" size={16} color={muted} />
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.btnPlano, { backgroundColor: card }]}
          onPress={() => irParaDetalhe("ANUAL")}
          activeOpacity={0.8}
        >
          <View
            style={[
              styles.iconeBox,
              { backgroundColor: principal + "18" },
            ]}
          >
            <Ionicons name="ribbon-outline" size={18} color={principal} />
          </View>

          <View style={styles.infoCol}>
            <AppText variant="bold" style={[styles.nomePlano, { color: text }]}>
              Anual
            </AppText>
            <AppText variant="regular" style={[styles.cicloTxt, { color: muted }]}>
              Válido por 12 meses
            </AppText>
          </View>

          <View style={styles.precoCol}>
            <AppText
              variant="bold"
              style={[styles.valorTxt, { color: principal }]}
            >
              {fmtValor(valorAnual)}
            </AppText>
            <Ionicons name="chevron-forward" size={16} color={principal} />
          </View>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 14,
  },
  content: {
    paddingTop: 14,
    paddingBottom: 32,
  },
  secaoLabel: {
    fontSize: 13,
    marginBottom: 6,
    marginLeft: 2,
  },
  explicacao: {
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 14,
    marginLeft: 2,
  },
  listaBotoes: {
    gap: 10,
  },
  btnPlano: {
    borderRadius: 16,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  iconeBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  infoCol: {
    flex: 1,
    gap: 2,
  },
  nomePlano: {
    fontSize: 15,
  },
  cicloTxt: {
    fontSize: 12,
  },
  precoCol: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  valorTxt: {
    fontSize: 16,
  },
});