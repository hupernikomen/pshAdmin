import React, { useState } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native";
import { useTheme, useNavigation } from "@react-navigation/native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { PLAN_CONFIG } from "../constants/appConfig";
import { useAppAlert } from "../context/AlertContext";
import { useIgreja } from "../context/IgrejaContext";
import { processarAssinaturaPix } from "../services/paywallService";
import AppText from "../componentes/AppText";

function fmtValor(valor) {
  return `R$ ${Number(valor || 0)
    .toFixed(2)
    .replace(".", ",")}`;
}

export default function DetalhePlanoScreen({ route }) {
  const tipoPlano = route?.params?.plano === "ANUAL" ? "ANUAL" : "MENSAL";
  const emailUsuario =
    route?.params?.emailUsuario || "tesoureiro@apptig.com";

  const { igrejaAtiva } = useIgreja();
  const { showAlert } = useAppAlert();
  const { colors, dark } = useTheme();
  const navigation = useNavigation();

  const [gerandoPix, setGerandoPix] = useState(false);

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const separator = dark ? "#3a3a3a" : "#ececec";

  const nomeIgreja =
    igrejaAtiva?.nome || route?.params?.nomeIgreja || "Minha Igreja";

  const valorMes = PLAN_CONFIG.PRECO_MES;
  const valorAnual = PLAN_CONFIG.PRECO_ANUAL;
  const valorPlano = tipoPlano === "MENSAL" ? valorMes : valorAnual;

  const diferencaAnual = valorMes * 12 - valorAnual;
  const economiaFormatada = diferencaAnual.toFixed(2).replace(".", ",");

  const beneficios =
    tipoPlano === "ANUAL"
      ? [
          "Relatórios em PDF liberados",
          "Inserção de recibos nos lançamentos",
          ...(diferencaAnual > 0
            ? [`Economia de R$ ${economiaFormatada} em relação ao mensal`]
            : []),
        ]
      : [
          "Relatórios em PDF liberados",
          "Inserção de recibos nos lançamentos",
          "Válido por 30 dias após a confirmação",
        ];

  async function handleQueroEsse() {
    if (gerandoPix) return;
    setGerandoPix(true);

    const resultado = await processarAssinaturaPix({
      plano: tipoPlano,
      valor: valorPlano,
      emailUsuario,
      nomeIgreja,
      igrejaId: igrejaAtiva?.id,
    });

    setGerandoPix(false);

    if (resultado.sucesso) {
      navigation.navigate("PagamentoPix", {
        plano: tipoPlano,
        dadosPix: resultado,
      });
    } else {
      showAlert({
        title: "Erro no pagamento",
        message: resultado.erro || "Não foi possível gerar o Pix.",
        buttons: [{ text: "OK" }],
      });
    }
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: bg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <AppText variant="medium" style={[styles.secaoLabel, { color: muted }]}>
        Detalhes do plano
      </AppText>

      <AppText variant="regular" style={[styles.explicacao, { color: muted }]}>
        Revise os benefícios incluídos nesta opção. Ao tocar em "Quero esse",
        geraremos o código Pix para você concluir o pagamento.
      </AppText>

      <View style={[styles.cardDetalhe, { backgroundColor: card }]}>
        <View style={styles.topoCard}>
          <AppText variant="regular" style={[styles.labelPlano, { color: muted }]}>
            {tipoPlano === "MENSAL"
              ? "Mensal · 30 dias"
              : "Anual · 12 meses"}
          </AppText>
          <AppText variant="bold" style={[styles.preco, { color: text }]}>
            {fmtValor(valorPlano)}
          </AppText>
        </View>

        <View style={[styles.divisor, { backgroundColor: separator }]} />

        <View style={styles.checksLista}>
          {beneficios.map((item) => (
            <View key={item} style={styles.checkLinha}>
              <Ionicons name="checkmark" size={16} color={principal} />
              <AppText variant="regular" style={[styles.checkTxt, { color: text }]}>
                {item}
              </AppText>
            </View>
          ))}
        </View>

        <TouchableOpacity
          style={[
            styles.queroEsseBtn,
            { backgroundColor: principal },
            gerandoPix && { opacity: 0.75 },
          ]}
          onPress={handleQueroEsse}
          disabled={gerandoPix}
          activeOpacity={0.85}
        >
          {gerandoPix ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <AppText variant="bold" style={styles.queroEsseTxt}>
              Quero esse
            </AppText>
          )}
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
  cardDetalhe: {
    borderRadius: 16,
    padding: 16,
  },
  topoCard: {
    gap: 4,
  },
  labelPlano: {
    fontSize: 12,
  },
  preco: {
    fontSize: 22,
  },
  divisor: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 14,
  },
  checksLista: {
    gap: 10,
  },
  checkLinha: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  checkTxt: {
    fontSize: 13.5,
    flex: 1,
  },
  queroEsseBtn: {
    marginTop: 18,
    height: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  queroEsseTxt: {
    color: "#fff",
    fontSize: 15,
  },
});