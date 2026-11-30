// src/componentes/AppTextInput.js
import { forwardRef } from "react";
import { View, TextInput, StyleSheet } from "react-native";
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
    ...rest
  },
  ref
) {
  const { colors, dark } = useTheme();

  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#adb0b6ff");
  const card = colors.card;
  const defaultPlaceholder =
    placeholderTextColor || (dark ? "#656565ff" : "#b7babcff");

  return (
    <View
      style={[
        styles.field,
        { backgroundColor: card },
        multiline && styles.fieldMultiline,
        containerStyle,
      ]}
    >
      {!!label && (
        <AppText
          variant="regular"
          style={[styles.fieldLabel, { color: muted }, labelStyle]}
        >
          {label}
        </AppText>
      )}

      {rightElement ? (
        <View style={styles.fieldRow}>
          <TextInput
            ref={ref}
            style={[
              styles.fieldInput,
              styles.flex,
              { color: text },
              multiline && styles.inputMultiline,
              inputStyle,
            ]}
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={defaultPlaceholder}
            multiline={multiline}
            {...rest}
          />
          {rightElement}
        </View>
      ) : (
        <TextInput
          ref={ref}
          style={[
            styles.fieldInput,
            { color: text },
            multiline && styles.inputMultiline,
            inputStyle,
          ]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={defaultPlaceholder}
          multiline={multiline}
          {...rest}
        />
      )}
    </View>
  );
});

export default AppTextInput;

const styles = StyleSheet.create({
  field: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
  },
  fieldMultiline: {
    minHeight: 88,
  },
  fieldRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  fieldLabel: {
    fontSize: 11,
    marginBottom: 4,
  },
  fieldInput: {
    fontSize: 15,
    padding: 0,
  },
  inputMultiline: {
    minHeight: 48,
    textAlignVertical: "top",
  },
});