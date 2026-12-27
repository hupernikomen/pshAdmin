// src/componentes/FormattedValue.js
import { useTheme } from "@react-navigation/native";
import { usePreferences } from "../context/PreferencesContext";
import AppText from "./AppText";
import HiddenValue from "./HiddenValue";

function formatAbsolutePtBr(value) {
  const num = Math.abs(Number(value) || 0);
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: true,
  }).format(num);
}

/**
 * Formata valores numéricos em dois modos:
 * - variant="currency" (padrão): "R$ 1.656,85" ou "-R$ 1.656,85"
 * - variant="sign": "+1.656,85" ou "-1.656,85"
 */
export function formatValue(value, variant = "currency") {
  const num = Number(value) || 0;
  const absolute = formatAbsolutePtBr(num);

  if (variant === "sign") {
    const sign = num < 0 ? "-" : "+";
    return `${sign}${absolute}`;
  }

  const prefix = num < 0 ? "-R$ " : "R$ ";
  return `${prefix}${absolute}`;
}

export default function FormattedValue({
  value,
  variant = "currency",
  style,
  appTextProps,
  hiddenSize = "medium",
  hiddenStyle,
  colorBySign = false,
}) {
  const { colors } = useTheme();
  const { hideValues } = usePreferences();

  if (hideValues) {
    return <HiddenValue size={hiddenSize} style={hiddenStyle} />;
  }

  const num = Number(value) || 0;
  const dynamicColor = colorBySign
    ? num < 0
      ? colors.expense || colors.negative || "#DC2626"
      : colors.income || "#16A34A"
    : undefined;

  return (
    <AppText
      variant="bold"
      style={[{ color: colors.text }, dynamicColor && { color: dynamicColor }, style]}
      {...appTextProps}
    >
      {formatValue(num, variant)}
    </AppText>
  );
}