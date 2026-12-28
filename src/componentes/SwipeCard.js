import { useEffect, useRef, useState, isValidElement } from "react";
import {
  View,
  StyleSheet,
  Animated,
  Easing,
  PanResponder,
  TouchableOpacity,
  Pressable,
  LayoutAnimation,
  Platform,
  UIManager,
} from "react-native";
import { Circle, Ellipsis, Paperclip, Pencil } from "lucide-react-native";
import { usePreferences } from "../context/PreferencesContext";
import { useTheme } from "@react-navigation/native";
import AppText from "./AppText";
import HiddenValue from "./HiddenValue";
import FormattedValue from "./FormattedValue";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const ACTION_WIDTH = 64;
const OPEN_THRESHOLD = 40;
// Duração única de abrir/fechar (card + ícone): um só movimento.
// Timing com easing (sem overshoot) em vez de spring: o spring
// ultrapassava o alvo e voltava, e como `marginRight` é layout
// (driver JS), cada correção de layout aparecia como tremor.
const OPEN_ANIM_DURATION = 280;

export default function SwipeCard({
  // Ícone Lucide (componente, não string): ex. icon={Wallet}.
  icon = Circle,
  iconColor = "#333",
  tint = "#f4f5f7",
  title = "",
  subtitle = "",
  value = "",
  valueVariant,
  colorValueBySign = false,
  actions = [],
  open = false,
  onOpenChange,
  onPress,
  hasReceipt = false,
  canEdit = false,
  // Histórico: ao tocar, além de abrir as ações, mostra o texto todo
  // e anima o ícone (sobe e some) — ver `expandAnim` abaixo.
  expandOnPress = false,
}) {
  const { colors, dark } = useTheme();
  const { hideValues } = usePreferences();

  const [expanded, setExpanded] = useState(false);

  const muted = colors.muted || "#888";
  const text = colors.text || "#1f2933";

  const count = Array.isArray(actions) ? actions.length : 0;
  const maxOpen = count * ACTION_WIDTH;
  const Icon = icon || Circle;

  // Quanto o card está aberto (0 = fechado, maxOpen = aberto).
  // O valor NÃO translada o card: ele vira `marginRight` do card,
  // então o card estreita a partir da direita e a borda esquerda
  // fica fixa no padding horizontal da lista — o texto, o valor e
  // os selos nunca saem da tela. O `translateX` antigo deslizava o
  // card inteiro para a esquerda (borda em x=14-maxOpen) e o início
  // do texto sumia da tela quando havia ações.
  const openAnim = useRef(new Animated.Value(0)).current;
  const startOpen = useRef(0);

  // Animação do ícone no modo expandOnPress: 0 = ícone visível,
  // 1 = ícone escondido (sobe e some) e o texto vai para o início.
  const expandAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(expandAnim, {
      toValue: expanded && expandOnPress ? 1 : 0,
      // Mesma duração do card: ícone e card se movem juntos.
      duration: OPEN_ANIM_DURATION,
      useNativeDriver: false,
    }).start();
  }, [expanded, expandOnPress, expandAnim]);

  useEffect(() => {
    // Fechado pelo pai (ex.: outro card aberto): recolhe o texto
    // junto, para o card não ficar fechado com o ícone escondido.
    if (!open && expandOnPress) setExpanded(false);
    Animated.timing(openAnim, {
      toValue: open && maxOpen > 0 ? maxOpen : 0,
      duration: OPEN_ANIM_DURATION,
      easing: Easing.out(Easing.cubic),
      // marginRight é layout: sem native driver.
      useNativeDriver: false,
    }).start();
  }, [open, maxOpen, openAnim, expandOnPress]);

  function closeCard() {
    onOpenChange?.(false);
    if (expandOnPress) setExpanded(false);
    Animated.timing(openAnim, {
      toValue: 0,
      duration: OPEN_ANIM_DURATION,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }

  function openCard() {
    if (maxOpen <= 0) {
      onPress?.();
      return;
    }
    onOpenChange?.(true);
    Animated.timing(openAnim, {
      toValue: maxOpen,
      duration: OPEN_ANIM_DURATION,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }

  function toggle() {
    if (expandOnPress) {
      // Toque no Histórico: abre as ações E mostra o texto todo
      // (o ícone some pela animação de `expandAnim`); outro toque
      // fecha tudo de volta.
      if (expanded) {
        closeCard();
      } else {
        setExpanded(true);
        openCard();
      }
      return;
    }
    if (open) closeCard();
    else openCard();
  }

  function toggleExpandNotes() {
    if (!subtitle && typeof title !== "string") return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded((prev) => !prev);
  }

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: () => {
        openAnim.stopAnimation((v) => {
          startOpen.current = v;
        });
      },
      onPanResponderMove: (_, g) => {
        if (maxOpen <= 0) return;
        // Arrastar para a esquerda (dx negativo) abre: a borda
        // direita do card acompanha o dedo; a esquerda fica fixa.
        let next = startOpen.current - g.dx;
        if (next < 0) next = 0;
        if (next > maxOpen) next = maxOpen;
        openAnim.setValue(next);
      },
      onPanResponderRelease: (_, g) => {
        if (maxOpen <= 0) return;
        const current = startOpen.current - g.dx;
        const shouldOpen =
          current > OPEN_THRESHOLD || (open && current > maxOpen / 2);
        if (shouldOpen) openCard();
        else closeCard();
      },
    })
  ).current;

  const backgroundContainer = dark ? "#292929" : "#eaeef2";

  function renderValue() {
    if (isValidElement(value)) return value;

    if (hideValues) {
      return <HiddenValue size="medium" style={{ alignSelf: "center" }} />;
    }

    const valueAsNumber =
      typeof value === "number"
        ? value
        : valueVariant
        ? Number(String(value).replace(",", "."))
        : NaN;

    if (Number.isFinite(valueAsNumber)) {
      return (
        <FormattedValue
          value={valueAsNumber}
          variant={valueVariant || "sign"}
          colorBySign={colorValueBySign}
          appTextProps={{ variant: "medium", numberOfLines: 1 }}
          style={[styles.value, { color: text }]}
        />
      );
    }

    return (
      <AppText
        variant="medium"
        style={[styles.value, { color: text }]}
        numberOfLines={1}
      >
        {value}
      </AppText>
    );
  }

  return (
    <View style={styles.wrap}>
      {count > 0 && (
        <View
          style={[
            styles.actionsContainer,
            { width: maxOpen, backgroundColor: backgroundContainer },
          ]}
        >
          <View style={styles.actionsBehind}>
            {actions.map((a, index) => {
              // Ícone Lucide da ação (componente, não string).
              const ActionIcon = a.icon || Ellipsis;
              return (
                <TouchableOpacity
                  key={a.key || `action-${index}`}
                  style={[
                    styles.actionButton,
                    { backgroundColor: a.backgroundColor || "#666" },
                  ]}
                  onPress={() => {
                    closeCard();
                    a.onPress?.();
                  }}
                  activeOpacity={0.85}
                >
                  <ActionIcon size={20} color="#fff" strokeWidth={1.75} />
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
              );
            })}
          </View>
        </View>
      )}

      <Animated.View
        style={[
          styles.card,
          // O card estreita a partir da direita (`openAnim` vira
          // margem direita): a borda esquerda não se move e o texto
          // fica sempre à mostra, mesmo com ações abertas.
          { marginRight: openAnim, backgroundColor: colors.card },
        ]}
        {...panResponder.panHandlers}
      >
        <Pressable
          onPress={toggle}
          onLongPress={toggleExpandNotes}
          delayLongPress={260}
          style={styles.cardInner}
        >
          <Animated.View
            style={[
              styles.iconCircle,
              { backgroundColor: tint },
              {
                // No modo expandOnPress, ao expandir o texto o ícone
                // sobe e some, e o espaço dele some junto — o texto
                // vai para o início (left) do componente.
                opacity: expandAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, 0],
                }),
                transform: [
                  {
                    translateY: expandAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -14],
                    }),
                  },
                ],
                width: expandAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [40, 0],
                }),
                marginRight: expandAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [12, 0],
                }),
                overflow: "hidden",
              },
            ]}
          >
            <Icon size={18} color={iconColor} strokeWidth={1.75} />
          </Animated.View>

          <View style={styles.center}>
            <View style={styles.titleRow}>
              <AppText
                variant="medium"
                style={[styles.title, { color: text }]}
                numberOfLines={expanded ? undefined : 1}
              >
                {title}
              </AppText>
              {renderValue()}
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
                {hasReceipt && (
                  <Paperclip
                    size={14}
                    color={muted}
                    style={styles.badgeIcon}
                    strokeWidth={1.75}
                  />
                )}
                {canEdit && (
                  <Pencil
                    size={14}
                    color={muted}
                    style={styles.badgeIcon}
                    strokeWidth={1.75}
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
  actionButton: {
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
});