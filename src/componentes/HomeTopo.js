// src/componentes/HomeTopo.js
import React, { useEffect, useRef, useState } from "react";
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Image,
  Animated,
  Easing,
} from "react-native";
import Ionicons from "react-native-vector-icons/Ionicons";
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
}) {
  const { ocultarValores, toggleOcultarValores } = usePreferencias();
  const bordaAvatar = border;

  const [mostrarUltimoAcesso, setMostrarUltimoAcesso] = useState(false);
  const anim = useRef(new Animated.Value(1)).current; // 1 = visível/centro, 0 = oculto

  const temAlternancia = Boolean(igrejaNome && ultimoAcessoTexto);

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

      {typeof toggleOcultarValores === "function" && (
        <View style={styles.topoRight}>
          <TouchableOpacity
            onPress={toggleOcultarValores}
            style={styles.topoBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name={ocultarValores ? "eye-off-outline" : "eye-outline"}
              size={20}
              color={text}
            />
          </TouchableOpacity>
        </View>
      )}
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
    fontSize: 11,
    letterSpacing: -0.1,
  },
  topoRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  topoBtn: {
    padding: 8,
    borderRadius: 12,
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
});