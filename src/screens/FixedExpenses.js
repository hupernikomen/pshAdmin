import { useCallback, useEffect, useState } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Modal,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
} from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import {
  Calendar,
  CircleCheck,
  Pencil,
  Plus,
  Trash,
  X,
} from "lucide-react-native";

import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import AppPicker from "../componentes/AppPicker";
import SwipeCard from "../componentes/SwipeCard";
import Load from "../componentes/Load";

import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { useChurch } from "../context/ChurchContext";
import { useFinancial } from "../context/FinancialContext";
import { MINISTRIES } from "../constants/ministries";

import {
  createFixedExpense,
  updateFixedExpense,
  deleteFixedExpense,
  enrichFixedExpense,
  parseFixedAmount,
  normalizeDueDay,
} from "../services/fixedExpensesService";

const VALUE_TYPE_OPTIONS = [
  { label: "Valor fixo", value: "fixo" },
  { label: "Valor variável", value: "variavel" },
];

const MINISTRY_OPTIONS = (MINISTRIES || []).map((m) => ({
  label: m,
  value: m,
}));

function formatDaysText(dias) {
  if (dias === 0) return "Vence hoje";
  if (dias === 1) return "Vence amanhã";
  return `Vence em ${dias} dias`;
}

export default function FixedExpenses() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();

  const { uid } = useAuth();
  const { showAlert } = useAppAlert();
  const { getChurchId, canEditFinances, activeChurch } = useChurch();
  const {
    fixedExpenses: items,
    financeData,
    loadFixedExpenses,
    financesReady,
  } = useFinancial();

  const principal = colors.brand || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const bg = colors.background;
  const placeholder = dark ? "#656565ff" : "#b7babcff";
  const danger = colors.negative || colors.expense || "#DC2626";
  const fixedIcon = "#F59E0B";
  const fixedTint = dark ? "#281D10" : "#FFFBEB";

  const churchId = getChurchId?.() || activeChurch?.id || null;
  const canEdit = canEditFinances?.() !== false;

  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [openId, setOpenId] = useState(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [name, setName] = useState("");
  const [valueType, setValueType] = useState("fixo");
  const [fixedAmount, setFixedAmount] = useState("");
  const [dueDay, setDueDay] = useState("10");
  const [ministry, setMinistry] = useState("");
  const [notes, setNotes] = useState("");

  const isVariable = valueType === "variavel";

  const reloadContext = useCallback(async () => {
    if (!churchId) return;
    try {
      await loadFixedExpenses?.(financeData);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível carregar as despesas fixas.",
      });
    }
  }, [churchId, loadFixedExpenses, financeData, showAlert]);

  useEffect(() => {
    const unsubscribe = navigation.addListener("focus", () => {
      reloadContext().catch(() => {});
    });
    return unsubscribe;
  }, [navigation, reloadContext]);

  async function onRefresh() {
    setRefreshing(true);
    await reloadContext();
    setRefreshing(false);
  }

  function openNewModal() {
    if (!canEdit) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil é de Conselheiro Fiscal nesta igreja.",
      });
      return;
    }
    setEditingId(null);
    setName("");
    setValueType("fixo");
    setFixedAmount("");
    setDueDay("10");
    setMinistry("");
    setNotes("");
    setModalOpen(true);
  }

  function openEditModal(item) {
    if (!canEdit) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil é de Conselheiro Fiscal nesta igreja.",
      });
      return;
    }
    const isVariable = Boolean(item.valorVariavel);

    setEditingId(item.id);
    setName(item.nome || "");
    setValueType(isVariable ? "variavel" : "fixo");
    setFixedAmount(
      !isVariable && item.valorFixo != null
        ? String(item.valorFixo).replace(".", ",")
        : ""
    );
    setDueDay(String(item.diaVencimento || 10));
    setMinistry(item.ministerio || "");
    setNotes(item.observacao || "");
    setModalOpen(true);
  }

  function handleSelectValueType(novoTipo) {
    if (!novoTipo) return;
    setValueType(novoTipo);
    if (novoTipo === "variavel") {
      setFixedAmount("");
    }
  }

  async function handleSave() {
    if (!churchId) {
      showAlert({ title: "Atenção", message: "Nenhuma igreja selecionada." });
      return;
    }
    const cleanName = name.trim();
    const amountNum = isVariable ? 0 : parseFixedAmount(fixedAmount);
    const dayNum = parseInt(dueDay, 10);

    if (!cleanName) {
      showAlert({
        title: "Atenção",
        message: "Informe o nome padrão da despesa.",
      });
      return;
    }
    if (!isVariable && !(amountNum > 0)) {
      showAlert({
        title: "Atenção",
        message:
          "Informe um valor fixo maior que zero ou selecione Valor variável.",
      });
      return;
    }
    if (!Number.isFinite(dayNum) || dayNum < 1 || dayNum > 31) {
      showAlert({
        title: "Atenção",
        message: "Informe um dia de vencimento entre 1 e 31.",
      });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        igrejaId: churchId,
        idUsuario: uid,
        nome: cleanName,
        valorVariavel: isVariable,
        valorFixo: amountNum,
        diaVencimento: normalizeDueDay(dayNum),
        categoriaBem: "fixa",
        despesaFixa: true,
        ministerio: ministry,
        observacao: notes,
      };

      if (editingId) {
        await updateFixedExpense(editingId, payload);
      } else {
        await createFixedExpense(payload);
      }

      setModalOpen(false);
      await reloadContext();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar a despesa fixa.",
      });
    } finally {
      setSaving(false);
    }
  }

  function confirmDelete(item) {
    if (!canEdit) return;
    showAlert({
      title: "Excluir despesa fixa",
      message: `Deseja remover "${item.nome}"?`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteFixedExpense(item.id);
              await reloadContext();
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

  function handleRegisterPayment(item) {
    const isVariable = Boolean(item?.valorVariavel);
    const amountNum = isVariable
      ? 0
      : parseFixedAmount(item?.valorFixo ?? item?.valor ?? 0);

    setOpenId(null);

    navigation.navigate("Registro", {
      preencherGasto: {
        tipoMovimento: "saida",
        tipo: "À vista",
        condicaoPagamento: "À vista",
        valorVariavel: isVariable,
        categoriaBem: "fixa",
        despesaFixa: true,
        despesaFixaId: item?.id || null,
        descricao: item?.nome || "Despesa fixa",
        ministerio: item?.ministerio || "",
        valor: amountNum,
        valorPrevisto: amountNum,
        observacao: item?.observacao || "",
        data: new Date().getTime(),
      },
    });
  }

  if (!financesReady && !refreshing) return <Load />;

  const bottomPadding = 12;
  const now = new Date();
  const itemList = (items || []).map((item) =>
    enrichFixedExpense(item, now, financeData || [])
  );

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom: canEdit ? bottomPadding + 68 : bottomPadding + 24,
          },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[principal]}
            tintColor={principal}
          />
        }
      >
        {itemList.length === 0 ? (
          <View style={styles.emptyState}>
            <View style={[styles.emptyIcon, { backgroundColor: card }]}>
              <Calendar size={28} color={muted} strokeWidth={1.75} />
            </View>
            <AppText
              variant="medium"
              style={[styles.emptyTitle, { color: text }]}
            >
              Nenhuma despesa fixa cadastrada
            </AppText>
            <AppText
              variant="regular"
              style={[styles.emptySubtitle, { color: muted }]}
            >
              Cadastre despesas recorrentes com valor fixo ou variável e dia de
              vencimento.
            </AppText>
          </View>
        ) : (
          itemList.map((item) => {
            const isVariable = Boolean(item.valorVariavel);

            const dueStr = item.proximoVencimentoDate
              ? new Date(item.proximoVencimentoDate).toLocaleDateString("pt-BR")
              : `Dia ${item.diaVencimento}`;

            const statusText = `${dueStr} (${formatDaysText(
              item.diasRestantes
            )})`;

            const subtitle = [
              statusText,
              isVariable ? "Valor variável" : null,
              item.observacao ? String(item.observacao).trim() : null,
            ]
              .filter(Boolean)
              .join(" · ");

            const actions = canEdit
              ? [
                  {
                    key: "pagar",
                    label: "Registrar",
                    icon: CircleCheck,
                    backgroundColor: principal,
                    onPress: () => handleRegisterPayment(item),
                  },
                  {
                    key: "edit",
                    label: "Editar",
                    icon: Pencil,
                    backgroundColor: "#1976D2",
                    onPress: () => openEditModal(item),
                  },
                  {
                    key: "delete",
                    label: "Excluir",
                    icon: Trash,
                    backgroundColor: danger,
                    onPress: () => confirmDelete(item),
                  },
                ]
              : [];

            return (
              <SwipeCard
                key={item.id}
                canEdit={canEdit}
                icon={Calendar}
                iconColor={fixedIcon}
                tint={fixedTint}
                title={item.nome}
                subtitle={subtitle}
                value={isVariable ? "Variável" : Number(item.valorFixo) || 0}
                valueVariant={isVariable ? "texto" : "moeda"}
                actions={actions}
                open={openId === item.id}
                onOpenChange={(isOpen) =>
                  setOpenId(isOpen ? item.id : null)
                }
                onPress={
                  canEdit ? () => openEditModal(item) : undefined
                }
              />
            );
          })
        )}
      </ScrollView>

      {canEdit && (
        <View
          style={[
            styles.fixedFooter,
            {
              backgroundColor: bg,
              paddingBottom: bottomPadding,
            },
          ]}
        >
          <TouchableOpacity
            style={[styles.createButton, { backgroundColor: principal }]}
            onPress={openNewModal}
            activeOpacity={0.85}
          >
            <Plus size={20} color="#fff" strokeWidth={1.75} />
            <AppText variant="bold" style={styles.createButtonText}>
              Criar Despesa Fixa
            </AppText>
          </TouchableOpacity>
        </View>
      )}

      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View style={[styles.modalSheet, { backgroundColor: bg }]}>
            <View style={styles.modalHeader}>
              <AppText variant="bold" style={[styles.modalTitle, { color: text }]}>
                {editingId ? "Editar Despesa Fixa" : "Criar Despesa Fixa"}
              </AppText>
              <TouchableOpacity
                onPress={() => setModalOpen(false)}
                style={[styles.iconBtn, { backgroundColor: card }]}
              >
                <X size={20} color={text} strokeWidth={1.75} />
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalForm}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <AppTextInput
                label="Despesa"
                value={name}
                onChangeText={setName}
                placeholder="Ex.: Aluguel, Internet, Energia"
                placeholderTextColor={placeholder}
                containerStyle={styles.noBottomMargin}
              />

              <AppPicker
                label="Tipo de valor"
                value={valueType}
                options={VALUE_TYPE_OPTIONS}
                onChange={handleSelectValueType}
                containerStyle={styles.noBottomMargin}
              />

              {!isVariable && (
                <AppTextInput
                  label="Valor"
                  value={fixedAmount}
                  onChangeText={setFixedAmount}
                  keyboardType="decimal-pad"
                  placeholder="0,00"
                  placeholderTextColor={placeholder}
                  containerStyle={styles.noBottomMargin}
                />
              )}

              <AppTextInput
                label="Dia de vencimento (1 a 31)"
                value={dueDay}
                onChangeText={setDueDay}
                keyboardType="number-pad"
                placeholder="10"
                placeholderTextColor={placeholder}
                containerStyle={styles.noBottomMargin}
              />

              <AppPicker
                label="Ministério (opcional)"
                value={ministry || null}
                options={MINISTRY_OPTIONS}
                clearLabel="Nenhum"
                onChange={(val) => setMinistry(val || "")}
                containerStyle={styles.noBottomMargin}
              />

              <AppTextInput
                label="Observação (opcional)"
                value={notes}
                onChangeText={setNotes}
                multiline
                placeholder="Ex.: Referente ao templo sede"
                placeholderTextColor={placeholder}
                containerStyle={styles.noBottomMargin}
              />

              <TouchableOpacity
                style={[styles.saveButton, { backgroundColor: principal }]}
                onPress={handleSave}
                disabled={saving}
                activeOpacity={0.85}
              >
                <AppText variant="bold" style={styles.saveText}>
                  {saving ? "Salvando..." : "Salvar"}
                </AppText>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 14 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  content: { gap: 7 },
  emptyState: { marginTop: 80, alignItems: "center", paddingHorizontal: 24 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { marginTop: 14, fontSize: 16 },
  emptySubtitle: { marginTop: 6, fontSize: 13, textAlign: "center" },
  fixedFooter: {
    position: "absolute",
    left: 14,
    right: 14,
    bottom: 0,
    paddingTop: 10,
  },
  createButton: {
    height: 50,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  createButtonText: { color: "#fff", fontSize: 15 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 16,
    maxHeight: "90%",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  modalTitle: { fontSize: 17 },
  modalForm: { gap: 10, paddingBottom: 32 },
  noBottomMargin: { marginBottom: 0 },
  saveButton: {
    height: 50,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  saveText: { color: "#fff", fontSize: 15 },
});