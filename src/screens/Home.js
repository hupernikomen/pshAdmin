import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  Modal,
  Pressable,
  Animated,
} from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AlarmClock,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Calendar,
  Check,
  Hand,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react-native";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import Balance from "../componentes/Balance";
import SwipeCard from "../componentes/SwipeCard";
import HomeHeader from "../componentes/HomeHeader";
import TopSplash from "../componentes/TopSplash";
import AppText from "../componentes/AppText";
import { endOfDayTs, toTs } from "../utils/financial";
import {
  roundCurrency,
  calculatePreviousMonthBalance,
  calculateAvailableBalance,
  calculateProjectedBalance,
} from "../domain/balanceRules";
import {
  EMERGENCY_RESERVE_NAME,
  getEmergencyReserveReminder,
} from "../domain/cashBoxRules";
import {
  totalTithesInMonth,
  calculateClosedMonthsTitheAverage,
} from "../domain/titheRules";
import { projectionHorizonMonths } from "../domain/futureExpensesRules";

import { useFinancial } from "../context/FinancialContext";
import { useChurch } from "../context/ChurchContext";
import { verificarAvaliacaoAoEntrar } from "../utils/appReview";

import { incomeInMonth, expensesInMonth } from "../services/homeService";
import { buildPayablesItems, canSettleInstallment } from "../domain/accountsRules";
import { enrichFixedExpense } from "../services/fixedExpensesService";
import {
  fetchLastAccessInfo,
  syncMemberLastAccess,
} from "../services/membersService";
import {
  approveOrRejectQrCashRegister,
  listQrCashRegistersPendingApproval,
} from "../services/salesService";

const NEXT_BILL_WINDOW_DAYS = 5;
const AnimatedFlatList = Animated.createAnimatedComponent(FlatList);

function startOfDayTs(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
}

function formatDueDeadline(vencimentoTs, now) {
  const hojeInicio = startOfDayTs(now);
  const vencInicio = startOfDayTs(new Date(Number(vencimentoTs)));
  const diffDias = Math.round(
    (vencInicio - hojeInicio) / (1000 * 60 * 60 * 24)
  );

  if (diffDias <= 0) return "Vence hoje";
  if (diffDias === 1) return "Vence amanhã";
  return `Vence em ${diffDias} dias`;
}

function formatFirstName(nomeBruto) {
  const texto = String(nomeBruto || "").trim();
  if (!texto) return "Membro";
  if (texto.includes("@")) {
    const prefixo = texto.split("@")[0];
    return prefixo
      ? prefixo.charAt(0).toUpperCase() + prefixo.slice(1)
      : "Membro";
  }
  const primeiro = texto.split(" ")[0];
  return primeiro
    ? primeiro.charAt(0).toUpperCase() + primeiro.slice(1)
    : "Membro";
}

function formatLastAccess(info) {
  const ts = toTs(info?.ts);
  if (!ts) return null;

  const now = new Date();
  const data = new Date(ts);
  const mesmoDia =
    data.getDate() === now.getDate() &&
    data.getMonth() === now.getMonth() &&
    data.getFullYear() === now.getFullYear();

  const nomeMembro = formatFirstName(info?.name);

  if (mesmoDia) {
    const hora = data.toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `${nomeMembro} entrou às ${hora}`;
  }

  const diaMes = data.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
  });
  return `${nomeMembro} entrou em ${diaMes}`;
}

