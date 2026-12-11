
import { StyleSheet } from "react-native"

export const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    paddingBottom: 100,
    paddingHorizontal: 14,
  },
  topoCustom: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  topoCentro: {
    flex: 1,
    minWidth: 0,
  },
  topoTitulo: {
    fontSize: 19,
    letterSpacing: -0.2,
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.35)",
  },
  menuMesBox: {
    position: "absolute",
    right: 14,
    width: 185,
    maxHeight: 320,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 6,
    elevation: 8,
  },
  menuMesScroll: {
    maxHeight: 270,
  },
  menuMesTitulo: {
    fontSize: 11.5,
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 4,
  },
  menuMesItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginHorizontal: 4,
    borderRadius: 11,
  },
  menuMesTexto: {
    fontSize: 14,
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 10,
  },
  block: {
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
  },
  filtroAtivo: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  filtroAtivoText: {
    flex: 1,
    fontSize: 13,
  },
  filtroQtd: {
    fontSize: 12,
  },
  pdfBtn: {
    marginTop: 16,
    height: 52,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  pdfBtnText: {
    color: "#fff",
    fontSize: 16,
  },
  containerChamativo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 4,
  },
  textoChamativo: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
});