// src/componentes/LeitorQrModal.js
import { useState } from "react";
import { Modal, View, TouchableOpacity, StyleSheet } from "react-native";
import { Camera, CameraType } from "react-native-camera-kit";
import Ionicons from "react-native-vector-icons/Ionicons";
import AppText from "./AppText";

export default function LeitorQrModal({ visible, onClose, onQrLido }) {
  const [leu, setLeu] = useState(false);

  function handleOpen() {
    setLeu(false);
  }

  function handleReadCode(event) {
    if (leu) return;
    const valor = event?.nativeEvent?.codeStringValue;
    if (!valor) return;
    setLeu(true);
    onQrLido?.(valor);
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onShow={handleOpen}
      onRequestClose={onClose}
    >
      <View style={styles.container}>
        <Camera
          style={StyleSheet.absoluteFill}
          cameraType={CameraType.Back}
          scanBarcode
          onReadCode={handleReadCode}
        />

        <View style={styles.topo}>
          <TouchableOpacity onPress={onClose} style={styles.fecharBtn}>
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>
          <AppText variant="bold" style={styles.titulo}>
            Aponte para o QR Code
          </AppText>
          <View style={{ width: 40 }} />
        </View>

        <View pointerEvents="none" style={styles.centro}>
          <View style={styles.quadro} />
          <AppText variant="regular" style={styles.dica}>
            Acesso válido por até 12h
          </AppText>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#000" },
  topo: {
    marginTop: 48,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  fecharBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  titulo: { color: "#fff", fontSize: 16 },
  centro: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  quadro: {
    width: 230,
    height: 230,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: "#fff",
    backgroundColor: "transparent",
  },
  dica: {
    color: "#fff",
    fontSize: 13,
    marginTop: 16,
    backgroundColor: "rgba(0,0,0,0.5)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
});