// src/pages/GerarQrAcesso.js
import { useEffect, useState } from "react";
import {
  View,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  Share,
  Modal,
  Pressable,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useNavigation, useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useIgreja } from "../context/IgrejaContext";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import AppText from "../componentes/AppText";
import ManchaTopo from "../componentes/ManchaTopo";
import { criarQrAcesso12h, revogarQrAcesso } from "../services/qrAcessoService";

const OPCOES_DURACAO = [3, 6, 12, 24];

export default function GerarQrAcesso() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { igrejaAtiva, podeEditarFinanceiro } = useIgreja();
  const { user } = useAuth();
  const { showAlert } = useAppAlert();

  const [duracaoHoras, setDuracaoHoras] = useState(6);
  const [menuDuracaoAberto, setMenuDuracaoAberto] = useState(false);
  const [qrDados, setQrDados] = useState(null);
  const [carregando, setCarregando] = useState(false);

  const principal = colors.principal || colors.primary || "#65C556";
  const muted = colors.muted || (dark ? "#9aa0a6" : "#777");
  const cardBg = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const borderSubtle = colors.suave || (dark ? "#2b2b2b" : "#e8ecef");
  const temPermissao = podeEditarFinanceiro ? podeEditarFinanceiro() : true;

  useEffect(() => {
    navigation.setOptions({ headerShown: false });
  }, [navigation]);

  function handleSelecionarDuracao(horas) {
    setDuracaoHoras(horas);
    setMenuDuracaoAberto(false);
  }

  async function handleGerar() {
    if (!temPermissao) {
      showAlert({
        title: "Sem permissão",
        message: "Apenas Admin ou Tesoureiro podem gerar QR Code de acesso.",
      });
      return;
    }

    if (!igrejaAtiva?.id) {
      showAlert({
        title: "Sem igreja ativa",
        message: "Selecione uma igreja antes de gerar o QR Code.",
      });
      return;
    }

    try {
      setCarregando(true);
      const novo = await criarQrAcesso12h({
        igrejaId: igrejaAtiva.id,
        igrejaNome: igrejaAtiva.nome,
        criadoPorUid: user?.uid,
        criadoPorNome: user?.displayName || user?.email || "Tesouraria",
        rota: "PaginaQr",
        titulo: "Acesso temporário",
        duracaoHoras,
        horasValidade: duracaoHoras,
      });
      setQrDados(novo);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível gerar o QR Code.",
      });
    } finally {
      setCarregando(false);
    }
  }

  function handleConfirmarRevogacao() {
    if (!qrDados?.qrId) return;

    showAlert({
      title: "Desativar QR Code?",
      message:
        "Quem tentar entrar ou continuar usando este código perderá o acesso imediatamente.",
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Desativar",
          style: "destructive",
          onPress: async () => {
            try {
              setCarregando(true);
              await revogarQrAcesso(qrDados.qrId);
              setQrDados(null);
              showAlert({
                title: "QR Code desativado",
                message: "Este QR Code não poderá mais ser usado.",
              });
            } catch {
              showAlert({
                title: "Erro",
                message: "Não foi possível desativar o QR Code.",
              });
            } finally {
              setCarregando(false);
            }
          },
        },
      ],
    });
  }

  async function handleCompartilharInfo() {
    if (!qrDados) return;
    try {
      await Share.share({
        message: `Passe temporário de acesso (${igrejaAtiva?.nome || "Igreja"}) válido até ${horarioLimite}. Abra o app na tela de login, toque em "Entrar com QR Code" e escaneie o código.`,
      });
    } catch {}
  }

  const duracaoAtivaExibicao = qrDados?.duracaoHoras || duracaoHoras;

  const horarioLimite = qrDados?.expiraEm
    ? new Date(qrDados.expiraEm).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  const textoTopoCor = dark ? colors.text : colors.card || "#ffffff";

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ManchaTopo cor={dark ? colors.background : principal} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top, 10) + 8,
            paddingBottom: Math.max(insets.bottom, 20) + 20,
          },
        ]}
      >
        {/* Cabeçalho */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={[
              styles.btnVoltar,
              {
                backgroundColor: dark
                  ? "rgba(255,255,255,0.08)"
                  : "rgba(255,255,255,0.22)",
              },
            ]}
            activeOpacity={0.75}
          >
            <Ionicons name="arrow-back" size={20} color={textoTopoCor} />
          </TouchableOpacity>

          <View style={styles.headerTextos}>
            <AppText
              variant="bold"
              style={[styles.headerTitulo, { color: textoTopoCor }]}
              numberOfLines={1}
            >
              Passe por QR Code
            </AppText>
            <AppText
              variant="light"
              style={[styles.headerSub, { color: textoTopoCor }]}
              numberOfLines={1}
            >
              {igrejaAtiva?.nome || "Igreja ativa"}
            </AppText>
          </View>

          <TouchableOpacity
            onPress={() => setMenuDuracaoAberto(true)}
            style={[
              styles.badgeDuracao,
              {
                backgroundColor: dark
                  ? "rgba(255,255,255,0.08)"
                  : "rgba(255,255,255,0.22)",
              },
            ]}
            activeOpacity={0.75}
          >
            <Ionicons name="time-outline" size={13} color={textoTopoCor} />
            <AppText
              variant="bold"
              style={[styles.badgeDuracaoTexto, { color: textoTopoCor }]}
            >
              {duracaoHoras}h
            </AppText>
            <Ionicons name="chevron-down" size={13} color={textoTopoCor} />
          </TouchableOpacity>
        </View>

        {/* Cartão principal estilo passe */}
        <View
          style={[
            styles.ticketCard,
            { backgroundColor: cardBg, borderColor: borderSubtle },
          ]}
        >
          {/* Status no topo do cartão */}
          <View style={styles.ticketTopo}>
            <View
              style={[
                styles.statusPill,
                {
                  backgroundColor: qrDados
                    ? dark
                      ? "#12261d"
                      : "#ECFDF5"
                    : dark
                    ? "#252525"
                    : "#F3F4F6",
                },
              ]}
            >
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: qrDados ? "#10B981" : muted },
                ]}
              />
              <AppText
                variant="medium"
                style={[
                  styles.statusTexto,
                  { color: qrDados ? "#10B981" : muted },
                ]}
              >
                {qrDados ? "Código ativo para leitura" : "Aguardando geração"}
              </AppText>
            </View>

            {qrDados && (
              <TouchableOpacity
                onPress={handleCompartilharInfo}
                style={[
                  styles.btnIconePequeno,
                  { backgroundColor: dark ? "#252525" : "#F3F4F6" },
                ]}
                activeOpacity={0.75}
              >
                <Ionicons
                  name="share-social-outline"
                  size={17}
                  color={colors.text}
                />
              </TouchableOpacity>
            )}
          </View>

          {/* Área central do QR Code */}
          <View style={styles.qrArea}>
            {carregando ? (
              <View style={styles.estadoCentral}>
                <ActivityIndicator size="large" color={principal} />
                <AppText
                  variant="regular"
                  style={[styles.estadoSub, { color: muted }]}
                >
                  Preparando passe seguro...
                </AppText>
              </View>
            ) : qrDados?.payloadQr ? (
              <>
                <View
                  style={[
                    styles.qrMoldura,
                    { borderColor: principal + "40" },
                  ]}
                >
                  <QRCode value={qrDados.payloadQr} size={196} />
                </View>

                <View style={styles.validadeBox}>
                  <Ionicons
                    name="shield-checkmark-outline"
                    size={15}
                    color={principal}
                  />
                  <AppText
                    variant="medium"
                    style={[styles.validadeTexto, { color: colors.text }]}
                  >
                    Expira em {horarioLimite} ({duracaoAtivaExibicao}h)
                  </AppText>
                </View>
              </>
            ) : (
              <View style={styles.estadoCentral}>
                <View
                  style={[
                    styles.iconPlaceholder,
                    { backgroundColor: dark ? "#142618" : "#F0FDF4" },
                  ]}
                >
                  <Ionicons
                    name="qr-code-outline"
                    size={42}
                    color={principal}
                  />
                </View>
                <AppText
                  variant="bold"
                  style={[styles.estadoTitulo, { color: colors.text }]}
                >
                  Nenhum passe ativo
                </AppText>
                <AppText
                  variant="regular"
                  style={[styles.estadoSub, { color: muted }]}
                >
                  Gere um QR Code de {duracaoHoras}h para permitir que outra
                  pessoa faça lançamentos rápidos sem acessar o restante da
                  tesouraria.
                </AppText>
              </View>
            )}
          </View>

          {/* Linha tracejada estilo bilhete */}
          <View
            style={[
              styles.divisorTracejado,
              { borderColor: borderSubtle },
            ]}
          />

          {/* Regras do acesso */}
          <View style={styles.regrasLista}>
            <View style={styles.regraItem}>
              <View
                style={[
                  styles.regraIcone,
                  { backgroundColor: dark ? "#11221c" : "#F0FDF4" },
                ]}
              >
                <Ionicons
                  name="lock-closed-outline"
                  size={15}
                  color="#10B981"
                />
              </View>
              <AppText
                variant="regular"
                style={[styles.regraTexto, { color: muted }]}
              >
                Acesso restrito apenas à tela de lançamentos rápidos
              </AppText>
            </View>

            <View style={styles.regraItem}>
              <View
                style={[
                  styles.regraIcone,
                  { backgroundColor: dark ? "#111C2E" : "#EFF6FF" },
                ]}
              >
                <Ionicons name="sync-outline" size={15} color="#3B82F6" />
              </View>
              <AppText
                variant="regular"
                style={[styles.regraTexto, { color: muted }]}
              >
                Pode sair e ler o mesmo QR novamente dentro de {duracaoHoras} horas
              </AppText>
            </View>
          </View>
        </View>

        {/* Botões de ação */}
        <TouchableOpacity
          style={[
            styles.btnPrimario,
            { backgroundColor: principal },
            carregando && { opacity: 0.75 },
          ]}
          onPress={handleGerar}
          disabled={carregando}
          activeOpacity={0.85}
        >
          <Ionicons name="qr-code" size={19} color="#fff" />
          <AppText variant="bold" style={styles.btnPrimarioTexto}>
            {qrDados
              ? `Gerar novo QR Code (${duracaoHoras}h)`
              : `Gerar QR Code (${duracaoHoras}h)`}
          </AppText>
        </TouchableOpacity>

        {qrDados && (
          <TouchableOpacity
            style={[
              styles.btnRevogar,
              {
                backgroundColor: dark ? "#2A1515" : "#FEF2F2",
                borderColor: dark ? "#451a1a" : "#FECACA",
              },
            ]}
            onPress={handleConfirmarRevogacao}
            disabled={carregando}
            activeOpacity={0.8}
          >
            <Ionicons name="close-circle-outline" size={18} color="#DC2626" />
            <AppText variant="medium" style={styles.btnRevogarTexto}>
              Desativar QR Code agora
            </AppText>
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* Menu flutuante de duração no header */}
      <Modal
        visible={menuDuracaoAberto}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuDuracaoAberto(false)}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => setMenuDuracaoAberto(false)}
        >
          <View
            style={[
              styles.menuDuracaoBox,
              {
                backgroundColor: cardBg,
                borderColor: borderSubtle,
                top: Math.max(insets.top, 10) + 54,
              },
            ]}
          >
            <AppText
              variant="medium"
              style={[styles.menuDuracaoTitulo, { color: muted }]}
            >
              Validade do QR Code
            </AppText>

            {OPCOES_DURACAO.map((horas, idx) => {
              const selecionada = duracaoHoras === horas;
              return (
                <View key={horas}>
                  {idx > 0 && (
                    <View
                      style={[
                        styles.menuDivider,
                        { backgroundColor: borderSubtle },
                      ]}
                    />
                  )}
                  <TouchableOpacity
                    style={[
                      styles.menuDuracaoItem,
                      selecionada && {
                        backgroundColor: dark ? "#142618" : "#F0FDF4",
                      },
                    ]}
                    onPress={() => handleSelecionarDuracao(horas)}
                    activeOpacity={0.75}
                  >
                    <AppText
                      variant={selecionada ? "bold" : "medium"}
                      style={[
                        styles.menuDuracaoTexto,
                        { color: selecionada ? principal : colors.text },
                      ]}
                    >
                      {horas} horas
                    </AppText>
                    {selecionada && (
                      <Ionicons
                        name="checkmark"
                        size={18}
                        color={principal}
                      />
                    )}
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 16,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 18,
  },
  btnVoltar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTextos: {
    flex: 1,
    minWidth: 0,
  },
  headerTitulo: {
    fontSize: 19,
    letterSpacing: -0.2,
  },
  headerSub: {
    fontSize: 12.5,
    marginTop: 1,
  },
  badgeDuracao: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 11,
  },
  badgeDuracaoTexto: {
    fontSize: 12.5,
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.35)",
  },
  menuDuracaoBox: {
    position: "absolute",
    right: 16,
    width: 175,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 6,
    elevation: 8,
  },
  menuDuracaoTitulo: {
    fontSize: 11.5,
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 4,
  },
  menuDuracaoItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginHorizontal: 4,
    borderRadius: 11,
  },
  menuDuracaoTexto: {
    fontSize: 14,
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 10,
  },
  ticketCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    marginBottom: 16,
    elevation: 2,
  },
  ticketTopo: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusTexto: {
    fontSize: 12,
  },
  btnIconePequeno: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  qrArea: {
    minHeight: 255,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
  },
  qrMoldura: {
    padding: 16,
    borderRadius: 20,
    backgroundColor: "#ffffff",
    borderWidth: 2,
  },
  validadeBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 14,
  },
  validadeTexto: {
    fontSize: 13,
  },
  estadoCentral: {
    alignItems: "center",
    paddingHorizontal: 14,
    gap: 8,
  },
  iconPlaceholder: {
    width: 76,
    height: 76,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  estadoTitulo: {
    fontSize: 16,
  },
  estadoSub: {
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
  },
  divisorTracejado: {
    borderTopWidth: 1,
    borderStyle: "dashed",
    marginVertical: 16,
  },
  regrasLista: {
    gap: 10,
  },
  regraItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  regraIcone: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  regraTexto: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
  },
  btnPrimario: {
    height: 50,
    borderRadius: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  btnPrimarioTexto: {
    color: "#ffffff",
    fontSize: 15,
  },
  btnRevogar: {
    marginTop: 10,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  btnRevogarTexto: {
    color: "#DC2626",
    fontSize: 13.5,
  },
});