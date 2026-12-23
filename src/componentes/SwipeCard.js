import { useEffect, useRef, useState, isValidElement } from "react";
import {
  View,
  StyleSheet,
  Animated,
  PanResponder,
  TouchableOpacity,
  Pressable,
  LayoutAnimation,
  Platform,
  UIManager,
} from "react-native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { usePreferencias } from "../context/PreferenciasContext";
import { useTheme } from "@react-navigation/native";
import AppText from "./AppText";
import ValorOculto from "./ValorOculto";
import ValorFormatado from "./ValorFormatado";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const ACTION_WIDTH = 64;
const OPEN_THRESHOLD = 40;

export default function SwipeCard({
  icon = "ellipse-outline",
  iconColor = "#333",
  tint = "#f4f5f7",
  title = "",
  subtitle = "",
  value = "",
  valueVariant,
  colorirValorPorSinal = false,
  variant = "card",
  actions = [],
  open = false,
  onOpenChange,
  onPress,
  hasRecibo = false,
  canEdit = false,
}) {
  const { colors, dark } = useTheme();
  const { ocultarValores } = usePreferencias();

  const [expanded, setExpanded] = useState(false);

  const muted = colors.muted || "#888";
  const text = colors.text || "#1f2933";

  // Novo formato (Histórico): variante "row" — linha limpa sobre o
  // fundo da tela, sem caixa por item, com divisor fino embaixo.
  // A variante padrão ("card") mantém o cartão branco de antes e é a
  // usada na Home. Só o visual muda; o comportamento (swipe, ações,
  // abrir/fechar, expandir) é idêntico nas duas.
  const isRow = variant === "row";

  const qtd = Array.isArray(actions) ? actions.length : 0;
  const maxOpen = qtd * ACTION_WIDTH;

  const translateX = useRef(new Animated.Value(0)).current;
  const startX = useRef(0);

  useEffect(() => {
    Animated.spring(translateX, {
      toValue: open && maxOpen > 0 ? -maxOpen : 0,
      useNativeDriver: true,
      friction: 9,
      tension: 80,
    }).start();
  }, [open, maxOpen, translateX]);

  function fechar() {
    onOpenChange?.(false);
    Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: true,
      friction: 9,
      tension: 80,
    }).start();
  }

  function abrir() {
    if (maxOpen <= 0) {
      onPress?.();
      return;
    }
    onOpenChange?.(true);
    Animated.spring(translateX, {
      toValue: -maxOpen,
      useNativeDriver: true,
      friction: 9,
      tension: 80,
    }).start();
  }

  function toggle() {
    if (open) fechar();
    else abrir();
  }

  function toggleExpandirObservacoes() {
    if (!subtitle && typeof title !== "string") return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded((prev) => !prev);
  }

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: () => {
        translateX.stopAnimation((v) => {
          startX.current = v;
        });
      },
      onPanResponderMove: (_, g) => {
        if (maxOpen <= 0) return;
        let next = startX.current + g.dx;
        if (next > 0) next = 0;
        if (next < -maxOpen) next = -maxOpen;
        translateX.setValue(next);
      },
      onPanResponderRelease: (_, g) => {
        if (maxOpen <= 0) return;
        const current = startX.current + g.dx;
        const shouldOpen =
          current < -OPEN_THRESHOLD || (open && current < -maxOpen / 2);
        if (shouldOpen) abrir();
        else fechar();
      },
    })
  ).current;

  const backgroundContainer = dark ? "#292929" : "#eaeef2";

  function renderValor() {
    if (isValidElement(value)) return value;

    if (ocultarValores) {
      return <ValorOculto size="medium" style={{ alignSelf: "center" }} />;
    }

    const valorComoNumero =
      typeof value === "number"
        ? value
        : valueVariant
        ? Number(String(value).replace(",", "."))
        : NaN;

    if (Number.isFinite(valorComoNumero)) {
      return (
        <ValorFormatado
          valor={valorComoNumero}
          variant={valueVariant || "sinal"}
          colorirPorSinal={colorirValorPorSinal}
          appTextProps={{
            variant: isRow ? "semibold" : "medium",
            numberOfLines: 1,
          }}
          style={[styles.value, isRow && styles.valueRow]}
        />
      );
    }

    // Na variante "row" o valor chega como texto ("+ R$ 200,00" /
    // "- R$ 380,00"): a entrada fica verde (o "+" inicial) e a saída
    // na cor do texto, com peso semibold — como no mockup.
    const valorPositivo =
      isRow && typeof value === "string" && value.trim().startsWith("+");
    return (
      <AppText
        variant={isRow ? "semibold" : "medium"}
        style={[
          styles.value,
          isRow && styles.valueRow,
          { color: valorPositivo ? colors.entrada || "#16A34A" : text },
        ]}
        numberOfLines={1}
      >
        {value}
      </AppText>
    );
  }

  return (
    <View style={[styles.wrap, isRow && styles.wrapRow]}>
      {qtd > 0 && (
        <View
          style={[
            styles.actionsContainer,
            { width: maxOpen, backgroundColor: backgroundContainer },
            isRow && styles.actionsContainerRow,
          ]}
        >
          <View style={styles.actionsBehind}>
            {actions.map((a) => (
              <TouchableOpacity
                key={a.key || a.icon}
                style={[
                  styles.actionBtn,
                  { backgroundColor: a.backgroundColor || "#666" },
                ]}
                onPress={() => {
                  fechar();
                  a.onPress?.();
                }}
                activeOpacity={0.85}
              >
                <Ionicons
                  name={a.icon || "ellipsis-horizontal"}
                  size={20}
                  color="#fff"
                />
                {!!a.label && (
                  <AppText
                    variant="medium"
                    style={styles.actionLabel}
                    numberOfLines={1}
                  >
                    {a.label}
                  </AppText>
                )}
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      <Animated.View
        style={[
          styles.card,
          {
            backgroundColor: isRow ? colors.background : colors.card,
          },
          isRow && styles.cardRow,
          isRow && { borderBottomColor: colors.border },
          { transform: [{ translateX }] },
        ]}
        {...panResponder.panHandlers}
      >
        <Pressable
          onPress={toggle}
          onLongPress={toggleExpandirObservacoes}
          delayLongPress={260}
          style={styles.cardInner}
        >
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: tint },
              isRow && styles.iconCircleRow,
            ]}
          >
            <Ionicons name={icon} size={18} color={iconColor} />
          </View>

          <View style={styles.center}>
            <View style={styles.titleRow}>
              <AppText
                variant="medium"
                style={[styles.title, { color: text }]}
                numberOfLines={expanded ? undefined : 1}
              >
                {title}
              </AppText>
              {renderValor()}
            </View>

            <View style={styles.subRow}>
              <AppText
                variant="light"
                style={[styles.subtitle, { color: muted }]}
                numberOfLines={expanded ? undefined : 2}
                ellipsizeMode="tail"
              >
                {subtitle}
              </AppText>
              <View style={styles.badges}>
                {hasRecibo && (
                  <Ionicons
                    name="attach-outline"
                    size={14}
                    color={muted}
                    style={styles.badgeIcon}
                  />
                )}
                {canEdit && (
                  <Ionicons
                    name="create-outline"
                    size={14}
                    color={muted}
                    style={styles.badgeIcon}
                  />
                )}
              </View>
            </View>
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "relative",
    marginBottom: 0,
    overflow: "hidden",
    borderRadius: 18,
  },
  actionsContainer: {
    position: "absolute",
    right: 0,
    top: 0,
    bottom: 0,
    borderRadius: 21,
    overflow: "hidden",
    justifyContent: "center",
  },
  actionsBehind: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    height: "100%",
    paddingHorizontal: 4,
    gap: 4,
  },
  actionBtn: {
    width: ACTION_WIDTH - 8,
    height: "80%",
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  actionLabel: {
    marginTop: 2,
    fontSize: 10,
    color: "#fff",
  },
  card: {
    borderRadius: 21,
    paddingHorizontal: 6,
    overflow: "hidden",
  },
  cardInner: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 12,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  center: {
    flex: 1,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 14.5,
  },
  value: {
    fontSize: 13,
  },
  // Variante "row": valor semibold, um pouco maior.
  valueRow: {
    fontSize: 14,
  },
  subRow: {
    marginTop: 2,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 21,
  },
  subtitle: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  badges: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    minHeight: 16,
    minWidth: 50,
  },
  badgeIcon: {
    marginTop: 1,
  },
  // Variante "row": sem raio (a linha ocupa a largura toda) e com
  // divisor fino embaixo. O fundo do cartão é o da tela (opaco, para
  // as ações de swipe continuarem escondidas até o cartão deslizar)
  // e vem do estilo inline no Animated.View, não daqui.
  wrapRow: {
    borderRadius: 0,
  },
  actionsContainerRow: {
    borderRadius: 0,
  },
  cardRow: {
    borderRadius: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  // Variante "row": ícone totalmente redondo, como no mockup.
  iconCircleRow: {
    borderRadius: 20,
  },
});