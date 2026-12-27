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
import { ChevronRight, User, X } from "lucide-react-native";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { PLAN_CONFIG } from "../constants/appConfig";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import { useChurch } from "../context/ChurchContext";
import {
  scheduleChurchDeletion,
  cancelChurchDeletion,
} from "../services/settingsService";

const ROLE_LABELS = {
  admin: "Administrador",
  tesoureiro: "Tesoureiro",
  fiscal: "Conselheiro Fiscal",
};

// Correção 11: o prazo de exclusão tem UMA fonte, `PLAN_CONFIG.DIAS_EXCLUSAO_IGREJA`
// (7 dias). Não há fallback local: se o appConfig não definir, o erro aparece
// em vez de um segundo valor silencioso.
const DELETION_DAYS = PLAN_CONFIG.CHURCH_DELETION_DAYS;
const DELETION_MS = DELETION_DAYS * 24 * 60 * 60 * 1000;

// ATENÇÃO (exclusão por inatividade, correção 9): o "30 dias" dos
// avisos abaixo está em TEXTO DIRETO, sem ler nenhuma constante do
// AppConfig — por decisão do Wilson, o prazo não tem controle no
// appConfig porque nada lá o usaria. A ÚNICA fonte do prazo é
// DIAS_INATIVIDADE_EXCLUSAO em `functions/index.js` (lado do
// servidor, onde a exclusão é executada). Se o prazo no servidor
// mudar um dia, o texto dos avisos precisa ser atualizado junto.