export default function Home() {
  const finance = useFinancial();
  const {
    balance,
    availableBalance,
    totalReserved,
    totalReceivable,
    totalPayable,
    totalFixedExpenses,
    projectedBalance,
    cashBoxes,
    fixedExpenses,
    financeData,
    loading,
    financesReady,
    fetchMovementHistory,
    loadCashBoxes,
    loadFixedExpenses,
    depositToCashBox,
    recordMonthlyReserveDecision,
    currencyFormatter,
  } = finance;

  const {
    activeChurch,
    userChurches,
    selectChurch,
    canEditFinances,
    pendingOnboardingSuccess,
  } = useChurch();

  const { user } = useAuth();
  const { showAlert } = useAppAlert();
  const { colors } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const scrollY = useRef(new Animated.Value(0)).current;
  const awaitingRecordReturnRef = useRef(false);

  const [referenceDate, setReferenceDate] = useState(() => new Date());
  const [refreshing, setRefreshing] = useState(false);
  const [openCardId, setOpenCardId] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [switchingChurch, setSwitchingChurch] = useState(false);
  const [lastAccessText, setLastAccessText] = useState(null);
  const [processingReserve, setProcessingReserve] = useState(false);
  const [pendingCashRegisters, setPendingCashRegisters] = useState([]);
  const [processingCashRegisterId, setProcessingCashRegisterId] = useState(null);

  const photo = user?.photoURL || null;
  const name = user?.displayName || "Conta";
  const noChurch = !activeChurch?.id;
  const multipleChurches = (userChurches || []).length > 1;
  const hasWritePermission = canEditFinances
    ? canEditFinances()
    : true;

  const principal = colors.brand;
  const muted = colors.muted;
  const bg = colors.background;

  // Sem igreja: vai para a entrada de criação em 4 telas (boas-vindas,
  // nome, saldo inicial e criando), não para Configurações.
  useEffect(() => {
    if (!noChurch) return;
    if (typeof navigation.replace === "function") {
      navigation.replace("CriarIgreja");
    } else {
      navigation.navigate("CriarIgreja");
    }
  }, [noChurch, navigation]);

  // Igreja recém-criada pelo onboarding: o App desmonta as rotas e
  // volta para a Home quando a igreja vira ativa, então a tela de
  // sucesso ("Igreja criada!") não aparece sozinha — a Home
  // redireciona de volta para o onboarding no modo sucesso.
  useEffect(() => {
    if (!pendingOnboardingSuccess) return;
    if (typeof navigation.replace === "function") {
      navigation.replace("CriarIgreja", { sucesso: true });
    } else {
      navigation.navigate("CriarIgreja", { sucesso: true });
    }
  }, [pendingOnboardingSuccess, navigation]);

  // Avaliação na Play Store: ao entrar no app, se a igreja já tem
  // registros suficientes, pede a avaliação (uma única vez por membro).
  // A contagem é da igreja (`financeData` = todos os registros dela),
  // não do aparelho.
  useEffect(() => {
    if (!financesReady) return;
    if (!activeChurch?.id) return;
    verificarAvaliacaoAoEntrar(user?.uid, financeData.length);
  }, [financesReady, activeChurch?.id, user?.uid, financeData.length]);

  useEffect(() => {
    const unsubscribe = navigation.addListener("focus", () => {
      setReferenceDate(new Date());
      if (!awaitingRecordReturnRef.current) return;
      awaitingRecordReturnRef.current = false;
      Promise.all([
        fetchMovementHistory?.(),
        loadFixedExpenses?.(),
        loadCashBoxes?.(),
      ]).catch(() => {});
    });
    return unsubscribe;
  }, [navigation, fetchMovementHistory, loadFixedExpenses, loadCashBoxes]);

  const topSplashTranslateY = scrollY.interpolate({
    inputRange: [0, 320],
    outputRange: [0, -190],
    extrapolate: "extend",
  });

  function formatValueWithoutCurrency(valor, sinal = "+") {
    const num = Number(valor) || 0;
    const texto = currencyFormatter
      ? currencyFormatter.format(num)
      : num.toFixed(2).replace(".", ",");
    return sinal ? `${sinal} ${texto}` : texto;
  }

  const loadPendingCashRegisters = useCallback(async () => {
    if (!activeChurch?.id || !hasWritePermission) {
      setPendingCashRegisters([]);
      return [];
    }
    try {
      const listaCaixas = await listQrCashRegistersPendingApproval(
        activeChurch.id
      );
      setPendingCashRegisters(listaCaixas);
      return listaCaixas;
    } catch {
      setPendingCashRegisters([]);
      return [];
    }
  }, [activeChurch?.id, hasWritePermission]);

  useEffect(() => {
    loadPendingCashRegisters();
  }, [loadPendingCashRegisters]);

  useEffect(() => {
    navigation.setOptions({ headerShown: false });
  }, [navigation]);

  useEffect(() => {
    let ativo = true;

    async function atualizarAcesso() {
      if (!activeChurch?.id) {
        if (ativo) setLastAccessText(null);
        return;
      }

      const info = await fetchLastAccessInfo(activeChurch.id);
      if (ativo) {
        setLastAccessText(formatLastAccess(info));
      }

      if (user?.uid) {
        await syncMemberLastAccess({
          igrejaId: activeChurch.id,
          userId: user.uid,
          email: user.email,
        });
      }
    }

    atualizarAcesso();
    return () => {
      ativo = false;
    };
  }, [activeChurch?.id, user?.uid, user?.email]);

  async function handleSelectChurch(churchId) {
    if (!churchId || churchId === activeChurch?.id || switchingChurch) {
      setPickerOpen(false);
      return;
    }

    try {
      setSwitchingChurch(true);
      setPickerOpen(false);
      await selectChurch?.(churchId);
    } catch {
      showAlert({
        title: "Erro",
        message: "Não foi possível trocar de igreja.",
      });
    } finally {
      setSwitchingChurch(false);
    }
  }

  async function handleConfirmQrCashRegister(targetRegister) {
    if (!targetRegister?.id || processingCashRegisterId) return;
    if (!hasWritePermission) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil atual não permite aprovar caixas.",
      });
      return;
    }

    try {
      setProcessingCashRegisterId(targetRegister.id);
      const result = await approveOrRejectQrCashRegister({
        cashRegister: targetRegister,
        action: "confirmar",
        userId: user?.uid || null,
      });
      setPendingCashRegisters((prev) => prev.filter((c) => c.id !== targetRegister.id));
      setOpenCardId(null);
      await Promise.all([fetchMovementHistory?.(), loadCashBoxes?.()]);
      showAlert({
        title: "Caixa confirmado",
        message: `Recebidos R$ ${currencyFormatter.format(
          result.confirmedTotal
        )} lançados no histórico${
          result.laterCount > 0
            ? ` e ${result.laterCount}${
                result.laterCount === 1 ? "item" : "itens"
              } enviados para A receber (30 dias).`
            : "."
        }`,
      });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível confirmar o caixa.",
      });
    } finally {
      setProcessingCashRegisterId(null);
    }
  }

  async function executeQrCashRegisterRejection(targetRegister) {
    if (!targetRegister?.id || processingCashRegisterId) return;

    try {
      setProcessingCashRegisterId(targetRegister.id);
      await approveOrRejectQrCashRegister({
        cashRegister: targetRegister,
        action: "rejeitar",
        userId: user?.uid || null,
      });
      setPendingCashRegisters((prev) => prev.filter((c) => c.id !== targetRegister.id));
      setOpenCardId(null);
      showAlert({
        title: "Caixa rejeitado",
        message:
          "O caixa foi rejeitado, excluído do banco e não entrou no financeiro.",
      });
    } catch (e) {
      showAlert({
        title: "Erro ao excluir caixa",
        message: e?.message || "Não foi possível rejeitar o caixa.",
      });
    } finally {
      setProcessingCashRegisterId(null);
    }
  }

  function handleRejectQrCashRegister(targetRegister) {
    if (!targetRegister?.id || processingCashRegisterId) return;
    if (!hasWritePermission) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil atual não permite rejeitar caixas.",
      });
      return;
    }

    const targetRegisterName =
      String(targetRegister?.nomeCaixa || targetRegister?.titulo || "").trim() || "Caixa";

    showAlert({
      title: "Confirmar rejeição",
      message: `Deseja rejeitar e excluir "${targetRegisterName}" (${formatValueWithoutCurrency(
        targetRegister.totalGeral,
        "+"
      )})? Essa decisão não tem volta`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Rejeitar",
          style: "destructive",
          onPress: () => executeQrCashRegisterRejection(targetRegister),
        },
      ],
    });
  }

  function handlePayNextBill(alertObj) {
    if (!alertObj) return;

    if (!hasWritePermission) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil atual não permite registrar pagamentos.",
      });
      return;
    }

    setOpenCardId(null);

    if (alertObj.origem === "fixa") {
      const fixed = alertObj.rawItem || {};
      const fixedAmount = Number(
        alertObj.valor ?? fixed.valorFixo ?? fixed.valor ?? 0
      );
      const roundedAmount = Number.isFinite(fixedAmount)
        ? Number(fixedAmount.toFixed(2))
        : 0;
      const fixedMinistry = String(
        fixed.ministerio || fixed.ministerioNome || alertObj.ministerio || ""
      ).trim();

      awaitingRecordReturnRef.current = true;
      navigation.navigate("Registro", {
        preencherGasto: {
          tipoMovimento: "saida",
          tipo: "À vista",
          condicaoPagamento: "À vista",
          categoriaBem: "fixa",
          despesaFixa: true,
          despesaFixaId: fixed.id || null,
          descricao: fixed.nome || alertObj.label || "Despesa fixa",
          ministerio: fixedMinistry,
          ministerioId: fixed.ministerioId || "",
          valor: roundedAmount,
          valorPrevisto: roundedAmount,
          observacao: fixed.observacao || "",
          data: new Date().getTime(),
        },
      });
      return;
    }

    const item = alertObj.rawItem || {};
    if (!canSettleInstallment(item)) {
      showAlert({
        title: "Ordem das parcelas",
        message: "Pague a parcela anterior em aberto antes desta.",
      });
      return;
    }

    const missingAmount = Number(
      alertObj.valor ?? item.falta ?? item.valorParcela ?? item.valor ?? 0
    );
    const roundedAmount = Number.isFinite(missingAmount)
      ? Number(missingAmount.toFixed(2))
      : 0;
    const itemMinistry = String(
      item.ministerio || item.ministerioNome || alertObj.ministerio || ""
    ).trim();
    const isInstallment =
      Boolean(item.isParcela) ||
      item.tipo === "Parcelado" ||
      item.tipo === "Parcelada" ||
      item.condicaoPagamento === "Parcelado";
    const itemCondition = isInstallment ? "Parcelado" : "À vista";
    const itemCategory = ["duravel", "fixa"].includes(item.categoriaBem)
      ? item.categoriaBem
      : "consumo";

    awaitingRecordReturnRef.current = true;
    navigation.navigate("Registro", {
      preencherGasto: {
        tipoMovimento: "saida",
        tipo: itemCondition,
        condicaoPagamento: itemCondition,
        categoriaBem: itemCategory,
        despesaFixa: itemCategory === "fixa",
        descricao: item.descricao || item.tipo || alertObj.label || "Conta",
        ministerio: itemMinistry,
        ministerioId: item.ministerioId || "",
        valor: roundedAmount,
        valorPrevisto: roundedAmount,
        observacao: item.observacao || "",
        data: new Date().getTime(),
        origemContaId: item.id || null,
        parcelaNumero: item.parcelaNumero || null,
      },
    });
  }

  const onRefresh = async () => {
    if (noChurch) {
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    setReferenceDate(new Date());
    await Promise.all([
      fetchMovementHistory(),
      loadCashBoxes?.(),
      loadFixedExpenses?.(),
      loadPendingCashRegisters(),
    ]);
    setRefreshing(false);
  };

  const list = financeData || [];
  const now = referenceDate;
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  const todayLimit = endOfDayTs(now);

  const currentMonthIncome = list.reduce(
    (acc, i) => acc + incomeInMonth(i, currentMonth, currentYear, todayLimit),
    0
  );

  const currentMonthExpenses = list.reduce(
    (acc, i) => acc + expensesInMonth(i, currentMonth, currentYear, todayLimit),
    0
  );

  const currentBalance = roundCurrency(balance);
  const inCashBoxes = roundCurrency(totalReserved);
  const freeCash =
    typeof availableBalance === "number"
      ? roundCurrency(availableBalance)
      : calculateAvailableBalance(currentBalance, inCashBoxes);
  const cashBoxCount = (cashBoxes || []).length;
  const previousBalance = calculatePreviousMonthBalance(
    currentBalance,
    currentMonthIncome,
    currentMonthExpenses
  );

  const receivableTotal = roundCurrency(Number(totalReceivable) || 0);
  const futureExpenses = roundCurrency(Number(totalPayable) || 0);
  const futureProjection =
    typeof projectedBalance === "number"
      ? roundCurrency(projectedBalance)
      : calculateProjectedBalance(currentBalance, receivableTotal, futureExpenses);
  const projectionMonths = projectionHorizonMonths(list, now);

  const emergencyReminder = useMemo(
    () => getEmergencyReserveReminder(cashBoxes, now),
    [cashBoxes, now]
  );

  async function handleConfirmMonthlyReserve() {
    if (!emergencyReminder || processingReserve) return;

    if (!hasWritePermission) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil atual não permite movimentar caixinhas.",
      });
      return;
    }

    const currentAvailable = calculateAvailableBalance(balance, totalReserved);
    if (emergencyReminder.monthlyAmount > currentAvailable + 0.001) {
      showAlert({
        title: "Saldo insuficiente",
        message: `Você precisa de R$ ${currencyFormatter.format(
          emergencyReminder.monthlyAmount
        )}, mas o caixa livre disponível é R$ ${currencyFormatter.format(
          currentAvailable
        )}.`,
      });
      return;
    }

    try {
      setProcessingReserve(true);
      await depositToCashBox(
        emergencyReminder.cashBoxId,
        emergencyReminder.monthlyAmount
      );
      await recordMonthlyReserveDecision(
        emergencyReminder.currentCycle,
        "reservado"
      );
      setOpenCardId(null);
      showAlert({
        title: "Reserva realizada",
        message: `R$ ${currencyFormatter.format(
          emergencyReminder.monthlyAmount
        )} reservados na ${EMERGENCY_RESERVE_NAME}.`,
      });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível reservar o valor.",
      });
    } finally {
      setProcessingReserve(false);
    }
  }

  async function handleDeclineMonthlyReserve() {
    if (!emergencyReminder || processingReserve) return;

    if (!hasWritePermission) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil atual não permite alterar este lembrete.",
      });
      return;
    }

    try {
      setProcessingReserve(true);
      await recordMonthlyReserveDecision(
        emergencyReminder.currentCycle,
        "desistiu"
      );
      setOpenCardId(null);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível atualizar o lembrete.",
      });
    } finally {
      setProcessingReserve(false);
    }
  }

  const nextBillDue = useMemo(() => {
    const todayStart = startOfDayTs(now);
    const deadlineLimit = endOfDayTs(
      new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + NEXT_BILL_WINDOW_DAYS
      )
    );

    const pending = buildPayablesItems(list)
      .filter((item) => (Number(item?.falta) || 0) > 0.001)
      .map((item) => {
        const dueTs = toTs(
          item.vencimento || item.dataVencimento || item.data
        );
        const installmentText = item.isParcela
          ? ` · Parc. ${item.parcelaNumero}/${item.parcelaTotal}`
          : "";
        return {
          origem: "futura",
          rawItem: item,
          dueTs,
          label: item.descricao || item.tipo || "Conta a vencer",
          ministerio: item.ministerio || item.ministerioNome || "",
          extraSub: installmentText,
          valor: Number(item.falta) || 0,
        };
      });

    const activeFixed = (fixedExpenses || [])
      .map((fx) => enrichFixedExpense(fx, now, list))
      .filter((fx) => fx && fx.ativo !== false)
      .map((fx) => {
        const dueTs = toTs(
          fx.proximoVencimentoMs || fx.proximoVencimentoDate
        );
        return {
          origem: "fixa",
          rawItem: fx,
          dueTs,
          label: fx.nome || "Despesa fixa",
          ministerio: fx.ministerio || fx.ministerioNome || "",
          extraSub: " · Fixa",
          valor: Number(fx.valorFixo) || 0,
        };
      });

    const eligible = [...pending, ...activeFixed]
      .filter(({ dueTs }) => dueTs >= todayStart && dueTs <= deadlineLimit)
      .sort((a, b) => a.dueTs - b.dueTs);

    const chosen = eligible[0];
    if (!chosen) return null;

    const deadlineText = formatDueDeadline(chosen.dueTs, now);

    return {
      id: "proxima-conta-7d",
      origem: chosen.origem,
      rawItem: chosen.rawItem,
      label: chosen.label,
      ministerio: chosen.ministerio,
      sub: `${deadlineText}${chosen.extraSub}`,
      value: formatValueWithoutCurrency(chosen.valor, "-"),
      valor: chosen.valor,
      icon: AlarmClock,
      tint: "#FFFBEB",
      iconColor: "#D97706",
    };
  }, [list, fixedExpenses, now, currencyFormatter]);

  const monthTithesTotal = useMemo(
    () => totalTithesInMonth(list, currentMonth, currentYear, todayLimit),
    [list, currentMonth, currentYear, todayLimit]
  );

  const closedMonthsTitheAverage = useMemo(
    () =>
      calculateClosedMonthsTitheAverage({
        list,
        currentMonth,
        currentYear,
        limitTs: todayLimit,
        churchCreatedAt: activeChurch?.createdAt,
      }),
    [list, currentMonth, currentYear, todayLimit, activeChurch?.createdAt]
  );

  const activeFixedTotal = roundCurrency(Number(totalFixedExpenses) || 0);

  const summaryItems = useMemo(
    () => [
      {
        id: "1",
        label: "A receber",
        sub: "Recebimentos futuros",
        value: formatValueWithoutCurrency(receivableTotal, "+"),
        icon: ArrowDown,
        tint: "#F0FDF4",
        iconColor: "#10B981",
        route: "AReceber",
      },
      {
        id: "2",
        label: "Despesas Fixas",
        sub: "Recorrências mensais",
        value: formatValueWithoutCurrency(activeFixedTotal, "-"),
        icon: Calendar,
        tint: "#FFFBEB",
        iconColor: "#F59E0B",
        route: "DespesasFixas",
      },
      {
        id: "3",
        label: "Despesas Futuras",
        sub: "Parcelamentos e combinados",
        value: formatValueWithoutCurrency(futureExpenses, "-"),
        icon: ArrowUp,
        tint: "#FEF2F2",
        iconColor: "#EF4444",
        route: "Payables",
      },
      {
        id: "4",
        label: "Dízimos",
        sub: `R$ ${currencyFormatter.format(closedMonthsTitheAverage)}/mês`,
        value: formatValueWithoutCurrency(monthTithesTotal, "+"),
        icon: Hand,
        tint: "#EFF6FF",
        iconColor: "#3B82F6",
        route: "Dizimos",
      },
    ],
    [
      receivableTotal,
      futureExpenses,
      activeFixedTotal,
      monthTithesTotal,
      closedMonthsTitheAverage,
      currencyFormatter,
    ]
  );

  const headerProps = {
    photo,
    name,
    churchName: activeChurch?.nome || "Igreja",
    lastAccessText,
    multipleChurches,
    onPressChurch: () => {
      if (multipleChurches && !switchingChurch) setPickerOpen(true);
    },
    principal,
    text: colors.text,
    onPressAvatar: () => navigation.openDrawer(),
    paddingTop: Math.max(insets.top, 8) + 10,
  };

  if (noChurch) return <Load />;
  if (!financesReady && !refreshing) return <Load />;
  if (loading && !refreshing) return <Load />;

  const currentQueuedRegister = pendingCashRegisters[0] || null;
  const cashRegisterCardId = currentQueuedRegister ? `caixa-qr-${currentQueuedRegister.id}` : null;
  const cashRegisterOpen = Boolean(cashRegisterCardId && openCardId === cashRegisterCardId);
  const emergencyOpen = openCardId === emergencyReminder?.id;
  const nextBillOpen = openCardId === nextBillDue?.id;

  const currentRegisterName = currentQueuedRegister
    ? String(currentQueuedRegister.nomeCaixa || currentQueuedRegister.titulo || "").trim() ||
      "Caixa"
    : "";

  const currentRegisterSubtitle = currentQueuedRegister
    ? `Espécie + PIX R$ ${currencyFormatter.format(
        (Number(currentQueuedRegister.totalEspecie) || 0) +
          (Number(currentQueuedRegister.totalPix) || 0)
      )} · Depois R$ ${currencyFormatter.format(
        Number(currentQueuedRegister.totalDepois) || 0
      )}`
    : "";

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFillObject,
          { transform: [{ translateY: topSplashTranslateY }] },
        ]}
      >
        <TopSplash color={colors.brand} />
      </Animated.View>

      <AnimatedFlatList
        data={summaryItems}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: true }
        )}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[principal]}
            tintColor={principal}
          />
        }
        ListHeaderComponentStyle={{ marginBottom: 7 }}
        ListHeaderComponent={
          <View>
            <HomeHeader {...headerProps} />

            <Balance
              freeCash={freeCash}
              currentBalance={currentBalance}
              previousBalance={previousBalance}
              futureProjection={futureProjection}
              projectionMonths={projectionMonths}
              cashBoxCount={cashBoxCount}
              inCashBoxes={inCashBoxes}
            />

            {emergencyReminder && (
              <View
                style={[
                  styles.nextBillSection,
                  { borderColor: colors.soft },
                ]}
              >
                <SwipeCard
                  icon={ShieldCheck}
                  iconColor="#10B981"
                  tint="#ECFDF5"
                  title={emergencyReminder.nome}
                  subtitle={`Dia ${
                    emergencyReminder.diaAgendado
                  } · Livre R$ ${currencyFormatter.format(freeCash)}`}
                  value={formatValueWithoutCurrency(
                    emergencyReminder.monthlyAmount,
                    "+"
                  )}
                  open={emergencyOpen}
                  onOpenChange={(isOpen) => {
                    if (isOpen) {
                      setOpenCardId(emergencyReminder.id);
                    } else if (emergencyOpen) {
                      setOpenCardId(null);
                    }
                  }}
                  actions={[
                    {
                      key: "reservar",
                      label: "Reservar",
                      icon: Check,
                      backgroundColor: "#16A34A",
                      onPress: handleConfirmMonthlyReserve,
                    },
                    {
                      key: "desistir",
                      label: "Desistir",
                      icon: X,
                      backgroundColor: "#DC2626",
                      onPress: handleDeclineMonthlyReserve,
                    },
                  ]}
                  onPress={() =>
                    setOpenCardId(
                      emergencyOpen ? null : emergencyReminder.id
                    )
                  }
                />
              </View>
            )}

            {nextBillDue && (
              <View
                style={[
                  styles.nextBillSection,
                  { borderColor: colors.soft },
                ]}
              >
                <AppText
                  variant="medium"
                  style={[styles.sectionTitle, { color: colors.text }]}
                >
                  Próximos vencimentos
                </AppText>

                <SwipeCard
                  icon={nextBillDue.icon}
                  iconColor={nextBillDue.iconColor}
                  tint={nextBillDue.tint}
                  title={nextBillDue.label}
                  subtitle={nextBillDue.sub}
                  value={nextBillDue.value}
                  open={nextBillOpen}
                  onOpenChange={(isOpen) => {
                    if (isOpen) {
                      setOpenCardId(nextBillDue.id);
                    } else if (nextBillOpen) {
                      setOpenCardId(null);
                    }
                  }}
                  actions={[
                    {
                      key: "pagar",
                      label:
                        nextBillDue.origem === "fixa" ? "Registrar" : "Pagar",
                      icon: Check,
                      backgroundColor: "#16A34A",
                      onPress: () => handlePayNextBill(nextBillDue),
                    },
                  ]}
                  onPress={() =>
                    setOpenCardId(nextBillOpen ? null : nextBillDue.id)
                  }
                />
              </View>
            )}

            {hasWritePermission && currentQueuedRegister && (
              <View
                style={[
                  styles.nextBillSection,
                  { borderColor: colors.soft },
                ]}
              >
                <View style={styles.sectionHeaderRow}>
                  <AppText
                    variant="medium"
                    style={[styles.sectionTitle, { color: colors.text }]}
                  >
                    Resultado de caixa pendente
                  </AppText>
                  {pendingCashRegisters.length > 1 && (
                    <AppText
                      variant="regular"
                      style={[styles.sectionCounter, { color: muted }]}
                    >
                      {pendingCashRegisters.length} na fila
                    </AppText>
                  )}
                </View>

                <SwipeCard
                  icon={Wallet}
                  iconColor={principal}
                  tint="#EFF6FF"
                  title={currentRegisterName}
                  subtitle={currentRegisterSubtitle}
                  value={formatValueWithoutCurrency(
                    currentQueuedRegister.totalGeral,
                    "+"
                  )}
                  open={cashRegisterOpen}
                  onOpenChange={(isOpen) => {
                    if (isOpen) {
                      setOpenCardId(cashRegisterCardId);
                    } else if (cashRegisterOpen) {
                      setOpenCardId(null);
                    }
                  }}
                  actions={[
                    {
                      key: "confirmar",
                      label: "Confirmar",
                      icon: Check,
                      backgroundColor: "#16A34A",
                      onPress: () => handleConfirmQrCashRegister(currentQueuedRegister),
                    },
                    {
                      key: "rejeitar",
                      label: "Rejeitar",
                      icon: X,
                      backgroundColor: "#DC2626",
                      onPress: () => handleRejectQrCashRegister(currentQueuedRegister),
                    },
                  ]}
                  onPress={() =>
                    setOpenCardId(cashRegisterOpen ? null : cashRegisterCardId)
                  }
                />
              </View>
            )}
          </View>
        }
        renderItem={({ item }) => (
          <SwipeCard
            key={item.id || item.label}
            icon={item.icon}
            iconColor={item.iconColor}
            tint={item.tint}
            title={item.label}
            subtitle={item.sub}
            value={item.value}
            open={openCardId === (item.id || item.label)}
            onOpenChange={(isOpen) => {
              if (isOpen) {
                setOpenCardId(item.id || item.label);
              } else if (openCardId === (item.id || item.label)) {
                setOpenCardId(null);
              }
            }}
            actions={
              item.route
                ? [
                    {
                      key: "go",
                      icon: ArrowRight,
                      backgroundColor: principal,
                      onPress: () => navigation.navigate(item.route),
                    },
                  ]
                : []
            }
            onPress={
              item.route ? () => navigation.navigate(item.route) : undefined
            }
          />
        )}
        ListFooterComponent={<View style={{ height: 100 }} />}
      />

      <Modal
        visible={pickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerOpen(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setPickerOpen(false)}
        >
          <Pressable
            style={[styles.modalCard, { backgroundColor: colors.card }]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.modalTitle, { color: colors.text }]}
            >
              Selecionar igreja
            </AppText>

            {(userChurches || []).map((ig) => {
              const ativa = ig.igrejaId === activeChurch?.id;
              return (
                <TouchableOpacity
                  key={ig.igrejaId}
                  style={[
                    styles.optionItem,
                    ativa && {
                      backgroundColor: "#f1fbf0",
                    },
                  ]}
                  onPress={() => handleSelectChurch(ig.igrejaId)}
                  activeOpacity={0.75}
                >
                  <AppText
                    variant={ativa ? "bold" : "medium"}
                    style={[
                      styles.optionText,
                      { color: ativa ? principal : colors.text },
                    ]}
                    numberOfLines={1}
                  >
                    {ig.nome || "Igreja"}
                  </AppText>
                  {ativa && (
                    <Check
                      size={18}
                      color={principal}
                     strokeWidth={1.75}
                    />
                  )}
                </TouchableOpacity>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}


const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    gap: 7,
    paddingHorizontal: 16,
  },
  nextBillSection: {
    marginTop: 14,
    padding: 10,
    borderRadius: 20,
    borderWidth: 1.5,
    gap: 7,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  sectionTitle: {
    fontSize: 13,
  },
  sectionCounter: {
    fontSize: 11.5,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    borderRadius: 18,
    padding: 16,
    gap: 6,
  },
  modalTitle: {
    fontSize: 16,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  optionItem: {
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  optionText: {
    flex: 1,
    fontSize: 14,
  },
});