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
import Ionicons from "react-native-vector-icons/Ionicons";
import AppText from "./AppText";

/**
 * Componente de seleção com aparência inspirada no AppTextInput e
 * telinha flutuante delicada (estilo menu suspenso): ao abrir, mede a
 * posição do campo na tela e mostra as opções num cartão pequeno
 * ancorado logo abaixo dele (ou acima, quando não há espaço embaixo),
 * sem o fundo escuro nem o cartão central grande. Tocar fora fecha.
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
  // Posição do campo na tela, medida na hora de abrir: é ela que
  // ancora a telinha flutuante.
  const [ancora, setAncora] = useState(null);
  const campoRef = useRef(null);

  const abrirModal = useCallback(() => {
    if (disabled) return;
    // Mede o campo e só então abre, para a telinha já nascer no lugar.
    campoRef.current?.measureInWindow((x, y, width, height) => {
      const janela = Dimensions.get("window");
      const alturaEstimada = Math.min(
        320,
        (options?.length || 0) * 52 + (clearLabel ? 52 : 0) + 56
      );
      const espacoAbaixo = janela.height - (y + height + 8);
      // Pouco espaço embaixo e mais espaço em cima: abre para cima.
      const paraCima = espacoAbaixo < 180 && y > espacoAbaixo;
      setAncora({ x, y, width, height, paraCima, alturaEstimada });
      setAberto(true);
      onOpen?.();
    });
  }, [disabled, onOpen, options, clearLabel]);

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

  // Geometria da telinha flutuante, calculada a partir da âncora.
  const janela = Dimensions.get("window");
  const larguraPopup = ancora ? Math.min(ancora.width, 340) : 0;
  const esquerdaPopup = ancora
    ? Math.max(12, Math.min(ancora.x, janela.width - larguraPopup - 12))
    : 0;
  const topoPopup = ancora
    ? ancora.paraCima
      ? Math.max(12, ancora.y - ancora.alturaEstimada - 8)
      : ancora.y + ancora.height + 8
    : 0;

  return (
    <>
      <Pressable
        ref={campoRef}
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
        {/* Fundo transparente (sem escurecer a tela): tocar fora fecha. */}
        <Pressable style={styles.modalOverlay} onPress={fecharModal}>
          {ancora ? (
            <Pressable
              style={[
                styles.popup,
                {
                  backgroundColor: card,
                  left: esquerdaPopup,
                  top: topoPopup,
                  width: larguraPopup,
                  maxHeight: Math.min(320, ancora.alturaEstimada),
                },
                modalCardStyle,
              ]}
              onPress={() => {}}
            >
              <AppText
                variant="bold"
                style={[styles.popupTitulo, { color: text }]}
              >
                {modalTitle || label || "Selecionar"}
              </AppText>

              <ScrollView
                style={styles.popupLista}
                contentContainerStyle={styles.popupListaContent}
                showsVerticalScrollIndicator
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
                      style={[styles.popupItemText, { color: muted }]}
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
                        styles.popupItem,
                        !ultimo && {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: separator,
                        },
                        itemDesabilitado && styles.itemDisabled,
                      ]}
                      onPress={() => handleSelectOption(opt)}
                    >
                      <View style={styles.popupItemLeft}>
                        <AppText
                          variant="medium"
                          style={[styles.popupItemText, { color: text }]}
                        >
                          {opt.label}
                        </AppText>
                        {!!opt.subtitle && (
                          <AppText
                            variant="regular"
                            style={[styles.popupItemSub, { color: muted }]}
                          >
                            {opt.subtitle}
                          </AppText>
                        )}
                        {!!opt.description && (
                          <AppText
                            variant="regular"
                            style={[styles.popupItemDesc, { color: muted }]}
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
  // Sem escurecer: a telinha flutua sobre a tela como está.
  modalOverlay: {
    flex: 1,
  },
  // Cartão pequeno ancorado ao campo, com sombra suave (o "delicado").
  popup: {
    position: "absolute",
    borderRadius: 14,
    padding: 12,
    // Sombra no iOS.
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    // Sombra no Android.
    elevation: 8,
  },
  popupTitulo: {
    fontSize: 15,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  popupLista: {
    maxHeight: 260,
  },
  popupListaContent: {
    paddingBottom: 4,
  },
  popupItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 4,
    gap: 12,
  },
  popupItemLeft: {
    flex: 1,
    paddingRight: 8,
  },
  popupItemText: {
    fontSize: 15,
  },
  popupItemSub: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 16,
  },
  popupItemDesc: {
    marginTop: 3,
    fontSize: 12,
    lineHeight: 16,
  },
  itemDisabled: {
    opacity: 0.45,
  },
});
