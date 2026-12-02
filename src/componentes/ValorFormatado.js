// src/componentes/ValorFormatado.js
import { useTheme } from "@react-navigation/native";
import { usePreferencias } from "../context/PreferenciasContext";
import AppText from "./AppText";
import ValorOculto from "./ValorOculto";

function formatarAbsolutoPtBr(valor) {
  const num = Math.abs(Number(valor) || 0);
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: true,
  }).format(num);
}

/**
 * Formata valores numéricos em dois modos:
 * - variant="moeda" (padrão): "R$ 1.656,85" ou "-R$ 1.656,85"
 * - variant="sinal": "+1.656,85" ou "-1.656,85"
 */
export function formatarValor(valor, variant = "moeda") {
  const num = Number(valor) || 0;
  const absoluto = formatarAbsolutoPtBr(num);

  if (variant === "sinal") {
    const sinal = num < 0 ? "-" : "+";
    return `${sinal}${absoluto}`;
  }

  const prefixo = num < 0 ? "-R$ " : "R$ ";
  return `${prefixo}${absoluto}`;
}

export default function ValorFormatado({
  valor,
  variant = "moeda",
  style,
  appTextProps,
  ocultoSize = "medium",
  ocultoStyle,
  colorirPorSinal = false,
}) {
  const { colors } = useTheme();
  const { ocultarValores } = usePreferencias();

  if (ocultarValores) {
    return <ValorOculto size={ocultoSize} style={ocultoStyle} />;
  }

  const num = Number(valor) || 0;
  const corDinamica = colorirPorSinal
    ? num < 0
      ? colors.saida || colors.negativo || "#DC2626"
      : colors.entrada || "#16A34A"
    : undefined;

  return (
    <AppText
      variant="bold"
      style={[{ color: colors.text }, corDinamica && { color: corDinamica }, style]}
      {...appTextProps}
    >
      {formatarValor(num, variant)}
    </AppText>
  );
}