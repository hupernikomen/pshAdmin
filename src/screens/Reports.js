import { useMemo, useState } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from "react-native";

import { useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import SeletorMesAno from "../componentes/SeletorMesAno";
import AppText from "../componentes/AppText";
import { exportarRelatorioPDF } from "../utils/relatorioPdf";
import { calcularCaixinhasAteData } from "../domain/caixinhasRegras";
import { avaliarStatusRelatorioIgreja } from "../domain/planoRegras";
import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";
import { usePreferencias } from "../context/PreferenciasContext";
import {
  seedSaldoInicial,
  realizadoNoIntervalo,
  acumuladoAte,
  montarHistoricoPeriodo,
  formatarMensagemStatusRelatorio,
} from "../services/reports_srv";
// CORREÇÃO 27 — MESES vivia copiado aqui, em Dizimos.js e no
// FinanceiroContext.js; agora vem de constants/meses.js.
import { MESES } from "../constants/meses";

function CabecalhoRelatorio({
  titulo = "Relatórios",
  paddingTop,
  colors,
  mostrarQr,
  onPressQr,
}) {
  return (
    <View style={[styles.topoCustom, { paddingTop }]}>
      <View style={styles.topoCentro}>
        <AppText
          variant="bold"
          style={[styles.topoTitulo, { color: colors.text }]}
          numberOfLines={1}
        >
          {titulo}
        </AppText>
      </View>
      {mostrarQr && (
        <TouchableOpacity
          onPress={onPressQr}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          activeOpacity={0.7}
        >
          <Ionicons
            name="qr-code-outline"
            size={24}
            color={colors.text}
          />
        </TouchableOpacity>
      )}
    </View>
  );
}

export default function Reports({ navigation }) {
  const { dadosFinancas, caixinhas, financasProntas, formatoMoeda } =
    useFinanceiro();
  const { igrejaAtiva, podeEditarFinanceiro } = useIgreja();
  const { ocultarNomesDoadores } = usePreferencias();

  const { showAlert } = useAppAlert();
  const { user, authPronto } = useAuth();
  const { colors, dark } = useTheme();
  const insets = useSafeAreaInsets();

  const agora = new Date();
  const [mesSelecionado, setMesSelecionado] = useState(agora.getMonth());
  const [anoSelecionado, setAnoSelecionado] = useState(agora.getFullYear());
  const [gerando, setGerando] = useState(false);

  const principal = colors.principal || colors.primary || "#65C556";
  const bloqueadoCorBotao = "#E5A91C";
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const bg = colors.background;
  const border = colors.border || (dark ? "#333" : "#ececec");

  const statusRelatorio = useMemo(
    () => avaliarStatusRelatorioIgreja(igrejaAtiva),
    [igrejaAtiva]
  );
  const relatorioBloqueado = !statusRelatorio.liberado;
  const corBotao = relatorioBloqueado ? bloqueadoCorBotao : principal;
  const rotuloBotao = relatorioBloqueado
    ? "Liberar Relatório"
    : "Gerar relatório";

  const mensagemStatus = useMemo(
    () => formatarMensagemStatusRelatorio(statusRelatorio),
    [statusRelatorio]
  );

  const ocultarDizimistasNoRelatorio = useMemo(() => {
    const flagIgreja = igrejaAtiva?.privacidade?.ocultarNomesDoadores;
    if (typeof flagIgreja === "boolean") return flagIgreja;
    if (typeof ocultarNomesDoadores === "boolean") return ocultarNomesDoadores;
    return true;
  }, [igrejaAtiva?.privacidade?.ocultarNomesDoadores, ocultarNomesDoadores]);

  const intervalo = useMemo(() => {
    return {
      ini: new Date(anoSelecionado, mesSelecionado, 1, 0, 0, 0, 0).getTime(),
      fim: new Date(
        anoSelecionado,
        mesSelecionado + 1,
        0,
        23,
        59,
        59,
        999
      ).getTime(),
    };
  }, [mesSelecionado, anoSelecionado]);

  const historicoPeriodo = useMemo(
    () =>
      montarHistoricoPeriodo(dadosFinancas || [], intervalo.ini, intervalo.fim),
    [dadosFinancas, intervalo]
  );

  const caixinhasNoPeriodo = useMemo(
    () =>
      calcularCaixinhasAteData(
        caixinhas || [],
        dadosFinancas || [],
        intervalo.fim
      ),
    [caixinhas, dadosFinancas, intervalo.fim]
  );

  const resumo = useMemo(() => {
    const lista = dadosFinancas || [];
    const seed = seedSaldoInicial(lista, igrejaAtiva);
    const saldoAnterior = acumuladoAte(lista, seed, intervalo.ini - 1);
    const mov = realizadoNoIntervalo(lista, intervalo.ini, intervalo.fim);
    const saldoAtual = Number(
      (saldoAnterior + mov.entradas - mov.saidas).toFixed(2)
    );
    return {
      ...mov,
      saldoAnterior,
      saldoAtual,
      saldo: Number((mov.entradas - mov.saidas).toFixed(2)),
    };
  }, [dadosFinancas, igrejaAtiva, intervalo]);

  const labelPeriodo = useMemo(() => {
    return `${MESES[mesSelecionado]} de ${anoSelecionado}`;
  }, [mesSelecionado, anoSelecionado]);

  async function onExportar() {
    if (!statusRelatorio.liberado) {
      navigation.navigate("Paywall");
      return;
    }

    setGerando(true);
    try {
      await exportarRelatorioPDF({
        nomeIgreja: igrejaAtiva?.nome || "Tesouraria",
        labelPeriodo,
        resumo,
        historicoPeriodo,
        dadosFinancas,
        caixinhasList: caixinhasNoPeriodo,
        formatoMoeda,
        nomeTesoureiro: user?.displayName || user?.email || "Tesoureiro",
        ocultarNomesDoadores: ocultarDizimistasNoRelatorio,
      });
    } catch (e) {
      console.error("ERRO PDF:", e);
      showAlert({
        title: "Não foi possível gerar o PDF",
        message:
          "O relatório não foi gerado. Tente novamente; se o problema continuar, feche e abra o aplicativo e tente de novo.",
      });
    } finally {
      setGerando(false);
    }
  }

  const topPaddingHeader = Math.max(insets.top, 10) + 8;

  if (!authPronto) return <Load />;
  if (!financasProntas && !(dadosFinancas || []).length) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <CabecalhoRelatorio
          titulo="Relatórios"
          paddingTop={topPaddingHeader}
          colors={colors}
          mostrarQr={podeEditarFinanceiro()}
          onPressQr={() => navigation.navigate("CompartilharRelatorio")}
        />

        <View style={[styles.block, { backgroundColor: card }]}>
          <SeletorMesAno
            mes={mesSelecionado}
            ano={anoSelecionado}
            onChangeMes={setMesSelecionado}
            onChangeAno={setAnoSelecionado}
          />

          <View style={[styles.filtroAtivo, { borderTopColor: border }]}>
            <Ionicons name="calendar-outline" size={14} color={muted} />
            <AppText
              variant="regular"
              style={[styles.filtroAtivoText, { color: muted }]}
            >
              {labelPeriodo}
            </AppText>
            <AppText
              variant="medium"
              style={[styles.filtroQtd, { color: muted }]}
            >
              {resumo.quantidade} reg.
            </AppText>
          </View>

          <TouchableOpacity
            style={[
              styles.pdfBtn,
              { backgroundColor: corBotao },
              gerando && { opacity: 0.75 },
            ]}
            onPress={onExportar}
            disabled={gerando}
            activeOpacity={0.85}
          >
            {gerando ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons
                  name={
                    relatorioBloqueado
                      ? "lock-open-outline"
                      : "document-text-outline"
                  }
                  size={20}
                  color="#fff"
                />
                <AppText variant="bold" style={styles.pdfBtnText}>
                  {rotuloBotao}
                </AppText>
              </>
            )}
          </TouchableOpacity>

          <AppText
            variant="regular"
            style={{
              fontSize: 13,
              lineHeight: 18,
              color: muted,
              marginTop: 14,
              textAlign: "center",
            }}
          >
            {mensagemStatus}
          </AppText>
        </View>

        <View style={styles.containerChamativo}>
          <Ionicons name="sparkles-outline" size={18} color={"#FFB74D"} />
          <AppText
            variant="medium"
            style={[styles.textoChamativo, { color: muted }]}
          >
            Gere relatórios incríveis e completos com os principais dados
            financeiros registrados para a sua igreja.
          </AppText>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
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
  // CORREÇÃO 29 — estilos mortos removidos: menuBackdrop, menuMesBox,
  // menuMesScroll, menuMesTitulo, menuMesItem, menuMesTexto e
  // menuDivider eram do seletor de mês antigo; o seletor atual é o
  // componente SeletorMesAno e nenhum `styles.menu*` era usado.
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