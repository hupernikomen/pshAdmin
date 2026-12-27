// src/componentes/QrReaderModal.js
import { useState } from "react";
import { Modal, View, TouchableOpacity, StyleSheet } from "react-native";
import { Camera, CameraType } from "react-native-camera-kit";
import { X } from "lucide-react-native";
import AppText from "./AppText";

export default function QrReaderModal({ visible, onClose, onQrScanned }) {
  const [scanned, setScanned] = useState(false);

  function handleOpen() {
    setScanned(false);
  }

  function handleReadCode(event) {
    if (scanned) return;
    const value = event?.nativeEvent?.codeStringValue;
    if (!value) return;
    setScanned(true);
    onQrScanned?.(value);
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

        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.closeButton}>
            <X size={24} color="#fff" strokeWidth={1.75} />
          </TouchableOpacity>
          <AppText variant="bold" style={styles.title}>
            Aponte para o QR Code
          </AppText>
          <View style={{ width: 40 }} />
        </View>

        <View pointerEvents="none" style={styles.center}>
          <View style={styles.frame} />
          <AppText variant="regular" style={styles.hint}>
            Acesso válido por até 12h
          </AppText>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#000" },
  header: {
    marginTop: 48,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: "#fff", fontSize: 16 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  frame: {
    width: 230,
    height: 230,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: "#fff",
    backgroundColor: "transparent",
  },
  hint: {
    color: "#fff",
    fontSize: 13,
    marginTop: 16,
    backgroundColor: "rgba(0,0,0,0.5)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
});