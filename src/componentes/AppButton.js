// Componente único de botão do app.
//
// Centraliza o padrão visual dos botões (altura, raio, cores e estados)
// para não precisar caçar o estilo em cada tela quando o padrão mudar.
// Todas as cores vêm do `useTheme` — nenhuma cor fixa aqui: o fundo
// primário é `colors.brand`, o branco é `colors.card`, e o texto e a
// borda do secundário são `colors.text` / `colors.border`.
//
// Variantes:
// - "primary": fundo brand, texto branco (Entrar, Salvar, Próximo...).
// - "secondary": fundo card, borda border, texto text (Google, QR Code).
// - "danger": fundo card, borda e texto negative (Excluir registro).
//
// `icon` / `iconRight` recebem o elemento já montado (um ícone Lucide
// ou a imagem do Google); a cor do ícone Lucide é ajustada para a da
// variante. `loading` mostra o spinner no lugar do conteúdo e trava o
// toque. `style` aceita estilo extra (ex.: o posicionamento do FAB).
import React from "react";
import { ActivityIndicator, StyleSheet, TouchableOpacity } from "react-native";
import { useTheme } from "@react-navigation/native";
import AppText from "./AppText";

const ALTURA = 52;
const RAIO = 25;
const OPACIDADE_DESABILITADO = 0.55;

function colorirIcone(elemento, cor) {
  if (!React.isValidElement(elemento)) return elemento;
  return React.cloneElement(elemento, { color: cor });
}

export default function AppButton({
  title,
  onPress,
  variant = "primary",
  disabled = false,
  loading = false,
  icon = null,
  iconRight = null,
  style,
  textStyle,
  activeOpacity = 0.85,
}) {
  const { colors } = useTheme();

  const variantes = {
    primary: {
      backgroundColor: colors.brand,
      borderWidth: 0,
      borderColor: colors.brand,
      textColor: colors.card,
      textVariant: "bold",
      fontSize: 16,
    },
    secondary: {
      backgroundColor: colors.card,
      borderWidth: 1.5,
      borderColor: colors.border,
      textColor: colors.text,
      textVariant: "medium",
      fontSize: 15,
    },
    danger: {
      backgroundColor: colors.card,
      borderWidth: 1.5,
      borderColor: colors.negative,
      textColor: colors.negative,
      textVariant: "bold",
      fontSize: 16,
    },
  };
  const config = variantes[variant] || variantes.primary;

  // Travado para o toque quando desabilitado ou carregando; mas o
  // botão que está carregando fica em opacidade cheia (o spinner é
  // o sinal), só os outros desabilitados esmaecem.
  const travado = disabled || loading;

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={travado}
      activeOpacity={activeOpacity}
      style={[
        styles.base,
        {
          backgroundColor: config.backgroundColor,
          // borderWidth: config.borderWidth,
          borderColor: config.borderColor,
        },
        disabled && !loading && { opacity: OPACIDADE_DESABILITADO },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={config.textColor} />
      ) : (
        <>
          {icon ? colorirIcone(icon, config.textColor) : null}
          <AppText
            variant={config.textVariant}
            style={[
              { color: config.textColor, fontSize: config.fontSize },
              textStyle,
            ]}
          >
            {title}
          </AppText>
          {iconRight ? colorirIcone(iconRight, config.textColor) : null}
        </>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  base: {
    elevation:5,
    height: ALTURA,
    borderRadius: RAIO,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
});
