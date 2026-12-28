import { View, TouchableOpacity, StyleSheet } from "react-native";
import { useTheme } from "@react-navigation/native";
import { FileText, LinkInterlocked, QrCode } from "lucide-react-native";
import AppText from "./AppText";

// Barra de ações do relatório (Link / QR Code / Visualizar) — isolada
// da tela de Reports para reaproveitar em outros lugares se preciso.
// Mesmo comportamento de antes: Link e QR Code criam uma partilha
// (guarda de 1 link ativo, explicada pelo alerta ao tocar) e ficam
// apagados quando já há um link ativo; o Visualizar gera o PDF e abre
// direto, sem criar partilha e sem consumir a vaga do 1 link.
export default function ReportActions({
  generating = false,
  hasActiveShare = false,
  statusMessage = "",
  onShareLink,
  onShareQr,
  onPreview,
}) {
  const { colors } = useTheme();
  const card = colors.card;
  const hair = colors.border;
  const brand = colors.brand || colors.primary;
  const text = colors.text;

  return (
    <>
      {/* Barra agrupada: Link, QR Code e Visualizar — mesma fileira,
          3 células iguais, ícone acima do rótulo. Link e QR Code
          ficam apagados quando já há um link ativo (ainda clicáveis,
          para o alerta explicar a guarda de 1 link); o Visualizar
          não cria partilha e fica sempre normal. */}
      <View
        style={[
          styles.actionsBar,
          { backgroundColor: card, borderColor: hair },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.actionCell,
            (generating || hasActiveShare) && { opacity: 0.45 },
          ]}
          onPress={onShareLink}
          disabled={generating}
          activeOpacity={0.7}
          accessibilityLabel="Compartilhar por link"
        >
          <LinkInterlocked size={22} color={brand} strokeWidth={1.75} />
          {/* <AppText
            variant="medium"
            style={[styles.actionLabel, { color: brand }]}
          >
            Link
          </AppText> */}
        </TouchableOpacity>

        <View
          style={[styles.actionsDivider, { backgroundColor: hair }]}
        />

        <TouchableOpacity
          style={[
            styles.actionCell,
            (generating || hasActiveShare) && { opacity: 0.45 },
          ]}
          onPress={onShareQr}
          disabled={generating}
          activeOpacity={0.7}
          accessibilityLabel="Compartilhar por QR code"
        >
          <QrCode
            size={22}
            color={text}
           strokeWidth={1.75}
          />
          {/* <AppText
            variant="medium"
            style={[styles.actionLabel, { color: text }]}
          >
            QR Code
          </AppText> */}
        </TouchableOpacity>

        <View
          style={[styles.actionsDivider, { backgroundColor: hair }]}
        />

        <TouchableOpacity
          style={styles.actionCell}
          onPress={onPreview}
          disabled={generating}
          activeOpacity={0.7}
          accessibilityLabel="Visualizar relatório em PDF"
        >
          <FileText size={22} color={text} strokeWidth={1.75} />
          {/* <AppText
            variant="medium"
            style={[styles.actionLabel, { color: text }]}
          >
            Visualizar
          </AppText> */}
        </TouchableOpacity>
      </View>

      {!!statusMessage && (
        <AppText
          variant="regular"
          style={[styles.statusMessage, { color: colors.muted }]}
        >
          {statusMessage}
        </AppText>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  // Barra agrupada de ações (Link / QR Code / Visualizar): um cartão
  // dentro do bloco, 3 células iguais, ícone acima do rótulo, divisores
  // finos entre as células. O fundo é o mesmo `card` do bloco — a borda
  // fina (cor do tema) é o que delimita o grupo.
  actionsBar: {
    flexDirection: "row",
    alignItems: "stretch",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    overflow: "hidden",
  },
  actionCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    gap: 6,
  },
  actionLabel: {
    fontSize: 13,
  },
  actionsDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 12,
  },
  statusMessage: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 12,
    textAlign: "center",
  },
});
