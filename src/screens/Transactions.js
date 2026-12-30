// src/pages/Historico.js
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  FlatList,
  RefreshControl,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Animated,
  PanResponder,
  ActivityIndicator,
} from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Image,
  Minus,
  Pencil,
  Plus,
  Receipt,
  X,
} from "lucide-react-native";
import RNFS from "react-native-fs";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import AdBanner from "../componentes/AdBanner";
import HiddenValue from "../componentes/HiddenValue";
import AppText from "../componentes/AppText";

import { APP_CONFIG } from "../constants/appConfig";
import { ADS_CONFIG } from "../constants/adsConfig";

import { useFinancial } from "../context/FinancialContext";
import { useChurch } from "../context/ChurchContext";
import { usePreferences } from "../context/PreferencesContext";

import {
  normalizeUri,
  pathWithoutPrefix,
  originText,
  buildHistoryRows,
} from "../services/transactionsService";

// CORREÇÕES 6 e 12 — regras de edição num único lugar (registroEdit.js):
// prazo de tempo (48h, do appConfig) e últimos N registros editáveis
// (3, do appConfig). Nada de constante local nem função duplicada aqui.
import {
  canEditRecord,
  isCashBoxMovement,
  extractRecordTimestamp,
  getLatestEditableIds,
  getLatestEditableCount,
} from "../utils/recordEdit";

const HISTORY_BATCH = 15;
const LOAD_DELAY_MS = 3000;
const ZOOM_MIN = 1;
const ZOOM_MAX = 4;
const ZOOM_PASSO = 0.75;

function clampZoom(amount) {
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Number(amount.toFixed(2))));
}

function clampOffset(amount, limite) {
  if (limite <= 0) return 0;
  return Math.max(-limite, Math.min(limite, amount));
}

function formatPaymentCondition(item, temParcelaDetalhada = false) {
  if (item?.tipoMovimento === "entrada") {
    return item?.tipo || null;
  }

  const bruto = String(
    item?.condicaoPagamento || item?.tipo || item?.raw?.condicaoPagamento || item?.raw?.tipo || ""
  ).trim();

  if (bruto === "Parcelado" || bruto === "Parcelada" || Number(item?.quantidadeParcelas) > 1) {
    return temParcelaDetalhada ? null : "Parcelado";
  }

  if (bruto === "À vista" || bruto === "Avulsa" || bruto === "Fixa" || bruto) {
    return "À vista";
  }

  return null;
}

function formatExpenseNature(item) {
  if (item?.tipoMovimento !== "saida") return null;

  const cat =
    item?.categoriaBem ||
    item?.raw?.categoriaBem ||
    (item?.despesaFixa || item?.raw?.despesaFixa || item?.tipo === "Fixa" || item?.raw?.tipo === "Fixa"
      ? "fixa"
      : null);

  if (cat === "consumo") return "Consumo";
  if (cat === "duravel") return "Durável";
  if (cat === "fixa") return "Fixa";
  return null;
}

function formatReceiptMethod(item) {
  if (item?.tipoMovimento !== "entrada") return null;
  const forma = String(item?.formaRecebimento || item?.raw?.formaRecebimento || "").trim();
  return forma || null;
}

function getRecordResponsibleName(item, userContext = {}) {
  const { user, uid, hideNamesInApp, hideNamesFromFiscal, isFiscal } =
    userContext;

  if (
    item?.ocultarDizimista ||
    hideNamesInApp ||
    (isFiscal && hideNamesFromFiscal)
  ) {
    return null;
  }

  const nameCandidates = [
    item?.nomeUsuario,
    item?.usuarioNome,
    item?.criadoPorNome,
    item?.responsavelNome,
    item?.autorNome,
    item?.nomeAutor,
    item?.nomeCriador,
    item?.raw?.nomeUsuario,
    item?.raw?.usuarioNome,
    item?.raw?.criadoPorNome,
    item?.raw?.responsavelNome,
    item?.raw?.autorNome,
    item?.raw?.nomeAutor,
    item?.raw?.nomeCriador,
  ];

  for (const candidate of nameCandidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }

  const authorId =
    item?.idUsuario ||
    item?.usuarioId ||
    item?.criadoPor ||
    item?.uid ||
    item?.raw?.idUsuario ||
    item?.raw?.usuarioId ||
    item?.raw?.criadoPor ||
    item?.raw?.uid;

  if (uid && authorId && authorId === uid && user?.displayName?.trim()) {
    return user.displayName.trim();
  }

  return null;
}

