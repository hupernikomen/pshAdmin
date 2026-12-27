import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  TouchableOpacity,
  TextInput,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  StyleSheet,
  Animated,
  Modal,
  Pressable,
  ScrollView,
  Dimensions,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import {
  ArrowLeft,
  Banknote,
  CircleX,
  Clock,
  Delete,
  Eye,
  EyeOff,
  Menu,
  Plus,
  QrCode,
  Receipt,
  Trash,
  X,
} from "lucide-react-native";
import {
  useFocusEffect,
  useNavigation,
  useRoute,
  useTheme,
} from "@react-navigation/native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "../firebaseConnection";
import AppText from "../componentes/AppText";
import SwipeCard from "../componentes/SwipeCard";
import { useAppAlert } from "../context/AlertContext";
import { useAuth } from "../context/AuthContext";
import { useChurch } from "../context/ChurchContext";
import {
  findOpenQrCashRegister,
  fetchQrCashRegisterDocumentById,
  cashRegisterHasEntries,
  loadQrCashRegisterConfig,
  closeCashRegisterForApproval,
  deleteQrCashRegisterHistoryEntry,
  extractCashRegisterEntryFields,
  closeQrCashRegisterSale,
  formatRecordDateTime,
  formatCurrencyBRL,
  generatePixPayload,
  generateGuestQrCashRegister,
  readQrCashRegisterCache,
  clearQrCashRegisterCache,
  listQrCashRegistersPendingApproval,
  buildCashRegisterScopeKeys,
  removeItemFromCollection,
  summarizeRecordItems,
  saveQrCashRegisterCache,
  sumEntryList,
} from "../services/salesService";

const ID_AD_HOC_ITEM = "__valor_avulso__";
const ID_PAY_LATER_ITEM = "__pagamento_depois__";
const DEFAULT_CASH_REGISTER_NAME = "Caixa Vendas";
const QR_SESSION_KEYS = [
  "@tig_sessao_qr_v1",
  "@tig_sessao_qr",
  "@qr_sessao",
  "sessaoQr",
];

const useSafeHook = (hookFunction) => {
  try {
    return hookFunction();
  } catch {
    return null;
  }
};

function historyMethodMeta(method, dark, palette) {
  if (method === "pix") {
    return {
      label: "PIX",
      icon: QrCode,
      color: palette.pixColor,
      tint: dark ? "#281D10" : "#FFFBEB",
    };
  }
  if (method === "depois") {
    return {
      label: "Depois",
      icon: Clock,
      color: palette.negative,
      tint: dark ? "#2A1515" : "#FEF2F2",
    };
  }
  return {
    label: "Espécie",
    icon: Banknote,
    color: palette.income,
    tint: dark ? "#11221c" : "#F0FDF4",
  };
}

