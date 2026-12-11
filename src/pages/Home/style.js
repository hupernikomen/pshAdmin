
import { StyleSheet } from "react-native";

export const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    gap: 7,
    paddingHorizontal: 16,
  },
  secaoProximaConta: {
    marginTop: 14,
    padding: 10,
    borderRadius: 20,
    borderWidth: 1.5,
    gap: 7,
  },
  secaoHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  secaoTitulo: {
    fontSize: 13,
  },
  secaoContador: {
    fontSize: 11.5,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    borderRadius: 18,
    padding: 16,
    gap: 6,
  },
  modalTitle: {
    fontSize: 16,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  opcaoItem: {
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  opcaoTexto: {
    flex: 1,
    fontSize: 14,
  },
});