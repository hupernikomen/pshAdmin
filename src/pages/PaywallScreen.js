import React, { useEffect } from "react";
import { View, ActivityIndicator, StyleSheet } from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import { verificarStatusAssinatura } from "../utils/assinatura";
import { useIgreja } from "../context/IgrejaContext";

export default function PaywallScreen({ route }) {
  const { igrejaAtiva } = useIgreja();
  const navigation = useNavigation();
  const { colors } = useTheme();

  const principal = colors.principal || colors.primary || "#65C556";
  const bg = colors.background;

  const statusAssinatura = verificarStatusAssinatura(igrejaAtiva);
  const temTempoAtivo = Boolean(statusAssinatura.isPremium);

  useEffect(() => {
    const destino = temTempoAtivo ? "StatusPlano" : "EscolherPlano";
    navigation.replace(destino, route?.params);
  }, [temTempoAtivo, navigation, route?.params]);

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <ActivityIndicator size="small" color={principal} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
});