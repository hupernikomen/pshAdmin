// src/componentes/HomeTopo.js
import React from "react";
import { View, StyleSheet, TouchableOpacity, Image } from "react-native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { PLAN_CONFIG } from "../constants/appConfig";
import AppText from "./AppText";

export default function HomeTopo({
  foto,
  nome,
  border,
  text,
  isDark,
  toggleLightDark,
  onPressAvatar,
  onPressPaywall,
  paddingTop,
}) {
  const lockConfig = PLAN_CONFIG.PREMIUM_LOCK || {};
  const lockColor = isDark ? lockConfig.colorDark : lockConfig.colorLight;
  const bordaAvatar = border;

  return (
    <View style={[styles.topo, { paddingTop }]}>
      <TouchableOpacity
        onPress={onPressAvatar}
        style={styles.topoLeft}
        activeOpacity={0.8}
      >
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

        <View style={styles.topoTextos}>
          <AppText
            variant="bold"
            style={[styles.topoOla, { color: text }]}
            numberOfLines={1}
          >
            Olá, {String(nome || "").trim().split(" ")[0] || "Conta"}
          </AppText>
        </View>
      </TouchableOpacity>

      <View style={styles.topoRight}>
        <TouchableOpacity
          onPress={toggleLightDark}
          style={styles.topoBtn}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons
            name={isDark ? "sunny-outline" : "moon-outline"}
            size={20}
            color={text}
          />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={onPressPaywall}
          style={styles.topoBtn}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons
            name={lockConfig.icon || "sparkles"}
            size={18}
            color={lockColor}
          />
        </TouchableOpacity>
      </View>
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