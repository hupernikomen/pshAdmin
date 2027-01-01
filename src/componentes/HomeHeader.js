// src/componentes/HomeHeader.js
import { useEffect, useRef, useState } from "react";
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Image,
  Animated,
  Easing,
} from "react-native";
import { ChevronDown, Eye, EyeOff, Menu, User } from "lucide-react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import { usePreferences } from "../context/PreferencesContext";
import { useFinancial } from "../context/FinancialContext";
import { itemDate } from "../utils/financial";
import AppText from "./AppText";

const SWITCH_INTERVAL_MS = 5000;
const EXIT_DURATION_MS = 220;
const ENTER_DURATION_MS = 320;

function extractRecordTimestamp(item) {
  if (!item || typeof item !== "object") return 0;

  const candidates = [
    item.criadoEm,
    item.createdAt,
    item.atualizadoEm,
    item.updatedAt,
    typeof itemDate === "function" ? itemDate(item) : 0,
    item.data,
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      return raw;
    }
    if (typeof raw === "object" && typeof raw.toMillis === "function") {
      const ms = raw.toMillis();
      if (ms > 0) return ms;
    }
    if (typeof raw === "object" && typeof raw.seconds === "number") {
      const ms = raw.seconds * 1000;
      if (ms > 0) return ms;
    }
    const parsed = new Date(raw).getTime();
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return 0;
}

function formatLastRecord(financeData) {
  const list = Array.isArray(financeData) ? financeData : [];
  if (!list.length) return "";

  let latestTs = 0;

  for (const item of list) {
    if (!item || item.tipo === "Saldo inicial") continue;

    const baseTs = extractRecordTimestamp(item);
    if (baseTs > latestTs) latestTs = baseTs;

    if (Array.isArray(item.valoresRecebidos)) {
      for (const r of item.valoresRecebidos) {
        const receiptTs = extractRecordTimestamp(r);
        if (receiptTs > latestTs) latestTs = receiptTs;
      }
    }

    if (Array.isArray(item.valoresPagos)) {
      for (const p of item.valoresPagos) {
        const paidTs = extractRecordTimestamp(p);
        if (paidTs > latestTs) latestTs = paidTs;
      }
    }
  }

  if (!latestTs) return "";

  const recordDate = new Date(latestTs);
  if (Number.isNaN(recordDate.getTime())) return "";

  const now = new Date();
  const sameDay =
    recordDate.getFullYear() === now.getFullYear() &&
    recordDate.getMonth() === now.getMonth() &&
    recordDate.getDate() === now.getDate();

  if (sameDay) {
    const time = recordDate.toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `Último registro às ${time}`;
  }

  const dayMonth = recordDate.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
  });
  return `Último registro em ${dayMonth}`;
}