// Menu suspenso no mesmo modelo do AppPicker: um ícone isolado que,
// ao tocar, abre uma telinha flutuante ancorada logo abaixo dele,
// sem escurecer a tela. As opções mostram só o título; a destrutiva
// ("Fechar Caixa") vai em vermelho. Tocar fora fecha. Usado dentro
// da tela de valores do Caixa Vendas, no canto superior esquerdo.
function DropdownMenu({ options = [], disabled = false }) {
  const { colors, dark } = useTheme();
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState(null);
  const buttonRef = useRef(null);

  const openMenu = useCallback(() => {
    if (disabled) return;
    // Mede o ícone e só então abre, para a telinha já nascer no lugar.
    buttonRef.current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height });
      setOpen(true);
    });
  }, [disabled]);

  const closeMenu = useCallback(() => {
    setOpen(false);
  }, []);

  const text = colors.text;
  const card = colors.card;
  const negative = colors.negative || "#C62828";
  const separator = colors.border || (dark ? "#3a3a3a" : "#ececec");

  // Geometria do menuzinho, como no AppPicker: largura só para o
  // maior título (mín. 180, máx. 300), alinhado à esquerda do ícone.
  const windowSize = Dimensions.get("window");
  const longestLabel = useMemo(
    () =>
      options.reduce(
        (m, o) => Math.max(m, String(o.label ?? "").length),
        0
      ),
    [options]
  );
  const popupWidth = Math.min(300, Math.max(180, longestLabel * 8.5 + 64));
  const popupLeft = anchor
    ? Math.max(
        8,
        Math.min(anchor.x, windowSize.width - popupWidth - 8)
      )
    : 0;
  const popupTop = anchor ? anchor.y + anchor.height + 8 : 0;
  const estimatedHeight = Math.min(300, options.length * 44 + 12);

  return (
    <>
      <Pressable
        ref={buttonRef}
        onPress={openMenu}
        disabled={disabled}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        style={styles.menuButton}
      >
        <Menu size={22} color={text} strokeWidth={1.75} />
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={closeMenu}
      >
        {/* Fundo transparente (sem escurecer a tela): tocar fora fecha. */}
        <Pressable style={styles.menuOverlay} onPress={closeMenu}>
          {anchor ? (
            <Pressable
              style={[
                styles.menuPopup,
                {
                  backgroundColor: card,
                  left: popupLeft,
                  top: popupTop,
                  width: popupWidth,
                  maxHeight: estimatedHeight,
                },
              ]}
              onPress={() => {}}
            >
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
              >
                {options.map((opt, index) => {
                  const last = index === options.length - 1;
                  return (
                    <Pressable
                      key={String(opt.label ?? index)}
                      disabled={opt.disabled}
                      style={[
                        styles.menuItem,
                        !last && {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: separator,
                        },
                        opt.disabled && styles.menuItemDisabled,
                      ]}
                      onPress={() => {
                        closeMenu();
                        opt.onPress?.();
                      }}
                    >
                      <AppText
                        variant="medium"
                        numberOfLines={1}
                        style={[
                          styles.menuItemText,
                          { color: opt.danger ? negative : text },
                        ]}
                      >
                        {opt.label}
                      </AppText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </Pressable>
          ) : null}
        </Pressable>
      </Modal>
    </>
  );
}

export default function Sales(props = {}) {
  const { colors, dark } = useTheme();
  const route = useSafeHook(useRoute);
  const navigation = useSafeHook(useNavigation);
  const { showAlert } = useAppAlert();
  const auth = useAuth();
  const churchCtx = useChurch?.() || {};

  const listRef = useRef(null);
  const buyerInputRef = useRef(null);
  const previousScopeRef = useRef("");

  const params = props?.route?.params || route?.params || {};
  const initialSession =
    props?.sessaoQr || params?.sessaoQr || auth?.sessaoQr || params || null;

  const [qrSession, setQrSession] = useState(() => initialSession);
  const [qrAccessMeta, setQrAccessMeta] = useState(null);
  const [churchDefaultConfig, setChurchDefaultConfig] = useState(null);

  // Só existem duas visões: "avulso" (calculadora, inicial e única forma
  // de venda) e "historico". Não há mais produtos nesta tela.
  const [contentType, setContentType] = useState("avulso");
  const [qrCashRegisterHistoryDoc, setQrCashRegisterHistoryDoc] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [openHistoryId, setOpenHistoryId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const [openCashRegister, setOpenCashRegister] = useState(null);
  const [pendingApprovalCashRegister, setPendingApprovalCashRegister] = useState(null);
  const [cashRegisterTotalHidden, setCashRegisterTotalHidden] = useState(false);
  const [totalsExpanded, setTotalsExpanded] = useState(false);
  const totalsAnim = useRef(new Animated.Value(0)).current;

  const [paymentMethodsVisible, setPaymentMethodsVisible] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState(null);
  const [adHocCents, setAdHocCents] = useState(0);
  const [basketMap, setBasketMap] = useState({});
  const [pendingPayLater, setPendingPayLater] = useState(null);
  const [buyerName, setBuyerName] = useState("");
  const [payLaterBuyerWarning, setPayLaterBuyerWarning] = useState(false);
  const [finalizingSale, setFinalizingSale] = useState(false);
  const [guestLeaving, setGuestLeaving] = useState(false);

  const [closeCashRegisterModalVisible, setCloseCashRegisterModalVisible] = useState(false);
  const [closingCashRegister, setClosingCashRegister] = useState(false);
  const [qrModalVisible, setQrModalVisible] = useState(false);
  const [generatingGuestQr, setGeneratingGuestQr] = useState(false);
  const [guestQr, setGuestQr] = useState(null);

  const brand = colors.brand || colors.primary || "#65C556";
  const income = "#10B981";
  const negative = "#EF4444";
  const pixColor = "#F59E0B";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const cardBg = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const bg = colors.background;
  const softBg = colors.soft || (dark ? "#2a2c30" : "#f4f5f7");
  const borderSubtle = colors.border || (dark ? "#3a3a3a" : "#ececec");
  const hiddenBg = colors.hidden || softBg;
  const placeholder = dark ? "#656565ff" : "#b7babcff";
  const payLaterInactiveBg = dark ? "#2b2e35" : "#f5f7f8";
  const textOnColor = "#ffffff";

  useEffect(() => {
    Animated.spring(totalsAnim, {
      toValue: totalsExpanded ? 1 : 0,
      friction: 8,
      tension: 110,
      useNativeDriver: false,
    }).start();
  }, [totalsExpanded, totalsAnim]);

  const limparVendaAtual = useCallback(() => {
    setBasketMap({});
    setPendingPayLater(null);
    setSelectedMethod(null);
    setPaymentMethodsVisible(false);
    setBuyerName("");
    setPayLaterBuyerWarning(false);
  }, []);

  useEffect(() => {
    const candidate =
      props?.sessaoQr || params?.sessaoQr || auth?.sessaoQr || null;
    if (!candidate) return;
    const changed = [
      "igrejaId",
      "qrId",
      "caixaId",
      "chavePix",
      "nomeRecebedor",
    ].some((k) => candidate[k] !== qrSession?.[k]);
    if (changed) setQrSession(candidate);
  }, [props?.sessaoQr, params?.sessaoQr, auth?.sessaoQr, qrSession]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (qrSession?.igrejaId) return;
      for (const key of QR_SESSION_KEYS) {
        try {
          const raw = await AsyncStorage.getItem(key);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          const data = parsed?.sessaoQr || parsed;
          if (data?.igrejaId && active) {
            setQrSession(data);
            break;
          }
        } catch {}
      }
    })();
    return () => {
      active = false;
    };
  }, [qrSession?.igrejaId]);

  const churchId =
    churchCtx?.getIgrejaId?.() ||
    churchCtx?.igrejaAtiva?.id ||
    qrSession?.igrejaId ||
    props?.igrejaId ||
    params?.igrejaId ||
    auth?.sessaoQr?.igrejaId ||
    "";
  const churchName =
    churchCtx?.igrejaAtiva?.nome ||
    qrSession?.igrejaNome ||
    props?.igrejaNome ||
    params?.igrejaNome ||
    auth?.sessaoQr?.igrejaNome ||
    "Igreja";
  const qrId =
    qrSession?.qrId ||
    qrSession?.id ||
    props?.qrId ||
    params?.qrId ||
    auth?.sessaoQr?.qrId ||
    "";

  const caixaBloqueadoPorAprovacao = Boolean(pendingApprovalCashRegister?.id);

  const isQrGuest = useMemo(() => {
    const hasDefaultUser = Boolean(auth?.user?.uid || auth?.user?.id);
    const hasQrAccess = Boolean(
      qrId ||
        qrSession?.qrId ||
        qrAccessMeta?.qrId ||
        params?.modoConvidado ||
        props?.modoConvidado
    );
    return !hasDefaultUser && hasQrAccess;
  }, [
    auth?.user?.uid,
    auth?.user?.id,
    qrId,
    qrSession?.qrId,
    qrAccessMeta?.qrId,
    params?.modoConvidado,
    props?.modoConvidado,
  ]);

  const signOutGuest = useCallback(async () => {
    if (guestLeaving) return;
    try {
      setGuestLeaving(true);
      await Promise.all(
        QR_SESSION_KEYS.map((key) =>
          AsyncStorage.removeItem(key).catch(() => {})
        )
      );
      setQrSession(null);
      setQrAccessMeta(null);
      setGuestQr(null);
      setOpenCashRegister(null);
      setPendingApprovalCashRegister(null);
      setQrCashRegisterHistoryDoc(null);
      limparVendaAtual();

      const logoutAction =
        auth?.sairQr ||
        auth?.encerrarSessaoQr ||
        auth?.logoutQr ||
        auth?.limparSessaoQr ||
        auth?.sair ||
        auth?.signOut ||
        auth?.logout ||
        churchCtx?.sairQr ||
        churchCtx?.limparSessaoQr;
      if (typeof logoutAction === "function") await logoutAction();
    } catch (e) {
      showAlert({
        title: "Erro ao sair",
        message: e?.message || "Não foi possível encerrar a sessão convidado.",
      });
    } finally {
      setGuestLeaving(false);
    }
  }, [guestLeaving, limparVendaAtual, auth, churchCtx, showAlert]);

  const explicitId = String(
    qrSession?.caixaId ||
      params?.caixaId ||
      qrAccessMeta?.caixaId ||
      churchDefaultConfig?.caixaIdPadrao ||
      ""
  ).trim();

  const loadChurchDefaultConfig = useCallback(async () => {
    if (!churchId) {
      setChurchDefaultConfig(null);
      setQrAccessMeta(null);
      return null;
    }
    const { defaultConfig, accessMeta } = await loadQrCashRegisterConfig(
      churchId,
      qrId
    );
    if (defaultConfig) setChurchDefaultConfig(defaultConfig);
    setQrAccessMeta(accessMeta);
    return defaultConfig;
  }, [churchId, qrId]);

  useEffect(() => {
    loadChurchDefaultConfig();
  }, [loadChurchDefaultConfig]);

  const {
    scope: chaveEscopoCaixa,
    activeKey: chaveStorageCaixa,
    cacheKey: chaveCacheCaixa,
  } = useMemo(
    () =>
      buildCashRegisterScopeKeys({
        churchId,
        cashRegisterId: explicitId,
        cashRegisterName: DEFAULT_CASH_REGISTER_NAME,
        qrId,
      }),
    [churchId, explicitId, qrId]
  );

  const saveCashRegisterCache = useCallback(
    async (cashRegisterDoc) => {
      if (
        caixaBloqueadoPorAprovacao ||
        !cashRegisterHasEntries(cashRegisterDoc) ||
        cashRegisterDoc?.status !== "aberto"
      ) {
        await clearQrCashRegisterCache({
          cacheKey: chaveCacheCaixa,
          activeKey: chaveStorageCaixa,
        });
        return;
      }
      await saveQrCashRegisterCache({
        cacheKey: chaveCacheCaixa,
        activeKey: chaveStorageCaixa,
        cashRegister: { ...cashRegisterDoc, nomeCaixa: DEFAULT_CASH_REGISTER_NAME, status: "aberto" },
      });
    },
    [caixaBloqueadoPorAprovacao, chaveCacheCaixa, chaveStorageCaixa]
  );

  const loadChurchCashRegister = useCallback(async () => {
    if (!churchId) {
      setOpenCashRegister(null);
      setPendingApprovalCashRegister(null);
      setQrCashRegisterHistoryDoc(null);
      return null;
    }

    try {
      const pendingItems = await listQrCashRegistersPendingApproval(churchId);
      const currentPending = pendingItems[0] || null;
      setPendingApprovalCashRegister(currentPending);
      if (currentPending) {
        setOpenCashRegister(null);
        setQrCashRegisterHistoryDoc(null);
        limparVendaAtual();
        await clearQrCashRegisterCache({
          cacheKey: chaveCacheCaixa,
          activeKey: chaveStorageCaixa,
        });
        return null;
      }
    } catch {
      setPendingApprovalCashRegister(null);
    }

    const { savedId, compatibleCache } = await readQrCashRegisterCache({
      churchId,
      explicitId,
      configuredCashRegisterName: DEFAULT_CASH_REGISTER_NAME,
      activeKey: chaveStorageCaixa,
      cacheKey: chaveCacheCaixa,
    });

    const normalizedCache = cashRegisterHasEntries(compatibleCache)
      ? { ...compatibleCache, nomeCaixa: DEFAULT_CASH_REGISTER_NAME, status: "aberto" }
      : null;
    if (normalizedCache) setOpenCashRegister(normalizedCache);

    try {
      const remote = await findOpenQrCashRegister({
        churchId,
        preferredCashRegisterId: savedId || explicitId,
      });
      if (
        remote &&
        remote.status === "aberto" &&
        remote.igrejaId === churchId &&
        cashRegisterHasEntries(remote)
      ) {
        const normalizedRemote = {
          ...remote,
          nomeCaixa: DEFAULT_CASH_REGISTER_NAME,
          status: "aberto",
        };
        setOpenCashRegister(normalizedRemote);
        await saveCashRegisterCache(normalizedRemote);
        return normalizedRemote;
      }
      if (normalizedCache) {
        setOpenCashRegister(normalizedCache);
        return normalizedCache;
      }
      setOpenCashRegister(null);
      setQrCashRegisterHistoryDoc(null);
      return null;
    } catch {
      return normalizedCache || null;
    }
  }, [
    churchId,
    explicitId,
    chaveStorageCaixa,
    chaveCacheCaixa,
    limparVendaAtual,
    saveCashRegisterCache,
  ]);

  useFocusEffect(
    useCallback(() => {
      loadChurchCashRegister();
    }, [loadChurchCashRegister])
  );

  const currentCashRegisterId =
    !caixaBloqueadoPorAprovacao && cashRegisterHasEntries(openCashRegister)
      ? openCashRegister.id || ""
      : "";

  const cashRegisterPixConfig = useMemo(
    () => ({
      chavePix:
        churchDefaultConfig?.chavePix ||
        openCashRegister?.chavePix ||
        qrSession?.chavePix ||
        params?.chavePix ||
        qrAccessMeta?.chavePix ||
        "",
      nomeRecebedor:
        churchDefaultConfig?.nomeRecebedor ||
        openCashRegister?.nomeRecebedor ||
        qrSession?.nomeRecebedor ||
        params?.nomeRecebedor ||
        qrAccessMeta?.nomeRecebedor ||
        churchName ||
        "",
      cidade:
        churchDefaultConfig?.cidade ||
        openCashRegister?.cidade ||
        qrSession?.cidade ||
        params?.cidade ||
        qrAccessMeta?.cidade ||
        "",
    }),
    [
      churchDefaultConfig,
      openCashRegister,
      qrSession,
      params,
      qrAccessMeta,
      churchName,
    ]
  );

  const openGuestQrModal = useCallback(async () => {
    if (caixaBloqueadoPorAprovacao) {
      showAlert({
        title: "Caixa aguardando aprovação",
        message:
          "O caixa anterior foi encerrado e aguarda baixa do tesoureiro ou admin antes de abrir outro.",
      });
      return;
    }
    if (!churchId) {
      showAlert({
        title: "Igreja não identificada",
        message: "Não foi possível identificar a igreja para gerar o QR Code.",
      });
      return;
    }

    setQrModalVisible(true);
    if (guestQr?.qrPayload) return;

    try {
      setGeneratingGuestQr(true);
      const qrData = await generateGuestQrCashRegister({
        churchId,
        churchName,
        cashRegisterName: DEFAULT_CASH_REGISTER_NAME,
        pixConfig: cashRegisterPixConfig,
        currentCashRegisterId,
        openCashRegisterId: openCashRegister?.id || "",
        explicitId,
        createdByUid: auth?.user?.uid || auth?.uid || null,
        createdByName:
          auth?.user?.displayName || auth?.user?.email || "Tesouraria",
      });
      setGuestQr(qrData);
    } catch (e) {
      setQrModalVisible(false);
      showAlert({
        title: "Erro ao gerar QR Code",
        message:
          e?.message || "Não foi possível gerar o QR Code de compartilhamento.",
      });
    } finally {
      setGeneratingGuestQr(false);
    }
  }, [
    caixaBloqueadoPorAprovacao,
    churchId,
    churchName,
    guestQr,
    cashRegisterPixConfig,
    currentCashRegisterId,
    openCashRegister?.id,
    explicitId,
    auth,
    showAlert,
  ]);

  const totalsByMethod = useMemo(() => {
    if (caixaBloqueadoPorAprovacao || !cashRegisterHasEntries(openCashRegister)) {
      return { especie: 0, pix: 0, depois: 0 };
    }
    return {
      especie: sumEntryList(openCashRegister.lancamentosEspecie),
      pix: sumEntryList(openCashRegister.lancamentosPix),
      depois: sumEntryList(openCashRegister.lancamentosDepois),
    };
  }, [caixaBloqueadoPorAprovacao, openCashRegister]);

  const cashRegisterGrandTotal = useMemo(
    () =>
      Number(
        (
          totalsByMethod.especie +
          totalsByMethod.pix +
          totalsByMethod.depois
        ).toFixed(2)
      ),
    [totalsByMethod]
  );

  const canCloseCashRegister =
    !caixaBloqueadoPorAprovacao &&
    cashRegisterHasEntries(openCashRegister) &&
    cashRegisterGrandTotal > 0;

  const confirmCashRegisterClose = useCallback(async () => {
    if (closingCashRegister || !canCloseCashRegister) return;
    try {
      setClosingCashRegister(true);
      const { closedCashRegister } = await closeCashRegisterForApproval({
        openCashRegister,
        currentCashRegisterId,
        churchId,
        churchName,
        qrId,
        defaultCashRegisterName: DEFAULT_CASH_REGISTER_NAME,
        cacheKey: chaveCacheCaixa,
        activeKey: chaveStorageCaixa,
        closedByUid: auth?.user?.uid || auth?.uid || null,
        closedByName:
          auth?.user?.displayName ||
          auth?.user?.email ||
          (isQrGuest ? "Convidado QR" : "Tesouraria"),
      });

      setCloseCashRegisterModalVisible(false);
      setOpenCashRegister(null);
      setPendingApprovalCashRegister(
        closedCashRegister || { id: currentCashRegisterId, status: "aguardando_aprovacao" }
      );
      setQrCashRegisterHistoryDoc(null);
      setOpenHistoryId(null);
      limparVendaAtual();

      showAlert({
        title: "Caixa fechado",
        message:
          "O caixa foi encerrado e bloqueado até que o tesoureiro ou admin dê baixa no card do Home.",
      });
    } catch (e) {
      showAlert({
        title: "Erro ao fechar caixa",
        message: e?.message || "Não foi possível encerrar o caixa.",
      });
    } finally {
      setClosingCashRegister(false);
    }
  }, [
    closingCashRegister,
    canCloseCashRegister,
    openCashRegister,
    currentCashRegisterId,
    churchId,
    churchName,
    qrId,
    chaveCacheCaixa,
    chaveStorageCaixa,
    auth,
    isQrGuest,
    limparVendaAtual,
    showAlert,
  ]);

  const historyModeActive = contentType === "historico";
  const paymentModeActive =
    !historyModeActive && !caixaBloqueadoPorAprovacao && paymentMethodsVisible;
  const adHocModeActive =
    contentType === "avulso" && !paymentModeActive && !caixaBloqueadoPorAprovacao;

  // Botão de Histórico do Header: alterna entre a calculadora (avulso)
  // e o histórico. Ao ir para o histórico, fecha a seleção de pagamento,
  // como faziam as antigas abas.
  const toggleHistory = useCallback(() => {
    if (historyModeActive) {
      setContentType("avulso");
      return;
    }
    setPaymentMethodsVisible(false);
    setSelectedMethod(null);
    setPayLaterBuyerWarning(false);
    setContentType("historico");
  }, [historyModeActive]);

  // Opções do menu suspenso da tela de valores: Convidar Operador de
  // Caixa (= o QR que ficava no Header), Histórico e Fechar Caixa.
  // Para o convidado QR não há "Convidar".
  const menuOptions = useMemo(
    () => [
      ...(!isQrGuest
        ? [
            {
              label: "Convidar Operador de Caixa",
              onPress: openGuestQrModal,
              disabled: caixaBloqueadoPorAprovacao,
            },
          ]
        : []),
      { label: "Histórico", onPress: toggleHistory },
      {
        label: "Fechar Caixa",
        danger: true,
        onPress: () => {
          if (!canCloseCashRegister || closingCashRegister || finalizingSale) return;
          Keyboard.dismiss();
          setCloseCashRegisterModalVisible(true);
        },
        disabled: !canCloseCashRegister || closingCashRegister || finalizingSale,
      },
    ],
    [
      isQrGuest,
      openGuestQrModal,
      caixaBloqueadoPorAprovacao,
      toggleHistory,
      canCloseCashRegister,
      closingCashRegister,
      finalizingSale,
    ]
  );

  useEffect(() => {
    navigation?.setOptions?.({
      title: DEFAULT_CASH_REGISTER_NAME,
      headerLeft: isQrGuest
        ? () => (
            <TouchableOpacity
              onPress={signOutGuest}
              disabled={guestLeaving}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.75}
              style={[styles.headerBackButton, { borderWidth: 0 }]}
            >
              <ArrowLeft size={22} color={text} strokeWidth={1.75} />
            </TouchableOpacity>
          )
        : undefined,
    });
  }, [
    navigation,
    isQrGuest,
    signOutGuest,
    guestLeaving,
    text,
  ]);

  const loadQrCashRegisterHistory = useCallback(
    async (idOverride = "") => {
      const targetId = String(idOverride || currentCashRegisterId || "").trim();
      if (caixaBloqueadoPorAprovacao || !targetId) {
        setQrCashRegisterHistoryDoc(null);
        return;
      }
      try {
        setLoadingHistory(true);
        const fetchedDoc = await fetchQrCashRegisterDocumentById(targetId);
        setQrCashRegisterHistoryDoc(
          fetchedDoc || (cashRegisterHasEntries(openCashRegister) ? openCashRegister : null)
        );
      } finally {
        setLoadingHistory(false);
      }
    },
    [caixaBloqueadoPorAprovacao, currentCashRegisterId, openCashRegister]
  );

  useEffect(() => {
    if (!churchId) return;
    const baseScope = `${churchId}_${qrId || "PADRAO"}`;
    if (
      previousScopeRef.current &&
      previousScopeRef.current !== baseScope
    ) {
      limparVendaAtual();
      setQrCashRegisterHistoryDoc(null);
      setOpenHistoryId(null);
    }
    previousScopeRef.current = baseScope;
    loadChurchCashRegister();
  }, [churchId, qrId, chaveEscopoCaixa, loadChurchCashRegister, limparVendaAtual]);

  useEffect(() => {
    if (caixaBloqueadoPorAprovacao) {
      limparVendaAtual();
      setQrCashRegisterHistoryDoc(null);
      setOpenHistoryId(null);
    }
  }, [caixaBloqueadoPorAprovacao, limparVendaAtual]);

  useEffect(() => {
    if (contentType === "historico") loadQrCashRegisterHistory();
    else setOpenHistoryId(null);
  }, [contentType, loadQrCashRegisterHistory]);

  async function onRefresh() {
    setRefreshing(true);
    setOpenHistoryId(null);
    await loadChurchDefaultConfig();
    const updatedCashRegister = await loadChurchCashRegister();
    if (contentType === "historico") {
      await loadQrCashRegisterHistory(updatedCashRegister?.id || currentCashRegisterId);
    }
    setRefreshing(false);
  }

  const deleteHistoryEntry = useCallback(
    async (item) => {
      if (!item || deletingId || caixaBloqueadoPorAprovacao) return;
      const currentSource = cashRegisterHasEntries(qrCashRegisterHistoryDoc)
        ? qrCashRegisterHistoryDoc
        : cashRegisterHasEntries(openCashRegister)
        ? openCashRegister
        : null;

      try {
        setDeletingId(item.__idHistorico);
        setOpenHistoryId(null);
        if (
          pendingPayLater?.__idHistorico === item.__idHistorico
        ) {
          setPendingPayLater(null);
          setBasketMap((prev) => {
            const copia = { ...prev };
            delete copia[ID_PAY_LATER_ITEM];
            return copia;
          });
        }

        const { isCashRegisterEmpty, updatedDoc } =
          await deleteQrCashRegisterHistoryEntry({
            item,
            currentSource,
            currentCashRegisterId: currentSource?.id || currentCashRegisterId,
            defaultCashRegisterName: DEFAULT_CASH_REGISTER_NAME,
            cacheKey: chaveCacheCaixa,
            activeKey: chaveStorageCaixa,
          });

        if (isCashRegisterEmpty) {
          setOpenCashRegister(null);
          setQrCashRegisterHistoryDoc(null);
        } else if (updatedDoc) {
          setOpenCashRegister(updatedDoc);
          setQrCashRegisterHistoryDoc(updatedDoc);
        } else {
          await loadQrCashRegisterHistory();
        }
      } catch (e) {
        await loadChurchCashRegister();
        showAlert({
          title: "Erro ao excluir",
          message:
            e?.message || "Não foi possível excluir o item do histórico.",
        });
      } finally {
        setDeletingId(null);
      }
    },
    [
      deletingId,
      caixaBloqueadoPorAprovacao,
      qrCashRegisterHistoryDoc,
      openCashRegister,
      currentCashRegisterId,
      pendingPayLater,
      chaveCacheCaixa,
      chaveStorageCaixa,
      loadQrCashRegisterHistory,
      loadChurchCashRegister,
      showAlert,
    ]
  );

  const requestDeleteHistoryConfirmation = useCallback(
    (item) => {
      if (!item || deletingId || caixaBloqueadoPorAprovacao) return;
      const { label } = historyMethodMeta(item.__forma, dark, {
        pixColor,
        negative,
        income,
      });
      showAlert({
        title: "Excluir do histórico",
        message: `Deseja excluir este lançamento de ${label} (${formatCurrencyBRL(
          item.__valor
        )})?`,
        buttons: [
          { text: "Cancelar", style: "cancel" },
          {
            text: "Excluir",
            style: "destructive",
            onPress: () => deleteHistoryEntry(item),
          },
        ],
      });
    },
    [
      deletingId,
      caixaBloqueadoPorAprovacao,
      dark,
      pixColor,
      negative,
      income,
      showAlert,
      deleteHistoryEntry,
    ]
  );

  const handleSelectPayLater = useCallback(
    (item) => {
      if (
        !item ||
        item.__forma !== "depois" ||
        finalizingSale ||
        caixaBloqueadoPorAprovacao
      ) {
        return;
      }
      const itemAmount = Number((item.__valor || 0).toFixed(2));
      if (!Number.isFinite(itemAmount) || itemAmount <= 0) return;

      const buyer = String(
        item?.nomeComprador || item?.comprador || ""
      ).trim();
      setOpenHistoryId(null);
      setPendingPayLater(item);
      setBasketMap({
        [ID_PAY_LATER_ITEM]: {
          produto: {
            id: ID_PAY_LATER_ITEM,
            nome: buyer ? `Depois (${buyer})` : "Pagamento Depois",
            preco: itemAmount,
            pagamentoDepois: true,
          },
          quantidade: 1,
        },
      });
      setBuyerName("");
      setPayLaterBuyerWarning(false);
      setSelectedMethod(null);
      setPaymentMethodsVisible(true);
      setContentType("avulso");
      listRef.current?.scrollToOffset?.({ offset: 0, animated: true });
    },
    [finalizingSale, caixaBloqueadoPorAprovacao]
  );

  const historyRecords = useMemo(() => {
    if (caixaBloqueadoPorAprovacao) return [];
    const source = cashRegisterHasEntries(qrCashRegisterHistoryDoc)
      ? qrCashRegisterHistoryDoc
      : cashRegisterHasEntries(openCashRegister)
      ? openCashRegister
      : null;
    return extractCashRegisterEntryFields(source);
  }, [caixaBloqueadoPorAprovacao, qrCashRegisterHistoryDoc, openCashRegister]);

  const basketItems = useMemo(() => Object.values(basketMap), [basketMap]);

  const basketTotal = useMemo(
    () =>
      Number(
        basketItems
          .reduce(
            (acc, entry) =>
              acc +
              (Number(entry.produto?.preco) || 0) *
                (Number(entry.quantidade) || 0),
            0
          )
          .toFixed(2)
      ),
    [basketItems]
  );

  const basketItemCount = useMemo(
    () =>
      basketItems.reduce(
        (acc, entry) => acc + (Number(entry.quantidade) || 0),
        0
      ),
    [basketItems]
  );

  const hasCartValue =
    !caixaBloqueadoPorAprovacao && basketTotal > 0 && basketItems.length > 0;
  const canUsePayLater =
    !pendingPayLater &&
    hasCartValue &&
    Boolean(buyerName.trim());

  useEffect(() => {
    if (!hasCartValue) {
      setSelectedMethod(null);
      setPaymentMethodsVisible(false);
      setPayLaterBuyerWarning(false);
    }
  }, [hasCartValue]);

  const showingPartial = !caixaBloqueadoPorAprovacao && basketTotal > 0;

  const topHighlightAmount = useMemo(() => {
    if (caixaBloqueadoPorAprovacao) {
      return formatCurrencyBRL(pendingApprovalCashRegister?.totalGeral || 0);
    }
    if (showingPartial) return formatCurrencyBRL(basketTotal);
    if (cashRegisterTotalHidden) return "            ";
    return formatCurrencyBRL(cashRegisterGrandTotal);
  }, [
    caixaBloqueadoPorAprovacao,
    pendingApprovalCashRegister?.totalGeral,
    showingPartial,
    basketTotal,
    cashRegisterTotalHidden,
    cashRegisterGrandTotal,
  ]);

  const hideTopHighlight =
    !caixaBloqueadoPorAprovacao && !showingPartial && cashRegisterTotalHidden;

  const livePixPayload = useMemo(() => {
    try {
      const cents = Math.round(basketTotal * 100);
      const txid = `QR${String(cents).padStart(6, "0").slice(-8)}`;
      return generatePixPayload({
        amount: basketTotal,
        pixKey: cashRegisterPixConfig.chavePix,
        receiverName: cashRegisterPixConfig.nomeRecebedor,
        city: cashRegisterPixConfig.cidade,
        txid,
        pixConfig: cashRegisterPixConfig,
      });
    } catch {
      return "";
    }
  }, [basketTotal, cashRegisterPixConfig]);

  const addToBasket = useCallback(
    (produto) => {
      if (!produto?.id || caixaBloqueadoPorAprovacao) return;
      setBasketMap((prev) => {
        const base = { ...prev };
        delete base[ID_PAY_LATER_ITEM];
        return {
          ...base,
          [produto.id]: {
            produto,
            quantidade: (base[produto.id]?.quantidade || 0) + 1,
          },
        };
      });
      setPendingPayLater(null);
    },
    [caixaBloqueadoPorAprovacao]
  );

  const currentAdHocAmount = useMemo(
    () => Number((adHocCents / 100).toFixed(2)),
    [adHocCents]
  );

  const handleCalculatorDigit = useCallback(
    (digit) => {
      if (caixaBloqueadoPorAprovacao) return;
      setAdHocCents((prev) => {
        const prox = prev * 10 + digit;
        if (prox > 99999999) return prev;
        return prox;
      });
    },
    [caixaBloqueadoPorAprovacao]
  );

  const handleCalculatorBackspace = useCallback(() => {
    if (caixaBloqueadoPorAprovacao) return;
    setAdHocCents((prev) => Math.floor(prev / 10));
  }, [caixaBloqueadoPorAprovacao]);

  const handleCalculatorClear = useCallback(() => {
    if (caixaBloqueadoPorAprovacao) return;
    setAdHocCents(0);
  }, [caixaBloqueadoPorAprovacao]);

  const handleAddAdHocAmount = useCallback(() => {
    if (caixaBloqueadoPorAprovacao) return;
    const amountNum = Number((adHocCents / 100).toFixed(2));
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      showAlert({
        title: "Valor inválido",
        message: "Digite um valor maior que zero para inserir na venda.",
      });
      return;
    }
    addToBasket({
      id: `${ID_AD_HOC_ITEM}_${amountNum.toFixed(2)}`,
      nome: `Valor (${formatCurrencyBRL(amountNum)})`,
      preco: amountNum,
      avulso: true,
    });
    setAdHocCents(0);
    Keyboard.dismiss();
  }, [caixaBloqueadoPorAprovacao, adHocCents, addToBasket, showAlert]);

  const confirmSaleClose = useCallback(
    async (paymentMethod, buyerNameOverride) => {
      if (finalizingSale || caixaBloqueadoPorAprovacao) return;
      const trimmedBuyer = String(
        buyerNameOverride !== undefined
          ? buyerNameOverride
          : buyerName
      ).trim();

      if (paymentMethod === "depois") {
        if (pendingPayLater) return;
        if (!trimmedBuyer) {
          setPayLaterBuyerWarning(true);
          showAlert({
            title: "Nome obrigatório",
            message: "Preencha o nome do comprador antes de fechar em Depois.",
          });
          setTimeout(() => buyerInputRef.current?.focus(), 120);
          return;
        }
      }

      try {
        setFinalizingSale(true);
        Keyboard.dismiss();
        const buyerForRecord =
          pendingPayLater && !trimmedBuyer
            ? String(
                pendingPayLater?.nomeComprador ||
                  pendingPayLater?.comprador ||
                  ""
              ).trim()
            : trimmedBuyer;

        const { updatedCashRegister, confirmationMessage } =
          await closeQrCashRegisterSale({
            churchId,
            churchName,
            qrId,
            openCashRegister,
            explicitId,
            currentCashRegisterId,
            basketItems,
            total: basketTotal,
            paymentMethod,
            buyerName: buyerForRecord,
            displayCashRegisterName: DEFAULT_CASH_REGISTER_NAME,
          });

        let finalCashRegister = updatedCashRegister;
        if (
          pendingPayLater &&
          paymentMethod !== "depois" &&
          updatedCashRegister?.id &&
          db
        ) {
          const { newList: newPayLaterList } = removeItemFromCollection(
            updatedCashRegister?.lancamentosDepois,
            pendingPayLater
          );
          const newCashTotal = sumEntryList(
            updatedCashRegister?.lancamentosEspecie ?? []
          );
          const newPixTotal = sumEntryList(
            updatedCashRegister?.lancamentosPix ?? []
          );
          const newPayLaterTotal = sumEntryList(newPayLaterList);
          const payLaterRemovalPayload = {
            lancamentosDepois: newPayLaterList,
            totalEspecie: newCashTotal,
            totalPix: newPixTotal,
            totalDepois: newPayLaterTotal,
            totalGeral: Number(
              (newCashTotal + newPixTotal + newPayLaterTotal).toFixed(2)
            ),
            atualizadoEm: Date.now(),
          };
          await updateDoc(
            doc(db, "caixasQr", updatedCashRegister.id),
            payLaterRemovalPayload
          );
          finalCashRegister = { ...updatedCashRegister, ...payLaterRemovalPayload };
        }

        if (finalCashRegister?.id && finalCashRegister?.status === "aberto") {
          const updatedActiveCashRegister = {
            ...finalCashRegister,
            nomeCaixa: DEFAULT_CASH_REGISTER_NAME,
            status: "aberto",
            fechadoEm: null,
          };
          setOpenCashRegister(updatedActiveCashRegister);
          setQrCashRegisterHistoryDoc(updatedActiveCashRegister);
          await saveCashRegisterCache(updatedActiveCashRegister);
        }

        limparVendaAtual();
        showAlert({ title: "Registro", message: confirmationMessage });
      } catch (e) {
        await loadChurchCashRegister();
        showAlert({
          title: "Erro ao fechar conta",
          message: e?.message || "Não foi possível gravar o registro.",
        });
      } finally {
        setFinalizingSale(false);
      }
    },
    [
      finalizingSale,
      caixaBloqueadoPorAprovacao,
      buyerName,
      pendingPayLater,
      showAlert,
      churchId,
      churchName,
      qrId,
      openCashRegister,
      explicitId,
      currentCashRegisterId,
      basketItems,
      basketTotal,
      saveCashRegisterCache,
      limparVendaAtual,
      loadChurchCashRegister,
    ]
  );

  const handleConfirmSelected = useCallback(() => {
    if (!selectedMethod) return;
    if (caixaBloqueadoPorAprovacao) {
      showAlert({
        title: "Caixa aguardando aprovação",
        message:
          "Este caixa já foi fechado e aguarda baixa do tesoureiro ou admin no Home.",
      });
      return;
    }
    if (!hasCartValue) {
      showAlert({
        title: "Cesta vazia",
        message: "Informe um valor.",
      });
      return;
    }
    if (selectedMethod === "depois") {
      if (pendingPayLater) return;
      const trimmedBuyer = buyerName.trim();
      if (!trimmedBuyer) {
        setPayLaterBuyerWarning(true);
        setTimeout(() => buyerInputRef.current?.focus(), 120);
        return;
      }
      setPayLaterBuyerWarning(false);
      confirmSaleClose("depois", trimmedBuyer);
      return;
    }
    confirmSaleClose(selectedMethod);
  }, [
    selectedMethod,
    caixaBloqueadoPorAprovacao,
    hasCartValue,
    pendingPayLater,
    buyerName,
    confirmSaleClose,
    showAlert,
  ]);

  const handleTogglePaymentMethods = useCallback(() => {
    if (caixaBloqueadoPorAprovacao || !hasCartValue) return;
    setPaymentMethodsVisible((prev) => {
      const proximo = !prev;
      if (!proximo) {
        setSelectedMethod(null);
        setPayLaterBuyerWarning(false);
      }
      return proximo;
    });
  }, [caixaBloqueadoPorAprovacao, hasCartValue]);

  // "Desistir da venda" apaga a venda em andamento (itens da cesta e o
  // valor digitado) e volta para a calculadora limpa. Pede confirmação
  // porque é destrutivo; o registro do caixa não é tocado.
  const abandonSale = useCallback(() => {
    if (!hasCartValue && adHocCents <= 0) return;
    showAlert({
      title: "Desistir da venda",
      message: "Os itens desta venda serão apagados. Deseja continuar?",
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Desistir",
          style: "destructive",
          onPress: () => {
            limparVendaAtual();
            setAdHocCents(0);
          },
        },
      ],
    });
  }, [hasCartValue, adHocCents, limparVendaAtual, showAlert]);

  const listData = historyModeActive ? historyRecords : [];

  const totalOpacity = totalsAnim.interpolate({
    inputRange: [0, 0.35],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });
  const totalScale = totalsAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.9],
  });
  const subtotalsOpacity = totalsAnim.interpolate({
    inputRange: [0.45, 1],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const subtotalsTranslateY = totalsAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [6, 0],
  });

  const confirmEnabled =
    !caixaBloqueadoPorAprovacao &&
    hasCartValue &&
    Boolean(selectedMethod) &&
    (selectedMethod !== "depois" || canUsePayLater);

  const scrollableHeader = useMemo(
    () => (
      <View
        style={[styles.headerStack, { width: "100%", overflow: "hidden" }]}
      >
        {caixaBloqueadoPorAprovacao && (
          <View
            style={[
              styles.blockedWarningCard,
              {
                backgroundColor: dark ? "#2A1515" : "#FEF2F2",
                borderColor: negative,
              },
            ]}
          >
            <Receipt size={18} color={negative} strokeWidth={1.75} />
            <View style={styles.blockedWarningTextColumn}>
              <AppText
                variant="bold"
                style={[styles.blockedWarningTitle, { color: negative }]}
              >
                Caixa fechado · Aguardando baixa
              </AppText>
              <AppText
                variant="regular"
                style={[styles.blockedWarningDescription, { color: text }]}
              >
                Não é possível continuar este caixa até que o tesoureiro ou
                admin confirme ou rejeite o card no Home.
              </AppText>
            </View>
          </View>
        )}

        {!historyModeActive && (
          <>
            {(paymentModeActive || caixaBloqueadoPorAprovacao) && (
            <View
              style={[
                styles.singleCashRegisterCard,
                {
                  backgroundColor: cardBg,
                  width: "100%",
                  overflow: "hidden",
                },
              ]}
            >
              {caixaBloqueadoPorAprovacao ? (
                <View
                  style={[
                    styles.paymentTotalRow,
                    { borderBottomWidth: 0 },
                  ]}
                >
                  <AppText
                    variant="regular"
                    numberOfLines={1}
                    style={[styles.paymentTotalLabel, { color: muted }]}
                  >
                    Encerrado · Aguardando aprovação
                  </AppText>
                  <AppText
                    variant="medium"
                    numberOfLines={1}
                    style={[styles.paymentTotalAmount, { color: text }]}
                  >
                    {formatCurrencyBRL(pendingApprovalCashRegister?.totalGeral || 0)}
                  </AppText>
                </View>
              ) : (
                <View
                  style={[
                    styles.paymentTotalRow,
                    { borderBottomColor: borderSubtle },
                  ]}
                >
                  <AppText
                    variant="regular"
                    numberOfLines={1}
                    style={[styles.paymentTotalLabel, { color: muted }]}
                  >
                    Total a pagar
                  </AppText>
                  <AppText
                    variant="medium"
                    numberOfLines={1}
                    style={[styles.paymentTotalAmount, { color: text }]}
                  >
                    {formatCurrencyBRL(basketTotal)}
                  </AppText>
                </View>
              )}

              {paymentModeActive && (
                <View
                  style={{
                    width: "100%",
                    alignSelf: "stretch",
                    overflow: "hidden",
                  }}
                >
                  <View
                    style={[
                      styles.singleRowBody,
                      { width: "100%", overflow: "hidden" },
                    ]}
                  >
                    <View
                      style={[
                        styles.leftCashRegisterColumn,
                        { minWidth: 0, flexShrink: 1 },
                      ]}
                    >
                      {[
                        { key: "pix", label: "Pix", divisor: true },
                        { key: "especie", label: "Espécie", divisor: true },
                        { key: "depois", label: "Pagar Depois", divisor: false },
                      ].map((button) => {
                        const blockedByPayLater =
                          button.key === "depois" && !!pendingPayLater;
                        const disabled =
                          finalizingSale ||
                          !hasCartValue ||
                          blockedByPayLater;
                        return (
                          <TouchableOpacity
                            key={button.key}
                            style={[
                              styles.paymentSelectionButton,
                              button.divisor && styles.paymentSelectionDivider,
                              {
                                borderWidth: 0,
                                borderBottomWidth: button.divisor ? 1 : 0,
                                borderBottomColor: borderSubtle,
                                opacity: disabled ? 0.4 : 1,
                              },
                            ]}
                            onPress={() => {
                              if (disabled) return;
                              setSelectedMethod(button.key);
                              if (button.key !== "depois")
                                setPayLaterBuyerWarning(false);
                            }}
                            disabled={disabled}
                            activeOpacity={0.8}
                          >
                            <AppText
                              variant={
                                selectedMethod === button.key ? "bold" : "medium"
                              }
                              numberOfLines={1}
                              style={[
                                styles.topPaymentButtonText,
                                { color: text },
                              ]}
                            >
                              {button.label}
                            </AppText>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <View
                      style={[
                        styles.singleQrColumn,
                        {
                          minWidth: 0,
                          flexShrink: 1,
                          overflow: "hidden",
                          borderLeftColor: borderSubtle,
                          backgroundColor: cardBg,
                        },
                      ]}
                    >
                      {!selectedMethod ? (
                        <AppText
                          variant="medium"
                          style={[
                            styles.samplingWarningText,
                            { color: muted },
                          ]}
                        >
                          Selecione method de pagamento ao lado
                        </AppText>
                      ) : selectedMethod === "pix" ? (
                        <View style={styles.qrFrame}>
                          {livePixPayload ? (
                            <QRCode
                              value={livePixPayload}
                              size={112}
                              quietZone={3}
                            />
                          ) : (
                            <View style={{ alignItems: "center" }}>
                              <QrCode
                                size={52}
                                color={text}
                               strokeWidth={1.75}
                              />
                              {!cashRegisterPixConfig.chavePix ? (
                                <AppText
                                  variant="medium"
                                  style={[
                                    styles.samplingWarningText,
                                    { color: muted },
                                  ]}
                                >
                                  Configure a key Pix da igreja em
                                  Configurações antes de gerar o QR.
                                </AppText>
                              ) : null}
                            </View>
                          )}
                        </View>
                      ) : selectedMethod === "depois" &&
                        !pendingPayLater ? (
                        <View
                          style={[
                            styles.buyerFieldRow,
                            {
                              width: "100%",
                              minWidth: 0,
                              backgroundColor: payLaterInactiveBg,
                              borderWidth: 0,
                            },
                          ]}
                        >
                          <TextInput
                            ref={buyerInputRef}
                            value={buyerName}
                            onChangeText={(inputText) => {
                              setBuyerName(inputText);
                              if (payLaterBuyerWarning && inputText.trim()) {
                                setPayLaterBuyerWarning(false);
                              }
                            }}
                            placeholder="Comprador"
                            placeholderTextColor={placeholder}
                            returnKeyType="done"
                            onSubmitEditing={() => Keyboard.dismiss()}
                            style={[
                              styles.topBuyerInput,
                              { color: text, minWidth: 0, flex: 1 },
                            ]}
                          />
                          {!!buyerName && (
                            <TouchableOpacity
                              onPress={() => {
                                setBuyerName("");
                                setPayLaterBuyerWarning(false);
                              }}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              activeOpacity={0.75}
                              style={{ borderWidth: 0 }}
                            >
                              <CircleX
                                size={16}
                                color={muted}
                               strokeWidth={1.75}
                              />
                            </TouchableOpacity>
                          )}
                        </View>
                      ) : (
                        <AppText
                          variant="regular"
                          style={[
                            styles.samplingWarningText,
                            { color: muted },
                          ]}
                        >
                          Pronto para confirmar em espécie.
                        </AppText>
                      )}
                    </View>
                  </View>

                  <View
                    style={{
                      width: "100%",
                      alignSelf: "stretch",
                      paddingHorizontal: 12,
                      paddingBottom: 12,
                      paddingTop: 4,
                    }}
                  >
                    <TouchableOpacity
                      style={[
                        styles.confirmBelowCashRegisterButton,
                        {
                          width: "auto",
                          alignSelf: "stretch",
                          flexShrink: 1,
                          minWidth: 0,
                          marginHorizontal: 0,
                          borderWidth: 0,
                          backgroundColor: brand,
                          opacity: confirmEnabled ? 1 : 0.45,
                        },
                      ]}
                      onPress={handleConfirmSelected}
                      disabled={
                        finalizingSale ||
                        closingCashRegister ||
                        !confirmEnabled ||
                        (selectedMethod === "depois" &&
                          !!pendingPayLater)
                      }
                      activeOpacity={0.85}
                    >
                      {finalizingSale ? (
                        <ActivityIndicator size="small" color={textOnColor} />
                      ) : (
                        <AppText
                          variant="bold"
                          numberOfLines={1}
                          style={[
                            styles.topConfirmPixButtonText,
                            { color: textOnColor },
                          ]}
                        >
                          Confirmar
                        </AppText>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              )}
              </View>
            )}

            {adHocModeActive && (
              <View
                style={[
                  styles.adHocCard,
                  {
                    flex: 1,
                    width: "100%",
                    backgroundColor: cardBg,
                    borderWidth: 0,
                    padding: 14,
                    gap: 12,
                  },
                ]}
              >
                <View
                  style={[
                    styles.calculatorDisplay,
                    { borderBottomColor: borderSubtle },
                  ]}
                >
                  {/* Menu no canto superior esquerdo da tela de valores,
                      acima do nome "Total do caixa": um ícone só, isolado,
                      abrindo a telinha flutuante no modelo do Picker. */}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <DropdownMenu options={menuOptions} />
                    <AppText
                      variant="semibold"
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.6}
                      style={[
                        styles.displayValue,
                        { color: text, flex: 1 },
                      ]}
                    >
                      {formatCurrencyBRL(currentAdHocAmount)}
                    </AppText>
                  </View>

                  <TouchableOpacity
                    onPress={() => {
                      if (!showingPartial)
                        setTotalsExpanded((prev) => !prev);
                    }}
                    activeOpacity={0.8}
                    style={styles.secondaryDisplay}
                  >
                    {!totalsExpanded || showingPartial ? (
                      <Animated.View
                        style={[
                          styles.secondaryDisplayRow,
                          {
                            opacity: totalOpacity,
                            transform: [{ scale: totalScale }],
                          },
                        ]}
                      >
                        <AppText
                          variant="regular"
                          numberOfLines={1}
                          style={[
                            styles.secondaryDisplayLabel,
                            { color: muted },
                          ]}
                        >
                          {showingPartial
                            ? basketItemCount > 1
                              ? `Parcial · ${basketItemCount} itens`
                              : "Parcial"
                            : "Total do caixa"}
                        </AppText>

                        <View style={styles.secondaryDisplayValueWrapper}>
                          <AppText
                            variant="semibold"
                            numberOfLines={1}
                            style={[
                              styles.secondaryDisplayValue,
                              {
                                color: text,
                                backgroundColor: hideTopHighlight
                                  ? hiddenBg
                                  : "transparent",
                              },
                            ]}
                          >
                            {topHighlightAmount}
                          </AppText>

                          {!showingPartial && (
                            <TouchableOpacity
                              onPress={(e) => {
                                e?.stopPropagation?.();
                                setCashRegisterTotalHidden((prev) => !prev);
                              }}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              activeOpacity={0.75}
                              style={[styles.totalEyeButton, { borderWidth: 0 }]}
                            >
                              {cashRegisterTotalHidden ? (
                                <EyeOff
                                  size={18}
                                  color={muted}
                                  strokeWidth={1.75}
                                />
                              ) : (
                                <Eye
                                  size={18}
                                  color={muted}
                                  strokeWidth={1.75}
                                />
                              )}
                            </TouchableOpacity>
                          )}
                        </View>
                      </Animated.View>
                    ) : (
                      <Animated.View
                        style={[
                          styles.expandedSubtotalsRow,
                          {
                            opacity: subtotalsOpacity,
                            transform: [{ translateY: subtotalsTranslateY }],
                          },
                        ]}
                      >
                        {[
                          ["Espécie", totalsByMethod.especie],
                          ["Depois", totalsByMethod.depois],
                          ["PIX", totalsByMethod.pix],
                        ].map(([label, value]) => (
                          <View key={label} style={styles.subtotalColumn}>
                            <AppText
                              variant="regular"
                              style={[styles.subtotalLabel, { color: muted }]}
                            >
                              {label}
                            </AppText>
                            <AppText
                              variant="semibold"
                              style={[styles.subtotalValue, { color: text }]}
                            >
                              {formatCurrencyBRL(value)}
                            </AppText>
                          </View>
                        ))}
                      </Animated.View>
                    )}
                  </TouchableOpacity>
                </View>

                {/* "Pagar Agora" fica logo abaixo da tela de totais e sempre
                à mostra enquanto houver valor no total (só some quando
                zerar). Fora do card da calculadora de propósito: o card
                some durante o pagamento, e o botão precisa continuar
                visível como "Voltar aos itens". Ao lado dele, "Desistir
                da venda" apaga a venda em andamento. */}
            {hasCartValue && (
              <View
                style={{
                  flexDirection: "row",
                  gap: 8,
                  width: "100%",
                }}
              >
                <TouchableOpacity
                  style={{
                    flex: 1,
                    height: 50,
                    borderRadius: 14,
                    backgroundColor: softBg,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 8,
                  }}
                  onPress={abandonSale}
                  disabled={finalizingSale || closingCashRegister}
                  activeOpacity={0.85}
                >
                  <AppText
                    variant="medium"
                    numberOfLines={1}
                    style={{ fontSize: 14, color: text }}
                  >
                    Desistir da venda
                  </AppText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.confirmBelowCashRegisterButton,
                    {
                      flex: 1,
                      width: "auto",
                      alignSelf: "stretch",
                      flexShrink: 1,
                      minWidth: 0,
                      marginHorizontal: 0,
                      borderWidth: 0,
                      height: 50,
                      backgroundColor: paymentModeActive ? softBg : brand,
                    },
                  ]}
                  onPress={handleTogglePaymentMethods}
                  disabled={finalizingSale || closingCashRegister}
                  activeOpacity={0.85}
                >
                  <AppText
                    variant="bold"
                    numberOfLines={1}
                    style={[
                      styles.topConfirmPixButtonText,
                      {
                        fontSize: 14,
                        color: paymentModeActive ? brand : textOnColor,
                      },
                    ]}
                  >
                    {paymentModeActive ? "Voltar aos itens" : "Pagar Agora"}
                  </AppText>
                </TouchableOpacity>
              </View>
            )}

                <View style={{ flex: 1, width: "100%", gap: 6, justifyContent: "center" }}>
                  {[
                    [1, 2, 3],
                    [4, 5, 6],
                    [7, 8, 9],
                  ].map((row) => (
                    <View
                      key={row.join("-")}
                      style={{ flexDirection: "row", width: "100%", gap: 6 }}
                    >
                      {row.map((digit) => (
                        <TouchableOpacity
                          key={digit}
                          disabled={caixaBloqueadoPorAprovacao}
                          onPress={() => handleCalculatorDigit(digit)}
                          activeOpacity={0.75}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            aspectRatio: 1,
                            borderRadius: 16,
                            backgroundColor: softBg,
                            alignItems: "center",
                            justifyContent: "center",
                            opacity: caixaBloqueadoPorAprovacao ? 0.45 : 1,
                          }}
                        >
                          <AppText
                            variant="regular"
                            style={{ fontSize: 30, color: text }}
                          >
                            {String(digit)}
                          </AppText>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ))}

                  <View
                    style={{
                      flexDirection: "row",
                      width: "100%",
                      gap: 6,
                    }}
                  >
                    <TouchableOpacity
                      disabled={caixaBloqueadoPorAprovacao}
                      onPress={handleCalculatorClear}
                      activeOpacity={0.75}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        aspectRatio: 1,
                        borderRadius: 16,
                        backgroundColor: softBg,
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: caixaBloqueadoPorAprovacao ? 0.45 : 1,
                      }}
                    >
                      <AppText
                        variant="regular"
                        style={{ fontSize: 26, color: negative }}
                      >
                        C
                      </AppText>
                    </TouchableOpacity>

                    <TouchableOpacity
                      disabled={caixaBloqueadoPorAprovacao}
                      onPress={() => handleCalculatorDigit(0)}
                      activeOpacity={0.75}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        aspectRatio: 1,
                        borderRadius: 16,
                        backgroundColor: softBg,
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: caixaBloqueadoPorAprovacao ? 0.45 : 1,
                      }}
                    >
                      <AppText
                        variant="regular"
                        style={{ fontSize: 30, color: text }}
                      >
                        0
                      </AppText>
                    </TouchableOpacity>

                    <TouchableOpacity
                      disabled={caixaBloqueadoPorAprovacao}
                      onPress={handleCalculatorBackspace}
                      activeOpacity={0.75}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        aspectRatio: 1,
                        borderRadius: 16,
                        backgroundColor: softBg,
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: caixaBloqueadoPorAprovacao ? 0.45 : 1,
                      }}
                    >
                      <Delete
                        size={26}
                        color={text}
                       strokeWidth={1.75}
                      />
                    </TouchableOpacity>
                  </View>
                </View>

                

                <TouchableOpacity
                  style={[
                    styles.addAdHocButton,
                    {
                      width: "100%",
                      borderWidth: 0,
                      backgroundColor: softBg,
                      height: 56,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                      opacity:
                        caixaBloqueadoPorAprovacao || currentAdHocAmount <= 0
                          ? 0.45
                          : 1,
                    },
                  ]}
                  disabled={
                    caixaBloqueadoPorAprovacao || currentAdHocAmount <= 0
                  }
                  onPress={handleAddAdHocAmount}
                  activeOpacity={0.85}
                >
                  <Plus size={22} color={brand} strokeWidth={1.75} />
                  <AppText
                    variant="medium"
                    numberOfLines={1}
                    style={[styles.adHocButtonText, { color: brand }]}
                  >
                    Registrar item
                  </AppText>
                </TouchableOpacity>
              </View>
            )}

            
          </>
        )}
      </View>
    ),
    [
      caixaBloqueadoPorAprovacao,
      dark,
      negative,
      text,
      paymentModeActive,
      brand,
      cardBg,
      textOnColor,
      canCloseCashRegister,
      closingCashRegister,
      finalizingSale,
      muted,
      historyModeActive,
      borderSubtle,
      showingPartial,
      totalsExpanded,
      totalOpacity,
      totalScale,
      basketItemCount,
      topHighlightAmount,
      hideTopHighlight,
      hiddenBg,
      cashRegisterTotalHidden,
      subtotalsOpacity,
      subtotalsTranslateY,
      totalsByMethod,
      hasCartValue,
      pendingPayLater,
      selectedMethod,
      livePixPayload,
      cashRegisterPixConfig,
      payLaterInactiveBg,
      payLaterBuyerWarning,
      buyerName,
      placeholder,
      confirmEnabled,
      handleConfirmSelected,
      adHocModeActive,
      softBg,
      currentAdHocAmount,
      handleCalculatorDigit,
      handleCalculatorClear,
      handleCalculatorBackspace,
      handleAddAdHocAmount,
      handleTogglePaymentMethods,
      abandonSale,
      menuOptions,
      basketTotal,
      pendingApprovalCashRegister?.totalGeral,
    ]
  );

  const isLoadingList =
    historyModeActive &&
    loadingHistory &&
    historyRecords.length === 0;

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: bg }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.basketContainer}>
        {isLoadingList ? (
          <View style={styles.loadingCenter}>
            <ActivityIndicator size="large" color={brand} />
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={listData}
            keyExtractor={(item, index) =>
              item.__idHistorico || `hist_${index}`
            }
            ListHeaderComponent={scrollableHeader}
            contentContainerStyle={[styles.listContent, { paddingBottom: 24 }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={[brand]}
                tintColor={brand}
              />
            }
            ListEmptyComponent={
              historyModeActive ? (
                <View style={styles.emptyState}>
                  <View
                    style={[styles.emptyIconBadge, { backgroundColor: cardBg }]}
                  >
                    <Receipt size={28} color={muted} strokeWidth={1.75} />
                  </View>
                  <AppText
                    variant="medium"
                    style={[styles.emptyTitle, { color: text }]}
                  >
                    {caixaBloqueadoPorAprovacao
                      ? "Caixa encerrado e pendente de baixa"
                      : "Nenhum registro no histórico"}
                  </AppText>
                  <AppText
                    variant="regular"
                    style={[styles.emptySubtitle, { color: muted }]}
                  >
                    {caixaBloqueadoPorAprovacao
                      ? "O lançamento do histórico deste caixa já foi enviado para confirmação no Home."
                      : "As contas fechadas por Espécie, PIX ou Depois aparecerão aqui."}
                  </AppText>
                </View>
              ) : null
            }
            renderItem={({ item, index }) => {
              if (historyModeActive) {
                const isLatestRecorded = index === 0;
                const isPayLater = item.__forma === "depois";
                const methodMeta = historyMethodMeta(item.__forma, dark, {
                  pixColor,
                  negative,
                  income,
                });
                const buyer = String(
                  item?.nomeComprador || item?.comprador || ""
                ).trim();
                const subParts = [
                  buyer || null,
                  formatRecordDateTime(item) || null,
                  summarizeRecordItems(item, item.__forma) || null,
                ].filter(Boolean);
                const isDeleting = deletingId === item.__idHistorico;
                const alreadySelectedToPay =
                  pendingPayLater?.__idHistorico === item.__idHistorico;

                return (
                  <View style={styles.historyItemRow}>
                    <View style={styles.historySwipeFlex}>
                      <SwipeCard
                        icon={methodMeta.icon}
                        iconColor={methodMeta.color}
                        tint={methodMeta.tint}
                        title={methodMeta.label}
                        subtitle={subParts.join(" · ")}
                        value={
                          isDeleting
                            ? "Excluindo..."
                            : formatCurrencyBRL(item.__valor)
                        }
                        open={
                          !caixaBloqueadoPorAprovacao &&
                          isLatestRecorded &&
                          openHistoryId === item.__idHistorico
                        }
                        onOpenChange={(isOpen) =>
                          setOpenHistoryId(
                            !caixaBloqueadoPorAprovacao &&
                              isOpen &&
                              isLatestRecorded
                              ? item.__idHistorico
                              : null
                          )
                        }
                        actions={
                          !caixaBloqueadoPorAprovacao && isLatestRecorded
                            ? [
                                {
                                  key: "excluir",
                                  icon: Trash,
                                  label: "Excluir",
                                  backgroundColor: negative,
                                  onPress: () =>
                                    requestDeleteHistoryConfirmation(item),
                                },
                              ]
                            : []
                        }
                      />
                    </View>

                    {isPayLater && !caixaBloqueadoPorAprovacao && (
                      <TouchableOpacity
                        onPress={() => handleSelectPayLater(item)}
                        disabled={finalizingSale || isDeleting}
                        activeOpacity={0.85}
                        style={[
                          styles.payLaterHistoryButton,
                          {
                            borderWidth: 0,
                            backgroundColor: alreadySelectedToPay
                              ? softBg
                              : brand,
                          },
                        ]}
                      >
                        <AppText
                          variant="bold"
                          style={[
                            styles.payLaterButtonText,
                            {
                              color: alreadySelectedToPay
                                ? brand
                                : textOnColor,
                            },
                          ]}
                        >
                          {alreadySelectedToPay ? "Selecionado" : "Pagar"}
                        </AppText>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              }

              return null;
            }}
          />
        )}
      </View>

      <Modal
        visible={closeCashRegisterModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!closingCashRegister) setCloseCashRegisterModalVisible(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.confirmCloseModalCard,
              { backgroundColor: cardBg, borderColor: borderSubtle },
            ]}
          >
            <View style={styles.confirmCloseModalHeader}>
              <View
                style={[
                  styles.confirmCloseModalIconBadge,
                  { backgroundColor: dark ? "#2A1515" : "#FEF2F2" },
                ]}
              >
                <Receipt size={20} color={negative} strokeWidth={1.75} />
              </View>
              <View style={styles.confirmCloseModalTitleColumn}>
                <AppText
                  variant="bold"
                  style={[styles.confirmCloseModalTitle, { color: text }]}
                >
                  Confirmar fechamento do caixa
                </AppText>
                <AppText
                  variant="regular"
                  style={[styles.confirmCloseModalSubtitle, { color: muted }]}
                >
                  Isso encerra a conta e bloqueia novos lançamentos neste caixa
                  até a baixa no Home.
                </AppText>
              </View>
            </View>

            <View
              style={[
                styles.cashRegisterSummaryModalBox,
                { backgroundColor: softBg, borderColor: borderSubtle },
              ]}
            >
              <View style={styles.summaryModalRow}>
                <AppText
                  variant="regular"
                  style={[styles.summaryModalLabel, { color: muted }]}
                >
                  Total do caixa
                </AppText>
                <AppText
                  variant="bold"
                  style={[styles.summaryModalTotalAmount, { color: text }]}
                >
                  {formatCurrencyBRL(cashRegisterGrandTotal)}
                </AppText>
              </View>
              {[
                ["PIX", totalsByMethod.pix],
                ["Espécie", totalsByMethod.especie],
                ["Depois", totalsByMethod.depois],
              ].map(([label, value]) => (
                <View key={label} style={styles.summaryModalRow}>
                  <AppText
                    variant="regular"
                    style={[styles.summaryModalLabel, { color: muted }]}
                  >
                    {label}
                  </AppText>
                  <AppText
                    variant="medium"
                    style={[styles.summaryModalAmount, { color: text }]}
                  >
                    {formatCurrencyBRL(value)}
                  </AppText>
                </View>
              ))}
            </View>

            <View style={styles.confirmCloseModalActionsRow}>
              <TouchableOpacity
                onPress={() => setCloseCashRegisterModalVisible(false)}
                disabled={closingCashRegister}
                activeOpacity={0.8}
                style={[
                  styles.cancelCloseModalButton,
                  { backgroundColor: softBg, borderWidth: 0 },
                ]}
              >
                <AppText
                  variant="medium"
                  style={[styles.cancelModalButtonText, { color: text }]}
                >
                  Cancelar
                </AppText>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={confirmCashRegisterClose}
                disabled={closingCashRegister}
                activeOpacity={0.85}
                style={[
                  styles.confirmCloseModalButton,
                  { backgroundColor: brand, borderWidth: 0 },
                ]}
              >
                {closingCashRegister ? (
                  <ActivityIndicator size="small" color={textOnColor} />
                ) : (
                  <AppText
                    variant="bold"
                    style={[
                      styles.confirmModalButtonText,
                      { color: textOnColor },
                    ]}
                  >
                    Fechar caixa
                  </AppText>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={qrModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setQrModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.qrModalCard,
              { backgroundColor: cardBg, borderColor: borderSubtle },
            ]}
          >
            <View style={styles.qrModalHeader}>
              <AppText
                variant="bold"
                style={[styles.qrModalTitle, { color: text }]}
                numberOfLines={1}
              >
                {DEFAULT_CASH_REGISTER_NAME}
              </AppText>
              <TouchableOpacity
                onPress={() => setQrModalVisible(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                activeOpacity={0.75}
                style={{ borderWidth: 0 }}
              >
                <X size={20} color={muted} strokeWidth={1.75} />
              </TouchableOpacity>
            </View>

            <AppText
              variant="regular"
              style={[styles.qrModalSubtitle, { color: muted }]}
            >
              Escaneie em "Entrar com QR Code".
            </AppText>

            <View style={styles.qrModalBox}>
              {generatingGuestQr ? (
                <ActivityIndicator size="small" color={brand} />
              ) : guestQr?.qrPayload ? (
                <QRCode value={guestQr.qrPayload} size={136} quietZone={3} />
              ) : (
                <QrCode size={52} color="#111827" strokeWidth={1.75} />
              )}
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}


const styles = StyleSheet.create({
  container: { flex: 1 },
  basketContainer: { flex: 1 },
  headerBackButton: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  menuButton: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  menuOverlay: {
    flex: 1,
  },
  menuPopup: {
    position: "absolute",
    borderRadius: 14,
    paddingVertical: 6,
    paddingHorizontal: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 8,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  menuItemText: {
    fontSize: 15,
    flex: 1,
  },
  menuItemDisabled: {
    opacity: 0.45,
  },
  headerStack: { flexGrow: 1, gap: 7, marginBottom: 2 },
  blockedWarningCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  blockedWarningTextColumn: { flex: 1, gap: 2 },
  blockedWarningTitle: { fontSize: 13.5 },
  blockedWarningDescription: { fontSize: 12, lineHeight: 17 },
  singleCashRegisterCard: { borderRadius: 18, overflow: "hidden" },
  totalEyeButton: { padding: 2, alignItems: "center", justifyContent: "center" },
  expandedSubtotalsRow: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
  },
  singleRowBody: {
    height: 186,
    flexDirection: "row",
    alignItems: "stretch",
  },
  leftCashRegisterColumn: {
    flex: 0.8,
    minWidth: 0,
    height: "100%",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  paymentSelectionButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingHorizontal: 10,
  },
  paymentSelectionDivider: { borderBottomWidth: StyleSheet.hairlineWidth },
  topPaymentButtonText: { fontSize: 13.5 },
  buyerFieldRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    gap: 7,
    minHeight: 40,
    paddingHorizontal: 10,
  },
  topBuyerInput: { flex: 1, fontSize: 13.5, paddingVertical: 4 },
  singleQrColumn: {
    width: 162,
    height: "100%",
    borderLeftWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  samplingWarningText: {
    fontSize: 12.5,
    lineHeight: 17,
    textAlign: "center",
    paddingHorizontal: 4,
  },
  qrFrame: {
    backgroundColor: "#ffffff",
    padding: 6,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmBelowCashRegisterButton: {
    width: "100%",
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  topConfirmPixButtonText: { fontSize: 13.5 },
  subtotalColumn: { alignItems: "center" },
  subtotalLabel: { fontSize: 12 },
  subtotalValue: {
    fontSize: 14,
    lineHeight: 22,
    marginTop: 3,
    paddingHorizontal: 6,
    borderRadius: 6,
    overflow: "hidden",
  },
  adHocCard: { borderRadius: 18, padding: 14, gap: 12 },
  addAdHocButton: {
    height: 56,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  adHocButtonText: { fontSize: 16 },
  calculatorDisplay: {
    paddingTop: 10,
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  displayValue: { fontSize: 36, lineHeight: 44, textAlign: "right" },
  secondaryDisplay: { marginTop: 2 },
  secondaryDisplayRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  secondaryDisplayLabel: { fontSize: 13 },
  secondaryDisplayValueWrapper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  secondaryDisplayValue: {
    fontSize: 15,
    borderRadius: 6,
    overflow: "hidden",
    paddingHorizontal: 4,
  },
  paymentTotalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  paymentTotalLabel: { fontSize: 13 },
  paymentTotalAmount: { fontSize: 16 },
  loadingCenter: { flex: 1, justifyContent: "center", alignItems: "center" },
  listContent: { flexGrow: 1, paddingHorizontal: 14, paddingTop: 10, gap: 7 },
  historyItemRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  historySwipeFlex: { flex: 1, minWidth: 0 },
  payLaterHistoryButton: {
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  payLaterButtonText: { fontSize: 13 },
  emptyState: { marginTop: 56, alignItems: "center", paddingHorizontal: 24 },
  emptyIconBadge: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { marginTop: 14, fontSize: 16 },
  emptySubtitle: { marginTop: 6, fontSize: 13, textAlign: "center", lineHeight: 18 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  confirmCloseModalCard: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 20,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 14,
  },
  confirmCloseModalHeader: { flexDirection: "row", alignItems: "flex-start", gap: 11 },
  confirmCloseModalIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmCloseModalTitleColumn: { flex: 1, gap: 3 },
  confirmCloseModalTitle: { fontSize: 15.5 },
  confirmCloseModalSubtitle: { fontSize: 12.5, lineHeight: 17 },
  cashRegisterSummaryModalBox: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  summaryModalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  summaryModalLabel: { fontSize: 12.5 },
  summaryModalTotalAmount: { fontSize: 15 },
  summaryModalAmount: { fontSize: 13 },
  confirmCloseModalActionsRow: { flexDirection: "row", gap: 8 },
  cancelCloseModalButton: {
    flex: 1,
    height: 44,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelModalButtonText: { fontSize: 13.5 },
  confirmCloseModalButton: {
    flex: 1.2,
    height: 44,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmModalButtonText: { fontSize: 13.5 },
  qrModalCard: {
    width: "100%",
    maxWidth: 300,
    borderRadius: 18,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
  },
  qrModalHeader: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  qrModalTitle: { fontSize: 14.5, flex: 1 },
  qrModalSubtitle: { width: "100%", fontSize: 12, marginTop: 3, marginBottom: 10 },
  qrModalBox: {
    width: 156,
    height: 156,
    backgroundColor: "#ffffff",
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
});