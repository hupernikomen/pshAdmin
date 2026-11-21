import React, { useEffect } from "react";
import { View, ScrollView, StyleSheet } from "react-native";
import { useTheme, useNavigation } from "@react-navigation/native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { PLAN_CONFIG } from "../constants/appConfig";
import { verificarStatusAssinatura } from "../utils/assinatura";
import { useIgreja } from "../context/IgrejaContext";
import AppText from "../componentes/AppText";

export default function StatusPlanoScreen({ route }) {
  const { igrejaAtiva } = useIgreja();
  const { colors, dark } = useTheme();
  const navigation = useNavigation();

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;

  const statusPlano = PLAN_CONFIG.verificarStatus(igrejaAtiva);
  const statusAssinatura = verificarStatusAssinatura(igrejaAtiva);
  const temTempoAtivo = Boolean(statusAssinatura.isPremium);

  const tipoPlanoAtivo = statusPlano.tipo;
  const ehVitalicio = tipoPlanoAtivo === "VITALICIO";
  const ehTrial = tipoPlanoAtivo === "TRIAL";

  useEffect(() => {
    if (!temTempoAtivo) {
      navigation.replace("EscolherPlano", {
        emailUsuario: route?.params?.emailUsuario,
        nomeIgreja: route?.params?.nomeIgreja,
      });
    }
  }, [temTempoAtivo, navigation, route?.params]);

  if (!temTempoAtivo) return null;

  const tituloStatus = ehVitalicio
    ? "Acesso vitalício"
    : ehTrial
    ? "Período de teste"
    : "Plano ativo";

  const explicacaoTela = ehVitalicio
    ? "Sua igreja já possui acesso liberado por tempo indeterminado aos recursos extras."
    : ehTrial
    ? "Você está usando o período de teste. Enquanto esse prazo estiver valendo, relatórios e recibos continuam liberados."
    : "Relatórios em PDF e recibos seguem liberados até o fim do prazo. Depois disso, esses recursos são bloqueados; o restante do app continua gratuito";

  const timestampExpiracao = igrejaAtiva?.dataExpiracaoPremium
    ? Number(igrejaAtiva.dataExpiracaoPremium)
    : null;
  const dataExpiracaoFormatada =
    timestampExpiracao && !isNaN(timestampExpiracao)
      ? new Date(timestampExpiracao).toLocaleDateString("pt-BR")
      : null;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: bg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >


      <View style={[styles.cardSuave, { backgroundColor: card }]}>
        <View style={styles.topoRow}>
          <Ionicons name="shield-checkmark-outline" size={20} color={principal} />
          <AppText variant="bold" style={[styles.titulo, { color: principal }]}>
            {tituloStatus}
          </AppText>
        </View>


        <AppText variant="regular" style={[styles.explicacao, { color: muted }]}>
          {explicacaoTela}
        </AppText>

        {!ehVitalicio && dataExpiracaoFormatada && (
          <AppText variant="regular" style={[styles.validade, { color: muted }]}>
            Válido até {dataExpiracaoFormatada}
          </AppText>
        )}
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
    marginBottom: 8,
    marginLeft: 2,
  },
  cardSuave: {
    width: "100%",
    borderRadius: 16,
    padding: 16,
    gap: 6,
  },
  topoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  titulo: {
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  tempo: {
    fontSize: 16,
    marginTop: 2,
  },
  explicacao: {
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 2,
  },
  validade: {
    fontSize: 12,
    marginTop: 4,
  },
});