function getCashBoxDirection(item) {
  const raw = String(
    item?.acaoCaixinha || item?.direcao || item?.acao || ""
  )
    .trim()
    .toLowerCase();
  if (raw === "retirar" || raw === "retirada" || raw === "saque") {
    return "retirar";
  }
  if (
    raw === "guardar" ||
    raw === "deposito" ||
    raw === "depósito" ||
    raw === "reservar"
  ) {
    return "guardar";
  }
  return null;
}

function cleanCashBoxTitle(item) {
  const cashBoxName =
    item?.nomeCaixinha || item?.caixinhaNome || item?.caixinha || null;

  if (!item?.descricao) {
    return cashBoxName || "Movimento de caixinha";
  }

  const clean = String(item.descricao)
    .replace(/^(retirada|guardado)\s*[·\-–—:]\s*/i, "")
    .trim();

  if (
    !clean ||
    /^retirada\s+(da|de)\s+caixinha$/i.test(clean) ||
    /^guardado\s+(na|em)\s+caixinha$/i.test(clean)
  ) {
    return cashBoxName || "Movimento de caixinha";
  }

  return clean;
}

function formatHistorySubtitle(item, currencyFormatter, userContext = {}) {
  const dateStr = item.data
    ? new Date(item.data).toLocaleDateString("pt-BR")
    : "-";

  const responsibleName = getRecordResponsibleName(item, userContext);
  const responsibleText = responsibleName ? `${responsibleName}` : null;

  if (isCashBoxMovement(item)) {
    const cashBoxName =
      item.nomeCaixinha || item.caixinhaNome || item.caixinha || null;

    const cleanNotes =
      !item.ocultarDizimista && item.observacao
        ? String(item.observacao).trim().replace(/\n/g, " ")
        : null;

    return [
      dateStr,
      cashBoxName ? `Caixinha: ${cashBoxName}` : null,
      "Sem impacto no saldo",
      responsibleText,
      cleanNotes,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  const installmentText =
    item.parcelaNumero != null &&
    item.parcelaTotal != null &&
    item.parcelaTotal > 1
      ? `Parcela ${item.parcelaNumero}/${item.parcelaTotal}`
      : null;

  const conditionLabel = formatPaymentCondition(item, Boolean(installmentText));
  const natureLabel = formatExpenseNature(item);
  const receiptMethodLabel = formatReceiptMethod(item);
  const origin = originText(item);

  const hasRecordedBalance =
    !item.ocultarDizimista &&
    typeof item.saldoAposRegistro === "number" &&
    Number.isFinite(item.saldoAposRegistro);

  const balanceAtMomentText = hasRecordedBalance
    ? `Saldo: R$ ${currencyFormatter.format(item.saldoAposRegistro)}`
    : null;

  const showNotes = !item.ocultarDizimista && !!item.observacao;
  const cleanNotes = showNotes
    ? String(item.observacao).trim().replace(/\n/g, " ")
    : null;

  return [
    dateStr,
    conditionLabel,
    natureLabel,
    installmentText,
    receiptMethodLabel ? `Via ${receiptMethodLabel}` : null,
    origin ? `Pago: ${origin}` : null,
    balanceAtMomentText,
    responsibleText,
    cleanNotes,
  ]
    .filter(Boolean)
    .join(" · ");
}

function HistoryHeader({
  titulo = "Histórico",
  paddingTop,
  colors,
}) {
  return (
    <View style={[styles.customHeader, { paddingTop }]}>
      <View style={styles.headerCenter}>
        <AppText
          variant="bold"
          style={[styles.headerTitle, { color: colors.text }]}
          numberOfLines={1}
        >
          {titulo}
        </AppText>
      </View>
    </View>
  );
}

function ReceiptViewerModal({ uri, insets, onClose }) {
  const [zoom, setZoom] = useState(1);
  const [areaSize, setAreaSize] = useState({ width: 320, height: 420 });

  const scaleAnim = useRef(new Animated.Value(1)).current;
  const translateXAnim = useRef(new Animated.Value(0)).current;
  const translateYAnim = useRef(new Animated.Value(0)).current;

  const stateRef = useRef({
    zoom: 1,
    x: 0,
    y: 0,
    width: 320,
    height: 420,
    lastTouch: 0,
  });

  useEffect(() => {
    stateRef.current.zoom = 1;
    stateRef.current.x = 0;
    stateRef.current.y = 0;
    stateRef.current.lastTouch = 0;
    setZoom(1);
    scaleAnim.setValue(1);
    translateXAnim.setValue(0);
    translateYAnim.setValue(0);
  }, [uri, scaleAnim, translateXAnim, translateYAnim]);

  function calculateLimits(currentScale, areaWidth, areaHeight) {
    const overflowX = Math.max(0, (areaWidth * (currentScale - 1)) / 2);
    const overflowY = Math.max(0, (areaHeight * (currentScale - 1)) / 2);
    return { overflowX, overflowY };
  }

  function applyZoom(nextValue) {
    const validated = clampZoom(nextValue);
    const { overflowX, overflowY } = calculateLimits(
      validated,
      stateRef.current.width,
      stateRef.current.height
    );

    const newX =
      validated === 1
        ? 0
        : clampOffset(stateRef.current.x, overflowX);
    const newY =
      validated === 1
        ? 0
        : clampOffset(stateRef.current.y, overflowY);

    stateRef.current.zoom = validated;
    stateRef.current.x = newX;
    stateRef.current.y = newY;
    setZoom(validated);

    Animated.parallel([
      Animated.timing(scaleAnim, {
        toValue: validated,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(translateXAnim, {
        toValue: newX,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(translateYAnim, {
        toValue: newY,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();
  }

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, gestureState) =>
          stateRef.current.zoom > 1.01 &&
          (Math.abs(gestureState.dx) > 3 || Math.abs(gestureState.dy) > 3),
        onPanResponderMove: (_, gestureState) => {
          if (stateRef.current.zoom <= 1.01) return;
          const { overflowX, overflowY } = calculateLimits(
            stateRef.current.zoom,
            stateRef.current.width,
            stateRef.current.height
          );
          const proxX = clampOffset(
            stateRef.current.x + gestureState.dx,
            overflowX
          );
          const proxY = clampOffset(
            stateRef.current.y + gestureState.dy,
            overflowY
          );
          translateXAnim.setValue(proxX);
          translateYAnim.setValue(proxY);
        },
        onPanResponderRelease: (_, gestureState) => {
          const shortMovement =
            Math.abs(gestureState.dx) < 7 && Math.abs(gestureState.dy) < 7;

          if (stateRef.current.zoom > 1.01) {
            const { overflowX, overflowY } = calculateLimits(
              stateRef.current.zoom,
              stateRef.current.width,
              stateRef.current.height
            );
            stateRef.current.x = clampOffset(
              stateRef.current.x + gestureState.dx,
              overflowX
            );
            stateRef.current.y = clampOffset(
              stateRef.current.y + gestureState.dy,
              overflowY
            );
          }

          if (shortMovement) {
            const now = Date.now();
            if (now - stateRef.current.lastTouch < 300) {
              applyZoom(stateRef.current.zoom > 1.05 ? 1 : 2.25);
              stateRef.current.lastTouch = 0;
            } else {
              stateRef.current.lastTouch = now;
            }
          }
        },
      }),
    [scaleAnim, translateXAnim, translateYAnim]
  );

  function handleCardLayout(event) {
    const { width, height } = event.nativeEvent.layout || {};
    if (!width || !height) return;
    stateRef.current.width = width;
    stateRef.current.height = height;
    setAreaSize((prev) =>
      prev.width === width && prev.height === height ? prev : { width, height }
    );
  }

  return (
    <View
      style={[
        styles.modalContent,
        {
          paddingTop: Math.max(insets?.top || 0, 16) + 8,
          paddingBottom: Math.max(insets?.bottom || 0, 16) + 14,
        },
      ]}
    >
      <View style={styles.modalHeader}>
        <View style={styles.modalBadge}>
          <Receipt size={16} color="#fff" strokeWidth={1.75} />
          <AppText variant="medium" style={styles.modalTitle}>
            Comprovante / Recibo
          </AppText>
        </View>

        <TouchableOpacity
          style={styles.topCloseButton}
          onPress={onClose}
          activeOpacity={0.8}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <X size={22} color="#fff" strokeWidth={1.75} />
        </TouchableOpacity>
      </View>

      <View
        style={styles.imageCard}
        onLayout={handleCardLayout}
        {...panResponder.panHandlers}
      >
        <Animated.Image
          source={{ uri }}
          style={[
            styles.modalImage,
            {
              width: areaSize.width,
              height: areaSize.height,
              transform: [
                { translateX: translateXAnim },
                { translateY: translateYAnim },
                { scale: scaleAnim },
              ],
            },
          ]}
          resizeMode="contain"
        />
      </View>

      <View style={styles.footerActions}>
        <View style={styles.zoomControls}>
          <TouchableOpacity
            style={styles.zoomButton}
            onPress={() => applyZoom(zoom - ZOOM_PASSO)}
            activeOpacity={0.8}
          >
            <Minus size={20} color="#fff" strokeWidth={1.75} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.zoomResetButton}
            onPress={() => applyZoom(1)}
            activeOpacity={0.8}
          >
            <AppText variant="bold" style={styles.zoomLabel}>
              {`${zoom.toFixed(1)}x`}
            </AppText>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.zoomButton}
            onPress={() => applyZoom(zoom + ZOOM_PASSO)}
            activeOpacity={0.8}
          >
            <Plus size={20} color="#fff" strokeWidth={1.75} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

export default function History() {
  const {
    financeData,
    loading,
    financesReady,
    fetchMovementHistory,
    currencyFormatter,
  } = useFinancial();

  const { activeChurch, canEditFinances } = useChurch();

  const {
    hideNamesInApp: prefHideNamesInApp,
    hideNamesFromFiscal: prefHideNamesFromFiscal,
  } = usePreferences();

  const churchPrivacy = activeChurch?.privacidade;
  const hideNamesInApp =
    typeof churchPrivacy?.ocultarNomesApp === "boolean"
      ? churchPrivacy.ocultarNomesApp
      : !!prefHideNamesInApp;
  const hideNamesFromFiscal =
    typeof churchPrivacy?.ocultarNomesLeitores === "boolean"
      ? churchPrivacy.ocultarNomesLeitores
      : !!prefHideNamesFromFiscal;

  const { showAlert } = useAppAlert();
  const { uid, authReady, user } = useAuth();
  const { colors } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [visibleCount, setVisibleCount] = useState(HISTORY_BATCH);
  const [loadingMore, setLoadingMore] = useState(false);
  const [openId, setOpenId] = useState(null);
  // Troca sincronizada de card: ao tocar num card com outro aberto,
  // o outro começa a fechar e este começa a abrir logo atrás, com um
  // pequeno atraso — os movimentos se sobrepõem, sem pausa parada no
  // meio (a espera total travava: nada acontecia por 300ms e o toque
  // parecia não responder). Sem outro aberto, abre na hora. O timer
  // é cancelado a cada novo toque e ao sair da tela, para não abrir
  // um card que o usuário já descartou.
  const pendingOpenRef = useRef(null);
  // Atraso entre o outro começar a fechar e este começar a abrir:
  // o bastante para um seguir o outro, curto para não parecer pausa.
  const SWITCH_OPEN_DELAY = 120;

  function onCardOpenChange(rowId, isOpen) {
    if (isOpen) {
      if (openId && openId !== rowId) {
        if (pendingOpenRef.current) clearTimeout(pendingOpenRef.current);
        pendingOpenRef.current = setTimeout(() => {
          pendingOpenRef.current = null;
          setOpenId(rowId);
        }, SWITCH_OPEN_DELAY);
        setOpenId(null);
        return;
      }
      if (pendingOpenRef.current) clearTimeout(pendingOpenRef.current);
      setOpenId(rowId);
      return;
    }
    if (pendingOpenRef.current) clearTimeout(pendingOpenRef.current);
    setOpenId(null);
  }

  // Cancela uma abertura pendente ao sair da tela.
  useEffect(
    () => () => {
      if (pendingOpenRef.current) clearTimeout(pendingOpenRef.current);
    },
    []
  );
  const loadTimerRef = useRef(null);

  const clearLoadTimer = useCallback(() => {
    if (loadTimerRef.current) {
      clearTimeout(loadTimerRef.current);
      loadTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearLoadTimer(), [clearLoadTimer]);

  const brand = colors.brand;
  const text = colors.text;
  const muted = colors.muted;
  const card = colors.card;
  const bg = colors.background;

  const onRefresh = async () => {
    if (!uid) return;
    clearLoadTimer();
    setLoadingMore(false);
    setRefreshing(true);
    await fetchMovementHistory();
    setVisibleCount(HISTORY_BATCH);
    setRefreshing(false);
  };

  const canEditByRole = canEditFinances?.() !== false;
  const isFiscal = activeChurch?.papel === "fiscal";

  const userContext = useMemo(
    () => ({
      user,
      uid,
      hideNamesInApp,
      hideNamesFromFiscal,
      isFiscal,
    }),
    [user, uid, hideNamesInApp, hideNamesFromFiscal, isFiscal]
  );

  async function openReceipt(receiptUrl) {
    if (!receiptUrl) return;

    if (receiptUrl.startsWith("http://") || receiptUrl.startsWith("https://")) {
      setSelectedPhoto(receiptUrl);
      return;
    }

    const uri = normalizeUri(receiptUrl);
    const path = pathWithoutPrefix(uri);
    try {
      const exists = await RNFS.exists(path);
      if (!exists) {
        showAlert({
          title: "Recibo não encontrado",
          message: "O arquivo da foto não está mais neste aparelho.",
        });
        return;
      }
      setSelectedPhoto(uri);
    } catch (e) {
      setSelectedPhoto(uri);
    }
  }

  const rows = useMemo(() => {
    const base = buildHistoryRows(
      financeData,
      hideNamesInApp,
      hideNamesFromFiscal,
      isFiscal
    );
    return [...base].sort(
      (a, b) => extractRecordTimestamp(b) - extractRecordTimestamp(a)
    );
  }, [financeData, hideNamesInApp, hideNamesFromFiscal, isFiscal]);

  useEffect(() => {
    clearLoadTimer();
    setLoadingMore(false);
    setVisibleCount(HISTORY_BATCH);
  }, [rows.length, clearLoadTimer]);

  const visibleRows = useMemo(
    () => rows.slice(0, visibleCount),
    [rows, visibleCount]
  );

  // Item 1 (28 Dez 2026) — anúncios do AdMob no Histórico.
  // O pagamento único de R$ 14,90 remove os anúncios para sempre:
  // com `isPremium`, a lista segue sem nenhum anúncio. Sem pagamento,
  // entra um banner
  // após o 3º item e depois a cada 7 itens (3, 10, 17, 24...),
  // derivado da lista visível com marcadores — a paginação e o
  // `onEndReached` continuam iguais, só com os marcadores no meio.
  const adsRemoved = useMemo(
    () => APP_CONFIG.hasAdsRemoved(activeChurch),
    [activeChurch]
  );

  const rowsWithAds = useMemo(() => {
    if (adsRemoved) return visibleRows;
    const firstAfter = ADS_CONFIG.FIRST_AD_AFTER_ITEM;
    const interval = ADS_CONFIG.AD_INTERVAL;
    const out = [];
    visibleRows.forEach((row, index) => {
      out.push(row);
      const position = index + 1;
      if (
        position >= firstAfter &&
        (position - firstAfter) % interval === 0
      ) {
        out.push({ rowId: `ad-${position}`, __ad: true });
      }
    });
    return out;
  }, [visibleRows, adsRemoved]);

  const loadMoreItems = useCallback(() => {
    if (loadingMore || visibleCount >= rows.length) return;
    setLoadingMore(true);
    clearLoadTimer();
    loadTimerRef.current = setTimeout(() => {
      loadTimerRef.current = null;
      setVisibleCount((current) =>
        Math.min(rows.length, current + HISTORY_BATCH)
      );
      setLoadingMore(false);
    }, LOAD_DELAY_MS);
  }, [loadingMore, visibleCount, rows.length, clearLoadTimer]);

  // Ids dos últimos N registros editáveis (correção 6), calculados
  // sobre a lista COMPLETA ordenada (`linhas`), não só sobre a página
  // visível — os 3 registros não-caixinha mais recentes. A quantidade
  // vem do appConfig (APP_CONFIG.ULTIMOS_REGISTROS_EDITAVEIS).
  const latestEditableIds = useMemo(() => {
    return getLatestEditableIds(rows, getLatestEditableCount());
  }, [rows]);

  const topHeaderPadding = Math.max(insets.top, 10) + 8;

  if (!authReady) return <Load />;
  if (!financesReady && !refreshing) return <Load />;
  if (loading && !refreshing) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={rowsWithAds}
        keyExtractor={(item) => item.rowId}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        onEndReached={loadMoreItems}
        onEndReachedThreshold={0.35}
        ListHeaderComponent={
          <HistoryHeader
            titulo="Histórico"
            paddingTop={topHeaderPadding}
            colors={colors}
          />
        }
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.footerLoading}>
              <ActivityIndicator size="small" color={brand} />
              <AppText
                variant="regular"
                style={[styles.footerLoadingText, { color: muted }]}
              >
                Carregando mais...
              </AppText>
            </View>
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <View style={[styles.emptyIcon, { backgroundColor: card }]}>
              <Receipt size={28} color={muted} strokeWidth={1.75} />
            </View>
            <AppText
              variant="medium"
              style={[styles.emptyTitle, { color: text }]}
            >
              Nenhum registro
            </AppText>
            <AppText
              variant="regular"
              style={[styles.emptyText, { color: muted }]}
            >
              {!uid
                ? "Faça login para ver seus registros."
                : "Quando houver movimentações, elas aparecem aqui."}
            </AppText>
          </View>
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[brand]}
            tintColor={brand}
          />
        }
        renderItem={({ item }) => {
          // Marcador de anúncio (derivado em `rowsWithAds`): só o
          // banner. O formato de card vive dentro do AdBanner; a
          // margem maior aqui afasta o anúncio dos movimentos para
          // não confundir com um lançamento. O AdBanner já retorna
          // null quando o ID não foi configurado ou o anúncio falha.
          if (item.__ad) {
            return (
              <View style={{ marginVertical: 14 }}>
                <AdBanner />
              </View>
            );
          }

          const isCashBox = isCashBoxMovement(item);
          const cashBoxDirection = isCashBox ? getCashBoxDirection(item) : null;
          const isIncome = !isCashBox && item.tipoMovimento === "entrada";
          const amount =
            item.valorRecebidoTotal ||
            item.valorPagoTotal ||
            item.valorTotal ||
            item.valor ||
            0;
          const hasReceipt = !isCashBox && !!item.reciboUrl;
          // Correção 6: editável só se estiver entre os últimos N
          // registros (ids calculados sobre a lista completa) e dentro
          // do prazo de 48h (podeEditarRegistro, única trava de tempo).
          const editable =
            latestEditableIds.has(item.id ?? item.rowId) &&
            !isCashBox &&
            canEditByRole &&
            canEditRecord(item);
          const subtitle = formatHistorySubtitle(
            item,
            currencyFormatter,
            userContext
          );

          const actions = [];

          if (hasReceipt) {
            actions.push({
              key: "recibo",
              icon: Image,
              label: "Recibo",
              backgroundColor: "#6b7280",
              onPress: () => openReceipt(item.reciboUrl),
            });
          }

          if (editable) {
            actions.push({
              key: "edit",
              icon: Pencil,
              label: "Editar",
              backgroundColor: "#1976D2",
              onPress: () =>
                navigation.navigate("EditarRegistro", { id: item.id }),
            });
          }

          const incomeTint = "#F0FDF4";
          const expenseTint = "#FEF2F2";
          const cashBoxTint = "#EFF6FF";
          const incomeIcon = "#10B981";
          const expenseIcon = "#EF4444";
          const cashBoxIcon = "#3B82F6";

          const cardIcon = isCashBox
            ? ArrowUpDown
            : isIncome
            ? ArrowDown
            : ArrowUp;
          const iconColor = isCashBox
            ? cashBoxIcon
            : isIncome
            ? incomeIcon
            : expenseIcon;
          const cardTint = isCashBox
            ? cashBoxTint
            : isIncome
            ? incomeTint
            : expenseTint;

          const cashBoxSign =
            cashBoxDirection === "retirar"
              ? "- "
              : cashBoxDirection === "guardar"
              ? "+ "
              : "";

          const amountText = isCashBox
            ? `${cashBoxSign}${currencyFormatter.format(amount)}`
            : `${isIncome ? "+" : "-"} ${currencyFormatter.format(amount)}`;

          const ItemTitle = item.ocultarDizimista ? (
            <HiddenValue
              size="small"
              style={{ alignSelf: "flex-start", marginVertical: 4 }}
            />
          ) : isCashBox ? (
            cleanCashBoxTitle(item)
          ) : (
            item.descricao || "Sem descrição"
          );

          return (
            <SwipeCard
              hasReceipt={hasReceipt}
              canEdit={editable}
              expandOnPress
              icon={cardIcon}
              iconColor={iconColor}
              tint={cardTint}
              title={ItemTitle}
              subtitle={subtitle}
              value={amountText}
              actions={actions}
              actionsVertical
              open={openId === item.rowId}
              onOpenChange={(isOpen) => onCardOpenChange(item.rowId, isOpen)}
            />
          );
        }}
      />

      <Modal
        visible={!!selectedPhoto}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedPhoto(null)}
      >
        <View style={styles.modalOverlay}>
          {!!selectedPhoto && (
            <ReceiptViewerModal
              uri={selectedPhoto}
              insets={insets}
              onClose={() => setSelectedPhoto(null)}
            />
          )}
        </View>
      </Modal>
    </View>
  );
}


const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 14,
  },
  customHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  headerCenter: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 19,
    letterSpacing: -0.2,
  },
  listContent: {
    paddingTop: 0,
    paddingBottom: 100,
    gap: 7,
  },
  footerLoading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 16,
  },
  footerLoadingText: {
    fontSize: 12.5,
  },
  emptyContainer: {
    marginTop: 80,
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
    backgroundColor: "rgba(10, 12, 16, 0.94)",
  },
  modalContent: {
    flex: 1,
    justifyContent: "space-between",
    paddingHorizontal: 16,
    gap: 12,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 4,
  },
  modalBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255,255,255,0.1)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  modalTitle: {
    color: "#fff",
    fontSize: 13,
  },
  topCloseButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  imageCard: {
    flex: 1,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.04)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    justifyContent: "center",
    alignItems: "center",
    overflow: "hidden",
  },
  modalImage: {
    borderRadius: 12,
  },
  footerActions: {
    alignItems: "center",
    gap: 10,
  },
  zoomControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  zoomButton: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  zoomResetButton: {
    minWidth: 50,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  zoomLabel: {
    color: "#fff",
    fontSize: 13,
  },
});