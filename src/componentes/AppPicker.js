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
} from "react-native";
import { useTheme } from "@react-navigation/native";
import Ionicons from "react-native-vector-icons/Ionicons";
import AppText from "./AppText";

/**
 * Componente de seleção com aparência inspirada no AppTextInput e modal embutido.
 *
 * Props principais:
 * - label: string
 * - value: any (valor selecionado atual)
 * - options: Array<{ label: string, value: any, description?: string, subtitle?: string, disabled?: boolean }>
 * - onChange: (value, option) => void
 * - placeholder?: string
 * - modalTitle?: string
 * - clearLabel?: string | null (ex.: "Nenhum" para campos opcionais; null/undefined oculta)
 * - disabled?: boolean
 * - rightElement?: ReactNode (se omitido, exibe chevron-down quando habilitado)
 * - containerStyle, valueStyle, labelStyle, modalCardStyle
 */
const AppPicker = forwardRef(function AppPicker(
  {
    label,
    value,
    options = [],
    onChange,
    placeholder = "Selecione",
    modalTitle,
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
  const [aberto, setAberto] = useState(false);

  const abrirModal = useCallback(() => {
    if (disabled) return;
    setAberto(true);
    onOpen?.();
  }, [disabled, onOpen]);

  const fecharModal = useCallback(() => {
    setAberto(false);
    onClose?.();
  }, [onClose]);

  useImperativeHandle(
    ref,
    () => ({
      open: abrirModal,
      close: fecharModal,
    }),
    [abrirModal, fecharModal]
  );

  const principal = colors.principal || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#adb0b6ff");
  const card = colors.card;
  const defaultPlaceholder = dark ? "#656565ff" : "#b7babcff";
  const separator = dark ? "#3a3a3a" : "#ececec";

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const temValor =
    selectedOption != null || (value !== undefined && value !== null && String(value).length > 0);

  const expandido = !label || aberto || temValor;
  const animProgress = useRef(new Animated.Value(expandido ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(animProgress, {
      toValue: expandido ? 1 : 0,
      duration: 140,
      useNativeDriver: true,
    }).start();
  }, [expandido, animProgress]);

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
      fecharModal();
    },
    [onChange, fecharModal]
  );

  const handleClear = useCallback(() => {
    onChange?.(null, null);
    fecharModal();
  }, [onChange, fecharModal]);

  const textoExibido = selectedOption
    ? selectedOption.subtitle
      ? `${selectedOption.label} (${selectedOption.subtitle})`
      : selectedOption.label
    : temValor
    ? String(value)
    : placeholder;

  const iconeDireita =
    rightElement !== undefined ? (
      rightElement
    ) : (
      <Ionicons
        name="chevron-down"
        size={18}
        color={disabled ? defaultPlaceholder : muted}
      />
    );

  return (
    <>
      <Pressable
        onPress={abrirModal}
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
          pointerEvents={expandido ? "auto" : "none"}
          style={[
            styles.valueWrapper,
            !expandido && styles.valueColapsado,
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
                { color: temValor ? text : defaultPlaceholder },
                valueStyle,
              ]}
            >
              {expandido ? textoExibido : ""}
            </AppText>
            {iconeDireita}
          </View>
        </Animated.View>
      </Pressable>

      <Modal
        visible={aberto}
        transparent
        animationType="fade"
        onRequestClose={fecharModal}
      >
        <Pressable style={styles.modalOverlay} onPress={fecharModal}>
          <Pressable
            style={[
              styles.modalCard,
              { backgroundColor: card },
              modalCardStyle,
            ]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.modalTitle, { color: text }]}
            >
              {modalTitle || label || "Selecionar"}
            </AppText>

            <ScrollView
              style={styles.modalList}
              contentContainerStyle={styles.modalListContent}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
            >
              {!!clearLabel && (
                <Pressable
                  style={[
                    styles.modalItem,
                    options.length > 0 && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: separator,
                    },
                  ]}
                  onPress={handleClear}
                >
                  <AppText
                    variant="medium"
                    style={[styles.modalItemText, { color: muted }]}
                  >
                    {clearLabel}
                  </AppText>
                  {(value === null || value === undefined || value === "") && (
                    <Ionicons name="checkmark" size={18} color={principal} />
                  )}
                </Pressable>
              )}

              {options.map((opt, index) => {
                const ativo = opt.value === value;
                const ultimo = index === options.length - 1;
                const itemDesabilitado = Boolean(opt.disabled);

                return (
                  <Pressable
                    key={String(opt.value ?? index)}
                    disabled={itemDesabilitado}
                    style={[
                      styles.modalItem,
                      !ultimo && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: separator,
                      },
                      itemDesabilitado && styles.itemDisabled,
                    ]}
                    onPress={() => handleSelectOption(opt)}
                  >
                    <View style={styles.modalItemLeft}>
                      <AppText
                        variant="medium"
                        style={[styles.modalItemText, { color: text }]}
                      >
                        {opt.label}
                      </AppText>
                      {!!opt.subtitle && (
                        <AppText
                          variant="regular"
                          style={[styles.modalItemSub, { color: muted }]}
                        >
                          {opt.subtitle}
                        </AppText>
                      )}
                      {!!opt.description && (
                        <AppText
                          variant="regular"
                          style={[styles.modalItemDesc, { color: muted }]}
                        >
                          {opt.description}
                        </AppText>
                      )}
                    </View>
                    {ativo && (
                      <Ionicons name="checkmark" size={18} color={principal} />
                    )}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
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
    fontSize: 12,
    lineHeight: 14,
    marginBottom: 2,
  },
  valueWrapper: {
    justifyContent: "center",
  },
  valueColapsado: {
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
    borderRadius: 20,
    padding: 16,
    maxHeight: "80%",
  },
  modalTitle: {
    fontSize: 17,
    marginBottom: 8,
  },
  modalList: {
    maxHeight: 360,
  },
  modalListContent: {
    paddingBottom: 4,
  },
  modalItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 4,
    gap: 12,
  },
  modalItemLeft: {
    flex: 1,
    paddingRight: 8,
  },
  modalItemText: {
    fontSize: 15,
  },
  modalItemSub: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 16,
  },
  modalItemDesc: {
    marginTop: 3,
    fontSize: 12,
    lineHeight: 16,
  },
  itemDisabled: {
    opacity: 0.45,
  },
});