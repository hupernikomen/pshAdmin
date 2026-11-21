// src/pages/Home.js
import { useEffect, useMemo, useState } from "react";
import {
  View,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  Modal,
  Pressable,
} from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import Saldo from "../componentes/Saldo";
import SwipeCard from "../componentes/SwipeCard";
import HomeTopo from "../componentes/HomeTopo";
import HomeEmptyState from "../componentes/HomeEmptyState";
import AppText from "../componentes/AppText";
import { useAppTheme } from "../context/ThemeContext";
import { arred, fimDoDiaTs, dataDoItem } from "../utils/financeiro";

import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";

import {
  entradasNoMes,
  saidasNoMes,
  inicioMediaDizimos,
  mesesHorizonteProjecao,
} from "../services/homeService";

export default function Home() {
  const {
    saldo,
    saldoDisponivel,
    totalReservado,
    totalAReceber,
    totalAPagar,
    saldoProjetado,
    caixinhas,
    dadosFinancas,
    load,
    financasProntas,
    HistoricoMovimentos,
    CarregarCaixinhas,
    formatoMoeda,
  } = useFinanceiro();

  const {
    igrejaAtiva,
    igrejasDoUsuario,
    selecionarIgreja,
  } = useIgreja();

  const { isDark, toggleLightDark } = useAppTheme();
  const { user, logout } = useAuth();
  const { showAlert } = useAppAlert();
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const [refreshing, setRefreshing] = useState(false);
  const [cardAbertoId, setCardAbertoId] = useState(null);
  const [pickerAberto, setPickerAberto] = useState(false);
  const [trocandoIgreja, setTrocandoIgreja] = useState(false);

  const foto = user?.photoURL || null;
  const nome = user?.displayName || "Conta";
  const semIgreja = !igrejaAtiva?.id;
  const variasIgrejas = (igrejasDoUsuario || []).length > 1;

  const principal = colors.principal || colors.primary;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
    const border = dark ? "#363636ff" : "#e6e6e6ff";
  const bg = colors.background;

  useEffect(() => {
    navigation.setOptions({ headerShown: false });
  }, [navigation]);

  async function handleLogout() {
    try {
      await logout();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: "Não foi possível sair.",
      });
    }
  }

  async function handleSelecionarIgreja(igrejaId) {
    if (!igrejaId || igrejaId === igrejaAtiva?.id || trocandoIgreja) {
      setPickerAberto(false);
      return;
    }

    try {
      setTrocandoIgreja(true);
      setPickerAberto(false);
      await selecionarIgreja?.(igrejaId);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: "Não foi possível trocar de igreja.",
      });
    } finally {
      setTrocandoIgreja(false);
    }
  }

  const onRefresh = async () => {
    if (semIgreja) {
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    await Promise.all([HistoricoMovimentos(), CarregarCaixinhas?.()]);
    setRefreshing(false);
  };

  const lista = dadosFinancas || [];
  const agora = new Date();
  const mesAtual = agora.getMonth();
  const anoAtual = agora.getFullYear();
  const limiteHoje = fimDoDiaTs(agora);

  const entradasMesAtual = lista.reduce(
    (acc, i) => acc + entradasNoMes(i, mesAtual, anoAtual, limiteHoje),
    0
  );

  const saidasMesAtual = lista.reduce(
    (acc, i) => acc + saidasNoMes(i, mesAtual, anoAtual, limiteHoje),
    0
  );

  const saldoAtual = Number(saldo) || 0;
  const caixaGeral = Number(saldoDisponivel) || 0;
  const emCaixinhas = Number(totalReservado) || 0;
  const qtdCaixinhas = (caixinhas || []).length;
  const saldoAnterior = arred(saldoAtual - entradasMesAtual + saidasMesAtual);

  const aReceberTotal = arred(Number(totalAReceber) || 0);
  const despesasFuturas = arred(Number(totalAPagar) || 0);
  const projecaoFutura = arred(
    Number(saldoProjetado) || saldoAtual + aReceberTotal - despesasFuturas
  );
  const projecaoMeses = mesesHorizonteProjecao(lista);

  const totalDizimosMes = lista
    .filter((i) => {
      if (i.tipoMovimento !== "entrada") return false;
      const t = String(i.tipo || "").toLowerCase();
      return t.includes("dizimo") || t.includes("dízimo");
    })
    .reduce(
      (acc, i) => acc + entradasNoMes(i, mesAtual, anoAtual, limiteHoje),
      0
    );

  let mediaDizimosFechados = 0;
  const inicioMedia = inicioMediaDizimos(igrejaAtiva?.createdAt);

  if (inicioMedia) {
    const siAno = inicioMedia.getFullYear();
    const siMes = inicioMedia.getMonth();
    const idxInicio = siAno * 12 + siMes;
    const idxAtual = anoAtual * 12 + mesAtual;
    const idxUltimoFechado = idxAtual - 1;
    const mesesFechados = idxUltimoFechado - idxInicio + 1;

    if (mesesFechados >= 1) {
      const fimUltimoFechado = new Date(
        Math.floor(idxUltimoFechado / 12),
        (idxUltimoFechado % 12) + 1,
        0,
        23,
        59,
        59,
        999
      ).getTime();

      const totalDizimosFechados = lista
        .filter((i) => {
          if (i.tipoMovimento !== "entrada") return false;
          const t = String(i.tipo || "").toLowerCase();
          return t.includes("dizimo") || t.includes("dízimo");
        })
        .reduce((acc, i) => {
          const recebidos = Array.isArray(i.valoresRecebidos)
            ? i.valoresRecebidos
            : [];

          if (recebidos.length > 0) {
            return (
              acc +
              recebidos.reduce((s, r) => {
                const ts = Number(r.data || 0);
                if (!ts || ts > limiteHoje) return s;
                if (ts < inicioMedia.getTime()) return s;
                if (ts > fimUltimoFechado) return s;
                const d = new Date(ts);
                const idx = d.getFullYear() * 12 + d.getMonth();
                if (idx >= idxInicio && idx <= idxUltimoFechado) {
                  return s + (Number(r.valor) || 0);
                }
                return s;
              }, 0)
            );
          }

          const ts = dataDoItem(i);
          if (!ts || ts > limiteHoje || ts < inicioMedia.getTime()) return acc;
          if (ts > fimUltimoFechado) return acc;
          const d = new Date(ts);
          const idx = d.getFullYear() * 12 + d.getMonth();
          if (idx >= idxInicio && idx <= idxUltimoFechado) {
            return acc + (Number(i.valorRecebidoTotal) || 0);
          }
          return acc;
        }, 0);

      mediaDizimosFechados = totalDizimosFechados / mesesFechados;
    }
  } else if (mesAtual >= 1) {
    let total = 0;
    lista
      .filter((i) => {
        if (i.tipoMovimento !== "entrada") return false;
        const t = String(i.tipo || "").toLowerCase();
        return t.includes("dizimo") || t.includes("dízimo");
      })
      .forEach((i) => {
        for (let m = 0; m < mesAtual; m++) {
          total += entradasNoMes(i, m, anoAtual, limiteHoje);
        }
      });
    mediaDizimosFechados = total / mesAtual;
  }

  const resumoItens = useMemo(
    () => [
      {
        id: "1",
        label: "A receber",
        sub: "Valores em aberto",
        value: `R$ ${formatoMoeda.format(aReceberTotal)}`,
        icon: "arrow-down-outline",
        tint: dark ? "#11221c" : "#F0FDF4",
        iconColor: "#10B981",
        route: "AReceber",
      },
      {
        id: "2",
        label: "Despesas Futuras",
        sub: "Pendentes",
        value: `R$ ${formatoMoeda.format(despesasFuturas)}`,
        icon: "arrow-up-outline",
        tint: dark ? "#2A1515" : "#FEF2F2",
        iconColor: "#EF4444",
        route: "APagar",
      },
      {
        id: "3",
        label: "Dízimos no mês",
        sub: "Arrecadado neste mês",
        value: `R$ ${formatoMoeda.format(totalDizimosMes)}`,
        icon: "hand-left-outline",
        tint: dark ? "#111C2E" : "#EFF6FF",
        iconColor: "#3B82F6",
        route: "Dizimos",
      },
      {
        id: "4",
        label: "Média de dízimos",
        sub: `Média geral`,
        value: `R$ ${formatoMoeda.format(mediaDizimosFechados)}`,
        icon: "stats-chart-outline",
        tint: dark ? "#2B1D11" : "#FFF7ED",
        iconColor: "#F59E0B",
      },
    ],
    [
      aReceberTotal,
      despesasFuturas,
      totalDizimosMes,
      mediaDizimosFechados,
      formatoMoeda,
      dark,
    ]
  );

  const topoProps = {
    foto,
    nome,
    principal,
    border,
    text: colors.text,
    isDark,
    toggleLightDark,
    onPressAvatar: () => navigation.navigate("Menu"),
    onPressPaywall: () => navigation.navigate("Paywall"),
    paddingTop: Math.max(insets.top, 8) + 10,
  };

  if (!semIgreja && !financasProntas && !refreshing) return <Load />;
  if (load && !refreshing && !semIgreja) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      {semIgreja ? (
        <HomeEmptyState
          principal={principal}
          text={colors.text}
          muted={muted}
          onPressCriar={() => navigation.navigate("Configuracoes")}
          onPressSair={handleLogout}
          paddingTop={insets.top + 30}
        />
      ) : (
        <>
          <FlatList
            data={resumoItens}
            keyExtractor={(item) => item.id}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.content}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={[principal]}
                tintColor={principal}
              />
            }
            ListHeaderComponentStyle={{ marginBottom: 7 }}
            ListHeaderComponent={
              <View>
                <HomeTopo {...topoProps} />

                <TouchableOpacity
                  style={[
                    styles.igrejaPicker,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border || (dark ? "#2c2c2c" : "#e8eaed"),
                    },
                  ]}
                  onPress={() => {
                    if (variasIgrejas) setPickerAberto(true);
                  }}
                  activeOpacity={variasIgrejas ? 0.75 : 1}
                  disabled={!variasIgrejas || trocandoIgreja}
                >
                  <View style={styles.igrejaPickerLeft}>
   
                    <AppText
                      variant="medium"
                      style={[styles.igrejaPickerText, { color: colors.text }]}
                      numberOfLines={1}
                    >
                      {igrejaAtiva?.nome || "Igreja"}
                    </AppText>
                  </View>

                  {variasIgrejas && (
                    <Ionicons
                      name="chevron-down"
                      size={16}
                      color={muted}
                    />
                  )}
                </TouchableOpacity>

                <Saldo
                  caixaGeral={caixaGeral}
                  saldoAtual={saldoAtual}
                  saldoAnterior={saldoAnterior}
                  projecaoFutura={projecaoFutura}
                  projecaoMeses={projecaoMeses}
                  qtdCaixinhas={qtdCaixinhas}
                  emCaixinhas={emCaixinhas}
                />
              </View>
            }
            renderItem={({ item }) => (
              <SwipeCard
                key={item.id || item.label}
                icon={item.icon}
                iconColor={item.iconColor}
                tint={item.tint}
                title={item.label}
                subtitle={item.sub}
                value={item.value}
                open={cardAbertoId === (item.id || item.label)}
                onOpenChange={(isOpen) => {
                  if (isOpen) {
                    setCardAbertoId(item.id || item.label);
                  } else if (cardAbertoId === (item.id || item.label)) {
                    setCardAbertoId(null);
                  }
                }}
                actions={
                  item.route
                    ? [
                        {
                          key: "go",
                          icon: "arrow-forward",
                          backgroundColor: principal,
                          onPress: () => navigation.navigate(item.route),
                        },
                      ]
                    : []
                }
                onPress={
                  item.route ? () => navigation.navigate(item.route) : undefined
                }
              />
            )}
            ListFooterComponent={<View style={{ height: 100 }} />}
          />

          <Modal
            visible={pickerAberto}
            transparent
            animationType="fade"
            onRequestClose={() => setPickerAberto(false)}
          >
            <Pressable
              style={styles.modalOverlay}
              onPress={() => setPickerAberto(false)}
            >
              <Pressable
                style={[styles.modalCard, { backgroundColor: colors.card }]}
                onPress={() => {}}
              >
                <AppText
                  variant="bold"
                  style={[styles.modalTitle, { color: colors.text }]}
                >
                  Selecionar igreja
                </AppText>

                {(igrejasDoUsuario || []).map((ig) => {
                  const ativa = ig.igrejaId === igrejaAtiva?.id;
                  return (
                    <TouchableOpacity
                      key={ig.igrejaId}
                      style={[
                        styles.opcaoItem,
                        ativa && {
                          backgroundColor: dark ? "#1d2b1f" : "#f1fbf0",
                        },
                      ]}
                      onPress={() => handleSelecionarIgreja(ig.igrejaId)}
                      activeOpacity={0.75}
                    >
                      <AppText
                        variant={ativa ? "bold" : "medium"}
                        style={[
                          styles.opcaoTexto,
                          { color: ativa ? principal : colors.text },
                        ]}
                        numberOfLines={1}
                      >
                        {ig.nome || "Igreja"}
                      </AppText>
                      {ativa && (
                        <Ionicons
                          name="checkmark"
                          size={18}
                          color={principal}
                        />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </Pressable>
            </Pressable>
          </Modal>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    gap: 7,
    paddingHorizontal: 16,
  },
  igrejaPicker: {
    marginBottom: 14,
    minHeight: 42,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  igrejaPickerLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  igrejaPickerText: {
    flex: 1,
    fontSize: 14,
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