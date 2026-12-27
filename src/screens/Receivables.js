/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Gestão de Valores "A Receber".
 * - Lista todas as entradas pendentes e futuras da igreja.
 * - Permite registrar recebimentos parciais ou totais por meio de modal interativo.
 * - Gerencia permissões de edição e envio de registros para a lixeira.
 */
import { useMemo, useState } from "react";
import {
  View,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
} from "react-native";
import { useTheme } from "@react-navigation/native";
import DateTimePicker from "@react-native-community/datetimepicker";
import {
  ArrowDown,
  Calendar,
  CircleCheck,
  Clock,
  Download,
  Trash,
} from "lucide-react-native";
import { db } from "../firebaseConnection";
import {
  doc,
  updateDoc,
  deleteDoc,
  addDoc,
  collection,
} from "firebase/firestore";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import AppText from "../componentes/AppText";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { endOfDayTs, parseNumber, dayTs } from "../utils/financial";
import { roundCurrency } from "../domain/balanceRules";

// 👈 Importando os novos hooks especializados
import { useFinancial } from "../context/FinancialContext";
import { useChurch } from "../context/ChurchContext";

// 👈 Importando regras puras de domínio de A Receber
import { buildReceivablesItems } from "../domain/accountsRules";

// CORREÇÃO 24 — parser único de valor monetário: a cópia local de
// `parseNumero` foi removida; a tela agora usa o `parseNumero` de
// `src/utils/financeiro.js` (import acima). A cópia anterior era idêntica
// a ele em todos os casos testados; os call sites não mudam.
export default function Receivables() {
  // 👈 Consumindo do FinanceiroContext
  const {
    financeData,
    loading,
    setLoading,
    financesReady,
    fetchMovementHistory,
    currencyFormatter,
    fetchFinancialSummary,
  } = useFinancial();

  // 👈 Consumindo do IgrejaContext
  const { activeChurch, getChurchId, canEditFinances } = useChurch();

  const { showAlert } = useAppAlert();
  const { colors, dark } = useTheme();
  const { uid, authReady } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [openId, setOpenId] = useState(null);

  const [modalVisible, setModalVisible] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [receivedAmount, setReceivedAmount] = useState("");
  const [receiptDate, setReceiptDate] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [saving, setSaving] = useState(false);

  const canEdit = canEditFinances?.() !== false;
  const todayLimit = endOfDayTs();
  const churchId = getChurchId?.() || activeChurch?.id || null;

  const principal = colors.brand || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const surface = dark ? "#2a2a2a" : "#f4f5f7";
  const border = colors.border || (dark ? "#333" : "#ececec");
  const okGreen = dark ? "#81C784" : "#2E7D32";
  const warnOrange = dark ? "#FFB74D" : "#EF6C00";
  const danger = dark ? "#E57373" : "#C62828";
  const tintOk = dark ? "#1B3D2F" : "#E8F5E9";
  const tintWarn = dark ? "#3D2A14" : "#FFF3E0";

  const onRefresh = async () => {
    if (!uid) return;
    setRefreshing(true);
    await fetchMovementHistory();
    setRefreshing(false);
  };

  const pendentes = useMemo(
    () => buildReceivablesItems(financeData, todayLimit),
    [financeData, todayLimit]
  );

  function openReceive(item) {
    if (!canEdit) {
      showAlert({
        title: "Conselheiro Fiscal",
        message: "Seu perfil não permite registrar recebimentos.",
      });
      return;
    }
    setSelectedItem(item);
    setReceivedAmount(String(item.falta).replace(".", ","));
    setReceiptDate(new Date());
    setShowDatePicker(false);
    setModalVisible(true);
    setOpenId(null);
  }

  function closeModal() {
    setModalVisible(false);
    setSelectedItem(null);
    setReceivedAmount("");
    setShowDatePicker(false);
  }

  function onChangeDate(event, selected) {
    if (Platform.OS === "android") setShowDatePicker(false);
    if (event?.type === "dismissed") return;
    if (selected) setReceiptDate(selected);
  }

  function requestDelete(item) {
    if (!canEdit) {
      showAlert({
        title: "Conselheiro Fiscal",
        message: "Seu perfil não permite excluir.",
      });
      return;
    }

    const alreadyReceived = Number(item.valorRecebidoTotal) || 0;
    const extra =
      alreadyReceived > 0
        ? `\n\nJá existem R$ ${currencyFormatter.format(
            alreadyReceived
          )} recebidos. Todo o lançamento será removido.`
        : "";

    showAlert({
      title: "Excluir registro",
      message: `Remover "${item.descricao || "esta entrada"}"?${extra}`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: () => deleteRecord(item),
        },
      ],
    });
    setOpenId(null);
  }

  async function deleteRecord(item) {
    if (!item?.id) return;
    try {
      setLoading(true);
      try {
        const { id: _id, rowId, falta, isFuturo, ...rest } = item;
        await addDoc(collection(db, "lixeira"), {
          ...rest,
          registroIdOriginal: item.id,
          dataexclusao: Date.now(),
          igrejaId: item.igrejaId || churchId || null,
          idUsuario: item.idUsuario || uid || null,
        });
      } catch (e) {
        console.log("Aviso lixeira:", e);
      }

      await deleteDoc(doc(db, "registros", item.id));
      await Promise.all([fetchMovementHistory(), fetchFinancialSummary?.()]);
      showAlert({ title: "Excluído", message: "Registro removido." });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível excluir.",
      });
    } finally {
      setLoading(false);
    }
  }

  async function confirmReceipt() {
    if (!uid) {
      showAlert({ title: "Atenção", message: "Faça login novamente." });
      return;
    }
    if (!canEdit) {
      showAlert({ title: "Conselheiro Fiscal", message: "Sem permissão." });
      return;
    }
    if (!selectedItem) return;

    const amount = parseNumber(receivedAmount);
    if (amount <= 0) {
      showAlert({ title: "Atenção", message: "Informe um valor válido." });
      return;
    }
    if (amount > selectedItem.falta + 0.001) {
      showAlert({
        title: "Atenção",
        message: `Máximo: R$ ${currencyFormatter.format(selectedItem.falta)}`,
      });
      return;
    }

    const currentList = selectedItem.valoresRecebidos || [];
    const receiptDateTs = dayTs(receiptDate);
    const receiptId = `${receiptDateTs}_${Date.now()}`;
    const newTotal = roundCurrency(
      (Number(selectedItem.valorRecebidoTotal) || 0) + amount
    );
    const docTotal = Number(selectedItem.valorTotal) || 0;
    const status =
      docTotal > 0 && newTotal >= docTotal - 0.001 ? "quitada" : "aberta";

    setSaving(true);
    try {
      const payload = {
        valoresRecebidos: [
          ...currentList,
          {
            valor: amount,
            data: receiptDateTs,
            id: receiptId,
          },
        ],
        valorRecebidoTotal: newTotal,
        status,
        updatedAt: Date.now(),
      };

      if (selectedItem.isFuturo) {
        payload.data = receiptDateTs;
        if (!(docTotal > 0)) {
          payload.valorTotal = newTotal;
        }
      }

      await updateDoc(doc(db, "registros", selectedItem.id), payload);

      await Promise.all([fetchMovementHistory(), fetchFinancialSummary?.()]);
      closeModal();
      showAlert({ title: "Sucesso", message: "Recebimento registrado." });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível registrar.",
      });
    } finally {
      setSaving(false);
    }
  }

  if (!authReady) return <Load />;
  if (!financesReady && !refreshing) return <Load />;
  if (loading && !refreshing) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={pendentes}
        keyExtractor={(item) => item.rowId}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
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
              <CircleCheck
                size={28}
                color={muted}
               strokeWidth={1.75}
              />
            </View>
            <AppText
              variant="medium"
              style={[styles.emptyTitle, { color: muted }]}
            >
              Nada a receber
            </AppText>
            <AppText
              variant="regular"
              style={[styles.emptyText, { color: muted }]}
            >
              {!uid
                ? "Faça login para ver os valores."
                : "Quando houver entradas em aberto ou com data futura, elas aparecem aqui."}
            </AppText>
          </View>
        }
        renderItem={({ item }) => {
          const dateStr = item.data
            ? new Date(item.data).toLocaleDateString("pt-BR", {
                day: "2-digit",
                month: "2-digit",
                year: "2-digit",
              })
            : "--/--/--";

          const meta = item.isFuturo
            ? `${item.tipo || "Entrada"} · ${dateStr} · Data futura`
            : `${item.tipo || "Entrada"} · ${dateStr}`;

          const actions = canEdit
            ? [
                {
                  key: "receber",
                  icon: item.isFuturo ? Calendar : Download,
                  label: item.isFuturo ? "Baixar" : "Receber",
                  backgroundColor: principal,
                  onPress: () => openReceive(item),
                },
                {
                  key: "excluir",
                  icon: Trash,
                  label: "Excluir",
                  backgroundColor: danger,
                  onPress: () => requestDelete(item),
                },
              ]
            : [];

          return (
            <SwipeCard
              icon={item.isFuturo ? Clock : ArrowDown}
              iconColor={item.isFuturo ? warnOrange : okGreen}
              tint={item.isFuturo ? tintWarn : tintOk}
              title={item.descricao || "Sem descrição"}
              subtitle={meta}
              value={`R$ ${currencyFormatter.format(item.falta)}`}
              actions={actions}
              open={openId === item.rowId}
              onOpenChange={(isOpen) =>
                setOpenId(isOpen ? item.rowId : null)
              }
            />
          );
        }}
        ItemSeparatorComponent={() => <View style={{ height: 2 }} />}
        ListFooterComponent={<View style={{ height: 28 }} />}
      />

      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={closeModal}
      >
        <Pressable style={styles.modalOverlay} onPress={closeModal}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ width: "100%", alignItems: "center" }}
          >
            <Pressable
              style={[styles.modalCard, { backgroundColor: card }]}
              onPress={() => {}}
            >
              <AppText
                variant="bold"
                style={[styles.modalTitle, { color: text }]}
              >
                {selectedItem?.isFuturo
                  ? "Baixar entrada futura"
                  : "Registrar recebimento"}
              </AppText>
              <AppText
                variant="regular"
                style={[styles.modalSub, { color: muted }]}
              >
                {selectedItem?.descricao || ""} · R${" "}
                {currencyFormatter.format(selectedItem?.falta || 0)}
              </AppText>

              {!!selectedItem?.isFuturo && (
                <AppText
                  variant="regular"
                  style={[styles.futureHint, { color: warnOrange }]}
                >
                  Esta entrada tem data futura. Ao confirmar, a data do registro
                  passa a ser a data do recebimento e o valor entra no caixa
                  nessa data.
                </AppText>
              )}

              <AppText
                variant="regular"
                style={[styles.inputLabel, { color: muted }]}
              >
                Data do recebimento
              </AppText>
              <TouchableOpacity
                style={[styles.dateBox, { backgroundColor: surface }]}
                onPress={() => setShowDatePicker(true)}
                activeOpacity={0.8}
              >
                <Calendar size={18} color={muted} strokeWidth={1.75} />
                <AppText
                  variant="medium"
                  style={[styles.dateText, { color: text }]}
                >
                  {receiptDate.toLocaleDateString("pt-BR")}
                </AppText>
              </TouchableOpacity>

              {showDatePicker && (
                <DateTimePicker
                  value={receiptDate}
                  mode="date"
                  display={Platform.OS === "ios" ? "spinner" : "default"}
                  maximumDate={new Date()}
                  onChange={onChangeDate}
                />
              )}

              {Platform.OS === "ios" && showDatePicker && (
                <TouchableOpacity
                  style={styles.dateOk}
                  onPress={() => setShowDatePicker(false)}
                >
                  <AppText
                    variant="bold"
                    style={[styles.dateOkText, { color: principal }]}
                  >
                    OK
                  </AppText>
                </TouchableOpacity>
              )}

              <AppText
                variant="regular"
                style={[styles.inputLabel, { color: muted }]}
              >
                Valor recebido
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
                value={receivedAmount}
                onChangeText={setReceivedAmount}
                keyboardType="decimal-pad"
                placeholder="0,00"
                placeholderTextColor={muted}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.btnCancel, { backgroundColor: surface }]}
                  onPress={closeModal}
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
                  onPress={confirmReceipt}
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 14 },
  content: { paddingTop: 12, paddingBottom: 20 },
  emptyState: {
    marginTop: 40,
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
    borderRadius: 22,
    padding: 18,
  },
  modalTitle: {
    fontSize: 17,
  },
  modalSub: {
    marginTop: 4,
    marginBottom: 10,
    fontSize: 13,
  },
  futureHint: {
    fontSize: 12,
    marginBottom: 12,
    lineHeight: 18,
  },
  inputLabel: {
    fontSize: 12,
    marginBottom: 4,
  },
  input: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: "Roboto-Regular",
    marginBottom: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dateBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
  },
  dateText: {
    fontSize: 15,
  },
  dateOk: {
    alignSelf: "flex-end",
    marginBottom: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  dateOkText: {
    fontSize: 15,
  },
  modalActions: { flexDirection: "row", gap: 10, marginTop: 8 },
  btnCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: "center",
  },
  btnCancelText: {
    fontSize: 14,
  },
  btnOk: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: "center",
  },
  btnOkText: {
    fontSize: 14,
    color: "#fff",
  },
});