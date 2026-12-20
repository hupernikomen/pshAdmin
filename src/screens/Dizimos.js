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
import Ionicons from "react-native-vector-icons/Ionicons";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import SeletorMesAno from "../componentes/SeletorMesAno";
import ValorOculto from "../componentes/ValorOculto";
import AppText from "../componentes/AppText";
import { arred } from "../utils/financeiro";

// 👈 Importando os hooks especializados
import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";
import { usePreferencias } from "../context/PreferenciasContext";

// 👈 Importando o serviço isolado de dízimos
import { montarDizimosDoMes } from "../services/dizimosService";

const MESES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

export default function Dizimos() {
  // 👈 Consumindo do FinanceiroContext
  const {
    dadosFinancas,
    load,
    setLoad,
    HistoricoMovimentos,
    formatoMoeda,
  } = useFinanceiro();

  // 👈 Consumindo do IgrejaContext
  const { igrejaAtiva } = useIgreja();

  // 👈 Fallback de PreferenciasContext caso igrejaAtiva.privacidade ainda não tenha o campo
  const {
    ocultarNomesApp: prefOcultarNomesApp,
    ocultarNomesLeitores: prefOcultarNomesLeitores,
  } = usePreferencias();

  const privacidadeIgreja = igrejaAtiva?.privacidade;
  const ocultarNomesApp =
    typeof privacidadeIgreja?.ocultarNomesApp === "boolean"
      ? privacidadeIgreja.ocultarNomesApp
      : !!prefOcultarNomesApp;
  const ocultarNomesLeitores =
    typeof privacidadeIgreja?.ocultarNomesLeitores === "boolean"
      ? privacidadeIgreja.ocultarNomesLeitores
      : !!prefOcultarNomesLeitores;

  const { colors, dark } = useTheme();
  const agora = new Date();
  const [mes, setMes] = useState(agora.getMonth());
  const [ano, setAno] = useState(agora.getFullYear());
  const [refreshing, setRefreshing] = useState(false);

  const principal = colors.principal || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const tint = dark ? "#1A2A3D" : "#E3F2FD";
  const iconColor = dark ? "#64B5F6" : "#1565C0";

  const isLeitor = igrejaAtiva?.papel === "leitura";

  useEffect(() => {
    carregar();
  }, []);

  async function carregar() {
    setLoad(true);
    await HistoricoMovimentos();
    setLoad(false);
  }

  const onRefresh = async () => {
    setRefreshing(true);
    await HistoricoMovimentos();
    setRefreshing(false);
  };

  const linhas = useMemo(
    () =>
      montarDizimosDoMes(
        dadosFinancas,
        mes,
        ano,
        ocultarNomesApp,
        ocultarNomesLeitores,
        isLeitor
      ),
    [dadosFinancas, mes, ano, ocultarNomesApp, ocultarNomesLeitores, isLeitor]
  );

  const totalMes = arred(linhas.reduce((acc, i) => acc + (i.valor || 0), 0));

  if (load && !refreshing) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={linhas}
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
            <SeletorMesAno
              mes={mes}
              ano={ano}
              onChangeMes={setMes}
              onChangeAno={setAno}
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
                {MESES[mes]} {ano}
              </AppText>
              <AppText
                variant="bold"
                style={[styles.totalValue, { color: text }]}
              >
                R$ {formatoMoeda.format(totalMes)}
              </AppText>
            </View>
          </View>
        }
        renderItem={({ item }) => {
          const TituloItem = item.ocultarDizimista ? (
            <ValorOculto
              size="small"
              style={{ alignSelf: "flex-start", marginVertical: 4 }}
            />
          ) : (
            item.descricao
          );

          return (
            <SwipeCard
              icon="hand-left-outline"
              iconColor={iconColor}
              tint={tint}
              title={TituloItem}
              subtitle={new Date(item.data).toLocaleDateString("pt-BR")}
              value={`R$ ${formatoMoeda.format(item.valor)}`}
              actions={[]}
            />
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <View style={[styles.emptyIcon, { backgroundColor: card }]}>
              <Ionicons name="hand-left-outline" size={28} color={muted} />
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
              Não há dízimos registrados em {MESES[mes]} de {ano}.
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