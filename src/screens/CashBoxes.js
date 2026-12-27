/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Gestão de Caixinhas e Reservas de Valores.
 * - Lista as caixinhas da igreja ativa (como Reserva de emergência e projetos específicos).
 * - Permite criar novas caixinhas, realizar depósitos (reservas) e retiradas utilizando o caixa livre.
 * - Permite configurar o agendamento mensal (dia e valor) da Reserva de emergência.
 * - Controla permissões de edição e restrições de assinatura (Paywall).
 */
import { useEffect, useState } from "react";
import {
  View,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Modal,
  RefreshControl,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Diamond,
  Plus,
  Trash,
  Wallet,
} from "lucide-react-native";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import AppText from "../componentes/AppText";

import { PLAN_CONFIG } from "../constants/appConfig";
import { checkSubscriptionStatus } from "../utils/subscription";
import { parseNumber } from "../utils/financial";

import {
  useFinancial,
  EMERGENCY_RESERVE_NAME,
} from "../context/FinancialContext";
import { useChurch } from "../context/ChurchContext";

// CORREÇÃO 24 — parser único de valor monetário: delega a `parseNumero`
// (`src/utils/financeiro.js`). A cópia local anterior era idêntica a ele
// em todos os casos testados (milhar com ponto, decimal com vírgula,
// vazio/inválido → 0, negativo, número já numérico); manter o nome local
// evita tocar nos call sites (`salvarConfigEmergencia`, `confirmarModal`).
function parseValue(txt) {
  return parseNumber(txt);
}