export default function HomeHeader({
  photo,
  name,
  churchName,
  multipleChurches = false,
  onPressChurch,
  onPressAvatar,
  paddingTop,
}) {
  const { colors } = useTheme();
  const { hideValues, toggleHideValues } = usePreferences();
  const { financeData } = useFinancial();
  const navigation = useNavigation();

  const [showLastRecord, setShowLastRecord] = useState(false);
  const anim = useRef(new Animated.Value(1)).current;

  const lastRecordText = formatLastRecord(financeData);
  const hasAlternation = Boolean(churchName && lastRecordText);
  const hasValueToggle = typeof toggleHideValues === "function";

  useEffect(() => {
    setShowLastRecord(false);
    anim.setValue(1);
  }, [churchName, lastRecordText, anim]);

  useEffect(() => {
    if (!hasAlternation) {
      setShowLastRecord(false);
      anim.setValue(1);
      return;
    }

    const timer = setInterval(() => {
      Animated.timing(anim, {
        toValue: 0,
        duration: EXIT_DURATION_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished) return;

        setShowLastRecord((prev) => !prev);
        anim.setValue(0);

        Animated.timing(anim, {
          toValue: 1,
          duration: ENTER_DURATION_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      });
    }, SWITCH_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [hasAlternation, anim]);

  const currentText =
    hasAlternation && showLastRecord
      ? lastRecordText
      : churchName || lastRecordText;

  const canSwitchChurch =
    Boolean(churchName) && !showLastRecord && multipleChurches;

  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [showLastRecord ? 5 : -5, 0],
  });

  const avatarBorder = colors.brand;
  const iconColor = colors.card;

  function handleToggleEye() {
    if (!hasValueToggle) return;
    toggleHideValues();
  }

  function handleOpenMenu() {
    // Abre o menu lateral (Drawer). O `openDrawer` está disponível
    // aqui porque a Home está dentro do Drawer (via Tabs).
    navigation?.openDrawer?.();
  }

  return (
    <View style={[styles.header, { paddingTop }]}>
      <View style={styles.headerLeft}>
        <TouchableOpacity onPress={onPressAvatar} activeOpacity={0.8}>
          <View style={[styles.avatarRing, { borderColor: colors.soft }]}>
            {photo ? (
              <Image source={{ uri: photo }} style={styles.avatarInner} />
            ) : (
              <View
                style={[
                  styles.avatarInner,
                  styles.avatarFallback,
                  { backgroundColor: avatarBorder },
                ]}
              >
                <User size={20} color="#fff" strokeWidth={1.75} />
              </View>
            )}
          </View>
        </TouchableOpacity>

        <View style={styles.headerTexts}>
          <TouchableOpacity onPress={onPressAvatar} activeOpacity={0.8}>
            <AppText
              variant="bold"
              style={[styles.headerHello, { color: iconColor }]}
              numberOfLines={1}
            >
              Olá, {String(name || "").trim().split(" ")[0] || "Conta"}
            </AppText>
          </TouchableOpacity>

          {!!currentText && (
            <TouchableOpacity
              onPress={canSwitchChurch ? onPressChurch : undefined}
              disabled={!canSwitchChurch}
              activeOpacity={canSwitchChurch ? 0.7 : 1}
              style={styles.subRowContainer}
            >
              <Animated.View
                style={[
                  styles.subRow,
                  {
                    opacity: anim,
                    transform: [{ translateY }],
                  },
                ]}
              >
                <AppText
                  variant="light"
                  style={[styles.headerSub, { color: iconColor }]}
                  numberOfLines={1}
                >
                  {currentText}
                </AppText>
                {canSwitchChurch && (
                  <ChevronDown size={12} color={iconColor} strokeWidth={1.75} />
                )}
              </Animated.View>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View style={styles.headerRight}>
        {hasValueToggle && (
          <TouchableOpacity
            onPress={handleToggleEye}
            style={styles.headerButton}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            {hideValues ? (
              <EyeOff size={22} color={iconColor} strokeWidth={1.75} />
            ) : (
              <Eye size={22} color={iconColor} strokeWidth={1.75} />
            )}
          </TouchableOpacity>
        )}

        <TouchableOpacity
          onPress={handleOpenMenu}
          style={styles.headerButton}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Menu size={24} color={iconColor} strokeWidth={1.75} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
    paddingBottom: 10,
  },
  headerLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minWidth: 0,
    marginRight: 12,
  },
  headerTexts: {
    flex: 1,
    minWidth: 0,
  },
  headerHello: {
    fontSize: 18,
    letterSpacing: -0.2,
  },
  subRowContainer: {
    minHeight: 18,
    justifyContent: "center",
    overflow: "hidden",
  },
  subRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  headerSub: {
    fontSize: 12.5,
    letterSpacing: -0.1,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 28,
  },
  headerButton: {
    borderRadius: 12,
    paddingVertical: 14,
  },
  avatarRing: {
    width: 59,
    height: 59,
    borderRadius: 29.5,
    borderWidth: 4,
    padding: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInner: {
    width: 48,
    height: 48,
    borderRadius: 25.5,
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
});