// src/componentes/AppTextInput.js
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  View,
  TextInput,
  Pressable,
  StyleSheet,
  Animated,
} from "react-native";
import { useTheme } from "@react-navigation/native";
import AppText from "./AppText";

const AppTextInput = forwardRef(function AppTextInput(
  {
    label,
    value,
    onChangeText,
    placeholder,
    multiline = false,
    rightElement = null,
    containerStyle,
    inputStyle,
    labelStyle,
    placeholderTextColor,
    onFocus,
    onBlur,
    editable = true,
    ...rest
  },
  ref
) {
  const { colors, dark } = useTheme();
  const inputRef = useRef(null);

  useImperativeHandle(ref, () => inputRef.current, []);

  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#c5c6caff");
  const card = colors.card;
  const defaultPlaceholder =
    placeholderTextColor || (dark ? "#656565ff" : "#b7babcff");

  const temValor = String(value ?? "").length > 0;
  const [focado, setFocado] = useState(false);

  const expandido = !label || focado || temValor;
  const animProgress = useRef(new Animated.Value(expandido ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(animProgress, {
      toValue: expandido ? 1 : 0,
      duration: 140,
      useNativeDriver: true,
    }).start();
  }, [expandido, animProgress]);

  const handlePressContainer = useCallback(() => {
    if (editable === false) return;
    setFocado(true);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, [editable]);

  const handleFocus = useCallback(
    (e) => {
      setFocado(true);
      onFocus?.(e);
    },
    [onFocus]
  );

  const handleBlur = useCallback(
    (e) => {
      setFocado(false);
      onBlur?.(e);
    },
    [onBlur]
  );

  const labelTranslateY = animProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [10, 0],
  });

  const inputTranslateY = animProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [8, 0],
  });

  const renderInputContent = () => {
    if (rightElement) {
      return (
        <View style={styles.fieldRow}>
          <TextInput
            ref={inputRef}
            style={[
              styles.fieldInput,
              styles.flex,
              { color: text },
              multiline && styles.inputMultiline,
              inputStyle,
            ]}
            value={value}
            onChangeText={onChangeText}
            placeholder={expandido ? placeholder : ""}
            placeholderTextColor={defaultPlaceholder}
            multiline={multiline}
            editable={editable}
            onFocus={handleFocus}
            onBlur={handleBlur}
            {...rest}
          />
          {rightElement}
        </View>
      );
    }

    return (
      <TextInput
        ref={inputRef}
        style={[
          styles.fieldInput,
          { color: text },
          multiline && styles.inputMultiline,
          inputStyle,
        ]}
        value={value}
        onChangeText={onChangeText}
        placeholder={expandido ? placeholder : ""}
        placeholderTextColor={defaultPlaceholder}
        multiline={multiline}
        editable={editable}
        onFocus={handleFocus}
        onBlur={handleBlur}
        {...rest}
      />
    );
  };

  return (
    <Pressable
      onPress={handlePressContainer}
      disabled={editable === false}
      style={[
        styles.field,
        { backgroundColor: card },
        !multiline && styles.fieldSingleLine,
        multiline && styles.fieldMultiline,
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
          styles.inputWrapper,
          !expandido && styles.inputColapsado,
          {
            opacity: animProgress,
            transform: [{ translateY: inputTranslateY }],
          },
        ]}
      >
        {renderInputContent()}
      </Animated.View>
    </Pressable>
  );
});

export default AppTextInput;

const styles = StyleSheet.create({
  field: {
    borderRadius: 16,
    paddingHorizontal: 14,
    marginBottom: 10,
    justifyContent: "center",
  },
  fieldSingleLine: {
    height: 56,
    minHeight: 56,
    paddingVertical: 8,
  },
  fieldMultiline: {
    minHeight: 96,
    paddingVertical: 10,
  },
  fieldLabel: {
    fontSize: 13,
    lineHeight: 15,
    marginBottom: 4,
  },
  inputWrapper: {
    justifyContent: "center",
  },
  inputColapsado: {
    opacity: 0,
  },
  fieldRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  fieldInput: {
    fontSize: 15,
    lineHeight: 20,
    padding: 0,
  },
  inputMultiline: {
    minHeight: 52,
    textAlignVertical: "top",
  },
});