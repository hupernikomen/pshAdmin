// src/componentes/AppPicker.js
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  View,
  Pressable,
  StyleSheet,
  Animated,
  Modal,
  ScrollView,
  Dimensions,
} from "react-native";
import { useTheme } from "@react-navigation/native";
import { Check, ChevronDown } from "lucide-react-native";
import AppText from "./AppText";

/**
 * Componente de seleção com aparência inspirada no AppTextInput e
 * telinha flutuante delicada (estilo menu suspenso, como o picker do
 * app do Muse): ao abrir, mede a posição do campo na tela e mostra
 * as opções num cartãozinho ancorado logo abaixo dele (ou acima,
 * quando não há espaço embaixo), alinhado à direita do campo.
 * O menu é compacto: mostra só o título de cada item (sem textos de
 * explicação) e tem só a largura necessária para o maior título —
 * nunca a largura toda da tela. Sem fundo escuro; tocar fora fecha.
 *
 * Props principais:
 * - label: string
 * - value: any (valor selecionado atual)
 * - options: Array<{ label: string, value: any, disabled?: boolean }>
 * - onChange: (value, option) => void
 * - placeholder?: string
 * - clearLabel?: string | null (ex.: "Nenhum" para campos opcionais; null/undefined oculta)
 * - disabled?: boolean
 * - rightElement?: ReactNode (se omitido, exibe chevron-down quando habilitado)
 * - containerStyle, valueStyle, labelStyle, modalCardStyle
 *
 * (subtitle/description nas opções e modalTitle não são mais exibidos:
 * o menu mostra só o título do item, como no picker do app do Muse.)
 */
