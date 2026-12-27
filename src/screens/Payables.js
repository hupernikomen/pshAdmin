/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Gestão de Despesas "A Pagar".
 * - Exibe despesas pendentes, contas futuras e parcelas em aberto.
 * - Permite registrar pagamentos utilizando o caixa livre ou saldos de Caixinhas.
 * - Gerencia exclusões com devolução automática para caixinhas e restrições para itens com pagamentos efetuados.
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
  ArrowUp,
  Calendar,
  CircleCheck,
  CreditCard,
  Lock,
  Trash,
} from "lucide-react-native";
import { db } from "../firebaseConnection";
import {
  doc,
  updateDoc,
  deleteDoc,
  addDoc,
  collection,
  getDoc,
} from "firebase/firestore";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import AppText from "../componentes/AppText";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { parseNumber, dayTs } from "../utils/financial";
import { roundCurrency } from "../domain/balanceRules";

// 👈 Importando os novos hooks especializados
import { useFinancial } from "../context/FinancialContext";
import { useChurch } from "../context/ChurchContext";

// 👈 Importando regras puras de domínio e devolução de caixinhas
import {
  nextOpenInstallment,
  canSettleInstallment,
  hasPaidInstallment,
  buildPayablesItems,
} from "../domain/accountsRules";
import { buildCashBoxRefunds } from "../services/editRecordService";

// CORREÇÃO 24 — parser único de valor monetário: a cópia local de
// `parseNumero` foi removida; a tela agora usa o `parseNumero` de
// `src/utils/financeiro.js` (import acima). A cópia anterior era idêntica
// a ele em todos os casos testados; os call sites não mudam.
function formatPayableMeta(item, dateStr) {
  if (item?.isParcela) {
    return `${item.parcelaNumero}/${item.parcelaTotal} · ${dateStr}`;
  }

  const rawType = String(item?.condicaoPagamento || item?.tipo || "").trim();
  const condition =
    rawType === "Parcelado" || rawType === "Parcelada"
      ? "Parcelado"
      : "À vista";

  const category =
    item?.categoriaBem ||
    (item?.despesaFixa || rawType === "Fixa" ? "fixa" : null);

  const nature =
    category === "consumo"
      ? "Consumo"
      : category === "duravel"
      ? "Durável"
      : category === "fixa"
      ? "Fixa"
      : null;

  return [condition, nature, dateStr].filter(Boolean).join(" · ");
}

