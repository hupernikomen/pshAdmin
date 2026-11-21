import React, { useState, useEffect } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native";
import { useTheme, useNavigation } from "@react-navigation/native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useAppAlert } from "../context/AlertContext";
import { useIgreja } from "../context/IgrejaContext";
import {
  checarStatusPagamentoPix,
  salvarAssinaturaAtivaNaIgreja,
} from "../services/paywallService";
import AppText from "../componentes/AppText";

export default function PagamentoPixScreen({ route }) {
  const dadosPix = route?.params?.dadosPix;
  const planoEscolhido = route?.params?.plano || "MENSAL";
  const paymentId = dadosPix?.paymentId || null;

  const { igrejaAtiva, atualizarIgrejaLocal } = useIgreja();
  const { showAlert } = useAppAlert();
  const { colors, dark } = useTheme();
  const navigation = useNavigation();

  const [statusPagamento, setStatusPagamento] = useState(
    dadosPix?.status || "pending"
  );

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;

  useEffect(() => {
    let intervalo = null;

    if (paymentId && statusPagamento !== "approved") {
      intervalo = setInterval(async () => {
        const verificacao = await checarStatusPagamentoPix(paymentId);
        setStatusPagamento(verificacao.status);

        if (verificacao.aprovado) {
          clearInterval(intervalo);

          try {
            const novaExpiracao = await salvarAssinaturaAtivaNaIgreja(
              igrejaAtiva?.id,
              planoEscolhido
            );

            if (typeof atualizarIgrejaLocal === "function") {
              atualizarIgrejaLocal({
                isPremium: true,
                dataExpiracaoPremium: novaExpiracao,
              });
            }
          } catch (e) {
            console.log("Erro ao atualizar dados da assinatura:", e);
          }

          showAlert({
            title: "Pagamento aprovado",
            message: "Recursos liberados ativados com sucesso.",
            buttons: [
              {
                text: "OK",
                onPress: () => {
                  navigation.popToTop();
                },
              },
            ],
          });
        }
      }, 4000);
    }

    return () => {
      if (intervalo) clearInterval(intervalo);
    };
  }, [
    paymentId,
    statusPagamento,
    planoEscolhido,
    igrejaAtiva?.id,
    atualizarIgrejaLocal,
    navigation,
    showAlert,
  ]);

  function copiarCodigoPix() {
    if (!dadosPix?.qrCode) return;
    try {
      const Clipboard =
        require("react-native").Clipboard ||
        require("@react-native-clipboard/clipboard").default;
      Clipboard.setString(dadosPix.qrCode);
      showAlert({
        title: "Copiado",
        message: "Código Pix copia e cola copiado.",
        buttons: [{ text: "OK" }],
      });
    } catch (e) {
      console.log("Erro ao copiar:", e);
    }
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: bg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <AppText variant="medium" style={[styles.secaoLabel, { color: muted }]}>
        Pagamento via Pix
      </AppText>

      <AppText variant="regular" style={[styles.explicacao, { color: muted }]}>
        Copie o código abaixo e cole no aplicativo do seu banco. Esta tela
        verifica o pagamento automaticamente e libera os recursos assim que
        confirmado.
      </AppText>

      <View style={[styles.cardPix, { backgroundColor: card }]}>
        <TouchableOpacity
          style={[styles.copiarBtn, { backgroundColor: principal }]}
          onPress={copiarCodigoPix}
          activeOpacity={0.85}
        >
          <Ionicons name="copy-outline" size={18} color="#fff" />
          <AppText variant="bold" style={styles.copiarTxt}>
            Pix copia e cola
          </AppText>
        </TouchableOpacity>

        <View style={styles.loadCol}>
          <ActivityIndicator size="small" color={principal} />
          <AppText variant="regular" style={[styles.aguardandoTxt, { color: muted }]}>
            Aguardando pagamento...
          </AppText>
        </View>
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
  cardPix: {
    borderRadius: 16,
    padding: 16,
  },
  copiarBtn: {
    width: "100%",
    height: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  copiarTxt: {
    color: "#fff",
    fontSize: 14.5,
  },
  loadCol: {
    marginTop: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  aguardandoTxt: {
    fontSize: 12.5,
  },
});