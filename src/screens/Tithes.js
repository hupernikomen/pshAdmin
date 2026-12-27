/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Listagem e Controle de Dízimos.
 * - Permite selecionar o mês e ano para filtragem dos dízimos arrecadados.
 * - Exibe o somatório total do período selecionado.
 * - Renderiza a lista de dízimos respeitando as regras de privacidade de exibição de nomes.
 */
import { useEffect, useMemo, useState } from "react";
import {
  View,
  FlatList,
  StyleSheet,
  RefreshControl,
} from "react-native";
import { useTheme } from "@react-navigation/native";
import { Hand } from "lucide-react-native";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import MonthYearPicker from "../componentes/MonthYearPicker";
import HiddenValue from "../componentes/HiddenValue";
import AppText from "../componentes/AppText";
import { roundCurrency } from "../utils/financial";

// 👈 Importando os hooks especializados
import { useFinancial } from "../context/FinancialContext";
import { useChurch } from "../context/ChurchContext";
import { usePreferences } from "../context/PreferencesContext";

// 👈 Importando o serviço isolado de dízimos
import { buildMonthTithes } from "../services/tithesService";
// CORREÇÃO 27 — MESES vivia copiado aqui, em Reports.js e no
// FinanceiroContext.js; agora vem de constants/meses.js.
import { MONTHS } from "../constants/months";

export default function Tithes() {
  // 👈 Consumindo do FinanceiroContext
  const {
    financeData,
    loading,
    setLoading,
    fetchMovementHistory,
    currencyFormatter,
  } = useFinancial();

  // 👈 Consumindo do IgrejaContext
  const { activeChurch } = useChurch();

  // 👈 Fallback de PreferenciasContext caso igrejaAtiva.privacidade ainda não tenha o campo
  const {
    hideNamesInApp: prefHideNamesInApp,
    hideNamesFromFiscal: prefHideNamesFromFiscal,
  } = usePreferences();

  const churchPrivacy = activeChurch?.privacidade;
  const hideNamesInApp =
    typeof churchPrivacy?.ocultarNomesApp === "boolean"
      ? churchPrivacy.ocultarNomesApp
      : !!prefHideNamesInApp;
  const hideNamesFromFiscal =
    typeof churchPrivacy?.ocultarNomesLeitores === "boolean"
      ? churchPrivacy.ocultarNomesLeitores
      : !!prefHideNamesFromFiscal;

  const { colors, dark } = useTheme();
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth());
  const [year, setYear] = useState(now.getFullYear());
  const [refreshing, setRefreshing] = useState(false);

  const principal = colors.brand || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const tint = dark ? "#1A2A3D" : "#E3F2FD";
  const iconColor = dark ? "#64B5F6" : "#1565C0";

  const isFiscal = activeChurch?.papel === "fiscal";

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    await fetchMovementHistory();
    setLoading(false);
  }

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchMovementHistory();
    setRefreshing(false);
  };

  const rows = useMemo(
    () =>
      buildMonthTithes(
        financeData,
        month,
        year,
        hideNamesInApp,
        hideNamesFromFiscal,
        isFiscal
      ),
    [financeData, month, year, hideNamesInApp, hideNamesFromFiscal, isFiscal]
  );

  const monthTotal = roundCurrency(rows.reduce((acc, i) => acc + (i.valor || 0), 0));

  if (loading && !refreshing) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={rows}
        keyExtractor={(item) => item.rowId}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[principal]}
            tintColor={principal}
          />
        }
        ListHeaderComponent={
          <View style={[styles.block, { backgroundColor: card }]}>
            <MonthYearPicker
              month={month}
              year={year}
              onChangeMonth={setMonth}
              onChangeYear={setYear}
            />

            <View
              style={[
                styles.totalWrap,
                {
                  borderTopColor:
                    colors.border || (dark ? "#333" : "#ececec"),
                },
              ]}
            >
              <AppText
                variant="regular"
                style={[styles.totalLabel, { color: muted }]}
              >
                {MONTHS[month]} {year}
              </AppText>
              <AppText
                variant="bold"
                style={[styles.totalValue, { color: text }]}
              >
                R$ {currencyFormatter.format(monthTotal)}
              </AppText>
            </View>
          </View>
        }
        renderItem={({ item }) => {
          const ItemTitle = item.ocultarDizimista ? (
            <HiddenValue
              size="small"
              style={{ alignSelf: "flex-start", marginVertical: 4 }}
            />
          ) : (
            item.descricao
          );

          return (
            <SwipeCard
              icon={Hand}
              iconColor={iconColor}
              tint={tint}
              title={ItemTitle}
              subtitle={new Date(item.data).toLocaleDateString("pt-BR")}
              value={`R$ ${currencyFormatter.format(item.valor)}`}
              actions={[]}
            />
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <View style={[styles.emptyIcon, { backgroundColor: card }]}>
              <Hand size={28} color={muted} strokeWidth={1.75} />
            </View>
            <AppText
              variant="medium"
              style={[styles.emptyTitle, { color: text }]}
            >
              Nenhum dízimo
            </AppText>
            <AppText
              variant="regular"
              style={[styles.emptyText, { color: muted }]}
            >
              Não há dízimos registrados em {MONTHS[month]} de {year}.
            </AppText>
          </View>
        }
        ListFooterComponent={<View style={{ height: 40 }} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 14 },
  listContent: {
    paddingTop: 10,
    paddingBottom: 40,
    gap: 8,
  },
  block: {
    borderRadius: 18,
    padding: 14,
    marginBottom: 8,
  },
  totalWrap: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  totalLabel: {
    fontSize: 13,
    marginBottom: 4,
  },
  totalValue: {
    fontSize: 20,
    letterSpacing: -0.4,
  },
  emptyContainer: {
    marginTop: 40,
    alignItems: "center",
    paddingHorizontal: 24,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    marginTop: 14,
    fontSize: 16,
  },
  emptyText: {
    marginTop: 6,
    fontSize: 13,
    textAlign: "center",
  },
});