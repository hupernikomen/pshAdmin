import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useTheme } from "@react-navigation/native";
import { CheckCheck, ChevronLeft, ChevronRight, Clock } from "lucide-react-native";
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
  // "AAAA-MM"): o chip do mês aprovado fica verde, com ✓. Um mês
  // aprovado não entra de novo na seleção (não volta para análise).
  // Só vale no modo de vários meses — a tela de Relatórios é a única
  // que usa `multiple` (e a única que tem aprovações).
  approvedMonths = [],
  // Meses com pedido de aprovação pendente (chaves "AAAA-MM"): o chip
  // fica âmbar (aguardando parecer). Só vale no modo de vários meses.
  pendingMonths = [],
}) {
  const { colors } = useTheme();
  const text = colors.text;
  const muted = colors.muted || text;
  const brand = colors.brand || colors.primary;
  // Cores do ciclo de aprovação no calendário: verde = aprovado,
  // âmbar = pedido pendente. A seleção comum (para ver/gerar o
  // relatório) continua na cor da marca.
  const approvedGreen = colors.income || "#16A34A";
  const pendingAmber = "#D97706";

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
          // Mês com relatório aprovado: chip verde, com ✓. O estado
          // do parecer vale mais que a seleção comum — um mês aprovado
          // ou pendente mostra a cor do parecer, não a da seleção.
          const approved =
            multiple && (approvedMonths || []).includes(monthKeyStr);
          const pending =
            multiple && (pendingMonths || []).includes(monthKeyStr);
          const chipColor = approved
            ? approvedGreen
            : pending
              ? pendingAmber
              : active
                ? brand
                : null;
          return (
            <TouchableOpacity
              key={label}
              style={[
                styles.monthChip,
                chipColor && { backgroundColor: chipColor },
              ]}
              onPress={() =>
                multiple ? onToggleMonth?.(year, idx) : onChangeMonth?.(idx)
              }
              activeOpacity={approved && !active ? 1 : 0.7}
            >
              <Text
                style={[
                  styles.monthText,
                  { color: text },
                  chipColor && { color: "#fff" },
                ]}
              >
                {label}
              </Text>
              {approved && (
                <CheckCheck size={12} color="#fff" strokeWidth={2.5} />
              )}
              {pending && !approved && (
                <Clock size={12} color="#fff" strokeWidth={2.5} />
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Legenda do ciclo de aprovação (só no modo de vários meses). */}
      {multiple && (
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: brand }]} />
            <Text style={[styles.legendText, { color: muted }]}>
              Selecionado
            </Text>
          </View>
          <View style={styles.legendItem}>
            <View
              style={[styles.legendDot, { backgroundColor: pendingAmber }]}
            />
            <Text style={[styles.legendText, { color: muted }]}>
              Aguardando parecer
            </Text>
          </View>
          <View style={styles.legendItem}>
            <View
              style={[styles.legendDot, { backgroundColor: approvedGreen }]}
            />
            <Text style={[styles.legendText, { color: muted }]}>
              Aprovado
            </Text>
          </View>
        </View>
      )}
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
  legendRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 14,
    marginTop: 28,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 2,
  },
  legendText: {
    fontSize: 11,
    fontFamily: "Roboto-Regular",
  },
});
