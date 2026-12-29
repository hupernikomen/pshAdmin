import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useTheme } from "@react-navigation/native";
import { CheckCheck, ChevronLeft, ChevronRight } from "lucide-react-native";
// CORREÇÃO 27 — SHORT_MONTHS vivia copiado aqui e em utils/reportPdf.js;
// agora vem de constants/meses.js.
import { SHORT_MONTHS } from "../constants/months";
// Chave de mês "AAAA-MM" (correção 18): a monthKeyStr do modo de vários meses
// é montada pela função canônica, nunca na mão.
import { monthKey } from "../domain/monthKey";

export default function MonthYearPicker({
  month,
  year,
  onChangeMonth,
  onChangeYear,
  style,
  // Seleção de vários meses (opcional): quando `multiple` é true, cada
  // chip alterna a monthKeyStr "AAAA-MM" no array `selectedMonths`, via
  // `onToggleMonth(year, indiceMes)`. Sem `multiple`, o comportamento é
  // exatamente o de antes (mês único via `month`/`onChangeMonth`) — Dizimos
  // e ProjecaoGastos não mudam nada.
  multiple = false,
  selectedMonths = [],
  onToggleMonth,
  // Meses com relatório aprovado pelo Conselho Fiscal (chaves
  // "AAAA-MM"): o chip do mês aprovado mostra um ✓. Só vale no modo
  // de vários meses — a tela de Relatórios é a única que usa
  // `multiple` (e a única que tem aprovações).
  approvedMonths = [],
}) {
  const { colors } = useTheme();
  const text = colors.text;
  const brand = colors.brand || colors.primary;

  return (
    <View style={style}>
      <View style={styles.yearRow}>
        <TouchableOpacity
          onPress={() => onChangeYear?.(year - 1)}
          style={styles.yearButton}
          activeOpacity={0.7}
        >
          <ChevronLeft size={18} color={text} strokeWidth={1.75} />
        </TouchableOpacity>

        <Text style={[styles.yearText, { color: text }]}>{year}</Text>

        <TouchableOpacity
          onPress={() => onChangeYear?.(year + 1)}
          style={styles.yearButton}
          activeOpacity={0.7}
        >
          <ChevronRight size={18} color={text} strokeWidth={1.75} />
        </TouchableOpacity>
      </View>

      <View style={styles.monthsGrid}>
        {SHORT_MONTHS.map((label, idx) => {
          // No modo de vários meses a monthKeyStr "AAAA-MM" carrega o ano:
          // trocar de ano não perde a seleção dos outros anos.
          const monthKeyStr = multiple ? monthKey(new Date(year, idx, 1)) : null;
          const active = multiple
            ? selectedMonths.includes(monthKeyStr)
            : month === idx;
          // Mês com relatório aprovado: tick no chip. Só no modo de
          // vários meses; no modo de mês único o array vem vazio.
          const approved =
            multiple && (approvedMonths || []).includes(monthKeyStr);
          return (
            <TouchableOpacity
              key={label}
              style={[
                styles.monthChip,
                active && { backgroundColor: brand },
              ]}
              onPress={() =>
                multiple ? onToggleMonth?.(year, idx) : onChangeMonth?.(idx)
              }
              activeOpacity={0.7}
            >
              <Text
                style={[
                  styles.monthText,
                  { color: text },
                  active && { color: "#fff" },
                ]}
              >
                {label}
              </Text>
              {approved && (
                <CheckCheck
                  size={12}
                  color={active ? "#fff" : brand}
                  strokeWidth={2.5}
                />
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  yearRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
    gap: 18,
  },
  yearButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  yearText: {
    fontSize: 17,
    fontFamily: "Roboto-Bold",
    minWidth: 64,
    textAlign: "center",
  },
  monthsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  monthChip: {
    width: "22%",
    paddingVertical: 9,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  monthText: {
    fontSize: 12,
    fontFamily: "Roboto-Medium",
  },
});
