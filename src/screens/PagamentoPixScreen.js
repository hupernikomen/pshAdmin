import React, { useState, useEffect, useRef, useCallback } from "react";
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
import { PLAN_CONFIG } from "../constants/appConfig";
import {
  checarStatusPagamentoPix,
  salvarLiberacaoRelatorioNaIgreja,
} from "../services/paywallService";
import AppText from "../componentes/AppText";

export default function PagamentoPixScreen({ route }) {
  const dadosPix = route?.params?.dadosPix;
  const accessToken = route?.params?.accessToken || "";
  const paymentId = dadosPix?.paymentId || null;

  const { igrejaAtiva, atualizarIgrejaLocal } = useIgreja();
  const { showAlert } = useAppAlert();
  const { colors, dark } = useTheme();
  const navigation = useNavigation();

  const [statusPagamento, setStatusPagamento] = useState(
    dadosPix?.status || "pending"
  );

  const processadoRef = useRef(false);
  const igrejaIdRef = useRef(igrejaAtiva?.id || null);
  const igrejaAtualRef = useRef(igrejaAtiva);

  useEffect(() => {
    igrejaIdRef.current = igrejaAtiva?.id || igrejaIdRef.current;
    igrejaAtualRef.current = igrejaAtiva;
  }, [igrejaAtiva]);

  const principal = colors.principal || colors.primary || "#65C556";
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;

  const voltarParaRelatorio = useCallback(() => {
    const state = navigation.getState?.();
    const temTabs = state?.routeNames?.includes("Tabs");
    if (temTabs) {
      navigation.navigate("Tabs", { screen: "Relatório Financeiro" });
    } else if (navigation.canGoBack()) {
      navigation.goBack();
    }
  }, [navigation]);

  useEffect(() => {
    if (processadoRef.current) return;

    const statusAtual = PLAN_CONFIG.verificarStatusRelatorio(igrejaAtiva);
    if (statusAtual.liberado && statusAtual.modo === "PAGO_ATIVO") {
      processadoRef.current = true;
      setStatusPagamento("approved");
      showAlert({
        title: "Pagamento recebido",
        message:
          "Pagamento confirmado! Geração de relatórios liberada por 15 dias.",
        buttons: [
          {
            text: "OK",
            onPress: voltarParaRelatorio,
          },
        ],
      });
    }
  }, [igrejaAtiva, showAlert, voltarParaRelatorio]);

  useEffect(() => {
    if (!paymentId || statusPagamento === "approved" || processadoRef.current) {
      return;
    }

    let ativo = true;

    async function confirmarPagamento() {
      if (processadoRef.current || !ativo) return;
      processadoRef.current = true;
      setStatusPagamento("approved");

      try {
        const igrejaId = igrejaIdRef.current;
        const igrejaAtual = igrejaAtualRef.current;
        const novaExpiracao = await salvarLiberacaoRelatorioNaIgreja(
          igrejaId,
          igrejaAtual
        );

        if (typeof atualizarIgrejaLocal === "function") {
          atualizarIgrejaLocal({
            relatorioExpiraEm: novaExpiracao,
          });
        }
      } catch (e) {
        console.log("Erro ao atualizar liberação de relatórios:", e);
      }

      if (!ativo) return;

      showAlert({
        title: "Pagamento recebido",
        message:
          "Pagamento confirmado! Geração de relatórios liberada por 15 dias.",
        buttons: [
          {
            text: "OK",
            onPress: voltarParaRelatorio,
          },
        ],
      });
    }

    const intervalo = setInterval(async () => {
      if (!ativo || processadoRef.current) return;

      try {
        const verificacao = await checarStatusPagamentoPix(
          paymentId,
          accessToken
        );
        if (!ativo || processadoRef.current) return;

        if (verificacao?.status) {
          setStatusPagamento(verificacao.status);
        }

        if (verificacao?.aprovado) {
          clearInterval(intervalo);
          await confirmarPagamento();
        }
      } catch (e) {
        console.log("Erro ao checar status do pagamento Pix:", e);
      }
    }, 3000);

    return () => {
      ativo = false;
      clearInterval(intervalo);
    };
  }, [
    paymentId,
    accessToken,
    statusPagamento,
    atualizarIgrejaLocal,
    showAlert,
    voltarParaRelatorio,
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

  const aprovado = statusPagamento === "approved";

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: bg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <AppText variant="medium" style={[styles.secaoLabel, { color: muted }]}>
        Pagamento via Pix · R$ 1,00
      </AppText>

      <AppText variant="regular" style={[styles.explicacao, { color: muted }]}>
        Copie o código abaixo e cole no aplicativo do seu banco. Assim que o
        Pix de R$ 1,00 for confirmado, a geração de relatórios fica liberada
        por 15 dias.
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
          {aprovado ? (
            <Ionicons name="checkmark-circle" size={18} color={principal} />
          ) : (
            <ActivityIndicator size="small" color={principal} />
          )}
          <AppText
            variant="regular"
            style={[
              styles.aguardandoTxt,
              { color: aprovado ? principal : muted },
            ]}
          >
            {aprovado
              ? "Pagamento confirmado! Liberando relatórios..."
              : "Aguardando pagamento..."}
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