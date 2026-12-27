/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Planejamento e Viabilidade de Gastos Futuros.
 * - Permite selecionar mês e ano de referência via SeletorMesAno.
 * - Exibe Caixa livre atual com botão '+' à direita para incluir gasto previsto.
 * - Mostra os dados essenciais para decisão: status, projeção até o fim do mês,
 *   ritmo atual vs. média histórica e lista de gastos previstos no mês
 *   (excluindo apenas bens duráveis e considerando o restante das contas).
 */
import { useEffect, useMemo, useState, useCallback } from "react";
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
  ScrollView,
} from "react-native";
import { useTheme, useNavigation } from "@react-navigation/native";
import DateTimePicker from "@react-native-community/datetimepicker";
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash,
} from "lucide-react-native";
import {
  collection,
  addDoc,
  getDocs,
  query,
  where,
  orderBy,
  deleteDoc,
  doc,
} from "firebase/firestore";
import { db } from "../firebaseConnection";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import MonthYearPicker from "../componentes/MonthYearPicker";
import AppText from "../componentes/AppText";
import { MINISTRIES } from "../constants/ministries";
import { roundCurrency } from "../utils/financial";

import { useFinancial } from "../context/FinancialContext";
import { useChurch } from "../context/ChurchContext";

import {
  parseNumber,
  addOneMonth,
  lastDayOfMonth,
  isDurableGood,
  filterOutDurableGoods,
  analyzeExpenseFeasibility,
} from "../services/projectionService";
// CORREÇÃO 27 — MESES_CURTOS ("jan", ...) vivia copiado aqui e
// MESES_CURTO ("Jan", ...) em relatorioPdf.js e SeletorMesAno.js; agora há
// uma única lista em constants/meses.js. Esta tela usava a versão
// minúscula, por isso aplica `.toLowerCase()` no uso — os rótulos exibidos
// continuam exatamente "jan/2026" etc.
import { SHORT_MONTHS } from "../constants/months";

const EXPENSE_TYPES = [
  { id: "Fixa", exemplo: "Energia, internet, aluguel, prebenda, etc." },
  { id: "Avulsa", exemplo: "Manutenção, material de limpeza, serviços, etc." },
  { id: "Parcelada", exemplo: "Compras no cartão ou acordadas." },
];

function expenseValueInMonth(item, targetYear, targetMonth) {
  if (!item || isDurableGood(item)) return 0;
  const totalAmount = roundCurrency(Number(item.valor) || 0);
  if (!(totalAmount > 0)) return 0;

  if (item.tipo === "Parcelada") {
    const n = Math.max(1, parseInt(item.quantidadeParcelas, 10) || 1);
    const base = roundCurrency(totalAmount / n);
    const startTs = Number(item.dataPrimeiraParcela || item.data) || 0;
    if (!startTs) return 0;
    const startDate = new Date(startTs);
    const startIndex = startDate.getFullYear() * 12 + startDate.getMonth();
    const targetIndex = targetYear * 12 + targetMonth;
    const diff = targetIndex - startIndex;

    if (diff >= 0 && diff < n) {
      const installmentNumber = diff + 1;
      return installmentNumber === n ? roundCurrency(totalAmount - base * (n - 1)) : base;
    }
    return 0;
  }

  const timestamp = Number(item.data) || 0;
  if (!timestamp) return 0;
  const d = new Date(timestamp);
  if (d.getFullYear() === targetYear && d.getMonth() === targetMonth) {
    return totalAmount;
  }
  return 0;
}

