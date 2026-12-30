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
  // "AAAA-MM"): um mini ícone CheckCheck verde no canto superior do
  // chip. Um mês aprovado não entra de novo na seleção (não volta
  // para análise). Só vale no modo de vários meses — a tela de
  // Relatórios é a única que usa `multiple` (e a única que tem
  // aprovações).
  approvedMonths = [],
  // Meses com pedido de aprovação pendente (chaves "AAAA-MM"): um
  // mini ícone de relógio âmbar no canto superior do chip
  // (aguardando parecer). Só vale no modo de vários meses.
  pendingMonths = [],
}) {
  const { colors } = useTheme();
  const text = colors.text;
  const brand = colors.brand || colors.primary;
  // Cores do ciclo de aprovação no calendário (só para os ícones de
  // parecer): verde = aprovado, âmbar = pedido pendente. O chip não
  // pinta mais — a seleção é uma borda na cor da marca.
  const approvedGreen = colors.income || "#16A34A";
  const pendingAmber = "#d9af06ff";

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
          // Mês com relatório aprovado ou pedido pendente: o parecer
          // é um mini ícone no canto superior do chip (verde = aprovado,
          // âmbar = aguardando parecer). Um mês apenas selecionado ganha
          // uma borda na cor da marca — o chip não pinta mais. No modo
          // de mês único (Dízimos, Projeção) continua o preenchimento.
          const approved =
            multiple && (approvedMonths || []).includes(monthKeyStr);
          const pending =
            multiple && (pendingMonths || []).includes(monthKeyStr);
          const chipFill = !multiple && active ? brand : null;
          const statusColor = approved
            ? approvedGreen
            : pending
              ? pendingAmber
              : null;
          return (
            <TouchableOpacity
              key={label}
              style={[
                styles.monthChip,
                chipFill && { backgroundColor: chipFill },
                multiple && active && { borderColor: brand },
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
                  chipFill && { color: "#fff" },
                ]}
              >
                {label}
              </Text>
              {multiple && statusColor && (
                <>
                  {approved ? (
                    <CheckCheck
                      size={13}
                      color={statusColor}
                      strokeWidth={2.5}
                      style={styles.statusIcon}
                    />
                  ) : (
                    <Clock
                      size={13}
                      color={statusColor}
                      strokeWidth={2.5}
                      style={styles.statusIcon}
                    />
                  )}
                </>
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
    borderWidth: 1.5,
    borderColor: "transparent",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  // Mini ícone de parecer no canto superior do chip (verde =
  // aprovado, âmbar = aguardando parecer).
  statusIcon: {
    position: "absolute",
    top: 3,
    right: 10,
    backgroundColor:'#fff'
  },
  monthText: {
    fontSize: 12,
    fontFamily: "Roboto-Medium",
  },
});