function formatDate(ts) {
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
    activeChurch,
    userChurches,
    canEditFinances,
    getChurchId,
    createChurch,
    loadUserChurches,
  } = useChurch();

  const [processingDeletion, setProcessingDeletion] = useState(false);
  const [newChurchModalOpen, setNewChurchModalOpen] = useState(false);
  const [newChurchName, setNewChurchName] = useState("");
  const [creatingNewChurch, setCreatingNewChurch] = useState(false);

  const photo = user?.photoURL || null;
  const name = user?.displayName || "Conta";
  const isAdmin = activeChurch?.papel === "admin";
  const canEdit = canEditFinances
    ? canEditFinances()
    : isAdmin || activeChurch?.papel === "tesoureiro";
  const multipleChurches = (userChurches || []).length > 1;
  const formattedRole = activeChurch?.papel
    ? ROLE_LABELS[activeChurch.papel] || activeChurch.papel
    : "";

  const churchId = getChurchId?.() || activeChurch?.id || null;
  const deletionScheduledAt = Number(activeChurch?.exclusaoPrevistaEm) || 0;
  const deletionScheduled = deletionScheduledAt > 0;

  const principal = colors.brand || colors.primary || "#65C556";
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

  function navigateFromMenu(rota, params) {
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

  function openCashRegister() {
    const currentChurchId = getChurchId?.() || activeChurch?.id || "";
    const currentChurchName = activeChurch?.nome || "Igreja";
    navigateFromMenu("Caixa", {
      igrejaId: currentChurchId,
      igrejaNome: currentChurchName,
    });
  }

  function requestScheduleDeletion() {
    if (!isAdmin || !churchId || processingDeletion) return;

    const churchName = activeChurch?.nome || "esta igreja";
    const scheduledDate = formatDate(Date.now() + DELETION_MS);

    showAlert({
      title: "Agendar exclusão",
      message: `A igreja "${churchName}" será excluída permanentemente em ${DELETION_DAYS} dias (${scheduledDate}).\n\nAté lá você pode cancelar a exclusão. Depois dessa data, todos os dados da igreja serão apagados do servidor (registros, caixinhas, membros, despesas fixas, vendas e QR, projeções e lixeira) e você poderá criar uma nova Igreja.`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Agendar exclusão",
          style: "destructive",
          onPress: scheduleDeletion,
        },
      ],
    });
  }

  async function scheduleDeletion() {
    if (!churchId) return;

    try {
      setProcessingDeletion(true);
      await scheduleChurchDeletion(churchId, uid);

      if (typeof loadUserChurches === "function") {
        await loadUserChurches();
      }

      showAlert({
        title: "Exclusão agendada",
        message: `A igreja será excluída em ${formatDate(
          Date.now() + DELETION_MS
        )}. Você pode cancelar antes disso ou criar uma nova igreja aqui nesta tela.`,
      });
    } catch (e) {
      console.log("Erro agendar exclusão:", e);
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível agendar a exclusão.",
      });
    } finally {
      setProcessingDeletion(false);
    }
  }

  function requestCancelDeletion() {
    if (!isAdmin || !churchId || processingDeletion) return;

    showAlert({
      title: "Cancelar exclusão",
      message:
        "A igreja deixará de estar marcada para exclusão e continuará ativa normalmente.",
      buttons: [
        { text: "Voltar", style: "cancel" },
        {
          text: "Manter igreja",
          onPress: cancelDeletion,
        },
      ],
    });
  }

  async function cancelDeletion() {
    if (!churchId) return;

    try {
      setProcessingDeletion(true);
      await cancelChurchDeletion(churchId);

      if (typeof loadUserChurches === "function") {
        await loadUserChurches();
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
      setProcessingDeletion(false);
    }
  }

  function openNewChurchModal() {
    if (!createChurch) {
      showAlert({
        title: "Erro",
        message: "Função de criar igreja indisponível.",
      });
      return;
    }
    setNewChurchName("");
    setNewChurchModalOpen(true);
  }

  async function handleConfirmNewChurch() {
    const cleanName = String(newChurchName || "").trim();
    if (!cleanName) {
      showAlert({ title: "Atenção", message: "Informe o nome da nova igreja." });
      return;
    }
    if (!createChurch) {
      showAlert({
        title: "Erro",
        message: "Função de criar igreja indisponível.",
      });
      return;
    }
    if (creatingNewChurch) return;

    try {
      setCreatingNewChurch(true);
      await createChurch(cleanName);
      setNewChurchModalOpen(false);
      setNewChurchName("");
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível criar a nova igreja.",
      });
    } finally {
      setCreatingNewChurch(false);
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
          <View style={[styles.userHeader, { borderBottomColor: border }]}>
            <View style={styles.headerTopRow}>
              <View style={styles.profileRow}>
                <View style={[styles.avatarRing, { borderColor: border }]}>
                  {photo ? (
                    <Image source={{ uri: photo }} style={styles.avatarInner} />
                  ) : (
                    <View
                      style={[
                        styles.avatarInner,
                        styles.avatarFallback,
                        { backgroundColor: principal },
                      ]}
                    >
                      <User size={22} color="#fff" strokeWidth={1.75} />
                    </View>
                  )}
                </View>
                <View style={styles.profileTexts}>
                  <AppText
                    variant="bold"
                    style={[styles.profileName, { color: text }]}
                    numberOfLines={1}
                  >
                    {name}
                  </AppText>
                  {!!formattedRole && (
                    <AppText
                      variant="regular"
                      style={[styles.profileRole, { color: muted }]}
                      numberOfLines={1}
                    >
                      {formattedRole}
                    </AppText>
                  )}
                </View>
              </View>

              <TouchableOpacity
                onPress={() => navigation.goBack()}
                style={[styles.closeButton, { borderColor: border }]}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <X size={20} color={muted} strokeWidth={1.75} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.listContainer}>
            <View style={[styles.card, { backgroundColor: colors.soft }]}>
              <TouchableOpacity
                style={styles.row}
                onPress={() => navigateFromMenu("Projecao")}
                activeOpacity={0.6}
              >
                <AppText
                  variant="medium"
                  style={[styles.rowTitle, { color: text }]}
                >
                  Projeção de Gastos
                </AppText>
                <ChevronRight size={18} color={muted} strokeWidth={1.75} />
              </TouchableOpacity>

              {canEdit && (
                <>
                  <View
                    style={[styles.separator, { backgroundColor: border }]}
                  />
                  <TouchableOpacity
                    style={styles.row}
                    onPress={openCashRegister}
                    activeOpacity={0.6}
                  >
                    <AppText
                      variant="medium"
                      style={[styles.rowTitle, { color: text }]}
                    >
                      Caixa Vendas
                    </AppText>
                    <ChevronRight size={18} color={muted} strokeWidth={1.75} />
                  </TouchableOpacity>
                </>
              )}
            </View>

            <View style={[styles.card, { backgroundColor: colors.soft }]}>
              {multipleChurches && (
                <TouchableOpacity
                  style={styles.row}
                  onPress={() => navigateFromMenu("TrocarIgreja")}
                  activeOpacity={0.6}
                >
                  <AppText
                    variant="medium"
                    style={[styles.rowTitle, { color: text }]}
                  >
                    Trocar de Igreja
                  </AppText>
                  <ChevronRight size={18} color={muted} strokeWidth={1.75} />
                </TouchableOpacity>
              )}

              {multipleChurches && isAdmin && (
                <View
                  style={[styles.separator, { backgroundColor: border }]}
                />
              )}

              {isAdmin && (
                <TouchableOpacity
                  style={styles.row}
                  onPress={() => navigateFromMenu("Membros")}
                  activeOpacity={0.6}
                >
                  <AppText
                    variant="medium"
                    style={[styles.rowTitle, { color: text }]}
                  >
                    Acessos
                  </AppText>
                  <ChevronRight size={18} color={muted} strokeWidth={1.75} />
                </TouchableOpacity>
              )}

              {(multipleChurches || isAdmin) && (
                <View
                  style={[styles.separator, { backgroundColor: border }]}
                />
              )}

              <TouchableOpacity
                style={styles.row}
                onPress={() => navigateFromMenu("Configuracoes")}
                activeOpacity={0.6}
              >
                <AppText
                  variant="medium"
                  style={[styles.rowTitle, { color: text }]}
                >
                  Configurações
                </AppText>
                <ChevronRight size={18} color={muted} strokeWidth={1.75} />
              </TouchableOpacity>
            </View>

            <View style={[styles.card, { backgroundColor: colors.soft }]}>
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
                <View style={[styles.card, { backgroundColor: colors.soft }]}>
                  {deletionScheduled ? (
                    <TouchableOpacity
                      style={[
                        styles.row,
                        processingDeletion && { opacity: 0.6 },
                      ]}
                      onPress={requestCancelDeletion}
                      disabled={processingDeletion}
                      activeOpacity={0.7}
                    >
                      {processingDeletion ? (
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
                        processingDeletion && { opacity: 0.6 },
                      ]}
                      onPress={requestScheduleDeletion}
                      disabled={processingDeletion}
                      activeOpacity={0.7}
                    >
                      {processingDeletion ? (
                        <ActivityIndicator
                          color={colors.negative || "#C62828"}
                        />
                      ) : (
                        <AppText
                          variant="medium"
                          style={[
                            styles.rowTitle,
                            { color: colors.negative || "#C62828" },
                          ]}
                        >
                          Excluir igreja
                        </AppText>
                      )}
                    </TouchableOpacity>
                  )}
                </View>

                {deletionScheduled && (
                  <>
                    <AppText
                      variant="regular"
                      style={[styles.description, { color: muted }]}
                    >
                      A exclusão definitiva está marcada para{" "}
                      {formatDate(deletionScheduledAt)}.
                    </AppText>

                    <TouchableOpacity
                      style={[
                        styles.newChurchButton,
                        { backgroundColor: principal },
                        (processingDeletion || creatingNewChurch) && {
                          opacity: 0.7,
                        },
                      ]}
                      onPress={openNewChurchModal}
                      disabled={processingDeletion || creatingNewChurch}
                      activeOpacity={0.85}
                    >
                      <AppText variant="bold" style={styles.newChurchButtonText}>
                        Criar nova igreja
                      </AppText>
                    </TouchableOpacity>
                  </>
                )}
              </>
            )}
          </View>
        </ScrollView>
      </View>

      <Modal
        visible={newChurchModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!creatingNewChurch) setNewChurchModalOpen(false);
        }}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => {
            if (!creatingNewChurch) setNewChurchModalOpen(false);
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
                value={newChurchName}
                maxLength={25}
                onChangeText={setNewChurchName}
                placeholder="Ex.: Igreja Central"
                placeholderTextColor={placeholder}
                autoCapitalize="words"
                editable={!creatingNewChurch}
                returnKeyType="done"
                onSubmitEditing={handleConfirmNewChurch}
                containerStyle={[
                  styles.modalAppInput,
                  { backgroundColor: colors.soft },
                ]}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[
                    styles.modalBtnCancel,
                    { backgroundColor: colors.soft },
                  ]}
                  onPress={() => setNewChurchModalOpen(false)}
                  disabled={creatingNewChurch}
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
                    creatingNewChurch && { opacity: 0.7 },
                  ]}
                  onPress={handleConfirmNewChurch}
                  disabled={creatingNewChurch}
                >
                  {creatingNewChurch ? (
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
  userHeader: {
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
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  listContainer: {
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
  description: {
    fontSize: 13,
    lineHeight: 19,
    marginHorizontal: 4,
    marginBottom: 16,
  },
  newChurchButton: {
    marginTop: 12,
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  newChurchButtonText: {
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