export default function ExpenseProjection() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const { uid } = useAuth();
  const { showAlert } = useAppAlert();

  const {
    financeData,
    fixedExpenses,
    freeCash,
    availableBalance,
    balance,
    inCashBoxes,
    totalReserved,
    loading,
    fetchMovementHistory,
    loadFixedExpenses,
    currencyFormatter,
    loadCashBoxes,
  } = useFinancial();

  const { activeChurch, getChurchId, canEditFinances } = useChurch();

  const brand = colors.brand || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const surface = dark ? "#2a2a2a" : colors.neutral || "#f4f5f7";
  const separator = colors.border || (dark ? "#333" : "#ececec");
  const danger = colors.negative || "#C62828";
  const canEdit = !!canEditFinances?.();

  const today = useMemo(() => new Date(), []);
  const [selectedMonth, setSelectedMonth] = useState(() => today.getMonth());
  const [selectedYear, setSelectedYear] = useState(() => today.getFullYear());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const availableFreeCash = useMemo(() => {
    if (typeof freeCash === "number") return roundCurrency(freeCash);
    if (typeof availableBalance === "number") return roundCurrency(availableBalance);
    const reserved =
      typeof inCashBoxes === "number"
        ? inCashBoxes
        : Number(totalReserved) || 0;
    return roundCurrency((Number(balance) || 0) - reserved);
  }, [freeCash, availableBalance, balance, inCashBoxes, totalReserved]);

  const [refreshing, setRefreshing] = useState(false);
  const [list, setList] = useState([]);
  const [openId, setOpenId] = useState(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [amountText, setAmountText] = useState("");
  const [paymentDate, setPaymentDate] = useState(() => new Date());
  const [firstDate, setFirstDate] = useState(() => addOneMonth(new Date()));
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showFirstDatePicker, setShowFirstDatePicker] = useState(false);
  const [type, setType] = useState(null);
  const [ministry, setMinistry] = useState("");
  const [notes, setNotes] = useState("");
  const [installmentCount, setInstallmentCount] = useState("2");
  const [saving, setSaving] = useState(false);

  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [ministryModalOpen, setMinistryModalOpen] = useState(false);

  const financeDataWithoutDurables = useMemo(
    () => filterOutDurableGoods(financeData),
    [financeData]
  );

  const fixedExpensesWithoutDurables = useMemo(
    () => (Array.isArray(fixedExpenses) ? fixedExpenses : []).filter((fx) => !isDurableGood(fx)),
    [fixedExpenses]
  );

  const periodReferenceDate = useMemo(() => {
    const now = new Date();
    const isCurrentMonth =
      selectedYear === now.getFullYear() &&
      selectedMonth === now.getMonth();
    const day = isCurrentMonth
      ? now.getDate()
      : Math.min(
          now.getDate(),
          lastDayOfMonth(selectedYear, selectedMonth)
        );
    return new Date(selectedYear, selectedMonth, day);
  }, [selectedYear, selectedMonth]);

  const monthItems = useMemo(
    () =>
      (list || []).filter(
        (item) => expenseValueInMonth(item, selectedYear, selectedMonth) > 0
      ),
    [list, selectedYear, selectedMonth]
  );

  const monthProjectedTotal = useMemo(
    () =>
      roundCurrency(
        monthItems.reduce(
          (acc, item) =>
            acc + expenseValueInMonth(item, selectedYear, selectedMonth),
          0
        )
      ),
    [monthItems, selectedYear, selectedMonth]
  );

  const simulationReferenceDate = useMemo(() => {
    if (!modalOpen) return periodReferenceDate;
    return type === "Parcelada" ? firstDate : paymentDate;
  }, [modalOpen, type, firstDate, paymentDate, periodReferenceDate]);

  const modalSimulatedAmount = useMemo(() => {
    const v = parseNumber(amountText);
    if (!(v > 0)) return 0;
    const installmentOrAmount =
      type === "Parcelada"
        ? roundCurrency(v / Math.max(1, parseInt(installmentCount, 10) || 1))
        : roundCurrency(v);

    const ref = simulationReferenceDate;
    const fallsInSelectedMonth =
      ref instanceof Date &&
      ref.getFullYear() === selectedYear &&
      ref.getMonth() === selectedMonth;

    return fallsInSelectedMonth
      ? roundCurrency(monthProjectedTotal + installmentOrAmount)
      : installmentOrAmount;
  }, [
    amountText,
    type,
    installmentCount,
    simulationReferenceDate,
    selectedYear,
    selectedMonth,
    monthProjectedTotal,
  ]);

  const modalAnalysis = useMemo(
    () =>
      analyzeExpenseFeasibility({
        financeData: financeDataWithoutDurables,
        fixedExpenses: fixedExpensesWithoutDurables,
        freeCash: availableFreeCash,
        activeChurch: activeChurch,
        targetDate: simulationReferenceDate,
        plannedExpenseAmount: modalSimulatedAmount,
      }),
    [
      financeDataWithoutDurables,
      fixedExpensesWithoutDurables,
      availableFreeCash,
      activeChurch,
      simulationReferenceDate,
      modalSimulatedAmount,
    ]
  );

  const periodAnalysis = useMemo(
    () =>
      analyzeExpenseFeasibility({
        financeData: financeDataWithoutDurables,
        fixedExpenses: fixedExpensesWithoutDurables,
        freeCash: availableFreeCash,
        activeChurch: activeChurch,
        targetDate: periodReferenceDate,
        plannedExpenseAmount: monthProjectedTotal,
      }),
    [
      financeDataWithoutDurables,
      fixedExpensesWithoutDurables,
      availableFreeCash,
      activeChurch,
      periodReferenceDate,
      monthProjectedTotal,
    ]
  );

  const formatCurrency = useCallback(
    (v) => `R$ ${currencyFormatter.format(roundCurrency(Number(v) || 0))}`,
    [currencyFormatter]
  );

  const loadData = useCallback(async () => {
    const churchId = getChurchId?.();
    if (!churchId) {
      setList([]);
      return;
    }
    try {
      const q = query(
        collection(db, "gastosProjetados"),
        where("igrejaId", "==", churchId),
        orderBy("data", "asc")
      );
      const snap = await getDocs(q);
      setList(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch (e) {
      try {
        const q2 = query(
          collection(db, "gastosProjetados"),
          where("igrejaId", "==", churchId)
        );
        const snap2 = await getDocs(q2);
        const arr = snap2.docs.map((d) => ({ id: d.id, ...d.data() }));
        arr.sort((a, b) => (Number(a.data) || 0) - (Number(b.data) || 0));
        setList(arr);
      } catch (e2) {
        setList([]);
      }
    }
  }, [getChurchId, activeChurch?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const unsubscribe = navigation.addListener("focus", () => {
      loadData().catch(() => {});
    });
    return unsubscribe;
  }, [navigation, loadData]);

  const onRefresh = async () => {
    setRefreshing(true);
    const currentList = await fetchMovementHistory?.();
    await Promise.all([
      loadCashBoxes?.(),
      loadFixedExpenses?.(currentList),
      loadData(),
    ]);
    setRefreshing(false);
  };

  function resetForm() {
    const initialDate = periodReferenceDate;
    setDescription("");
    setAmountText("");
    setPaymentDate(initialDate);
    setFirstDate(addOneMonth(initialDate));
    setType(null);
    setMinistry("");
    setNotes("");
    setInstallmentCount("2");
  }

  function openModal() {
    if (!canEdit) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil não pode adicionar gastos previstos.",
      });
      return;
    }
    resetForm();
    setModalOpen(true);
  }

  function chooseType(id) {
    setType(id);
    setTypeModalOpen(false);
    if (id === "Parcelada") {
      setFirstDate(addOneMonth(paymentDate));
    }
  }

  async function saveExpense() {
    if (!canEdit) return;
    const churchId = getChurchId?.();
    if (!churchId) {
      showAlert({ title: "Erro", message: "Igreja não identificada." });
      return;
    }
    if (!type) {
      showAlert({ title: "Atenção", message: "Selecione o tipo." });
      return;
    }
    if (!description.trim()) {
      showAlert({ title: "Atenção", message: "Informe a descrição." });
      return;
    }
    const amount = parseNumber(amountText);
    if (!(amount > 0)) {
      showAlert({ title: "Atenção", message: "Informe um valor válido." });
      return;
    }
    if (type === "Parcelada") {
      const count = parseInt(installmentCount, 10) || 0;
      if (count < 2) {
        showAlert({
          title: "Atenção",
          message: "Informe ao menos 2 parcelas.",
        });
        return;
      }
    }

    if (modalAnalysis.status === "inviavel") {
      showAlert({
        title: "Gasto fora da folga projetada",
        message: `${modalAnalysis.statusSummary}\n\nSaldo estimado no fim de ${
          SHORT_MONTHS[modalAnalysis.targetMonth].toLowerCase()
        }/${modalAnalysis.targetYear}: ${formatCurrency(modalAnalysis.estimatedEndOfMonthBalance)}.`,
        buttons: [
          { text: "Cancelar", style: "cancel" },
          {
            text: "Salvar mesmo assim",
            onPress: () => persistExpense(amount),
          },
        ],
      });
      return;
    }

    await persistExpense(amount);
  }

  async function persistExpense(amount) {
    const churchId = getChurchId?.();
    if (!churchId) return;
    try {
      setSaving(true);
      const categoryItem = type === "Fixa" ? "fixa" : "consumo";
      const payload = {
        igrejaId: churchId,
        idUsuario: uid || null,
        descricao: description.trim(),
        valor: roundCurrency(amount),
        tipo: type,
        categoriaBem: categoryItem,
        despesaFixa: type === "Fixa",
        data:
          type === "Parcelada" ? firstDate.getTime() : paymentDate.getTime(),
        dataPrimeiraParcela:
          type === "Parcelada" ? firstDate.getTime() : null,
        quantidadeParcelas:
          type === "Parcelada"
            ? Math.max(2, parseInt(installmentCount, 10) || 2)
            : null,
        ministerio: ministry || null,
        observacao: notes.trim() || null,
        origemPagamento: "geral",
        caixinhaId: null,
        caixinhaNome: null,
        createdAt: Date.now(),
        reg: Date.now(),
      };
      await addDoc(collection(db, "gastosProjetados"), payload);
      setModalOpen(false);
      resetForm();
      await loadData();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar.",
      });
    } finally {
      setSaving(false);
    }
  }

  function requestRegister(item) {
    if (!canEdit) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil não pode registrar despesas.",
      });
      return;
    }
    setOpenId(null);
    const categoryItem =
      item.categoriaBem === "duravel"
        ? "duravel"
        : item.categoriaBem === "fixa" || item.tipo === "Fixa" || item.despesaFixa
        ? "fixa"
        : "consumo";

    navigation.navigate("Registro", {
      preencherGasto: {
        tipoMovimento: "saida",
        tipo: item.tipo || "Avulsa",
        categoriaBem: categoryItem,
        despesaFixa: categoryItem === "fixa",
        descricao: item.descricao || "",
        ministerio: item.ministerio || "",
        observacao: item.observacao || "",
        quantidadeParcelas: item.quantidadeParcelas
          ? String(item.quantidadeParcelas)
          : "1",
        data: Date.now(),
        projecaoId: item.id,
        veioDaProjecao: true,
      },
    });
  }

  function deleteExpense(item) {
    if (!canEdit) return;
    showAlert({
      title: "Excluir gasto previsto",
      message: `Remover "${item.descricao || "este gasto"}" da lista?`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteDoc(doc(db, "gastosProjetados", item.id));
              setOpenId(null);
              await loadData();
            } catch (e) {
              showAlert({
                title: "Erro",
                message: "Não foi possível excluir.",
              });
            }
          },
        },
      ],
    });
  }

  function renderDecisionSummary(analysis) {
    const monthLabel = `${SHORT_MONTHS[analysis.targetMonth].toLowerCase()}/${analysis.targetYear}`;
    const windowLabel = `dia ${analysis.remainingWindowStartDay} ao ${analysis.remainingWindowEndDay}`;

    const badgeColor =
      analysis.status === "saudavel"
        ? dark
          ? "#81C784"
          : "#2E7D32"
        : analysis.status === "apertado"
        ? dark
          ? "#FFB74D"
          : "#EF6C00"
        : danger;

    const balanceColor =
      analysis.estimatedEndOfMonthBalance < 0
        ? danger
        : dark
        ? "#81C784"
        : "#2E7D32";

    return (
      <View style={[styles.decisionBox, { backgroundColor: card }]}>
        <TouchableOpacity
          style={styles.decisionHeader}
          onPress={() => setSummaryOpen((v) => !v)}
          activeOpacity={0.75}
        >
          <View style={[styles.badge]}>
            <AppText
              variant="medium"
              style={[styles.badgeText, { color: badgeColor }]}
            >
              {analysis.statusTitle}
            </AppText>
          </View>

          <View style={styles.decisionHeaderRight}>
            {summaryOpen ? (
              <ChevronUp size={18} color={muted} strokeWidth={1.75} />
            ) : (
              <ChevronDown size={18} color={muted} strokeWidth={1.75} />
            )}
          </View>
        </TouchableOpacity>

        {summaryOpen && (
          <View style={styles.decisionBodyOpen}>
            <View style={styles.statusMetaRow}>
              <AppText
                variant="regular"
                style={[styles.baseMonthsText, { color: muted }]}
              >
                {analysis.baseMonthCount > 0
                  ? `Contas (exceto bens duráveis) · ${analysis.baseMonthCount} ${
                      analysis.baseMonthCount === 1 ? "mês" : "meses"
                    }`
                  : "Sem histórico"}
              </AppText>
            </View>

            <AppText
              variant="regular"
              style={[styles.statusSummary, { color: text }]}
            >
              {analysis.statusSummary}
            </AppText>

            <View style={[styles.divider, { backgroundColor: separator }]} />

            <View style={styles.detailRow}>
              <AppText
                variant="regular"
                style={[styles.detailLabel, { color: muted }]}
              >
                Entradas médias ({windowLabel})
              </AppText>
              <AppText
                variant="medium"
                style={[
                  styles.detailValue,
                  { color: dark ? "#81C784" : "#2E7D32" },
                ]}
              >
                + {formatCurrency(analysis.remainingAverageIncome)}
              </AppText>
            </View>

            <View style={styles.detailRow}>
              <AppText
                variant="regular"
                style={[styles.detailLabel, { color: muted }]}
              >
                Saídas esperadas ({windowLabel})
              </AppText>
              <AppText
                variant="medium"
                style={[styles.detailValue, { color: danger }]}
              >
                - {formatCurrency(analysis.remainingAverageExpenses)}
              </AppText>
            </View>

            {analysis.pendingFixedExpensesRemaining > 0 && (
              <View style={styles.detailRow}>
                <AppText
                  variant="regular"
                  style={[styles.detailLabel, { color: muted }]}
                >
                  Despesas fixas no período
                </AppText>
                <AppText
                  variant="medium"
                  style={[styles.detailValue, { color: danger }]}
                >
                  - {formatCurrency(analysis.pendingFixedExpensesRemaining)}
                </AppText>
              </View>
            )}

            {analysis.plannedExpense > 0 && (
              <View style={styles.detailRow}>
                <AppText
                  variant="regular"
                  style={[styles.detailLabel, { color: muted }]}
                >
                  Gastos previstos no mês
                </AppText>
                <AppText
                  variant="medium"
                  style={[styles.detailValue, { color: danger }]}
                >
                  - {formatCurrency(analysis.plannedExpense)}
                </AppText>
              </View>
            )}

            <View style={[styles.divider, { backgroundColor: separator }]} />

            <View style={styles.detailRow}>
              <View style={{ flex: 1 }}>
                <AppText
                  variant="medium"
                  style={[styles.totalLabel, { color: text }]}
                >
                  Saldo estimado ({monthLabel})
                </AppText>
                <AppText
                  variant="regular"
                  style={[styles.subNote, { color: muted }]}
                >
                  Considera demais contas e fixas; exclui apenas bens duráveis
                </AppText>
              </View>
              <AppText
                variant="medium"
                style={[styles.totalAmount, { color: balanceColor }]}
              >
                {formatCurrency(analysis.estimatedEndOfMonthBalance)}
              </AppText>
            </View>
          </View>
        )}
      </View>
    );
  }

  if (loading && !refreshing && !list.length) {
    return <Load />;
  }

  const currentPeriodLabel = `${SHORT_MONTHS[selectedMonth].toLowerCase()}/${selectedYear}`;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={monthItems}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[brand]}
            tintColor={brand}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <View style={[styles.kpiCard, { backgroundColor: card }]}>
              <View style={styles.kpiInfoColumn}>
                <AppText
                  variant="light"
                  style={[styles.kpiLabel, { color: muted }]}
                >
                  Caixa livre atual
                </AppText>
                <AppText
                  variant="bold"
                  style={[styles.kpiValue, { color: text }]}
                >
                  {formatCurrency(availableFreeCash)}
                </AppText>
              </View>

              {canEdit && (
                <TouchableOpacity
                  style={[styles.addButtonRight, { backgroundColor: brand }]}
                  onPress={openModal}
                  activeOpacity={0.85}
                >
                  <Plus size={22} color="#fff" strokeWidth={1.75} />
                </TouchableOpacity>
              )}
            </View>

            <View style={[styles.periodCard, { backgroundColor: card }]}>
              <TouchableOpacity
                style={styles.periodHeader}
                onPress={() => setPickerOpen((v) => !v)}
                activeOpacity={0.75}
              >
                <View style={styles.periodTitleRow}>
                  <AppText
                    variant="medium"
                    style={[styles.periodLabel, { color: text }]}
                  >
                    Período: {currentPeriodLabel.toUpperCase()}
                  </AppText>
                </View>
                {pickerOpen ? (
                  <ChevronUp size={18} color={muted} strokeWidth={1.75} />
                ) : (
                  <ChevronDown size={18} color={muted} strokeWidth={1.75} />
                )}
              </TouchableOpacity>

              {pickerOpen && (
                <MonthYearPicker
                  month={selectedMonth}
                  year={selectedYear}
                  onChangeMonth={setSelectedMonth}
                  onChangeYear={setSelectedYear}
                  style={{ marginTop: 6 }}
                />
              )}
            </View>

            {renderDecisionSummary(periodAnalysis)}

            <View style={styles.listSectionHeader}>
              <AppText
                variant="regular"
                style={[styles.listSectionSubtitle, { color: muted }]}
              >
                {monthItems.length}{" "}
                {monthItems.length === 1 ? "item" : "itens"}
              </AppText>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Calendar size={28} color={muted} strokeWidth={1.75} />
            <AppText
              variant="medium"
              style={[styles.emptyTitle, { color: text }]}
            >
              Nenhum gasto previsto em {currentPeriodLabel}
            </AppText>
            <AppText
              variant="regular"
              style={[styles.emptyText, { color: muted }]}
            >
              Toque em "+" para simular ou registrar um gasto para este mês.
            </AppText>
          </View>
        }
        renderItem={({ item }) => {
          const dateLabel = item.data
            ? new Date(item.data).toLocaleDateString("pt-BR")
            : "—";
          const monthAmount = expenseValueInMonth(
            item,
            selectedYear,
            selectedMonth
          );
          const subtitle =
            item.tipo === "Parcelada"
              ? `${item.tipo} · ${item.quantidadeParcelas || "?"}x · ${dateLabel}`
              : `${item.tipo || "Gasto"} · ${dateLabel}`;

          return (
            <SwipeCard
              icon={Calendar}
              iconColor={dark ? "#FFB74D" : "#EF6C00"}
              tint={dark ? "#3D2E1A" : "#FFF3E0"}
              title={item.descricao || "Gasto previsto"}
              subtitle={subtitle}
              value={formatCurrency(monthAmount || Number(item.valor) || 0)}
              open={openId === item.id}
              onOpenChange={(v) => setOpenId(v ? item.id : null)}
              actions={
                canEdit
                  ? [
                      {
                        key: "go",
                        icon: Check,
                        label: "Registrar",
                        backgroundColor: brand,
                        onPress: () => requestRegister(item),
                      },
                      {
                        key: "del",
                        icon: Trash,
                        label: "Excluir",
                        backgroundColor: danger,
                        onPress: () => deleteExpense(item),
                      },
                    ]
                  : []
              }
            />
          );
        }}
      />

      <Modal
        visible={modalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={Platform.OS === "ios" ? 40 : 0}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setModalOpen(false)}
          />
          <View style={[styles.modalCard, { backgroundColor: card }]}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 40 }}
            >
              <AppText
                variant="bold"
                style={[styles.modalTitle, { color: text }]}
              >
                Novo gasto previsto
              </AppText>

              <TouchableOpacity
                style={[styles.field, { backgroundColor: surface }]}
                onPress={() => setTypeModalOpen(true)}
              >
                <AppText
                  variant="regular"
                  style={[styles.fieldLabel, { color: muted }]}
                >
                  Tipo
                </AppText>
                <View style={styles.fieldRow}>
                  <AppText
                    variant="medium"
                    style={[
                      styles.fieldValue,
                      { color: type ? text : muted },
                    ]}
                  >
                    {type || "Selecione o tipo"}
                  </AppText>
                  <ChevronDown size={18} color={muted} strokeWidth={1.75} />
                </View>
              </TouchableOpacity>

              {!!type && type !== "Parcelada" && (
                <TouchableOpacity
                  style={[styles.field, { backgroundColor: surface }]}
                  onPress={() => setShowDatePicker(true)}
                >
                  <AppText
                    variant="regular"
                    style={[styles.fieldLabel, { color: muted }]}
                  >
                    Data prevista
                  </AppText>
                  <AppText
                    variant="medium"
                    style={[styles.fieldValue, { color: text }]}
                  >
                    {paymentDate.toLocaleDateString("pt-BR")}
                  </AppText>
                </TouchableOpacity>
              )}
              {showDatePicker && (
                <DateTimePicker
                  value={paymentDate}
                  mode="date"
                  display="default"
                  onChange={(_, d) => {
                    setShowDatePicker(false);
                    if (d) {
                      setPaymentDate(d);
                      setFirstDate(addOneMonth(d));
                    }
                  }}
                />
              )}

              <View style={[styles.field, { backgroundColor: surface }]}>
                <AppText
                  variant="regular"
                  style={[styles.fieldLabel, { color: muted }]}
                >
                  Descrição
                </AppText>
                <TextInput
                  style={[styles.fieldInput, { color: text }]}
                  value={description}
                  onChangeText={setDescription}
                  placeholder="Ex.: Manutenção do som"
                  placeholderTextColor={muted}
                />
              </View>

              <View style={[styles.field, { backgroundColor: surface }]}>
                <AppText
                  variant="regular"
                  style={[styles.fieldLabel, { color: muted }]}
                >
                  Valor total
                </AppText>
                <TextInput
                  style={[styles.fieldInput, { color: text }]}
                  value={amountText}
                  onChangeText={setAmountText}
                  keyboardType="decimal-pad"
                  placeholder="0,00"
                  placeholderTextColor={muted}
                />
              </View>

              {type === "Parcelada" && (
                <>
                  <View style={[styles.field, { backgroundColor: surface }]}>
                    <AppText
                      variant="regular"
                      style={[styles.fieldLabel, { color: muted }]}
                    >
                      Quantidade de parcelas
                    </AppText>
                    <TextInput
                      style={[styles.fieldInput, { color: text }]}
                      value={installmentCount}
                      onChangeText={setInstallmentCount}
                      keyboardType="number-pad"
                      placeholder="2"
                      placeholderTextColor={muted}
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.field, { backgroundColor: surface }]}
                    onPress={() => setShowFirstDatePicker(true)}
                  >
                    <AppText
                      variant="regular"
                      style={[styles.fieldLabel, { color: muted }]}
                    >
                      Data da primeira parcela
                    </AppText>
                    <AppText
                      variant="medium"
                      style={[styles.fieldValue, { color: text }]}
                    >
                      {firstDate.toLocaleDateString("pt-BR")}
                    </AppText>
                  </TouchableOpacity>
                  {showFirstDatePicker && (
                    <DateTimePicker
                      value={firstDate}
                      mode="date"
                      display="default"
                      onChange={(_, d) => {
                        setShowFirstDatePicker(false);
                        if (d) setFirstDate(d);
                      }}
                    />
                  )}
                </>
              )}

              <TouchableOpacity
                style={[styles.field, { backgroundColor: surface }]}
                onPress={() => setMinistryModalOpen(true)}
              >
                <AppText
                  variant="regular"
                  style={[styles.fieldLabel, { color: muted }]}
                >
                  Ministério (opcional)
                </AppText>
                <View style={styles.fieldRow}>
                  <AppText
                    variant="medium"
                    style={[
                      styles.fieldValue,
                      { color: ministry ? text : muted },
                    ]}
                  >
                    {ministry || "Selecione o ministério"}
                  </AppText>
                  <ChevronDown size={18} color={muted} strokeWidth={1.75} />
                </View>
              </TouchableOpacity>

              <View
                style={[
                  styles.field,
                  { backgroundColor: surface, minHeight: 64 },
                ]}
              >
                <AppText
                  variant="regular"
                  style={[styles.fieldLabel, { color: muted }]}
                >
                  Observação
                </AppText>
                <TextInput
                  style={[styles.fieldInput, { color: text, minHeight: 36 }]}
                  value={notes}
                  onChangeText={setNotes}
                  multiline
                  placeholder="Opcional"
                  placeholderTextColor={muted}
                />
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.cancelButton, { backgroundColor: surface }]}
                  onPress={() => setModalOpen(false)}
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
                  onPress={saveExpense}
                  disabled={saving}
                >
                  <AppText variant="bold" style={styles.confirmButtonText}>
                    {saving ? "Salvando..." : "Salvar"}
                  </AppText>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={typeModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setTypeModalOpen(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setTypeModalOpen(false)}
        >
          <Pressable
            style={[styles.pickerCard, { backgroundColor: card }]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.modalTitle, { color: text }]}
            >
              Tipo
            </AppText>
            {EXPENSE_TYPES.map((item, index) => {
              const active = type === item.id;
              const last = index === EXPENSE_TYPES.length - 1;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[
                    styles.pickerItem,
                    !last && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: separator,
                    },
                  ]}
                  onPress={() => chooseType(item.id)}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <AppText
                      variant="medium"
                      style={[styles.pickerTitle, { color: text }]}
                    >
                      {item.id}
                    </AppText>
                    <AppText
                      variant="regular"
                      style={[styles.pickerExample, { color: muted }]}
                    >
                      {item.exemplo}
                    </AppText>
                  </View>
                  {active && (
                    <Check size={18} color={brand} strokeWidth={1.75} />
                  )}
                </TouchableOpacity>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={ministryModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMinistryModalOpen(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setMinistryModalOpen(false)}
        >
          <Pressable
            style={[styles.pickerCard, { backgroundColor: card }]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.modalTitle, { color: text }]}
            >
              Ministério
            </AppText>
            <ScrollView style={{ maxHeight: 360 }}>
              <TouchableOpacity
                style={[
                  styles.pickerItem,
                  {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: separator,
                  },
                ]}
                onPress={() => {
                  setMinistry("");
                  setMinistryModalOpen(false);
                }}
              >
                <AppText
                  variant="medium"
                  style={[styles.pickerTitle, { color: muted }]}
                >
                  Nenhum
                </AppText>
                {!ministry && (
                  <Check size={18} color={brand} strokeWidth={1.75} />
                )}
              </TouchableOpacity>
              {(MINISTRIES || []).map((m, index) => {
                const active = ministry === m;
                const last = index === (MINISTRIES || []).length - 1;
                return (
                  <TouchableOpacity
                    key={m}
                    style={[
                      styles.pickerItem,
                      !last && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: separator,
                      },
                    ]}
                    onPress={() => {
                      setMinistry(m);
                      setMinistryModalOpen(false);
                    }}
                  >
                    <AppText
                      variant="medium"
                      style={[styles.pickerTitle, { color: text }]}
                    >
                      {m}
                    </AppText>
                    {active && (
                      <Check size={18} color={brand} strokeWidth={1.75} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: {
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: 100,
    gap: 8,
  },
  headerBlock: { marginBottom: 4 },
  periodCard: {
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
  },
  periodHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  periodTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  periodLabel: {
    fontSize: 13,
  },
  kpiCard: {
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  addButtonRight: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  kpiInfoColumn: {
    flex: 1,
  },
  kpiLabel: { fontSize: 12, marginBottom: 2 },
  kpiValue: { fontSize: 22 },
  decisionBox: {
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
  },
  decisionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  decisionHeaderRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  decisionBodyOpen: {
    marginTop: 10,
  },
  statusMetaRow: {
    marginBottom: 6,
  },
  listSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingHorizontal: 4,
    marginBottom: 2,
  },
  listSectionSubtitle: {
    fontSize: 12,
  },
  subNote: {
    fontSize: 11,
    lineHeight: 15,
  },
  badge: {
    borderRadius: 10,
  },
  badgeText: {
    fontSize: 13,
  },
  baseMonthsText: {
    fontSize: 11,
  },
  statusSummary: {
    fontSize: 13,
    lineHeight: 18,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 10,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 3,
  },
  detailLabel: {
    fontSize: 12,
    flex: 1,
  },
  detailValue: {
    fontSize: 12,
  },
  totalLabel: {
    fontSize: 13,
  },
  totalAmount: {
    fontSize: 14,
  },
  empty: {
    marginTop: 18,
    marginBottom: 12,
    alignItems: "center",
    paddingHorizontal: 24,
  },
  emptyTitle: { marginTop: 12, fontSize: 15 },
  emptyText: {
    marginTop: 6,
    fontSize: 13,
    textAlign: "center",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    padding: 16,
  },
  modalCard: { borderRadius: 20, padding: 16, maxHeight: "92%" },
  pickerCard: { borderRadius: 20, padding: 16, maxHeight: "80%" },
  modalTitle: { fontSize: 17, marginBottom: 12 },
  field: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
  },
  fieldLabel: {
    fontSize: 11,
    marginBottom: 4,
  },
  fieldRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  fieldValue: { fontSize: 15, flex: 1 },
  fieldInput: { fontSize: 15, padding: 0 },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
    marginBottom: 8,
  },
  cancelButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  cancelButtonText: { fontSize: 14 },
  confirmButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  confirmButtonText: { fontSize: 14, color: "#fff" },
  pickerItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    gap: 12,
  },
  pickerTitle: { fontSize: 15 },
  pickerExample: {
    marginTop: 3,
    fontSize: 12,
    lineHeight: 16,
  },
});