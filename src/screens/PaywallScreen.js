// PaywallScreen.js
import React, { useEffect, useRef, useState } from "react";
import { View, ActivityIndicator, StyleSheet, TouchableOpacity } from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import { PLAN_CONFIG } from "../constants/appConfig";
import { useIgreja } from "../context/IgrejaContext";
import { useAuth } from "../context/AuthContext";
import { processarAssinaturaPix } from "../services/paywallService";
import AppText from "../componentes/AppText";

export default function PaywallScreen({ route }) {
  const { igrejaAtiva } = useIgreja();
  const { user } = useAuth();
  const navigation = useNavigation();
  const { colors, dark } = useTheme();

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const bg = colors.background;

  const [erro, setErro] = useState(null);
  const gerouCobrancaRef = useRef(false);

  useEffect(() => {
    const status = PLAN_CONFIG.verificarStatusRelatorio(igrejaAtiva);
    if (status.liberado) {
      if (navigation.canGoBack()) {
        navigation.goBack();
      } else {
        navigation.navigate("Tabs", { screen: "Relatório Financeiro" });
      }
      return;
    }

    if (gerouCobrancaRef.current) return;
    gerouCobrancaRef.current = true;

    let cancelado = false;
    (async () => {
      const resultado = await processarAssinaturaPix({
        emailUsuario: route?.params?.emailUsuario || user?.email,
        nomeIgreja: igrejaAtiva?.nome || route?.params?.nomeIgreja,
        igrejaId: igrejaAtiva?.id,
      });

      if (cancelado) return;

      if (resultado.sucesso) {
        navigation.replace("PagamentoPix", {
          dadosPix: resultado,
        });
      } else {
        gerouCobrancaRef.current = false;
        setErro(resultado.erro || "Não foi possível gerar o Pix de R$ 1,00.");
      }
    })();

    return () => {
      cancelado = true;
    };
  }, [igrejaAtiva, navigation, route?.params, user?.email]);

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      {erro ? (
        <View style={styles.erroBox}>
          <AppText variant="regular" style={[styles.erroTxt, { color: text }]}>
            {erro}
          </AppText>
          <TouchableOpacity
            style={[styles.btnVoltar, { backgroundColor: principal }]}
            onPress={() => {
              if (navigation.canGoBack()) {
                navigation.goBack();
              } else {
                navigation.navigate("Tabs", { screen: "Relatório Financeiro" });
              }
            }}
            activeOpacity={0.85}
          >
            <AppText variant="bold" style={styles.btnVoltarTxt}>
              Voltar
            </AppText>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <ActivityIndicator size="small" color={principal} />
          <AppText variant="regular" style={[styles.msgTxt, { color: muted }]}>
            Gerando Pix de R$ 1,00...
          </AppText>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
    gap: 10,
  },
  msgTxt: {
    fontSize: 13,
  },
  erroBox: {
    alignItems: "center",
    gap: 14,
  },
  erroTxt: {
    fontSize: 14,
    textAlign: "center",
  },
  btnVoltar: {
    paddingHorizontal: 20,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  btnVoltarTxt: {
    color: "#fff",
    fontSize: 14,
  },
});