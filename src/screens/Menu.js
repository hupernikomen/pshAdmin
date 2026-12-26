/**
 * RESPONSABILIDADE DESTE ARQUIVO (Screen):
 * Tela de Menu Lateral / Gaveta de Opções do App.
 * - Exibe informações da conta do usuário logado (foto, nome, papel na igreja).
 * - Organiza atalhos por hierarquia: financeiro/vendas, gestão da igreja/acessos e conta.
 * - Gerencia o encerramento da sessão do usuário.
 * - Exclusão da igreja (última opção, só para admin) e criação de nova
 *   igreja quando há exclusão agendada — movido da Settings (o Wilson
 *   decidiu que excluir igreja não pertence à tela de configurações).
 */
import { useEffect, useState } from "react";
import {
  View,
  StyleSheet,
  Image,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Modal,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useTheme, useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { PLAN_CONFIG } from "../constants/appConfig";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import { useIgreja } from "../context/IgrejaContext";
import {
  agendarExclusaoIgreja,
  cancelarExclusaoIgreja,
} from "../services/configuracoesService";

const LABELS_PAPEL = {
  admin: "Administrador",
  tesoureiro: "Tesoureiro",
  fiscal: "Conselheiro Fiscal",
};

// Correção 11: o prazo de exclusão tem UMA fonte, `PLAN_CONFIG.DIAS_EXCLUSAO_IGREJA`
// (7 dias). Não há fallback local: se o appConfig não definir, o erro aparece
// em vez de um segundo valor silencioso.
const DIAS_EXCLUSAO = PLAN_CONFIG.DIAS_EXCLUSAO_IGREJA;
const MS_DIAS_EXCLUSAO = DIAS_EXCLUSAO * 24 * 60 * 60 * 1000;

// ATENÇÃO (exclusão por inatividade, correção 9): o "30 dias" dos
// avisos abaixo está em TEXTO DIRETO, sem ler nenhuma constante do
// AppConfig — por decisão do Wilson, o prazo não tem controle no
// appConfig porque nada lá o usaria. A ÚNICA fonte do prazo é
// DIAS_INATIVIDADE_EXCLUSAO em `functions/index.js` (lado do
// servidor, onde a exclusão é executada). Se o prazo no servidor
// mudar um dia, o texto dos avisos precisa ser atualizado junto.

function formatarData(ts) {
  if (!ts) return "—";
  return new Date(ts).toLocaleDateString("pt-BR");
}

export default function MenuScreen() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { user, uid, logout } = useAuth();
  const { showAlert } = useAppAlert();

  const {
    igrejaAtiva,
    igrejasDoUsuario,
    podeEditarFinanceiro,
    getIgrejaId,
    criarIgreja,
    carregarIgrejasDoUsuario,
  } = useIgreja();

  const [processandoExclusao, setProcessandoExclusao] = useState(false);
  const [modalNovaIgreja, setModalNovaIgreja] = useState(false);
  const [nomeNovaIgreja, setNomeNovaIgreja] = useState("");
  const [criandoNovaIgreja, setCriandoNovaIgreja] = useState(false);

  const foto = user?.photoURL || null;
  const nome = user?.displayName || "Conta";
  const isAdmin = igrejaAtiva?.papel === "admin";
  const podeEditar = podeEditarFinanceiro
    ? podeEditarFinanceiro()
    : isAdmin || igrejaAtiva?.papel === "tesoureiro";
  const variasIgrejas = (igrejasDoUsuario || []).length > 1;
  const papelFormatado = igrejaAtiva?.papel
    ? LABELS_PAPEL[igrejaAtiva.papel] || igrejaAtiva.papel
    : "";

  const igrejaId = getIgrejaId?.() || igrejaAtiva?.id || null;
  const exclusaoPrevistaEm = Number(igrejaAtiva?.exclusaoPrevistaEm) || 0;
  const exclusaoAgendada = exclusaoPrevistaEm > 0;

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const placeholder = colors.muted || (dark ? "#666" : "#bbb");
  const bg = colors.background;
  const border = colors.border || (dark ? "#333" : "#ececec");

  useEffect(() => {
    navigation.setOptions({
      headerShown: false,
    });
  }, [navigation]);

  function navegarSaindoDoMenu(rota, params) {
    if (typeof navigation.replace === "function") {
      navigation.replace(rota, params);
      return;
    }
    navigation.navigate(rota, params);
  }

  async function handleLogout() {
    try {
      await logout();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: "Não foi possível sair.",
      });
    }
  }

  function abrirCaixa() {
    const igrejaIdAtual = getIgrejaId?.() || igrejaAtiva?.id || "";
    const igrejaNomeAtual = igrejaAtiva?.nome || "Igreja";
    navegarSaindoDoMenu("Caixa", {
      igrejaId: igrejaIdAtual,
      igrejaNome: igrejaNomeAtual,
    });
  }

  function pedirAgendarExclusao() {
    if (!isAdmin || !igrejaId || processandoExclusao) return;

    const nomeIg = igrejaAtiva?.nome || "esta igreja";
    const prevista = formatarData(Date.now() + MS_DIAS_EXCLUSAO);

    showAlert({
      title: "Agendar exclusão",
      message: `A igreja "${nomeIg}" será excluída permanentemente em ${DIAS_EXCLUSAO} dias (${prevista}).\n\nAté lá você pode cancelar a exclusão. Depois dessa data, todos os dados da igreja serão apagados do servidor (registros, caixinhas, membros, despesas fixas, vendas e QR, projeções e lixeira) e você poderá criar uma nova Igreja.`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Agendar exclusão",
          style: "destructive",
          onPress: agendarExclusao,
        },
      ],
    });
  }

  async function agendarExclusao() {
    if (!igrejaId) return;

    try {
      setProcessandoExclusao(true);
      await agendarExclusaoIgreja(igrejaId, uid);

      if (typeof carregarIgrejasDoUsuario === "function") {
        await carregarIgrejasDoUsuario();
      }

      showAlert({
        title: "Exclusão agendada",
        message: `A igreja será excluída em ${formatarData(
          Date.now() + MS_DIAS_EXCLUSAO
        )}. Você pode cancelar antes disso ou criar uma nova igreja aqui nesta tela.`,
      });
    } catch (e) {
      console.log("Erro agendar exclusão:", e);
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível agendar a exclusão.",
      });
    } finally {
      setProcessandoExclusao(false);
    }
  }

  function pedirCancelarExclusao() {
    if (!isAdmin || !igrejaId || processandoExclusao) return;

    showAlert({
      title: "Cancelar exclusão",
      message:
        "A igreja deixará de estar marcada para exclusão e continuará ativa normalmente.",
      buttons: [
        { text: "Voltar", style: "cancel" },
        {
          text: "Manter igreja",
          onPress: cancelarExclusao,
        },
      ],
    });
  }

  async function cancelarExclusao() {
    if (!igrejaId) return;

    try {
      setProcessandoExclusao(true);
      await cancelarExclusaoIgreja(igrejaId);

      if (typeof carregarIgrejasDoUsuario === "function") {
        await carregarIgrejasDoUsuario();
      }

      showAlert({
        title: "Exclusão cancelada",
        message: "A igreja permanece ativa.",
      });
    } catch (e) {
      console.log("Erro cancelar exclusão:", e);
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível cancelar a exclusão.",
      });
    } finally {
      setProcessandoExclusao(false);
    }
  }

  function abrirModalNovaIgreja() {
    if (!criarIgreja) {
      showAlert({
        title: "Erro",
        message: "Função de criar igreja indisponível.",
      });
      return;
    }
    setNomeNovaIgreja("");
    setModalNovaIgreja(true);
  }

  async function handleConfirmarNovaIgreja() {
    const limpo = String(nomeNovaIgreja || "").trim();
    if (!limpo) {
      showAlert({ title: "Atenção", message: "Informe o nome da nova igreja." });
      return;
    }
    if (!criarIgreja) {
      showAlert({
        title: "Erro",
        message: "Função de criar igreja indisponível.",
      });
      return;
    }
    if (criandoNovaIgreja) return;

    try {
      setCriandoNovaIgreja(true);
      await criarIgreja(limpo);
      setModalNovaIgreja(false);
      setNomeNovaIgreja("");
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível criar a nova igreja.",
      });
    } finally {
      setCriandoNovaIgreja(false);
    }
  }

  return (
    <>
      <View style={[styles.container, { backgroundColor: bg, paddingTop: insets.top }]}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 20 },
          ]}
        >
          <View style={[styles.headerUsuario, { borderBottomColor: border }]}>
            <View style={styles.headerTopRow}>
              <View style={styles.profileRow}>
                <View style={[styles.avatarRing, { borderColor: border }]}>
                  {foto ? (
                    <Image source={{ uri: foto }} style={styles.avatarInner} />
                  ) : (
                    <View
                      style={[
                        styles.avatarInner,
                        styles.avatarFallback,
                        { backgroundColor: principal },
                      ]}
                    >
                      <Ionicons name="person-outline" size={22} color="#fff" />
                    </View>
                  )}
                </View>
                <View style={styles.profileTexts}>
                  <AppText
                    variant="bold"
                    style={[styles.profileName, { color: text }]}
                    numberOfLines={1}
                  >
                    {nome}
                  </AppText>
                  {!!papelFormatado && (
                    <AppText
                      variant="regular"
                      style={[styles.profileRole, { color: muted }]}
                      numberOfLines={1}
                    >
                      {papelFormatado}
                    </AppText>
                  )}
                </View>
              </View>

              <TouchableOpacity
                onPress={() => navigation.goBack()}
                style={[styles.closeBtn, { borderColor: border }]}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close-outline" size={20} color={muted} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.listaContainer}>
            <View style={[styles.card, { backgroundColor: colors.suave }]}>
              <TouchableOpacity
                style={styles.row}
                onPress={() => navegarSaindoDoMenu("Projecao")}
                activeOpacity={0.6}
              >
                <AppText
                  variant="medium"
                  style={[styles.rowTitle, { color: text }]}
                >
                  Projeção de Gastos
                </AppText>
                <Ionicons name="chevron-forward" size={18} color={muted} />
              </TouchableOpacity>

              {podeEditar && (
                <>
                  <View
                    style={[styles.separator, { backgroundColor: border }]}
                  />
                  <TouchableOpacity
                    style={styles.row}
                    onPress={abrirCaixa}
                    activeOpacity={0.6}
                  >
                    <AppText
                      variant="medium"
                      style={[styles.rowTitle, { color: text }]}
                    >
                      Caixa Vendas
                    </AppText>
                    <Ionicons name="chevron-forward" size={18} color={muted} />
                  </TouchableOpacity>
                </>
              )}
            </View>

            <View style={[styles.card, { backgroundColor: colors.suave }]}>
              {variasIgrejas && (
                <TouchableOpacity
                  style={styles.row}
                  onPress={() => navegarSaindoDoMenu("TrocarIgreja")}
                  activeOpacity={0.6}
                >
                  <AppText
                    variant="medium"
                    style={[styles.rowTitle, { color: text }]}
                  >
                    Trocar de Igreja
                  </AppText>
                  <Ionicons name="chevron-forward" size={18} color={muted} />
                </TouchableOpacity>
              )}

              {variasIgrejas && isAdmin && (
                <View
                  style={[styles.separator, { backgroundColor: border }]}
                />
              )}

              {isAdmin && (
                <TouchableOpacity
                  style={styles.row}
                  onPress={() => navegarSaindoDoMenu("Membros")}
                  activeOpacity={0.6}
                >
                  <AppText
                    variant="medium"
                    style={[styles.rowTitle, { color: text }]}
                  >
                    Acessos
                  </AppText>
                  <Ionicons name="chevron-forward" size={18} color={muted} />
                </TouchableOpacity>
              )}

              {(variasIgrejas || isAdmin) && (
                <View
                  style={[styles.separator, { backgroundColor: border }]}
                />
              )}

              <TouchableOpacity
                style={styles.row}
                onPress={() => navegarSaindoDoMenu("Configuracoes")}
                activeOpacity={0.6}
              >
                <AppText
                  variant="medium"
                  style={[styles.rowTitle, { color: text }]}
                >
                  Configurações
                </AppText>
                <Ionicons name="chevron-forward" size={18} color={muted} />
              </TouchableOpacity>
            </View>

            <View style={[styles.card, { backgroundColor: colors.suave }]}>
              <TouchableOpacity
                style={styles.row}
                onPress={handleLogout}
                activeOpacity={0.6}
              >
                <AppText
                  variant="medium"
                  style={[styles.rowTitle, { color: text }]}
                >
                  Sair da conta
                </AppText>
              </TouchableOpacity>
            </View>

            {isAdmin && (
              <>
                <View style={[styles.card, { backgroundColor: colors.suave }]}>
                  {exclusaoAgendada ? (
                    <TouchableOpacity
                      style={[
                        styles.row,
                        processandoExclusao && { opacity: 0.6 },
                      ]}
                      onPress={pedirCancelarExclusao}
                      disabled={processandoExclusao}
                      activeOpacity={0.7}
                    >
                      {processandoExclusao ? (
                        <ActivityIndicator color={principal} />
                      ) : (
                        <AppText
                          variant="medium"
                          style={[styles.rowTitle, { color: principal }]}
                        >
                          Cancelar exclusão
                        </AppText>
                      )}
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[
                        styles.row,
                        processandoExclusao && { opacity: 0.6 },
                      ]}
                      onPress={pedirAgendarExclusao}
                      disabled={processandoExclusao}
                      activeOpacity={0.7}
                    >
                      {processandoExclusao ? (
                        <ActivityIndicator
                          color={colors.negativo || "#C62828"}
                        />
                      ) : (
                        <AppText
                          variant="medium"
                          style={[
                            styles.rowTitle,
                            { color: colors.negativo || "#C62828" },
                          ]}
                        >
                          Excluir igreja
                        </AppText>
                      )}
                    </TouchableOpacity>
                  )}
                </View>

                {exclusaoAgendada ? (
                  <>
                    <AppText
                      variant="regular"
                      style={[styles.desc, { color: muted }]}
                    >
                      A exclusão definitiva está marcada para{" "}
                      {formatarData(exclusaoPrevistaEm)}.
                    </AppText>

                    <TouchableOpacity
                      style={[
                        styles.newChurchBtn,
                        { backgroundColor: principal },
                        (processandoExclusao || criandoNovaIgreja) && {
                          opacity: 0.7,
                        },
                      ]}
                      onPress={abrirModalNovaIgreja}
                      disabled={processandoExclusao || criandoNovaIgreja}
                      activeOpacity={0.85}
                    >
                      <AppText variant="bold" style={styles.newChurchBtnText}>
                        Criar nova igreja
                      </AppText>
                    </TouchableOpacity>
                  </>
                ) : (
                  <AppText
                    variant="regular"
                    style={[styles.desc, { color: muted }]}
                  >
                    A igreja será excluída em 7 dias. Até lá você pode
                    cancelar a exclusão. Depois dessa data, todos os dados da
                    igreja serão apagados do servidor.
                  </AppText>
                )}
              </>
            )}
          </View>
        </ScrollView>
      </View>

      <Modal
        visible={modalNovaIgreja}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!criandoNovaIgreja) setModalNovaIgreja(false);
        }}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => {
            if (!criandoNovaIgreja) setModalNovaIgreja(false);
          }}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ width: "100%", alignItems: "center" }}
          >
            <Pressable
              style={[styles.modalCard, { backgroundColor: colors.card }]}
              onPress={() => { }}
            >
              <AppText
                variant="bold"
                style={[styles.modalTitle, { color: colors.text }]}
              >
                Criar nova igreja
              </AppText>

              <AppText
                variant="regular"
                style={[styles.modalSub, { color: muted }]}
              >
                A igreja atual continuará agendada para exclusão até o prazo
                previsto.
              </AppText>

              <AppText
                variant="regular"
                style={[styles.modalSub, { color: muted }]}
              >
                Atenção: igrejas sem nenhuma movimentação por 30 dias são
                excluídas automaticamente, junto com todos os dados.
              </AppText>

              <AppTextInput
                label="Nome da igreja"
                value={nomeNovaIgreja}
                maxLength={25}
                onChangeText={setNomeNovaIgreja}
                placeholder="Ex.: Igreja Central"
                placeholderTextColor={placeholder}
                autoCapitalize="words"
                editable={!criandoNovaIgreja}
                returnKeyType="done"
                onSubmitEditing={handleConfirmarNovaIgreja}
                containerStyle={[
                  styles.modalAppInput,
                  { backgroundColor: colors.suave },
                ]}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[
                    styles.modalBtnCancel,
                    { backgroundColor: colors.suave },
                  ]}
                  onPress={() => setModalNovaIgreja(false)}
                  disabled={criandoNovaIgreja}
                >
                  <AppText
                    variant="medium"
                    style={[styles.modalBtnCancelText, { color: muted }]}
                  >
                    Cancelar
                  </AppText>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.modalBtnOk,
                    { backgroundColor: principal },
                    criandoNovaIgreja && { opacity: 0.7 },
                  ]}
                  onPress={handleConfirmarNovaIgreja}
                  disabled={criandoNovaIgreja}
                >
                  {criandoNovaIgreja ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <AppText variant="bold" style={styles.modalBtnOkText}>
                      Criar
                    </AppText>
                  )}
                </TouchableOpacity>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { paddingBottom: 30 },
  headerUsuario: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 8,
  },
  headerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    flex: 1,
    marginRight: 12,
  },
  avatarRing: {
    width: 59,
    height: 59,
    borderRadius: 30,
    borderWidth: 4,
    padding: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInner: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  profileTexts: {
    flex: 1,
  },
  profileName: {
    fontSize: 17,
  },
  profileRole: {
    fontSize: 13,
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  listaContainer: {
    paddingHorizontal: 16,
  },
  card: {
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 6,
    marginBottom: 12,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 13,
    gap: 10,
  },
  rowTitle: {
    fontSize: 15,
    flex: 1,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
  },
  desc: {
    fontSize: 13,
    lineHeight: 19,
    marginHorizontal: 4,
    marginBottom: 16,
  },
  newChurchBtn: {
    marginTop: 12,
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  newChurchBtnText: {
    color: "#fff",
    fontSize: 15,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 400,
    borderRadius: 20,
    padding: 18,
  },
  modalTitle: {
    fontSize: 17,
    marginBottom: 6,
  },
  modalSub: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 14,
  },
  modalAppInput: {
    marginBottom: 16,
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
  },
  modalBtnCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  modalBtnCancelText: {
    fontSize: 14,
  },
  modalBtnOk: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  modalBtnOkText: {
    color: "#fff",
    fontSize: 14,
  },
});