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
import { checarStatusPagamentoPix } from "../services/paywallService";
import AppText from "../componentes/AppText";

// CORREÇÃO 4 — liberação de relatórios só no servidor.
// ------------------------------------------------------
// ANTES: quando o status do Pix virava "aprovado", esta tela chamava
// `salvarLiberacaoRelatorioNaIgreja`, que gravava `relatorioExpiraEm`
// direto no Firestore a partir do celular — sem nenhuma verificação de
// pagamento. Qualquer pessoa podia liberar os relatórios sem pagar.
//
// DEPOIS: a tela só consulta o status do pagamento (`status-pix`) e
// AGUARDA a liberação feita pelo servidor. Quando o webhook do Mercado
// Pago confirma o pagamento aprovado, ele grava `relatorioExpiraEm` no
// documento da igreja; o listener em tempo real do IgrejaContext
// atualiza `igrejaAtiva` e a tela volta SOZINHA para o relatório após
// mostrar a confirmação por alguns segundos — sem precisar tocar em
// nenhum botão. Se a liberação demorar mais de 60 segundos, a tela
// avisa o usuário em vez de ficar travada no "Aguardando pagamento...".
export default function PagamentoPixScreen({ route }) {
  const dadosPix = route?.params?.dadosPix;
  const paymentId = dadosPix?.paymentId || null;

  const { igrejaAtiva } = useIgreja();
  const { showAlert } = useAppAlert();
  const { colors, dark } = useTheme();
  const navigation = useNavigation();

  const [statusPagamento, setStatusPagamento] = useState(
    dadosPix?.status || "pending"
  );
  const [liberado, setLiberado] = useState(false);

  const processadoRef = useRef(false);
  const timerLiberacaoRef = useRef(null);
  const timerVoltarRef = useRef(null);

  // Limpa o timer de retorno automático ao sair da tela, para não
  // navegar depois que o usuário já saiu dela por conta própria.
  useEffect(() => {
    return () => {
      if (timerVoltarRef.current) {
        clearTimeout(timerVoltarRef.current);
        timerVoltarRef.current = null;
      }
    };
  }, []);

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

  // A liberação chega pelo servidor (webhook) e aparece em `igrejaAtiva`
  // pelo listener em tempo real do IgrejaContext. Quando ela chega,
  // mostra a confirmação na própria tela e volta SOZINHA para o
  // relatório após 2,5 segundos — sem precisar tocar em nenhum botão.
  useEffect(() => {
    if (processadoRef.current) return;

    const statusAtual = PLAN_CONFIG.verificarStatusRelatorio(igrejaAtiva);
    if (statusAtual.liberado && statusAtual.modo === "PAGO_ATIVO") {
      processadoRef.current = true;
      if (timerLiberacaoRef.current) {
        clearTimeout(timerLiberacaoRef.current);
        timerLiberacaoRef.current = null;
      }
      setStatusPagamento("approved");
      setLiberado(true);
      if (!timerVoltarRef.current) {
        timerVoltarRef.current = setTimeout(() => {
          timerVoltarRef.current = null;
          voltarParaRelatorio();
        }, 2500);
      }
    }
  }, [igrejaAtiva, voltarParaRelatorio]);

  useEffect(() => {
    if (!paymentId || statusPagamento === "approved" || processadoRef.current) {
      return;
    }

    let ativo = true;

    const intervalo = setInterval(async () => {
      if (!ativo || processadoRef.current) return;

      try {
        const verificacao = await checarStatusPagamentoPix(paymentId);
        if (!ativo || processadoRef.current) return;

        if (verificacao?.status) {
          setStatusPagamento(verificacao.status);
        }

        if (verificacao?.aprovado) {
          // Pagamento confirmado no Mercado Pago. A liberação é feita
          // pelo servidor (webhook) e chega por aqui pelo listener em
          // tempo real — o efeito acima mostra a confirmação quando
          // `relatorioExpiraEm` for atualizado. Não grava nada no
          // Firestore a partir do app.
          clearInterval(intervalo);
          setStatusPagamento("approved");

          // Se a liberação do servidor demorar, avisa o usuário em vez
          // de deixar a tela parada no "Aguardando pagamento...".
          timerLiberacaoRef.current = setTimeout(() => {
            if (!processadoRef.current && ativo) {
              showAlert({
                title: "Pagamento confirmado",
                message:
                  "O pagamento foi confirmado e a liberação está sendo processada pelo servidor. Pode levar alguns instantes — volte ao relatório e tente novamente em seguida.",
                buttons: [
                  {
                    text: "OK",
                    onPress: voltarParaRelatorio,
                  },
                ],
              });
            }
          }, 60000);
        }
      } catch (e) {
        console.log("Erro ao checar status do pagamento Pix:", e);
      }
    }, 3000);

    return () => {
      ativo = false;
      clearInterval(intervalo);
      if (timerLiberacaoRef.current) {
        clearTimeout(timerLiberacaoRef.current);
        timerLiberacaoRef.current = null;
      }
    };
  }, [paymentId, statusPagamento, showAlert, voltarParaRelatorio]);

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
            {liberado
              ? "Pagamento confirmado! Relatórios liberados por 15 dias. Voltando..."
              : aprovado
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