export default function CashBoxes() {
  const {
    cashBoxes,
    availableBalance,
    loading,
    setLoading,
    loadCashBoxes,
    createCashBox,
    depositToCashBox,
    withdrawFromCashBox,
    deleteCashBox,
    configureEmergencyReserve,
    currencyFormatter,
  } = useFinancial();

  const { activeChurch, canEditFinances } = useChurch();

  const { showAlert } = useAppAlert();
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const [refreshing, setRefreshing] = useState(false);
  const [openId, setOpenId] = useState(null);

  const [modalVisible, setModalVisible] = useState(false);
  const [modalMode, setModalMode] = useState("criar"); // criar | depositar | retirar
  const [selectedBox, setSelectedBox] = useState(null);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  const [configModalVisible, setConfigModalVisible] = useState(false);
  const [configSelectedBox, setConfigSelectedBox] = useState(null);
  const [configDay, setConfigDay] = useState("");
  const [configMonthlyAmount, setConfigMonthlyAmount] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);

  const canEdit = canEditFinances?.() !== false;

  const principal = colors.brand || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const surface = dark ? "#2a2a2a" : "#f4f5f7";
  const border = colors.border || (dark ? "#333" : "#ececec");

  const danger = dark ? "#FF5252" : "#D32F2F";
  const okGreen = "#4CAF50";
  const warnOrange = "#FF9800";
  const infoBlue = "#60A5FA";
  const iconMuted = dark ? "#9aa0a6" : "#555";
  const tintCard = dark ? "#2c2c2c" : "#f0f0f0";

  const { FREE_LIMITS } = PLAN_CONFIG;
  const subscriptionStatus = checkSubscriptionStatus(activeChurch);
  const isCashBoxesBlocked =
    !FREE_LIMITS?.ALLOWS_CASH_BOXES && !subscriptionStatus.isPremium;

  const lockConfig = PLAN_CONFIG.PREMIUM_LOCK || {};
  const lockIconColor = "#fff";

  useEffect(() => {
    navigation.setOptions({
      title: "Caixinhas",
    });
  }, [navigation]);

  useEffect(() => {
    loadData();
  }, [activeChurch?.id]);

  async function loadData() {
    setLoading(true);
    await loadCashBoxes?.();
    setLoading(false);
  }

  const onRefresh = async () => {
    setRefreshing(true);
    await loadCashBoxes?.();
    setRefreshing(false);
  };

  function openCreate() {
    if (!canEdit) {
      showAlert({
        title: "Conselheiro Fiscal",
        message: "Seu perfil não permite alterar caixinhas.",
      });
      return;
    }

    if (isCashBoxesBlocked) {
      navigation.navigate("Paywall");
      return;
    }

    setModalMode("criar");
    setSelectedBox(null);
    setName("");
    setAmount("");
    setModalVisible(true);
  }

  function openDeposit(cx) {
    if (!canEdit) {
      showAlert({
        title: "Conselheiro Fiscal",
        message: "Seu perfil não permite depositar.",
      });
      return;
    }
    setModalMode("depositar");
    setSelectedBox(cx);
    setName(cx.nome);
    setAmount("");
    setModalVisible(true);
  }

  function openWithdraw(cx) {
    if (!canEdit) {
      showAlert({
        title: "Conselheiro Fiscal",
        message: "Seu perfil não permite retirar.",
      });
      return;
    }
    setModalMode("retirar");
    setSelectedBox(cx);
    setName(cx.nome);
    setAmount("");
    setModalVisible(true);
  }

  function openEmergencyConfig(cx) {
    if (!canEdit) {
      showAlert({
        title: "Conselheiro Fiscal",
        message: "Seu perfil não permite alterar configurações.",
      });
      return;
    }

    setOpenId(null);
    setConfigSelectedBox(cx);
    setConfigDay(cx?.diaReservaEmergencia ? String(cx.diaReservaEmergencia) : "");
    setConfigMonthlyAmount(
      Number(cx?.valorMensalEmergencia) > 0
        ? currencyFormatter.format(Number(cx.valorMensalEmergencia))
        : ""
    );
    setConfigModalVisible(true);
  }

  async function saveEmergencyConfig() {
    const dayNum = parseInt(String(configDay || "").replace(/\D/g, ""), 10);
    const amountNum = parseValue(configMonthlyAmount);

    if (amountNum > 0 && (!dayNum || dayNum < 1 || dayNum > 31)) {
      showAlert({
        title: "Dia inválido",
        message: "Informe um dia do mês entre 1 e 31.",
      });
      return;
    }

    if (dayNum && (dayNum < 1 || dayNum > 31)) {
      showAlert({
        title: "Dia inválido",
        message: "Informe um dia do mês entre 1 e 31.",
      });
      return;
    }

    try {
      setSavingConfig(true);
      await configureEmergencyReserve(
        amountNum > 0 ? dayNum : dayNum || null,
        amountNum
      );
      setConfigModalVisible(false);
      showAlert({
        title: "Agendamento salvo",
        message:
          amountNum > 0 && dayNum
            ? `Todo dia ${dayNum} o app exibirá o lembrete para reservar R$ ${currencyFormatter.format(
              amountNum
            )}.`
            : "Configuração mensal atualizada.",
      });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar a configuração.",
      });
    } finally {
      setSavingConfig(false);
    }
  }

  function confirmDelete(cx) {
    if (!canEdit) {
      showAlert({
        title: "Conselheiro Fiscal",
        message: "Seu perfil não permite excluir.",
      });
      return;
    }

    if (cx.naoExcluir || cx.nome === EMERGENCY_RESERVE_NAME) {
      showAlert({
        title: "Caixinha Protegida",
        message:
          "A Reserva de emergência é uma caixinha padrão do sistema e não pode ser excluída.",
      });
      return;
    }

    showAlert({
      title: "Excluir caixinha",
      message: `Excluir "${cx.nome}"? O valor volta a contar só no caixa livre (não gera lançamento automático).`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteCashBox(cx.id);
            } catch (e) {
              showAlert({
                title: "Erro",
                message: e?.message || "Não foi possível excluir.",
              });
            }
          },
        },
      ],
    });
  }

  async function confirmModal() {
    const amountValue = parseValue(amount);

    try {
      setSaving(true);

      if (modalMode === "criar") {
        const cleanName = String(name || "").trim();
        if (!cleanName) {
          showAlert({
            title: "Atenção",
            message: "Informe o nome da caixinha.",
          });
          return;
        }
        if (amountValue < 0) {
          showAlert({ title: "Atenção", message: "Valor inválido." });
          return;
        }
        if (amountValue > (Number(availableBalance) || 0) + 0.001) {
          showAlert({
            title: "Saldo insuficiente",
            message: `Caixa livre disponível: R$ ${currencyFormatter.format(
              availableBalance || 0
            )}`,
          });
          return;
        }
        await createCashBox(cleanName, amountValue);
      } else if (modalMode === "depositar") {
        if (amountValue <= 0) {
          showAlert({
            title: "Atenção",
            message: "Informe um valor válido.",
          });
          return;
        }
        if (amountValue > (Number(availableBalance) || 0) + 0.001) {
          showAlert({
            title: "Saldo insuficiente",
            message: `Caixa livre disponível: R$ ${currencyFormatter.format(
              availableBalance || 0
            )}`,
          });
          return;
        }
        await depositToCashBox(selectedBox.id, amountValue);
      } else if (modalMode === "retirar") {
        if (amountValue <= 0) {
          showAlert({
            title: "Atenção",
            message: "Informe um valor válido.",
          });
          return;
        }
        if (amountValue > (Number(selectedBox?.valor) || 0) + 0.001) {
          showAlert({
            title: "Saldo insuficiente",
            message: `Na caixinha: R$ ${currencyFormatter.format(selectedBox?.valor || 0)}`,
          });
          return;
        }
        await withdrawFromCashBox(selectedBox.id, amountValue);
      }

      setModalVisible(false);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar.",
      });
    } finally {
      setSaving(false);
    }
  }

  const modalTitleText =
    modalMode === "criar"
      ? "Nova caixinha"
      : modalMode === "depositar"
        ? "Reservar na caixinha"
        : "Retirar da caixinha";

  if (loading && !refreshing) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={cashBoxes || []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[principal]}
            tintColor={principal}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <View style={[styles.emptyIcon, { backgroundColor: card }]}>
              <Wallet size={26} color={muted} strokeWidth={1.75} />
            </View>
            <AppText
              variant="medium"
              style={[styles.emptyTitle, { color: muted }]}
            >
              Nenhuma caixinha
            </AppText>
            <AppText
              variant="regular"
              style={[styles.emptyText, { color: muted }]}
            >
              Reserve valores do caixa livre para ministérios ou projetos.
            </AppText>
            {canEdit && (
              <TouchableOpacity
                style={[
                  styles.emptyButton,
                  {
                    backgroundColor: isCashBoxesBlocked
                      ? dark
                        ? lockConfig.colorDark
                        : lockConfig.colorLight
                      : principal,
                  },
                ]}
                onPress={openCreate}
              >
                {isCashBoxesBlocked && (
                  <Diamond
                    size={lockConfig.size || 14}
                    color={lockIconColor}
                    style={{ marginRight: 6 }}
                    strokeWidth={1.75}
                  />
                )}
                <AppText variant="bold" style={styles.emptyBtnText}>
                  Criar caixinha
                </AppText>
              </TouchableOpacity>
            )}
          </View>
        }
        renderItem={({ item }) => {
          const isEmergencyReserve =
            item.naoExcluir || item.nome === EMERGENCY_RESERVE_NAME;

          const scheduledDay = Number(item.diaReservaEmergencia) || 0;
          const scheduledAmount = Number(item.valorMensalEmergencia) || 0;
          const hasSchedule =
            isEmergencyReserve && scheduledDay >= 1 && scheduledAmount > 0;

          const itemSubtitle = isEmergencyReserve
            ? hasSchedule
              ? `Todo dia ${scheduledDay} · R$ ${currencyFormatter.format(scheduledAmount)}/mês`
              : "Caixinha protegida"
            : "Reservado";

          const actions = [];

          if (canEdit) {
            actions.push(
              {
                key: "reservar",
                icon: ArrowDown,
                label: "Reservar",
                backgroundColor: okGreen,
                onPress: () => openDeposit(item),
              },
              {
                key: "retirar",
                icon: ArrowUp,
                label: "Retirar",
                backgroundColor: warnOrange,
                onPress: () => openWithdraw(item),
              }
            );

            if (isEmergencyReserve) {
              actions.push({
                key: "configurar",
                icon: Calendar,
                label: "Agendar",
                backgroundColor: infoBlue,
                onPress: () => openEmergencyConfig(item),
              });
            } else {
              actions.push({
                key: "excluir",
                icon: Trash,
                label: "Excluir",
                backgroundColor: danger,
                onPress: () => confirmDelete(item),
              });
            }
          }

          return (
            <View style={styles.itemWrapper}>
              <SwipeCard
                icon={Wallet}
                iconColor={iconMuted}
                tint={tintCard}
                title={item.nome}
                subtitle={itemSubtitle}
                value={`R$ ${currencyFormatter.format(item.valor || 0)}`}
                actions={actions}
                open={openId === item.id}
                onOpenChange={(isOpen) => setOpenId(isOpen ? item.id : null)}
              />


            </View>
          );
        }}
        ItemSeparatorComponent={() => <View style={{ height: 4 }} />}
        ListFooterComponent={<View style={{ height: 100 }} />}
      />

      {canEdit && (cashBoxes || []).length > 0 && (
        <TouchableOpacity
          style={[
            styles.fab,
            {
              backgroundColor: isCashBoxesBlocked
                ? dark
                  ? lockConfig.colorDark
                  : lockConfig.colorLight
                : principal,
            },
          ]}
          onPress={openCreate}
          activeOpacity={0.85}
        >
          {isCashBoxesBlocked ? (
            <Diamond
              size={lockConfig.size || 14}
              color={lockIconColor}
              strokeWidth={1.75}
            />
          ) : (
            <Plus size={22} color="#fff" strokeWidth={1.75} />
          )}
          <AppText variant="bold" style={styles.fabText}>
            Nova caixinha
          </AppText>
        </TouchableOpacity>
      )}

      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <Pressable
          style={styles.overlay}
          onPress={() => setModalVisible(false)}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ width: "100%", alignItems: "center" }}
          >
            <Pressable
              style={[styles.modal, { backgroundColor: card }]}
              onPress={() => { }}
            >
              <AppText variant="bold" style={[styles.modalTitle, { color: text }]}>
                {modalTitleText}
              </AppText>

              {modalMode === "criar" && (
                <>
                  <AppText variant="regular" style={[styles.label, { color: muted }]}>
                    Nome
                  </AppText>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: surface,
                        color: text,
                        borderColor: border,
                      },
                    ]}
                    value={name}
                    onChangeText={setName}
                    placeholder="Ex: Missões, Jovens..."
                    placeholderTextColor={muted}
                  />
                </>
              )}

              {modalMode !== "criar" && (
                <AppText variant="regular" style={[styles.modalSub, { color: muted }]}>
                  {selectedBox?.nome}
                </AppText>
              )}

              <AppText variant="regular" style={[styles.label, { color: muted }]}>
                {modalMode === "retirar" ? "Valor a retirar" : "Valor"}
              </AppText>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: surface,
                    color: text,
                    borderColor: border,
                  },
                ]}
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder="0,00"
                placeholderTextColor={muted}
              />

              {modalMode !== "retirar" && (
                <AppText variant="regular" style={[styles.hint, { color: muted }]}>
                  Disponível no caixa livre: R${" "}
                  {currencyFormatter.format(availableBalance || 0)}
                </AppText>
              )}
              {modalMode === "retirar" && (
                <AppText variant="regular" style={[styles.hint, { color: muted }]}>
                  Na caixinha: R$ {currencyFormatter.format(selectedBox?.valor || 0)}
                </AppText>
              )}

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.btnCancel, { backgroundColor: surface }]}
                  onPress={() => setModalVisible(false)}
                >
                  <AppText
                    variant="medium"
                    style={[styles.btnCancelText, { color: muted }]}
                  >
                    Cancelar
                  </AppText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.btnOk,
                    { backgroundColor: principal },
                    saving && { opacity: 0.7 },
                  ]}
                  onPress={confirmModal}
                  disabled={saving}
                >
                  <AppText variant="bold" style={styles.btnOkText}>
                    {saving ? "Salvando..." : "Confirmar"}
                  </AppText>
                </TouchableOpacity>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>

      <Modal
        visible={configModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setConfigModalVisible(false)}
      >
        <Pressable
          style={styles.overlay}
          onPress={() => setConfigModalVisible(false)}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ width: "100%", alignItems: "center" }}
          >
            <Pressable
              style={[styles.modal, { backgroundColor: card }]}
              onPress={() => { }}
            >
              <AppText variant="bold" style={[styles.modalTitle, { color: text }]}>
                Reserva mensal de emergência
              </AppText>

              <AppText variant="regular" style={[styles.modalSub, { color: muted }]}>
                {configSelectedBox?.nome || EMERGENCY_RESERVE_NAME}
              </AppText>

              <AppText variant="regular" style={[styles.label, { color: muted }]}>
                Dia do mês (1 a 31)
              </AppText>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: surface,
                    color: text,
                    borderColor: border,
                  },
                ]}
                value={configDay}
                onChangeText={(txt) =>
                  setConfigDay(txt.replace(/\D/g, "").slice(0, 2))
                }
                keyboardType="number-pad"
                placeholder="Ex: 10"
                placeholderTextColor={muted}
                maxLength={2}
              />

              <AppText variant="regular" style={[styles.label, { color: muted }]}>
                Valor mensal a guardar
              </AppText>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: surface,
                    color: text,
                    borderColor: border,
                  },
                ]}
                value={configMonthlyAmount}
                onChangeText={setConfigMonthlyAmount}
                keyboardType="decimal-pad"
                placeholder="0,00"
                placeholderTextColor={muted}
              />

              <AppText variant="regular" style={[styles.hint, { color: muted }]}>
                No dia agendado, um card aparecerá no início para reservar ou desistir.
              </AppText>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.btnCancel, { backgroundColor: surface }]}
                  onPress={() => setConfigModalVisible(false)}
                >
                  <AppText
                    variant="medium"
                    style={[styles.btnCancelText, { color: muted }]}
                  >
                    Cancelar
                  </AppText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.btnOk,
                    { backgroundColor: principal },
                    savingConfig && { opacity: 0.7 },
                  ]}
                  onPress={saveEmergencyConfig}
                  disabled={savingConfig}
                >
                  <AppText variant="bold" style={styles.btnOkText}>
                    {savingConfig ? "Salvando..." : "Salvar"}
                  </AppText>
                </TouchableOpacity>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: 14, paddingHorizontal: 14 },
  list: { paddingBottom: 20 },
  itemWrapper: {
    marginBottom: 4,
  },
  emptyState: {
    marginTop: 48,
    alignItems: "center",
    paddingHorizontal: 24,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    marginTop: 14,
    fontSize: 16,
  },
  emptyText: {
    marginTop: 6,
    fontSize: 13,
    textAlign: "center",
  },
  emptyButton: {
    marginTop: 16,
    flexDirection: "row",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  emptyBtnText: {
    color: "#fff",
    fontSize: 14,
  },
  fab: {
    position: "absolute",
    bottom: 24,
    left: 18,
    right: 18,
    height: 52,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  fabText: {
    color: "#fff",
    fontSize: 15,
  },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modal: {
    width: "100%",
    maxWidth: 400,
    borderRadius: 20,
    padding: 18,
  },
  modalTitle: {
    fontSize: 17,
    marginBottom: 12,
  },
  modalSub: {
    fontSize: 13,
    marginBottom: 10,
  },
  label: {
    fontSize: 12,
    marginBottom: "4%",
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: "Roboto-Regular",
    marginBottom: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  hint: {
    fontSize: 12,
    marginBottom: 12,
  },
  modalActions: { flexDirection: "row", gap: 10 },
  btnCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  btnCancelText: {
    fontSize: 14,
  },
  btnOk: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  btnOkText: {
    fontSize: 14,
    color: "#fff",
  },
});