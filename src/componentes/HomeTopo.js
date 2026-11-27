// src/componentes/HomeTopo.js
import React, { useEffect, useRef, useState } from "react";
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Image,
  Animated,
  Easing,
  Modal,
  Pressable,
} from "react-native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useNavigation, useTheme } from "@react-navigation/native";
import { usePreferencias } from "../context/PreferenciasContext";
import AppText from "./AppText";

const INTERVALO_TROCA_MS = 7000;
const DURACAO_SAIDA_MS = 220;
const DURACAO_ENTRADA_MS = 320;

export default function HomeTopo({
  foto,
  nome,
  igrejaNome,
  ultimoAcessoTexto,
  variasIgrejas = false,
  onPressIgreja,
  border,
  text,
  onPressAvatar,
  paddingTop,
  acoesRapidas = [],
}) {
  const { colors, dark } = useTheme();
  const { ocultarValores, toggleOcultarValores } = usePreferencias();
  const navigation = useNavigation();
  const bordaAvatar = border;

  const [mostrarUltimoAcesso, setMostrarUltimoAcesso] = useState(false);
  const [menuAberto, setMenuAberto] = useState(false);
  const anim = useRef(new Animated.Value(1)).current;

  const temAlternancia = Boolean(igrejaNome && ultimoAcessoTexto);
  const temToggleValores = typeof toggleOcultarValores === "function";
  const listaAcoes = Array.isArray(acoesRapidas) ? acoesRapidas : [];
  const mostrarMenu = temToggleValores || listaAcoes.length > 0 || Boolean(navigation);

  useEffect(() => {
    setMostrarUltimoAcesso(false);
    anim.setValue(1);
  }, [igrejaNome, ultimoAcessoTexto, anim]);

  useEffect(() => {
    if (!temAlternancia) {
      setMostrarUltimoAcesso(false);
      anim.setValue(1);
      return;
    }

    const timer = setInterval(() => {
      Animated.timing(anim, {
        toValue: 0,
        duration: DURACAO_SAIDA_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished) return;

        setMostrarUltimoAcesso((prev) => !prev);
        anim.setValue(0);

        Animated.timing(anim, {
          toValue: 1,
          duration: DURACAO_ENTRADA_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      });
    }, INTERVALO_TROCA_MS);

    return () => clearInterval(timer);
  }, [temAlternancia, anim]);

  const textoAtual =
    temAlternancia && mostrarUltimoAcesso
      ? ultimoAcessoTexto
      : igrejaNome || ultimoAcessoTexto;

  const podeTrocarIgreja =
    Boolean(igrejaNome) && !mostrarUltimoAcesso && variasIgrejas;

  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [mostrarUltimoAcesso ? 5 : -5, 0],
  });

  const menuBg = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const menuBorder = colors.border || (dark ? "#333333" : "#ececec");
  const destaque = colors.principal || colors.primary || "#65C556";

  function handleToggleOlho() {
    if (!temToggleValores) return;
    toggleOcultarValores();
    setMenuAberto(false);
  }

  function handleAbrirMenu() {
    setMenuAberto(false);
    navigation?.navigate("Menu");
  }

  function handleExecutarAcao(acao) {
    setMenuAberto(false);
    if (typeof acao?.onPress === "function") {
      acao.onPress();
    }
  }

  return (
    <View style={[styles.topo, { paddingTop }]}>
      <View style={styles.topoLeft}>
        <TouchableOpacity onPress={onPressAvatar} activeOpacity={0.8}>
          <View style={[styles.avatarRing, { borderColor: bordaAvatar }]}>
            {foto ? (
              <Image source={{ uri: foto }} style={styles.avatarInner} />
            ) : (
              <View
                style={[
                  styles.avatarInner,
                  styles.avatarFallback,
                  { backgroundColor: bordaAvatar },
                ]}
              >
                <Ionicons name="person" size={20} color="#fff" />
              </View>
            )}
          </View>
        </TouchableOpacity>

        <View style={styles.topoTextos}>
          <TouchableOpacity onPress={onPressAvatar} activeOpacity={0.8}>
            <AppText
              variant="bold"
              style={[styles.topoOla, { color: text }]}
              numberOfLines={1}
            >
              Olá, {String(nome || "").trim().split(" ")[0] || "Conta"}
            </AppText>
          </TouchableOpacity>

          {!!textoAtual && (
            <TouchableOpacity
              onPress={podeTrocarIgreja ? onPressIgreja : undefined}
              disabled={!podeTrocarIgreja}
              activeOpacity={podeTrocarIgreja ? 0.7 : 1}
              style={styles.subLinhaContainer}
            >
              <Animated.View
                style={[
                  styles.subLinha,
                  {
                    opacity: anim,
                    transform: [{ translateY }],
                  },
                ]}
              >
                <AppText
                  variant="light"
                  style={[styles.topoSub, { color: text }]}
                  numberOfLines={1}
                >
                  {textoAtual}
                </AppText>
                {podeTrocarIgreja && (
                  <Ionicons name="chevron-down" size={12} color={border} />
                )}
              </Animated.View>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {mostrarMenu && (
        <View style={styles.topoRight}>
          <TouchableOpacity
            onPress={() => setMenuAberto(true)}
            style={styles.topoBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="menu-outline" size={24} color={text} />
          </TouchableOpacity>
        </View>
      )}

      <Modal
        visible={menuAberto}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuAberto(false)}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => setMenuAberto(false)}
        >
          <View
            style={[
              styles.menuBox,
              {
                backgroundColor: menuBg,
                borderColor: menuBorder,
                top: (paddingTop || 16) + 46,
              },
            ]}
          >
            


            <TouchableOpacity
              style={styles.menuItem}
              onPress={handleAbrirMenu}
              activeOpacity={0.75}
            >
              <Ionicons name="grid-outline" size={18} color={text} />
              <AppText
                variant="medium"
                style={[styles.menuItemText, { color: text }]}
              >
                Menu
              </AppText>
            </TouchableOpacity>

            <View
              style={[styles.menuDivider, { backgroundColor: menuBorder }]}
            />


            {temToggleValores && (
              <TouchableOpacity
                style={styles.menuItem}
                onPress={handleToggleOlho}
                activeOpacity={0.75}
              >
                <Ionicons
                  name={ocultarValores ? "eye-outline" : "eye-off-outline"}
                  size={18}
                  color={text}
                />
                <AppText
                  variant="medium"
                  style={[styles.menuItemText, { color: text }]}
                >
                  {ocultarValores ? "Mostrar valores" : "Ocultar valores"}
                </AppText>
              </TouchableOpacity>
            )}

            {listaAcoes.map((acao, idx) => (
              <React.Fragment key={acao.id || acao.label || idx}>
                <View
                  style={[styles.menuDivider, { backgroundColor: menuBorder }]}
                />
                <TouchableOpacity
                  style={styles.menuItem}
                  onPress={() => handleExecutarAcao(acao)}
                  activeOpacity={0.75}
                >
                  {!!acao.icone && (
                    <Ionicons
                      name={acao.icone}
                      size={18}
                      color={acao.destaque ? destaque : text}
                    />
                  )}
                  <AppText
                    variant="medium"
                    style={[
                      styles.menuItemText,
                      { color: acao.destaque ? destaque : text },
                    ]}
                  >
                    {acao.label}
                  </AppText>
                </TouchableOpacity>
              </React.Fragment>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  topo: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
    paddingBottom: 10,
  },
  topoLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minWidth: 0,
    marginRight: 12,
  },
  topoTextos: {
    flex: 1,
    minWidth: 0,
  },
  topoOla: {
    fontSize: 18,
    letterSpacing: -0.2,
  },
  subLinhaContainer: {
    minHeight: 18,
    justifyContent: "center",
    overflow: "hidden",
  },
  subLinha: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  topoSub: {
    fontSize: 12.5,
    letterSpacing: -0.1,
  },
  topoRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  topoBtn: {
    borderRadius: 12,
    paddingVertical: 14,
  },
  avatarRing: {
    width: 59,
    height: 59,
    borderRadius: 29.5,
    borderWidth: 4,
    padding: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInner: {
    width: 48,
    height: 48,
    borderRadius: 25.5,
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.44)",
  },
  menuBox: {
    position: "absolute",
    right: 16,
    minWidth: 225,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
    elevation: 8,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 10,
  },
  menuItemText: {
    flex: 1,
    fontSize: 14,
  },
  menuBadge: {
    fontSize: 12,
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 10,
  },
});