const AppPicker = forwardRef(function AppPicker(
  {
    label,
    value,
    options = [],
    onChange,
    placeholder = "Selecione",
    clearLabel = null,
    disabled = false,
    rightElement,
    containerStyle,
    valueStyle,
    labelStyle,
    modalCardStyle,
    onOpen,
    onClose,
  },
  ref
) {
  const { colors, dark } = useTheme();
  const [open, setOpen] = useState(false);
  // Posição do campo na tela, medida na hora de abrir: é ela que
  // anchor a telinha flutuante.
  const [anchor, setAnchor] = useState(null);
  const fieldRef = useRef(null);

  const openModal = useCallback(() => {
    if (disabled) return;
    // Mede o campo e só então abre, para a telinha já nascer no lugar.
    fieldRef.current?.measureInWindow((x, y, width, height) => {
      const windowSize = Dimensions.get("window");
      // Altura estimada do menu (linhas de ~44px + respiro).
      const estimatedHeight = Math.min(
        300,
        (options?.length || 0) * 44 + (clearLabel ? 44 : 0) + 12
      );
      const spaceBelow = windowSize.height - (y + height + 8);
      // Pouco espaço embaixo e mais espaço em cima: abre para cima.
      const opensUpward = spaceBelow < 180 && y > spaceBelow;
      setAnchor({ x, y, width, height, opensUpward, estimatedHeight });
      setOpen(true);
      onOpen?.();
    });
  }, [disabled, onOpen, options, clearLabel]);

  const closeModal = useCallback(() => {
    setOpen(false);
    onClose?.();
  }, [onClose]);

  useImperativeHandle(
    ref,
    () => ({
      open: openModal,
      close: closeModal,
    }),
    [openModal, closeModal]
  );

  const brand = colors.brand || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#adb0b6ff");
  const card = colors.card;
  const defaultPlaceholder = dark ? "#656565ff" : "#b7babcff";
  const separator = dark ? "#3a3a3a" : "#ececec";

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const hasValue =
    selectedOption != null || (value !== undefined && value !== null && String(value).length > 0);

  const expanded = !label || open || hasValue;
  const animProgress = useRef(new Animated.Value(expanded ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(animProgress, {
      toValue: expanded ? 1 : 0,
      duration: 140,
      useNativeDriver: true,
    }).start();
  }, [expanded, animProgress]);

  const labelTranslateY = animProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [6, 0],
  });

  const valueTranslateY = animProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [4, 0],
  });

  const handleSelectOption = useCallback(
    (opt) => {
      if (opt?.disabled) return;
      onChange?.(opt.value, opt);
      closeModal();
    },
    [onChange, closeModal]
  );

  const handleClear = useCallback(() => {
    onChange?.(null, null);
    closeModal();
  }, [onChange, closeModal]);

  const displayedText = selectedOption
    ? selectedOption.label
    : hasValue
    ? String(value)
    : placeholder;

  const rightIcon =
    rightElement !== undefined ? (
      rightElement
    ) : (
      <ChevronDown
        size={18}
        color={disabled ? defaultPlaceholder : muted}
       strokeWidth={1.75}
      />
    );

  // Geometria do menuzinho, calculada a partir da âncora:
  // - largura só para o maior título (mín. 180, máx. 300);
  // - borda direita alinhada com a borda direita do campo.
  const windowSize = Dimensions.get("window");
  const longestLabel = useMemo(() => {
    const labels = options.map((opt) => String(opt.label ?? ""));
    if (clearLabel) labels.push(String(clearLabel));
    return labels.reduce((m, r) => Math.max(m, r.length), 0);
  }, [options, clearLabel]);
  const popupWidth = Math.min(300, Math.max(180, longestLabel * 8.5 + 64));
  const popupRight = anchor
    ? Math.max(0, windowSize.width - (anchor.x + anchor.width))
    : 0;
  const popupTop = anchor
    ? anchor.paraCima
      ? Math.max(12, anchor.y - anchor.alturaEstimada - 8)
      : anchor.y + anchor.height + 8
    : 0;

  return (
    <>
      <Pressable
        ref={fieldRef}
        onPress={openModal}
        disabled={disabled}
        style={[
          styles.field,
          { backgroundColor: card },
          disabled && styles.fieldDisabled,
          containerStyle,
        ]}
      >
        {!!label && (
          <Animated.View
            pointerEvents="none"
            style={{
              transform: [{ translateY: labelTranslateY }],
            }}
          >
            <AppText
              variant="regular"
              style={[
                styles.fieldLabel,
                { color: muted },
                labelStyle,
              ]}
            >
              {label}
            </AppText>
          </Animated.View>
        )}

        <Animated.View
          pointerEvents={expanded ? "auto" : "none"}
          style={[
            styles.valueWrapper,
            !expanded && styles.valueCollapsed,
            {
              opacity: animProgress,
              transform: [{ translateY: valueTranslateY }],
            },
          ]}
        >
          <View style={styles.fieldRow}>
            <AppText
              variant="medium"
              numberOfLines={1}
              style={[
                styles.fieldValue,
                styles.flex,
                { color: hasValue ? text : defaultPlaceholder },
                valueStyle,
              ]}
            >
              {expanded ? displayedText : ""}
            </AppText>
            {rightIcon}
          </View>
        </Animated.View>
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={closeModal}
      >
        {/* Fundo transparente (sem escurecer a tela): tocar fora fecha. */}
        <Pressable style={styles.modalOverlay} onPress={closeModal}>
          {anchor ? (
            <Pressable
              style={[
                styles.popup,
                {
                  backgroundColor: card,
                  right: popupRight,
                  top: popupTop,
                  width: popupWidth,
                  maxHeight: Math.min(300, anchor.alturaEstimada),
                },
                modalCardStyle,
              ]}
              onPress={() => {}}
            >
              <ScrollView
                style={styles.popupList}
                contentContainerStyle={styles.popupListContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
              >
                {!!clearLabel && (
                  <Pressable
                    style={[
                      styles.popupItem,
                      options.length > 0 && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: separator,
                      },
                    ]}
                    onPress={handleClear}
                  >
                    <AppText
                      variant="medium"
                      numberOfLines={1}
                      style={[styles.popupItemText, { color: muted }]}
                    >
                      {clearLabel}
                    </AppText>
                    {(value === null || value === undefined || value === "") && (
                      <Check size={18} color={brand} strokeWidth={1.75} />
                    )}
                  </Pressable>
                )}

                {options.map((opt, index) => {
                  const active = opt.value === value;
                  const last = index === options.length - 1;
                  const disabledItem = Boolean(opt.disabled);

                  return (
                    <Pressable
                      key={String(opt.value ?? index)}
                      disabled={disabledItem}
                      style={[
                        styles.popupItem,
                        !last && {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: separator,
                        },
                        disabledItem && styles.itemDisabled,
                      ]}
                      onPress={() => handleSelectOption(opt)}
                    >
                      <AppText
                        variant="medium"
                        numberOfLines={1}
                        style={[styles.popupItemText, { color: text }]}
                      >
                        {opt.label}
                      </AppText>
                      {active && (
                        <Check size={18} color={brand} strokeWidth={1.75} />
                      )}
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
});

export default AppPicker;

const styles = StyleSheet.create({
  field: {
    borderRadius: 16,
    paddingHorizontal: 14,
    marginBottom: 10,
    justifyContent: "center",
    height: 56,
    minHeight: 56,
    paddingVertical: 8,
  },
  fieldDisabled: {
    opacity: 0.6,
  },
  fieldLabel: {
    fontSize: 13,
    lineHeight: 15,
    marginBottom: 4,
  },
  valueWrapper: {
    justifyContent: "center",
  },
  valueCollapsed: {
    opacity: 0,
  },
  fieldRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  fieldValue: {
    fontSize: 15,
    lineHeight: 20,
  },
  // Sem escurecer: a telinha flutua sobre a tela como está.
  modalOverlay: {
    flex: 1,
  },
  // Menuzinho compacto, alinhado à direita do campo, com sombra suave.
  popup: {
    position: "absolute",
    borderRadius: 14,
    paddingVertical: 6,
    paddingHorizontal: 4,
    // Sombra no iOS.
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    // Sombra no Android.
    elevation: 8,
  },
  popupList: {
    maxHeight: 260,
  },
  popupListContent: {
    paddingBottom: 2,
  },
  popupItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 11,
    paddingHorizontal: 12,
    gap: 12,
  },
  popupItemText: {
    fontSize: 15,
    flex: 1,
  },
  itemDisabled: {
    opacity: 0.45,
  },
});
