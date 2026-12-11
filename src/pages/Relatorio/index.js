import { useMemo, useState } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native";

import { useTheme } from "@react-navigation/native";
import { styles } from "./style";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useAuth } from "../../context/AuthContext";
import { useAppAlert } from "../../context/AlertContext";
import Load from "../../componentes/Load";
import SeletorMesAno from "../../componentes/SeletorMesAno";
import AppText from "../../componentes/AppText";
import { exportarRelatorioPDF } from "../../utils/relatorioPdf";
import { isDizimo } from "../../services/dizimosService";
import { fimDoDiaTs, dataDoItem } from "../../utils/financeiro";
import { arred } from "../../domain/saldoRegras";
import { calcularCaixinhasAteData } from "../../domain/caixinhasRegras";
import { avaliarStatusRelatorioIgreja } from "../../domain/planoRegras";
import { useFinanceiro } from "../../context/FinanceiroContext";
import { useIgreja } from "../../context/IgrejaContext";
import { usePreferencias } from "../../context/PreferenciasContext";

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

function paraTs(val) {
  if (!val) return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? 0 : val.getTime();
  if (typeof val === "object") {
    if (typeof val.toMillis === "function") return Number(val.toMillis()) || 0;
    if (typeof val.seconds === "number") {
      return val.seconds * 1000 + Math.floor((val.nanoseconds || 0) / 1e6);
    }
  }
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function seedSaldoInicial(lista, igreja) {
  const item = (lista || []).find((i) => i.tipo === "Saldo inicial");
  if (item) {
    return arred(
      Number(item.valorTotal) || Number(item.valorRecebidoTotal) || 0
    );
  }
  return arred(Number(igreja?.saldoInicial) || 0);
}

function nomeMinisterio(item) {
  const m = String(item?.ministerio || "").trim();
  return m || "Sem ministério";
}

function realizadoNoIntervalo(lista, iniTs, fimTs) {
  const teto = Math.min(fimTs, fimDoDiaTs());
  let entradas = 0;
  let saidas = 0;
  let dizimos = 0;
  const porTipoEntrada = {};
  const porTipoSaida = {};
  const porMinisterioSaida = {};
  let quantidade = 0;

  function addSaida(item, tipo, v) {
    saidas += v;
    porTipoSaida[tipo] = (porTipoSaida[tipo] || 0) + v;
    const min = nomeMinisterio(item);
    porMinisterioSaida[min] = (porMinisterioSaida[min] || 0) + v;
    quantidade += 1;
  }

  (lista || []).forEach((item) => {
    if (item.tipo === "Saldo inicial") return;
    const tipo = item.tipo || "Outros";

    if (item.tipoMovimento === "entrada") {
      const recebidos = Array.isArray(item.valoresRecebidos)
        ? item.valoresRecebidos
        : [];

      if (recebidos.length > 0) {
        recebidos.forEach((r) => {
          const ts = paraTs(r.data);
          if (!ts || ts < iniTs || ts > teto) return;
          const v = Number(r.valor) || 0;
          entradas += v;
          porTipoEntrada[tipo] = (porTipoEntrada[tipo] || 0) + v;
          if (isDizimo(item)) dizimos += v;
          quantidade += 1;
        });
        return;
      }

      const ts = paraTs(item.data) || dataDoItem(item);
      if (!ts || ts < iniTs || ts > teto) return;
      const v = Number(item.valorRecebidoTotal) || 0;
      entradas += v;
      porTipoEntrada[tipo] = (porTipoEntrada[tipo] || 0) + v;
      if (isDizimo(item)) dizimos += v;
      quantidade += 1;
      return;
    }

    if (item.tipoMovimento !== "saida") return;

    const pagos = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
    if (pagos.length > 0) {
      pagos.forEach((p) => {
        const ts = paraTs(p.data);
        if (!ts || ts < iniTs || ts > teto) return;
        const v = Number(p.valor) || 0;
        addSaida(item, tipo, v);
      });
      return;
    }

    const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
    const pagas = parcelas.filter(
      (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
    );
    if (pagas.length > 0) {
      pagas.forEach((p) => {
        const ts = paraTs(p.dataPagamento || p.pagoEm || p.data);
        if (!ts || ts < iniTs || ts > teto) return;
        const v = Number(p.valor) || 0;
        addSaida(item, tipo, v);
      });
      return;
    }

    const ts = paraTs(item.data) || dataDoItem(item);
    if (!ts || ts < iniTs || ts > teto) return;
    const v = Number(item.valorPagoTotal) || 0;
    addSaida(item, tipo, v);
  });

  return {
    entradas: arred(entradas),
    saidas: arred(saidas),
    dizimos: arred(dizimos),
    porTipoEntrada,
    porTipoSaida,
    porMinisterioSaida,
    quantidade,
  };
}

function acumuladoAte(lista, seed, ateTs) {
  if (ateTs < 0) return arred(seed);
  const mov = realizadoNoIntervalo(lista, 0, ateTs);
  return arred(seed + mov.entradas - mov.saidas);
}

function montarHistoricoPeriodo(lista, iniTs, fimTs) {
  const teto = Math.min(fimTs, fimDoDiaTs());
  const rows = [];

  (lista || []).forEach((item) => {
    if (item.tipo === "Saldo inicial") return;
    const baseDesc = item.descricao || item.tipo || "Movimento";
    const tipo = item.tipo || "Outros";
    const categoriaBem = item.categoriaBem || "";
    const despesaFixa = Boolean(item.despesaFixa);
    const valorTotal = Number(item.valorTotal) || 0;
    const status = item.status || "";
    const parcelasOriginais = Array.isArray(item.parcelas) ? item.parcelas : [];

    if (item.tipoMovimento === "entrada") {
      const recebidos = Array.isArray(item.valoresRecebidos)
        ? item.valoresRecebidos
        : [];
      if (recebidos.length > 0) {
        recebidos.forEach((r, idx) => {
          const ts = paraTs(r.data);
          if (!ts || ts < iniTs || ts > teto) return;
          rows.push({
            id: `${item.id}_r_${idx}`,
            tipoMovimento: "entrada",
            tipo,
            categoriaBem,
            despesaFixa: false,
            descricao: baseDesc,
            data: ts,
            valorTotal,
            valorRecebidoTotal: Number(r.valor) || 0,
            valorPagoTotal: 0,
          });
        });
        return;
      }
      const ts = paraTs(item.data) || dataDoItem(item);
      if (!ts || ts < iniTs || ts > teto) return;
      rows.push({
        id: item.id,
        tipoMovimento: "entrada",
        tipo,
        categoriaBem,
        despesaFixa: false,
        descricao: baseDesc,
        data: ts,
        valorTotal,
        valorRecebidoTotal: Number(item.valorRecebidoTotal) || 0,
        valorPagoTotal: 0,
      });
      return;
    }

    if (item.tipoMovimento !== "saida") return;

    const pagos = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
    if (pagos.length > 0) {
      pagos.forEach((p, idx) => {
        const ts = paraTs(p.data);
        if (!ts || ts < iniTs || ts > teto) return;
        const parc =
          p.parcelaNumero != null ? ` (${p.parcelaNumero}ª parc.)` : "";
        rows.push({
          id: `${item.id}_p_${idx}`,
          tipoMovimento: "saida",
          tipo,
          categoriaBem,
          despesaFixa,
          descricao: `${baseDesc}${parc}`,
          data: ts,
          valorTotal,
          status,
          parcelas: parcelasOriginais,
          valorRecebidoTotal: 0,
          valorPagoTotal: Number(p.valor) || 0,
        });
      });
      return;
    }

    const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
    const pagas = parcelas.filter(
      (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
    );
    if (pagas.length > 0) {
      pagas.forEach((p, idx) => {
        const ts = paraTs(p.dataPagamento || p.pagoEm || p.data);
        if (!ts || ts < iniTs || ts > teto) return;
        rows.push({
          id: `${item.id}_parc_${p.numero || idx}`,
          tipoMovimento: "saida",
          tipo,
          categoriaBem,
          despesaFixa,
          descricao: `${baseDesc} (${p.numero || "?"}ª parc.)`,
          data: ts,
          valorTotal,
          status,
          parcelas: parcelasOriginais,
          valorRecebidoTotal: 0,
          valorPagoTotal: Number(p.valor) || 0,
        });
      });
      return;
    }

    const ts = paraTs(item.data) || dataDoItem(item);
    if (!ts || ts < iniTs || ts > teto) return;
    rows.push({
      id: item.id,
      tipoMovimento: "saida",
      tipo,
      categoriaBem,
      despesaFixa,
      descricao: baseDesc,
      data: ts,
      valorTotal,
      status,
      parcelas: parcelasOriginais,
      valorRecebidoTotal: 0,
      valorPagoTotal: Number(item.valorPagoTotal) || 0,
    });
  });

  return rows.sort((a, b) => (a.data || 0) - (b.data || 0));
}

function formatarMensagemStatusRelatorio(statusRelatorio) {
  if (!statusRelatorio) return "";
  if (statusRelatorio.modo === "VITALICIO") return "Acesso vitalício";
  if (statusRelatorio.liberado) {
    const dias = Number(statusRelatorio.diasRestantes || 0);
    return `${dias} ${dias === 1 ? "dia restante" : "dias restantes"} de liberação de relatórios.`;
  }
  return "Prazo encerrado. Toque em Liberar Relatório para liberar 15 dias por R$ 1,00 via Pix.";
}

function CabecalhoRelatorio({ titulo = "Relatórios", paddingTop, colors }) {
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
    </View>
  );
}

export default function Relatorio({ navigation }) {
  const { dadosFinancas, caixinhas, financasProntas, formatoMoeda } =
    useFinanceiro();
  const { igrejaAtiva } = useIgreja();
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
    const saldoAtual = arred(saldoAnterior + mov.entradas - mov.saidas);
    return {
      ...mov,
      saldoAnterior,
      saldoAtual,
      saldo: arred(mov.entradas - mov.saidas),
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
      console.log("ERRO PDF:", e);
      showAlert({
        title: "Erro ao exportar PDF",
        message: e?.message || "Erro desconhecido",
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