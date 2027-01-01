// PaywallScreen.js
import { useEffect, useRef, useState } from "react";
import { View, ActivityIndicator, StyleSheet, TouchableOpacity } from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import { APP_CONFIG } from "../constants/appConfig";
import { useChurch } from "../context/ChurchContext";
import { useAuth } from "../context/AuthContext";
import { processPixSubscription } from "../services/paywallService";
import AppText from "../componentes/AppText";

export default function PaywallScreen({ route }) {
  const { activeChurch } = useChurch();
  const { user } = useAuth();
  const navigation = useNavigation();
  const { colors } = useTheme();

  const brand = colors.brand;
  const text = colors.text;
  const muted = colors.muted;
  const bg = colors.background;

  const [error, setError] = useState(null);
  const generatedChargeRef = useRef(false);

  useEffect(() => {
    // Item 1 (28 Dez 2026) — o bloqueio foi desligado: esta tela agora
    // é o fluxo "Remover anúncios" (Pix único de R$ 14,90).
    // Só volta sozinha quando os anúncios já estão removidos
    // (`isPremium: true`) — não há mais nada a pagar.
    if (APP_CONFIG.hasAdsRemoved(activeChurch)) {
      if (navigation.canGoBack()) {
        navigation.goBack();
      } else {
        navigation.navigate("Drawer", {
          screen: "Tabs",
          params: { screen: "Relatório Financeiro" },
        });
      }
      return;
    }

    if (generatedChargeRef.current) return;
    generatedChargeRef.current = true;

    let cancelled = false;
    (async () => {
      const result = await processPixSubscription({
        userEmail: route?.params?.emailUsuario || user?.email,
        churchName: activeChurch?.nome || route?.params?.nomeIgreja,
        churchId: activeChurch?.id,
      });

      if (cancelled) return;

      if (result.success) {
        navigation.replace("PagamentoPix", {
          dadosPix: result,
        });
      } else {
        generatedChargeRef.current = false;
        setError(result.error || "Não foi possível gerar o Pix de R$ 14,90.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeChurch, navigation, route?.params, user?.email]);

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      {error ? (
        <View style={styles.errorBox}>
          <AppText variant="regular" style={[styles.errorText, { color: text }]}>
            {error}
          </AppText>
          <TouchableOpacity
            style={[styles.backButton, { backgroundColor: brand }]}
            onPress={() => {
              if (navigation.canGoBack()) {
                navigation.goBack();
              } else {
                navigation.navigate("Drawer", {
                  screen: "Tabs",
                  params: { screen: "Relatório Financeiro" },
                });
              }
            }}
            activeOpacity={0.85}
          >
            <AppText variant="bold" style={styles.backButtonText}>
              Voltar
            </AppText>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <ActivityIndicator size="small" color={brand} />
          <AppText variant="regular" style={[styles.messageText, { color: muted }]}>
            Gerando Pix de R$ 14,90...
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
  messageText: {
    fontSize: 13,
  },
  errorBox: {
    alignItems: "center",
    gap: 14,
  },
  errorText: {
    fontSize: 14,
    textAlign: "center",
  },
  backButton: {
    paddingHorizontal: 20,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  backButtonText: {
    color: "#fff",
    fontSize: 14,
  },
});