export default function Payables() {
  // 👈 Consumindo do FinanceiroContext
  const {
    financeData,
    loading,
    setLoading,
    financesReady,
    fetchMovementHistory,
    currencyFormatter,
    cashBoxes,
    availableBalance,
    withdrawFromCashBox,
    depositToCashBox,
    loadCashBoxes,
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
  const [paidAmount, setPaidAmount] = useState("");
  const [paymentOrigin, setPaymentOrigin] = useState("geral");
  const [cashBoxId, setCashBoxId] = useState(null);
  const [paymentDate, setPaymentDate] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [saving, setSaving] = useState(false);

  const canEdit = canEditFinances?.() !== false;
  const churchId = getChurchId?.() || activeChurch?.id || null;

  const brand = colors.brand || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const surface = dark ? "#2a2a2a" : "#f4f5f7";
  const border = colors.border || (dark ? "#333" : "#ececec");
  const danger = dark ? "#E57373" : "#C62828";
  const tintDanger = dark ? "#3D1F1F" : "#FFEBEE";

  const onRefresh = async () => {
    if (!uid) return;
    setRefreshing(true);
    await Promise.all([fetchMovementHistory(), loadCashBoxes?.()]);
    setRefreshing(false);
  };

  const pendingItems = useMemo(
    () => buildPayablesItems(financeData),
    [financeData]
  );

  function warnOutOfOrder(item) {
    const next = nextOpenInstallment(item);
    const n = next?.numero || 1;
    const totalCount = item.parcelaTotal || item.quantidadeParcelas || "?";
    showAlert({
      title: "Fora de ordem",
      message: `Quite primeiro a parcela ${n}/${totalCount}. A ${item.parcelaNumero}/${totalCount} só pode ser paga depois.`,
    });
  }

  function openPay(item) {
    if (!canEdit) {
      showAlert({
        title: "Conselheiro Fiscal",
        message: "Seu perfil não permite registrar pagamentos.",
      });
      return;
    }
    if (!canSettleInstallment(item)) {
      warnOutOfOrder(item);
      return;
    }
    setSelectedItem(item);
    setPaidAmount(String(item.falta).replace(".", ","));
    setPaymentOrigin("geral");
    setCashBoxId(null);
    setPaymentDate(new Date());
    setShowDatePicker(false);
    setModalVisible(true);
    setOpenId(null);
  }

  function closeModal() {
    setModalVisible(false);
    setSelectedItem(null);
    setPaidAmount("");
    setCashBoxId(null);
    setShowDatePicker(false);
  }

  function onChangeDate(event, selected) {
    if (Platform.OS === "android") setShowDatePicker(false);
    if (event?.type === "dismissed") return;
    if (selected) setPaymentDate(selected);
  }

  function requestDelete(item) {
    if (!canEdit) {
      showAlert({
        title: "Conselheiro Fiscal",
        message: "Seu perfil não permite excluir.",
      });
      return;
    }

    if (hasPaidInstallment(item)) {
      showAlert({
        title: "Ação não permitida",
        message: "Este registro possui prestações pagas e não pode mais ser excluído.",
      });
      return;
    }

    const paid = Number(item.valorPagoTotal) || 0;
    const extra =
      paid > 0
        ? `\n\nJá existem R$ ${currencyFormatter.format(
            paid
          )} pagos neste registro. Valores de caixinha serão devolvidos e o lançamento inteiro será removido.`
        : item.isParcela
          ? "\n\nTodo o registro (incluindo outras parcelas) será removido."
          : "";

    showAlert({
      title: "Excluir registro",
      message: `Remover "${item.descricao || "este lançamento"}"?${extra}`,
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

  async function refundToCashBoxes(item) {
    const refunds = buildCashBoxRefunds(item);
    if (refunds.size === 0) return;

    for (const [boxId, amount] of refunds.entries()) {
      if (typeof depositToCashBox === "function") {
        await depositToCashBox(boxId, amount);
      } else {
        const ref = doc(db, "caixinhas", boxId);
        const snap = await getDoc(ref);
        if (!snap.exists()) continue;
        const current = Number(snap.data().valor) || 0;
        await updateDoc(ref, {
          valor: roundCurrency(current + amount),
          atualizadoEm: Date.now(),
        });
      }
    }
  }

  async function deleteRecord(item) {
    if (!item?.id) return;
    try {
      setLoading(true);
      await refundToCashBoxes(item);

      try {
        const { id: _id, isParcela, rowId, parcelaRef, falta, ...rest } =
          item;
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
      await Promise.all([
        fetchMovementHistory(),
        fetchFinancialSummary?.(),
        loadCashBoxes?.(),
      ]);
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

  async function confirmPayment() {
    if (!uid) {
      showAlert({ title: "Atenção", message: "Faça login novamente." });
      return;
    }
    if (!canEdit) {
      showAlert({
        title: "Conselheiro Fiscal",
        message: "Sem permissão para pagar.",
      });
      return;
    }
    if (!selectedItem) return;
    if (!canSettleInstallment(selectedItem)) {
      warnOutOfOrder(selectedItem);
      closeModal();
      return;
    }

    const amount = selectedItem.isParcela
      ? roundCurrency(selectedItem.falta)
      : parseNumber(paidAmount);

    if (amount <= 0) {
      showAlert({ title: "Atenção", message: "Informe um valor válido." });
      return;
    }
    if (!selectedItem.isParcela && amount > selectedItem.falta + 0.001) {
      showAlert({
        title: "Atenção",
        message: `Máximo: R$ ${currencyFormatter.format(selectedItem.falta)}`,
      });
      return;
    }

    if (paymentOrigin === "geral") {
      if (amount > (Number(availableBalance) || 0) + 0.001) {
        showAlert({
          title: "Saldo insuficiente",
          message: `Caixa livre: R$ ${currencyFormatter.format(
            availableBalance || 0
          )}`,
        });
        return;
      }
    } else {
      if (!cashBoxId) {
        showAlert({ title: "Atenção", message: "Selecione a caixinha." });
        return;
      }
      const box = (cashBoxes || []).find((c) => c.id === cashBoxId);
      if (!box || amount > (Number(box.valor) || 0) + 0.001) {
        showAlert({
          title: "Saldo insuficiente",
          message: "Saldo insuficiente na caixinha.",
        });
        return;
      }
    }

    const selectedBox = (cashBoxes || []).find((c) => c.id === cashBoxId);
    const paymentDateTs = dayTs(paymentDate);
    const paymentId = `${paymentDateTs}_${Date.now()}`;

    setSaving(true);
    try {
      if (selectedItem.isParcela) {
        const installments = (selectedItem.parcelas || []).map((p) => {
          if (p.numero !== selectedItem.parcelaNumero) return p;
          return {
            ...p,
            status: "paga",
            pagoEm: paymentDateTs,
            dataPagamento: paymentDateTs,
            origemPagamento: paymentOrigin,
            caixinhaId: paymentOrigin === "caixinha" ? cashBoxId : null,
            caixinhaNome:
              paymentOrigin === "caixinha" ? selectedBox?.nome || null : null,
          };
        });

        const currentList = selectedItem.valoresPagos || [];
        const newTotal = roundCurrency((Number(selectedItem.valorPagoTotal) || 0) + amount);
        const allPaid = installments.every((p) => p.status === "paga");

        await updateDoc(doc(db, "registros", selectedItem.id), {
          parcelas: installments,
          valoresPagos: [
            ...currentList,
            {
              valor: amount,
              data: paymentDateTs,
              id: paymentId,
              parcelaNumero: selectedItem.parcelaNumero,
              categoriaBem: selectedItem.categoriaBem || null,
              origemPagamento: paymentOrigin,
              caixinhaId: paymentOrigin === "caixinha" ? cashBoxId : null,
              caixinhaNome:
                paymentOrigin === "caixinha" ? selectedBox?.nome || null : null,
            },
          ],
          valorPagoTotal: newTotal,
          status: allPaid ? "quitada" : "aberta",
          updatedAt: Date.now(),
        });
      } else {
        const currentList = selectedItem.valoresPagos || [];
        const newTotal = roundCurrency((Number(selectedItem.valorPagoTotal) || 0) + amount);

        await updateDoc(doc(db, "registros", selectedItem.id), {
          valoresPagos: [
            ...currentList,
            {
              valor: amount,
              data: paymentDateTs,
              id: paymentId,
              categoriaBem: selectedItem.categoriaBem || null,
              origemPagamento: paymentOrigin,
              caixinhaId: paymentOrigin === "caixinha" ? cashBoxId : null,
              caixinhaNome:
                paymentOrigin === "caixinha" ? selectedBox?.nome || null : null,
            },
          ],
          valorPagoTotal: newTotal,
          status:
            newTotal >= (Number(selectedItem.valorTotal) || 0) - 0.001
              ? "quitada"
              : "aberta",
          updatedAt: Date.now(),
        });
      }

      if (paymentOrigin === "caixinha" && cashBoxId) {
        await withdrawFromCashBox(cashBoxId, amount);
      }

      await Promise.all([
        fetchMovementHistory(),
        fetchFinancialSummary?.(),
        loadCashBoxes?.(),
      ]);

      closeModal();
      showAlert({ title: "Sucesso", message: "Pagamento registrado." });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível registrar.",
      });
    } finally {
      setSaving(false);
    }
  }

  const cashBoxesWithBalance = (cashBoxes || []).filter(
    (c) => (Number(c.valor) || 0) > 0
  );

  if (!authReady) return <Load />;
  if (!financesReady && !refreshing) return <Load />;
  if (loading && !refreshing) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={pendingItems}
        keyExtractor={(item) => item.rowId}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[brand]}
            tintColor={brand}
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
              Nada a pagar
            </AppText>
            <AppText
              variant="regular"
              style={[styles.emptyText, { color: muted }]}
            >
              {!uid
                ? "Faça login para ver os valores."
                : "Quando houver despesas em aberto, elas aparecem aqui."}
            </AppText>
          </View>
        }
        renderItem={({ item }) => {
          const referenceDate = item.vencimento || item.data;
          const dateStr = referenceDate
            ? new Date(referenceDate).toLocaleDateString("pt-BR", {
                day: "2-digit",
                month: "2-digit",
                year: "2-digit",
              })
            : "--/--/--";

          const allowed = canSettleInstallment(item);
          const hasPayment = hasPaidInstallment(item);
          const meta = formatPayableMeta(item, dateStr);

          const actions = [];
          if (canEdit) {
            actions.push({
              key: "pagar",
              icon: allowed ? CreditCard : Lock,
              label: allowed ? "Pagar" : "Bloqueada",
              backgroundColor: allowed ? brand : muted,
              onPress: () => openPay(item),
            });

            if (!hasPayment) {
              actions.push({
                key: "excluir",
                icon: Trash,
                label: "Excluir",
                backgroundColor: danger,
                onPress: () => requestDelete(item),
              });
            }
          }

          return (
            <SwipeCard
              icon={ArrowUp}
              iconColor={danger}
              tint={tintDanger}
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
                {selectedItem?.isParcela ? "Pagar parcela" : "Registrar pagamento"}
              </AppText>
              <AppText
                variant="regular"
                style={[styles.modalSubtitle, { color: muted }]}
              >
                {selectedItem?.descricao || ""}
                {selectedItem?.isParcela
                  ? ` · Parcela ${selectedItem.parcelaNumero}/${selectedItem.parcelaTotal}`
                  : ""}{" "}
                · R$ {currencyFormatter.format(selectedItem?.falta || 0)}
              </AppText>

              <AppText
                variant="regular"
                style={[styles.inputLabel, { color: muted }]}
              >
                Data do pagamento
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
                  {paymentDate.toLocaleDateString("pt-BR")}
                </AppText>
              </TouchableOpacity>

              {showDatePicker && (
                <DateTimePicker
                  value={paymentDate}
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
                    style={[styles.dateOkText, { color: brand }]}
                  >
                    OK
                  </AppText>
                </TouchableOpacity>
              )}

              {!selectedItem?.isParcela && (
                <>
                  <AppText
                    variant="regular"
                    style={[styles.inputLabel, { color: muted }]}
                  >
                    Valor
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
                    value={paidAmount}
                    onChangeText={setPaidAmount}
                    keyboardType="decimal-pad"
                    placeholder="0,00"
                    placeholderTextColor={muted}
                  />
                </>
              )}

              <AppText
                variant="regular"
                style={[styles.inputLabel, { color: muted }]}
              >
                Pagar com
              </AppText>
              <View style={[styles.segment, { backgroundColor: surface }]}>
                {[
                  { id: "geral", label: "Caixa livre" },
                  { id: "caixinha", label: "Caixinha" },
                ].map((opt) => {
                  const active = paymentOrigin === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[
                        styles.segmentButton,
                        active && { backgroundColor: brand },
                      ]}
                      onPress={() => {
                        setPaymentOrigin(opt.id);
                        if (opt.id === "geral") setCashBoxId(null);
                      }}
                    >
                      <AppText
                        variant="medium"
                        style={[
                          styles.segmentText,
                          { color: muted },
                          active && { color: "#fff" },
                        ]}
                      >
                        {opt.label}
                      </AppText>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {paymentOrigin === "geral" ? (
                <AppText
                  variant="regular"
                  style={[styles.hint, { color: muted }]}
                >
                  Disponível: R$ {currencyFormatter.format(availableBalance || 0)}
                </AppText>
              ) : (
                <>
                  {cashBoxesWithBalance.length === 0 ? (
                    <AppText
                      variant="regular"
                      style={[styles.hint, { color: muted }]}
                    >
                      Nenhuma caixinha com saldo
                    </AppText>
                  ) : (
                    cashBoxesWithBalance.map((box) => {
                      const active = cashBoxId === box.id;
                      return (
                        <TouchableOpacity
                          key={box.id}
                          style={[
                            styles.cashBoxItem,
                            {
                              backgroundColor: surface,
                              borderColor: active ? brand : "transparent",
                            },
                          ]}
                          onPress={() => setCashBoxId(box.id)}
                        >
                          <AppText
                            variant="medium"
                            style={[styles.cashBoxName, { color: text }]}
                          >
                            {box.nome}
                          </AppText>
                          <AppText
                            variant="regular"
                            style={[styles.cashBoxValue, { color: muted }]}
                          >
                            R$ {currencyFormatter.format(box.valor || 0)}
                          </AppText>
                        </TouchableOpacity>
                      );
                    })
                  )}
                </>
              )}

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.cancelButton, { backgroundColor: surface }]}
                  onPress={closeModal}
                >
                  <AppText
                    variant="medium"
                    style={[styles.cancelButtonText, { color: muted }]}
                  >
                    Cancelar
                  </AppText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.confirmButton,
                    { backgroundColor: brand },
                    saving && { opacity: 0.7 },
                  ]}
                  onPress={confirmPayment}
                  disabled={saving}
                >
                  <AppText variant="bold" style={styles.confirmButtonText}>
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
  content: { paddingTop: 12, paddingBottom: 20, gap: 8 },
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
  modalSubtitle: {
    marginTop: 4,
    marginBottom: 14,
    fontSize: 13,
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
  segment: {
    flexDirection: "row",
    borderRadius: 14,
    padding: 4,
    marginBottom: 10,
  },
  segmentButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: "center",
  },
  segmentText: {
    fontSize: 13,
  },
  hint: {
    fontSize: 12,
    marginBottom: 10,
  },
  cashBoxItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1.5,
  },
  cashBoxName: {
    fontSize: 14,
  },
  cashBoxValue: {
    fontSize: 13,
  },
  modalActions: { flexDirection: "row", gap: 10, marginTop: 8 },
  cancelButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: "center",
  },
  cancelButtonText: {
    fontSize: 14,
  },
  confirmButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: "center",
  },
  confirmButtonText: {
    fontSize: 14,
    color: "#fff",
  },
});


