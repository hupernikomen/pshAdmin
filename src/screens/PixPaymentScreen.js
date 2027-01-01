import { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native";
import { useTheme, useNavigation } from "@react-navigation/native";
import { CircleCheck, Copy } from "lucide-react-native";
import QRCode from "react-native-qrcode-svg";
import { useAppAlert } from "../context/AlertContext";
import { useChurch } from "../context/ChurchContext";
import { APP_CONFIG } from "../constants/appConfig";
import { checkPixPaymentStatus } from "../services/paywallService";
import { formatCurrencyBRL } from "../services/sales/salesFormatting";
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
// Pago confirma o pagamento aprovado, ele grava só `isPremium: true`
// no documento da igreja; o listener em tempo
// real do IgrejaContext atualiza `igrejaAtiva` e a tela volta SOZINHA
// para o relatório após mostrar a confirmação por alguns segundos —
// sem precisar tocar em nenhum botão. Se a liberação demorar mais de
// 60 segundos, a tela avisa o usuário em vez de ficar travada no
// "Aguardando pagamento...".
export default function PixPaymentScreen({ route }) {
  const pixData = route?.params?.dadosPix;
  const paymentId = pixData?.paymentId || null;

  const { activeChurch } = useChurch();
  const { showAlert } = useAppAlert();
  const { colors } = useTheme();
  const navigation = useNavigation();

  const [paymentStatus, setPaymentStatus] = useState(
    pixData?.status || "pending"
  );
  const [released, setReleased] = useState(false);

  const processedRef = useRef(false);
  const releaseTimerRef = useRef(null);
  const backTimerRef = useRef(null);

  // Limpa o timer de retorno automático ao sair da tela, para não
  // navegar depois que o usuário já saiu dela por conta própria.
  useEffect(() => {
    return () => {
      if (backTimerRef.current) {
        clearTimeout(backTimerRef.current);
        backTimerRef.current = null;
      }
    };
  }, []);

  const principal = colors.brand;
  const muted = colors.muted;
  const card = colors.card;
  const bg = colors.background;
  const soft = colors.soft;
  const income = colors.income;
  const text = colors.text;
  const border = colors.border;

  const backToReport = useCallback(() => {
    const state = navigation.getState?.();
    // O Stack agora tem a rota "Drawer" (que envolve as abas) no lugar
    // da antiga "Tabs" — a navegação aninhada vai até a aba Relatório.
    const temDrawer = state?.routeNames?.includes("Drawer");
    if (temDrawer) {
      navigation.navigate("Drawer", {
        screen: "Tabs",
        params: { screen: "Relatório Financeiro" },
      });
    } else if (navigation.canGoBack()) {
      navigation.goBack();
    }
  }, [navigation]);

  // A liberação chega pelo servidor (webhook) e aparece em `igrejaAtiva`
  // pelo listener em tempo real do IgrejaContext. Quando ela chega,
  // mostra a confirmação na própria tela e volta SOZINHA para o
  // relatório após 2,5 segundos — sem precisar tocar em nenhum botão.
  useEffect(() => {
    if (processedRef.current) return;

    // A remoção de anúncios chega pelo servidor (webhook): `isPremium`
    // aparece em `igrejaAtiva` pelo listener.
    if (APP_CONFIG.hasAdsRemoved(activeChurch)) {
      processedRef.current = true;
      if (releaseTimerRef.current) {
        clearTimeout(releaseTimerRef.current);
        releaseTimerRef.current = null;
      }
      setPaymentStatus("approved");
      setReleased(true);
      if (!backTimerRef.current) {
        backTimerRef.current = setTimeout(() => {
          backTimerRef.current = null;
          backToReport();
        }, 2500);
      }
    }
  }, [activeChurch, backToReport]);

  useEffect(() => {
    if (!paymentId || paymentStatus === "approved" || processedRef.current) {
      return;
    }

    let active = true;

    const interval = setInterval(async () => {
      if (!active || processedRef.current) return;

      try {
        const verification = await checkPixPaymentStatus(paymentId);
        if (!active || processedRef.current) return;

        if (verification?.status) {
          setPaymentStatus(verification.status);
        }

        if (verification?.approved) {
          // Pagamento confirmado no Mercado Pago. A liberação é feita
          // pelo servidor (webhook) e chega por aqui pelo listener em
          // tempo real — o efeito acima mostra a confirmação quando
          // `isPremium` for atualizado.
          // Não grava nada no Firestore a partir do app.
          clearInterval(interval);
          setPaymentStatus("approved");

          // Se a liberação do servidor demorar, avisa o usuário em vez
          // de deixar a tela parada no "Aguardando pagamento...".
          releaseTimerRef.current = setTimeout(() => {
            if (!processedRef.current && active) {
              showAlert({
                title: "Pagamento confirmado",
                message:
                  "O pagamento foi confirmado e a remoção de anúncios está sendo processada pelo servidor. Pode levar alguns instantes — volte e tente novamente em seguida.",
                buttons: [
                  {
                    text: "OK",
                    onPress: backToReport,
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
      active = false;
      clearInterval(interval);
      if (releaseTimerRef.current) {
        clearTimeout(releaseTimerRef.current);
        releaseTimerRef.current = null;
      }
    };
  }, [paymentId, paymentStatus, showAlert, backToReport]);

  function copyPixCode() {
    if (!pixData?.qrCode) return;
    try {
      const Clipboard =
        require("react-native").Clipboard ||
        require("@react-native-clipboard/clipboard").default;
      Clipboard.setString(pixData.qrCode);
      showAlert({
        title: "Copiado",
        message: "Código Pix copia e cola copiado.",
        buttons: [{ text: "OK" }],
      });
    } catch (e) {
      console.log("Erro ao copiar:", e);
    }
  }

  const approved = paymentStatus === "approved";
  const churchName = activeChurch?.nome || "Sua igreja";
  const churchInitial = (churchName || "I").charAt(0).toUpperCase();
  const amountText = formatCurrencyBRL(APP_CONFIG.PIX_ADS_AMOUNT);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: bg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <AppText variant="bold" style={[styles.title, { color: text }]}>
        Pague com Pix
      </AppText>

      {/* QR do pagamento, em círculo suave. Outra pessoa escaneia com
          o celular dela; no próprio aparelho o pagamento é pelo botão
          de copiar o código, abaixo. */}
      {pixData?.qrCode ? (
        <View style={styles.qrWrap}>
          <View style={[styles.qrCircle, { backgroundColor: soft }]}>
            <QRCode value={pixData.qrCode} size={148} />
          </View>
        </View>
      ) : null}

      {/* Igreja que recebe o premium + valor em verde. */}
      <View style={styles.payeeRow}>
        <View style={styles.payeeLeft}>
          <View
            style={[styles.churchAvatar, { backgroundColor: principal }]}
          >
            <AppText variant="bold" style={styles.churchInitial}>
              {churchInitial}
            </AppText>
          </View>
          <AppText
            variant="medium"
            style={[styles.churchName, { color: text }]}
            numberOfLines={1}
          >
            {churchName}
          </AppText>
        </View>
        <AppText variant="bold" style={[styles.amount, { color: income }]}>
          {amountText}
        </AppText>
      </View>

      <View style={[styles.divider, { backgroundColor: border }]} />

      <View style={styles.detailRow}>
        <AppText variant="regular" style={[styles.detailLabel, { color: muted }]}>
          Benefício
        </AppText>
        <AppText
          variant="medium"
          style={[styles.detailValue, { color: text }]}
        >
          Premium para sempre
        </AppText>
      </View>
      <View style={[styles.detailRow, styles.detailRowBorder, { borderTopColor: border }]}>
        <AppText variant="regular" style={[styles.detailLabel, { color: muted }]}>
          Pagamento
        </AppText>
        <AppText
          variant="medium"
          style={[styles.detailValue, { color: text }]}
        >
          Único · sem mensalidade
        </AppText>
      </View>
      <View style={[styles.detailRow, styles.detailRowBorder, { borderTopColor: border }]}>
        <AppText variant="regular" style={[styles.detailLabel, { color: muted }]}>
          Valor
        </AppText>
        <AppText
          variant="medium"
          style={[styles.detailValue, { color: text }]}
        >
          {amountText}
        </AppText>
      </View>

      <TouchableOpacity
        style={[styles.copyButton, { backgroundColor: principal }]}
        onPress={copyPixCode}
        activeOpacity={0.85}
      >
        <Copy size={18} color="#fff" strokeWidth={1.75} />
        <AppText variant="bold" style={styles.copyText}>
          Copiar código Pix
        </AppText>
      </TouchableOpacity>

      <View style={styles.loadingRow}>
        {approved ? (
          <CircleCheck size={18} color={principal} strokeWidth={1.75} />
        ) : (
          <ActivityIndicator size="small" color={principal} />
        )}
        <AppText
          variant="regular"
          style={[
            styles.waitingText,
            { color: approved ? principal : muted },
          ]}
        >
          {released
            ? "Pagamento confirmado! Anúncios removidos para sempre. Voltando..."
            : approved
              ? "Pagamento confirmado! Removendo anúncios..."
              : "Aguardando pagamento..."}
        </AppText>
      </View>

      <AppText variant="regular" style={[styles.hint, { color: muted }]}>
        Copie o código e cole no aplicativo do seu banco, ou peça para
        alguém escanear o QR. Assim que o Pix for confirmado, os anúncios
        ficam removidos para sempre.
      </AppText>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingTop: 18,
    paddingBottom: 32,
    paddingHorizontal: 22,
  },
  title: {
    fontSize: 22,
    textAlign: "center",
    marginBottom: 22,
  },
  qrWrap: {
    alignItems: "center",
    marginBottom: 20,
  },
  qrCircle: {
    width: 208,
    height: 208,
    borderRadius: 104,
    alignItems: "center",
    justifyContent: "center",
  },
  payeeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingBottom: 14,
  },
  payeeLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  churchAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    flex: "none",
  },
  churchInitial: {
    color: "#fff",
    fontSize: 16,
  },
  churchName: {
    fontSize: 14.5,
    flex: 1,
  },
  amount: {
    fontSize: 17,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginBottom: 6,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 10,
  },
  detailRowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  detailLabel: {
    fontSize: 13.5,
  },
  detailValue: {
    fontSize: 13.5,
    textAlign: "right",
  },
  copyButton: {
    width: "100%",
    height: 52,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 20,
  },
  copyText: {
    color: "#fff",
    fontSize: 15.5,
  },
  loadingRow: {
    marginTop: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  waitingText: {
    fontSize: 12.5,
  },
  hint: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 14,
  },
});
