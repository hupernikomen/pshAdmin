/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Planejamento e Viabilidade de Gastos Futuros.
 * - Permite selecionar mês e ano de referência via SeletorMesAno.
 * - Exibe Caixa livre atual com botão '+' à direita para incluir gasto previsto.
 * - Mostra os dados essenciais para decisão: status, projeção até o fim do mês,
 *   ritmo atual vs. média histórica e lista de gastos previstos no mês
 *   (excluindo apenas bens duráveis e considerando o restante das contas).
 */
import { useEffect, useMemo, useState, useCallback } from "react";
import {
  View,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
} from "react-native";
import { useTheme, useNavigation } from "@react-navigation/native";
import DateTimePicker from "@react-native-community/datetimepicker";
import Ionicons from "react-native-vector-icons/Ionicons";
import {
  collection,
  addDoc,
  getDocs,
  query,
  where,
  orderBy,
  deleteDoc,
  doc,
} from "firebase/firestore";
import { db } from "../firebaseConnection";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import SeletorMesAno from "../componentes/SeletorMesAno";
import AppText from "../componentes/AppText";
import { MINISTERIOS } from "../constants/ministerios";
import { arred } from "../utils/financeiro";

import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";

import {
  parseNumero,
  maisUmMes,
  ultimoDiaDoMes,
  isBemDuravel,
  filtrarSemBensDuraveis,
  analisarViabilidadeGasto,
} from "../services/projecaoService";
// CORREÇÃO 27 — MESES_CURTOS ("jan", ...) vivia copiado aqui e
// MESES_CURTO ("Jan", ...) em relatorioPdf.js e SeletorMesAno.js; agora há
// uma única lista em constants/meses.js. Esta tela usava a versão
// minúscula, por isso aplica `.toLowerCase()` no uso — os rótulos exibidos
// continuam exatamente "jan/2026" etc.
import { MESES_CURTO } from "../constants/meses";

const TIPOS_SAIDA = [
  { id: "Fixa", exemplo: "Energia, internet, aluguel, prebenda, etc." },
  { id: "Avulsa", exemplo: "Manutenção, material de limpeza, serviços, etc." },
  { id: "Parcelada", exemplo: "Compras no cartão ou acordadas." },
];

function valorGastoNoMes(item, anoAlvo, mesAlvo) {
  if (!item || isBemDuravel(item)) return 0;
  const valorTotal = arred(Number(item.valor) || 0);
  if (!(valorTotal > 0)) return 0;

  if (item.tipo === "Parcelada") {
    const n = Math.max(1, parseInt(item.quantidadeParcelas, 10) || 1);
    const base = arred(valorTotal / n);
    const inicioTs = Number(item.dataPrimeiraParcela || item.data) || 0;
    if (!inicioTs) return 0;
    const dInicio = new Date(inicioTs);
    const idxInicio = dInicio.getFullYear() * 12 + dInicio.getMonth();
    const idxAlvo = anoAlvo * 12 + mesAlvo;
    const diff = idxAlvo - idxInicio;

    if (diff >= 0 && diff < n) {
      const parcelaNum = diff + 1;
      return parcelaNum === n ? arred(valorTotal - base * (n - 1)) : base;
    }
    return 0;
  }

  const ts = Number(item.data) || 0;
  if (!ts) return 0;
  const d = new Date(ts);
  if (d.getFullYear() === anoAlvo && d.getMonth() === mesAlvo) {
    return valorTotal;
  }
  return 0;
}

export default function ProjecaoGastos() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const { uid } = useAuth();
  const { showAlert } = useAppAlert();

  const {
    dadosFinancas,
    despesasFixas,
    caixaGeral,
    saldoDisponivel,
    saldo,
    emCaixinhas,
    totalReservado,
    load,
    HistoricoMovimentos,
    CarregarDespesasFixas,
    formatoMoeda,
    CarregarCaixinhas,
  } = useFinanceiro();

  const { igrejaAtiva, getIgrejaId, podeEditarFinanceiro } = useIgreja();

  const principal = colors.principal || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const surface = dark ? "#2a2a2a" : colors.neutro || "#f4f5f7";
  const separator = colors.border || (dark ? "#333" : "#ececec");
  const danger = colors.negativo || "#C62828";
  const podeEditar = !!podeEditarFinanceiro?.();

  const hoje = useMemo(() => new Date(), []);
  const [mesSelecionado, setMesSelecionado] = useState(() => hoje.getMonth());
  const [anoSelecionado, setAnoSelecionado] = useState(() => hoje.getFullYear());
  const [seletorAberto, setSeletorAberto] = useState(false);
  const [resumoAberto, setResumoAberto] = useState(false);

  const caixaLivreDisponivel = useMemo(() => {
    if (typeof caixaGeral === "number") return arred(caixaGeral);
    if (typeof saldoDisponivel === "number") return arred(saldoDisponivel);
    const reservado =
      typeof emCaixinhas === "number"
        ? emCaixinhas
        : Number(totalReservado) || 0;
    return arred((Number(saldo) || 0) - reservado);
  }, [caixaGeral, saldoDisponivel, saldo, emCaixinhas, totalReservado]);

  const [refreshing, setRefreshing] = useState(false);
  const [lista, setLista] = useState([]);
  const [openId, setOpenId] = useState(null);

  const [modal, setModal] = useState(false);
  const [descricao, setDescricao] = useState("");
  const [valorTxt, setValorTxt] = useState("");
  const [dataPag, setDataPag] = useState(() => new Date());
  const [dataPrimeira, setDataPrimeira] = useState(() => maisUmMes(new Date()));
  const [showDate, setShowDate] = useState(false);
  const [showDatePrimeira, setShowDatePrimeira] = useState(false);
  const [tipo, setTipo] = useState(null);
  const [ministerio, setMinisterio] = useState("");
  const [observacao, setObservacao] = useState("");
  const [qtdParcelas, setQtdParcelas] = useState("2");
  const [salvando, setSalvando] = useState(false);

  const [modalTipo, setModalTipo] = useState(false);
  const [modalMinisterio, setModalMinisterio] = useState(false);

  const dadosFinancasSemDuraveis = useMemo(
    () => filtrarSemBensDuraveis(dadosFinancas),
    [dadosFinancas]
  );

  const despesasFixasSemDuraveis = useMemo(
    () => (Array.isArray(despesasFixas) ? despesasFixas : []).filter((fx) => !isBemDuravel(fx)),
    [despesasFixas]
  );

  const dataReferenciaPeriodo = useMemo(() => {
    const agora = new Date();
    const isMesAtual =
      anoSelecionado === agora.getFullYear() &&
      mesSelecionado === agora.getMonth();
    const dia = isMesAtual
      ? agora.getDate()
      : Math.min(
          agora.getDate(),
          ultimoDiaDoMes(anoSelecionado, mesSelecionado)
        );
    return new Date(anoSelecionado, mesSelecionado, dia);
  }, [anoSelecionado, mesSelecionado]);

  const itensDoMes = useMemo(
    () =>
      (lista || []).filter(
        (item) => valorGastoNoMes(item, anoSelecionado, mesSelecionado) > 0
      ),
    [lista, anoSelecionado, mesSelecionado]
  );

  const totalPrevistoNoMes = useMemo(
    () =>
      arred(
        itensDoMes.reduce(
          (acc, item) =>
            acc + valorGastoNoMes(item, anoSelecionado, mesSelecionado),
          0
        )
      ),
    [itensDoMes, anoSelecionado, mesSelecionado]
  );

  const dataReferenciaSimulacao = useMemo(() => {
    if (!modal) return dataReferenciaPeriodo;
    return tipo === "Parcelada" ? dataPrimeira : dataPag;
  }, [modal, tipo, dataPrimeira, dataPag, dataReferenciaPeriodo]);

  const valorSimuladoNoModal = useMemo(() => {
    const v = parseNumero(valorTxt);
    if (!(v > 0)) return 0;
    const parcelaOuValor =
      tipo === "Parcelada"
        ? arred(v / Math.max(1, parseInt(qtdParcelas, 10) || 1))
        : arred(v);

    const ref = dataReferenciaSimulacao;
    const entraNoMesSelecionado =
      ref instanceof Date &&
      ref.getFullYear() === anoSelecionado &&
      ref.getMonth() === mesSelecionado;

    return entraNoMesSelecionado
      ? arred(totalPrevistoNoMes + parcelaOuValor)
      : parcelaOuValor;
  }, [
    valorTxt,
    tipo,
    qtdParcelas,
    dataReferenciaSimulacao,
    anoSelecionado,
    mesSelecionado,
    totalPrevistoNoMes,
  ]);

  const analiseModal = useMemo(
    () =>
      analisarViabilidadeGasto({
        dadosFinancas: dadosFinancasSemDuraveis,
        despesasFixas: despesasFixasSemDuraveis,
        caixaLivre: caixaLivreDisponivel,
        igrejaAtiva,
        dataAlvo: dataReferenciaSimulacao,
        valorGastoPlanejado: valorSimuladoNoModal,
      }),
    [
      dadosFinancasSemDuraveis,
      despesasFixasSemDuraveis,
      caixaLivreDisponivel,
      igrejaAtiva,
      dataReferenciaSimulacao,
      valorSimuladoNoModal,
    ]
  );

  const analisePeriodo = useMemo(
    () =>
      analisarViabilidadeGasto({
        dadosFinancas: dadosFinancasSemDuraveis,
        despesasFixas: despesasFixasSemDuraveis,
        caixaLivre: caixaLivreDisponivel,
        igrejaAtiva,
        dataAlvo: dataReferenciaPeriodo,
        valorGastoPlanejado: totalPrevistoNoMes,
      }),
    [
      dadosFinancasSemDuraveis,
      despesasFixasSemDuraveis,
      caixaLivreDisponivel,
      igrejaAtiva,
      dataReferenciaPeriodo,
      totalPrevistoNoMes,
    ]
  );

  const fmtMoeda = useCallback(
    (v) => `R$ ${formatoMoeda.format(arred(Number(v) || 0))}`,
    [formatoMoeda]
  );

  const carregar = useCallback(async () => {
    const igrejaId = getIgrejaId?.();
    if (!igrejaId) {
      setLista([]);
      return;
    }
    try {
      const q = query(
        collection(db, "gastosProjetados"),
        where("igrejaId", "==", igrejaId),
        orderBy("data", "asc")
      );
      const snap = await getDocs(q);
      setLista(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch (e) {
      try {
        const q2 = query(
          collection(db, "gastosProjetados"),
          where("igrejaId", "==", igrejaId)
        );
        const snap2 = await getDocs(q2);
        const arr = snap2.docs.map((d) => ({ id: d.id, ...d.data() }));
        arr.sort((a, b) => (Number(a.data) || 0) - (Number(b.data) || 0));
        setLista(arr);
      } catch (e2) {
        setLista([]);
      }
    }
  }, [getIgrejaId, igrejaAtiva?.id]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  useEffect(() => {
    const unsubscribe = navigation.addListener("focus", () => {
      carregar().catch(() => {});
    });
    return unsubscribe;
  }, [navigation, carregar]);

  const onRefresh = async () => {
    setRefreshing(true);
    const listaAtual = await HistoricoMovimentos?.();
    await Promise.all([
      CarregarCaixinhas?.(),
      CarregarDespesasFixas?.(listaAtual),
      carregar(),
    ]);
    setRefreshing(false);
  };

  function resetForm() {
    const dataInicial = dataReferenciaPeriodo;
    setDescricao("");
    setValorTxt("");
    setDataPag(dataInicial);
    setDataPrimeira(maisUmMes(dataInicial));
    setTipo(null);
    setMinisterio("");
    setObservacao("");
    setQtdParcelas("2");
  }

  function abrirModal() {
    if (!podeEditar) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil não pode adicionar gastos previstos.",
      });
      return;
    }
    resetForm();
    setModal(true);
  }

  function escolherTipo(id) {
    setTipo(id);
    setModalTipo(false);
    if (id === "Parcelada") {
      setDataPrimeira(maisUmMes(dataPag));
    }
  }

  async function salvar() {
    if (!podeEditar) return;
    const igrejaId = getIgrejaId?.();
    if (!igrejaId) {
      showAlert({ title: "Erro", message: "Igreja não identificada." });
      return;
    }
    if (!tipo) {
      showAlert({ title: "Atenção", message: "Selecione o tipo." });
      return;
    }
    if (!descricao.trim()) {
      showAlert({ title: "Atenção", message: "Informe a descrição." });
      return;
    }
    const valor = parseNumero(valorTxt);
    if (!(valor > 0)) {
      showAlert({ title: "Atenção", message: "Informe um valor válido." });
      return;
    }
    if (tipo === "Parcelada") {
      const qtd = parseInt(qtdParcelas, 10) || 0;
      if (qtd < 2) {
        showAlert({
          title: "Atenção",
          message: "Informe ao menos 2 parcelas.",
        });
        return;
      }
    }

    if (analiseModal.status === "inviavel") {
      showAlert({
        title: "Gasto fora da folga projetada",
        message: `${analiseModal.resumoStatus}\n\nSaldo estimado no fim de ${
          MESES_CURTO[analiseModal.mesAlvo].toLowerCase()
        }/${analiseModal.anoAlvo}: ${fmtMoeda(analiseModal.saldoEstimadoFimMes)}.`,
        buttons: [
          { text: "Cancelar", style: "cancel" },
          {
            text: "Salvar mesmo assim",
            onPress: () => persistirGasto(valor),
          },
        ],
      });
      return;
    }

    await persistirGasto(valor);
  }

  async function persistirGasto(valor) {
    const igrejaId = getIgrejaId?.();
    if (!igrejaId) return;
    try {
      setSalvando(true);
      const categoriaItem = tipo === "Fixa" ? "fixa" : "consumo";
      const payload = {
        igrejaId,
        idUsuario: uid || null,
        descricao: descricao.trim(),
        valor: arred(valor),
        tipo,
        categoriaBem: categoriaItem,
        despesaFixa: tipo === "Fixa",
        data:
          tipo === "Parcelada" ? dataPrimeira.getTime() : dataPag.getTime(),
        dataPrimeiraParcela:
          tipo === "Parcelada" ? dataPrimeira.getTime() : null,
        quantidadeParcelas:
          tipo === "Parcelada"
            ? Math.max(2, parseInt(qtdParcelas, 10) || 2)
            : null,
        ministerio: ministerio || null,
        observacao: observacao.trim() || null,
        origemPagamento: "geral",
        caixinhaId: null,
        caixinhaNome: null,
        createdAt: Date.now(),
        reg: Date.now(),
      };
      await addDoc(collection(db, "gastosProjetados"), payload);
      setModal(false);
      resetForm();
      await carregar();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar.",
      });
    } finally {
      setSalvando(false);
    }
  }

  function pedirRegistrar(item) {
    if (!podeEditar) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil não pode registrar despesas.",
      });
      return;
    }
    setOpenId(null);
    const categoriaItem =
      item.categoriaBem === "duravel"
        ? "duravel"
        : item.categoriaBem === "fixa" || item.tipo === "Fixa" || item.despesaFixa
        ? "fixa"
        : "consumo";

    navigation.navigate("Registro", {
      preencherGasto: {
        tipoMovimento: "saida",
        tipo: item.tipo || "Avulsa",
        categoriaBem: categoriaItem,
        despesaFixa: categoriaItem === "fixa",
        descricao: item.descricao || "",
        ministerio: item.ministerio || "",
        observacao: item.observacao || "",
        quantidadeParcelas: item.quantidadeParcelas
          ? String(item.quantidadeParcelas)
          : "1",
        data: Date.now(),
        projecaoId: item.id,
        veioDaProjecao: true,
      },
    });
  }

  function excluir(item) {
    if (!podeEditar) return;
    showAlert({
      title: "Excluir gasto previsto",
      message: `Remover "${item.descricao || "este gasto"}" da lista?`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteDoc(doc(db, "gastosProjetados", item.id));
              setOpenId(null);
              await carregar();
            } catch (e) {
              showAlert({
                title: "Erro",
                message: "Não foi possível excluir.",
              });
            }
          },
        },
      ],
    });
  }

  function renderResumoDecisao(analise) {
    const mesLabel = `${MESES_CURTO[analise.mesAlvo].toLowerCase()}/${analise.anoAlvo}`;
    const janelaLabel = `dia ${analise.diaInicioJanelaRestante} ao ${analise.diaFimJanelaRestante}`;

    const corBadge =
      analise.status === "saudavel"
        ? dark
          ? "#81C784"
          : "#2E7D32"
        : analise.status === "apertado"
        ? dark
          ? "#FFB74D"
          : "#EF6C00"
        : danger;

    const corSaldo =
      analise.saldoEstimadoFimMes < 0
        ? danger
        : dark
        ? "#81C784"
        : "#2E7D32";

    return (
      <View style={[styles.decisaoBox, { backgroundColor: card }]}>
        <TouchableOpacity
          style={styles.decisaoHeader}
          onPress={() => setResumoAberto((v) => !v)}
          activeOpacity={0.75}
        >
          <View style={[styles.badge]}>
            <AppText
              variant="medium"
              style={[styles.badgeText, { color: corBadge }]}
            >
              {analise.tituloStatus}
            </AppText>
          </View>

          <View style={styles.decisaoHeaderRight}>
            <Ionicons
              name={resumoAberto ? "chevron-up" : "chevron-down"}
              size={18}
              color={muted}
            />
          </View>
        </TouchableOpacity>

        {resumoAberto && (
          <View style={styles.decisaoCorpoAberto}>
            <View style={styles.statusMetaRow}>
              <AppText
                variant="regular"
                style={[styles.baseMesesTxt, { color: muted }]}
              >
                {analise.qtdMesesBase > 0
                  ? `Contas (exceto bens duráveis) · ${analise.qtdMesesBase} ${
                      analise.qtdMesesBase === 1 ? "mês" : "meses"
                    }`
                  : "Sem histórico"}
              </AppText>
            </View>

            <AppText
              variant="regular"
              style={[styles.statusResumo, { color: text }]}
            >
              {analise.resumoStatus}
            </AppText>

            <View style={[styles.divider, { backgroundColor: separator }]} />

            <View style={styles.linhaDetalhe}>
              <AppText
                variant="regular"
                style={[styles.detalheLabel, { color: muted }]}
              >
                Entradas médias ({janelaLabel})
              </AppText>
              <AppText
                variant="medium"
                style={[
                  styles.detalheValor,
                  { color: dark ? "#81C784" : "#2E7D32" },
                ]}
              >
                + {fmtMoeda(analise.mediaEntradasRestantes)}
              </AppText>
            </View>

            <View style={styles.linhaDetalhe}>
              <AppText
                variant="regular"
                style={[styles.detalheLabel, { color: muted }]}
              >
                Saídas esperadas ({janelaLabel})
              </AppText>
              <AppText
                variant="medium"
                style={[styles.detalheValor, { color: danger }]}
              >
                - {fmtMoeda(analise.mediaSaidasRestantes)}
              </AppText>
            </View>

            {analise.despesasFixasPendentesRestantes > 0 && (
              <View style={styles.linhaDetalhe}>
                <AppText
                  variant="regular"
                  style={[styles.detalheLabel, { color: muted }]}
                >
                  Despesas fixas no período
                </AppText>
                <AppText
                  variant="medium"
                  style={[styles.detalheValor, { color: danger }]}
                >
                  - {fmtMoeda(analise.despesasFixasPendentesRestantes)}
                </AppText>
              </View>
            )}

            {analise.gastoPlanejado > 0 && (
              <View style={styles.linhaDetalhe}>
                <AppText
                  variant="regular"
                  style={[styles.detalheLabel, { color: muted }]}
                >
                  Gastos previstos no mês
                </AppText>
                <AppText
                  variant="medium"
                  style={[styles.detalheValor, { color: danger }]}
                >
                  - {fmtMoeda(analise.gastoPlanejado)}
                </AppText>
              </View>
            )}

            <View style={[styles.divider, { backgroundColor: separator }]} />

            <View style={styles.linhaDetalhe}>
              <View style={{ flex: 1 }}>
                <AppText
                  variant="medium"
                  style={[styles.totalLabel, { color: text }]}
                >
                  Saldo estimado ({mesLabel})
                </AppText>
                <AppText
                  variant="regular"
                  style={[styles.subNota, { color: muted }]}
                >
                  Considera demais contas e fixas; exclui apenas bens duráveis
                </AppText>
              </View>
              <AppText
                variant="medium"
                style={[styles.totalValor, { color: corSaldo }]}
              >
                {fmtMoeda(analise.saldoEstimadoFimMes)}
              </AppText>
            </View>
          </View>
        )}
      </View>
    );
  }

  if (load && !refreshing && !lista.length) {
    return <Load />;
  }

  const labelPeriodoAtual = `${MESES_CURTO[mesSelecionado].toLowerCase()}/${anoSelecionado}`;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={itensDoMes}
        keyExtractor={(item) => item.id}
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
          <View style={styles.headerBlock}>
            <View style={[styles.kpiCard, { backgroundColor: card }]}>
              <View style={styles.kpiInfoCol}>
                <AppText
                  variant="light"
                  style={[styles.kpiLabel, { color: muted }]}
                >
                  Caixa livre atual
                </AppText>
                <AppText
                  variant="bold"
                  style={[styles.kpiValue, { color: text }]}
                >
                  {fmtMoeda(caixaLivreDisponivel)}
                </AppText>
              </View>

              {podeEditar && (
                <TouchableOpacity
                  style={[styles.plusBtnRight, { backgroundColor: principal }]}
                  onPress={abrirModal}
                  activeOpacity={0.85}
                >
                  <Ionicons name="add" size={22} color="#fff" />
                </TouchableOpacity>
              )}
            </View>

            <View style={[styles.periodoCard, { backgroundColor: card }]}>
              <TouchableOpacity
                style={styles.periodoHeader}
                onPress={() => setSeletorAberto((v) => !v)}
                activeOpacity={0.75}
              >
                <View style={styles.periodoTitleRow}>
                  <AppText
                    variant="medium"
                    style={[styles.periodoLabel, { color: text }]}
                  >
                    Período: {labelPeriodoAtual.toUpperCase()}
                  </AppText>
                </View>
                <Ionicons
                  name={seletorAberto ? "chevron-up" : "chevron-down"}
                  size={18}
                  color={muted}
                />
              </TouchableOpacity>

              {seletorAberto && (
                <SeletorMesAno
                  mes={mesSelecionado}
                  ano={anoSelecionado}
                  onChangeMes={setMesSelecionado}
                  onChangeAno={setAnoSelecionado}
                  style={{ marginTop: 6 }}
                />
              )}
            </View>

            {renderResumoDecisao(analisePeriodo)}

            <View style={styles.secaoListaHeader}>
              <AppText
                variant="regular"
                style={[styles.secaoListaSub, { color: muted }]}
              >
                {itensDoMes.length}{" "}
                {itensDoMes.length === 1 ? "item" : "itens"}
              </AppText>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="calendar-outline" size={28} color={muted} />
            <AppText
              variant="medium"
              style={[styles.emptyTitle, { color: text }]}
            >
              Nenhum gasto previsto em {labelPeriodoAtual}
            </AppText>
            <AppText
              variant="regular"
              style={[styles.emptyText, { color: muted }]}
            >
              Toque em "+" para simular ou registrar um gasto para este mês.
            </AppText>
          </View>
        }
        renderItem={({ item }) => {
          const dataLabel = item.data
            ? new Date(item.data).toLocaleDateString("pt-BR")
            : "—";
          const valorNoMes = valorGastoNoMes(
            item,
            anoSelecionado,
            mesSelecionado
          );
          const sub =
            item.tipo === "Parcelada"
              ? `${item.tipo} · ${item.quantidadeParcelas || "?"}x · ${dataLabel}`
              : `${item.tipo || "Gasto"} · ${dataLabel}`;

          return (
            <SwipeCard
              icon="calendar-outline"
              iconColor={dark ? "#FFB74D" : "#EF6C00"}
              tint={dark ? "#3D2E1A" : "#FFF3E0"}
              title={item.descricao || "Gasto previsto"}
              subtitle={sub}
              value={fmtMoeda(valorNoMes || Number(item.valor) || 0)}
              open={openId === item.id}
              onOpenChange={(v) => setOpenId(v ? item.id : null)}
              actions={
                podeEditar
                  ? [
                      {
                        key: "go",
                        icon: "checkmark-outline",
                        label: "Registrar",
                        backgroundColor: principal,
                        onPress: () => pedirRegistrar(item),
                      },
                      {
                        key: "del",
                        icon: "trash-outline",
                        label: "Excluir",
                        backgroundColor: danger,
                        onPress: () => excluir(item),
                      },
                    ]
                  : []
              }
            />
          );
        }}
      />

      <Modal
        visible={modal}
        transparent
        animationType="fade"
        onRequestClose={() => setModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={Platform.OS === "ios" ? 40 : 0}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setModal(false)}
          />
          <View style={[styles.modalCard, { backgroundColor: card }]}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 40 }}
            >
              <AppText
                variant="bold"
                style={[styles.modalTitle, { color: text }]}
              >
                Novo gasto previsto
              </AppText>

              <TouchableOpacity
                style={[styles.field, { backgroundColor: surface }]}
                onPress={() => setModalTipo(true)}
              >
                <AppText
                  variant="regular"
                  style={[styles.fieldLabel, { color: muted }]}
                >
                  Tipo
                </AppText>
                <View style={styles.fieldRow}>
                  <AppText
                    variant="medium"
                    style={[
                      styles.fieldValue,
                      { color: tipo ? text : muted },
                    ]}
                  >
                    {tipo || "Selecione o tipo"}
                  </AppText>
                  <Ionicons name="chevron-down" size={18} color={muted} />
                </View>
              </TouchableOpacity>

              {!!tipo && tipo !== "Parcelada" && (
                <TouchableOpacity
                  style={[styles.field, { backgroundColor: surface }]}
                  onPress={() => setShowDate(true)}
                >
                  <AppText
                    variant="regular"
                    style={[styles.fieldLabel, { color: muted }]}
                  >
                    Data prevista
                  </AppText>
                  <AppText
                    variant="medium"
                    style={[styles.fieldValue, { color: text }]}
                  >
                    {dataPag.toLocaleDateString("pt-BR")}
                  </AppText>
                </TouchableOpacity>
              )}
              {showDate && (
                <DateTimePicker
                  value={dataPag}
                  mode="date"
                  display="default"
                  onChange={(_, d) => {
                    setShowDate(false);
                    if (d) {
                      setDataPag(d);
                      setDataPrimeira(maisUmMes(d));
                    }
                  }}
                />
              )}

              <View style={[styles.field, { backgroundColor: surface }]}>
                <AppText
                  variant="regular"
                  style={[styles.fieldLabel, { color: muted }]}
                >
                  Descrição
                </AppText>
                <TextInput
                  style={[styles.fieldInput, { color: text }]}
                  value={descricao}
                  onChangeText={setDescricao}
                  placeholder="Ex.: Manutenção do som"
                  placeholderTextColor={muted}
                />
              </View>

              <View style={[styles.field, { backgroundColor: surface }]}>
                <AppText
                  variant="regular"
                  style={[styles.fieldLabel, { color: muted }]}
                >
                  Valor total
                </AppText>
                <TextInput
                  style={[styles.fieldInput, { color: text }]}
                  value={valorTxt}
                  onChangeText={setValorTxt}
                  keyboardType="decimal-pad"
                  placeholder="0,00"
                  placeholderTextColor={muted}
                />
              </View>

              {tipo === "Parcelada" && (
                <>
                  <View style={[styles.field, { backgroundColor: surface }]}>
                    <AppText
                      variant="regular"
                      style={[styles.fieldLabel, { color: muted }]}
                    >
                      Quantidade de parcelas
                    </AppText>
                    <TextInput
                      style={[styles.fieldInput, { color: text }]}
                      value={qtdParcelas}
                      onChangeText={setQtdParcelas}
                      keyboardType="number-pad"
                      placeholder="2"
                      placeholderTextColor={muted}
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.field, { backgroundColor: surface }]}
                    onPress={() => setShowDatePrimeira(true)}
                  >
                    <AppText
                      variant="regular"
                      style={[styles.fieldLabel, { color: muted }]}
                    >
                      Data da primeira parcela
                    </AppText>
                    <AppText
                      variant="medium"
                      style={[styles.fieldValue, { color: text }]}
                    >
                      {dataPrimeira.toLocaleDateString("pt-BR")}
                    </AppText>
                  </TouchableOpacity>
                  {showDatePrimeira && (
                    <DateTimePicker
                      value={dataPrimeira}
                      mode="date"
                      display="default"
                      onChange={(_, d) => {
                        setShowDatePrimeira(false);
                        if (d) setDataPrimeira(d);
                      }}
                    />
                  )}
                </>
              )}

              <TouchableOpacity
                style={[styles.field, { backgroundColor: surface }]}
                onPress={() => setModalMinisterio(true)}
              >
                <AppText
                  variant="regular"
                  style={[styles.fieldLabel, { color: muted }]}
                >
                  Ministério (opcional)
                </AppText>
                <View style={styles.fieldRow}>
                  <AppText
                    variant="medium"
                    style={[
                      styles.fieldValue,
                      { color: ministerio ? text : muted },
                    ]}
                  >
                    {ministerio || "Selecione o ministério"}
                  </AppText>
                  <Ionicons name="chevron-down" size={18} color={muted} />
                </View>
              </TouchableOpacity>

              <View
                style={[
                  styles.field,
                  { backgroundColor: surface, minHeight: 64 },
                ]}
              >
                <AppText
                  variant="regular"
                  style={[styles.fieldLabel, { color: muted }]}
                >
                  Observação
                </AppText>
                <TextInput
                  style={[styles.fieldInput, { color: text, minHeight: 36 }]}
                  value={observacao}
                  onChangeText={setObservacao}
                  multiline
                  placeholder="Opcional"
                  placeholderTextColor={muted}
                />
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.btnCancel, { backgroundColor: surface }]}
                  onPress={() => setModal(false)}
                >
                  <AppText
                    variant="medium"
                    style={[styles.btnCancelText, { color: muted }]}
                  >
                    Cancelar
                  </AppText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.btnOk,
                    { backgroundColor: principal },
                    salvando && { opacity: 0.7 },
                  ]}
                  onPress={salvar}
                  disabled={salvando}
                >
                  <AppText variant="bold" style={styles.btnOkText}>
                    {salvando ? "Salvando..." : "Salvar"}
                  </AppText>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={modalTipo}
        transparent
        animationType="fade"
        onRequestClose={() => setModalTipo(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setModalTipo(false)}
        >
          <Pressable
            style={[styles.pickerCard, { backgroundColor: card }]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.modalTitle, { color: text }]}
            >
              Tipo
            </AppText>
            {TIPOS_SAIDA.map((item, index) => {
              const ativo = tipo === item.id;
              const ultimo = index === TIPOS_SAIDA.length - 1;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[
                    styles.pickerItem,
                    !ultimo && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: separator,
                    },
                  ]}
                  onPress={() => escolherTipo(item.id)}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <AppText
                      variant="medium"
                      style={[styles.pickerTitle, { color: text }]}
                    >
                      {item.id}
                    </AppText>
                    <AppText
                      variant="regular"
                      style={[styles.pickerEx, { color: muted }]}
                    >
                      {item.exemplo}
                    </AppText>
                  </View>
                  {ativo && (
                    <Ionicons name="checkmark" size={18} color={principal} />
                  )}
                </TouchableOpacity>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={modalMinisterio}
        transparent
        animationType="fade"
        onRequestClose={() => setModalMinisterio(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setModalMinisterio(false)}
        >
          <Pressable
            style={[styles.pickerCard, { backgroundColor: card }]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.modalTitle, { color: text }]}
            >
              Ministério
            </AppText>
            <ScrollView style={{ maxHeight: 360 }}>
              <TouchableOpacity
                style={[
                  styles.pickerItem,
                  {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: separator,
                  },
                ]}
                onPress={() => {
                  setMinisterio("");
                  setModalMinisterio(false);
                }}
              >
                <AppText
                  variant="medium"
                  style={[styles.pickerTitle, { color: muted }]}
                >
                  Nenhum
                </AppText>
                {!ministerio && (
                  <Ionicons name="checkmark" size={18} color={principal} />
                )}
              </TouchableOpacity>
              {(MINISTERIOS || []).map((m, index) => {
                const ativo = ministerio === m;
                const ultimo = index === (MINISTERIOS || []).length - 1;
                return (
                  <TouchableOpacity
                    key={m}
                    style={[
                      styles.pickerItem,
                      !ultimo && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: separator,
                      },
                    ]}
                    onPress={() => {
                      setMinisterio(m);
                      setModalMinisterio(false);
                    }}
                  >
                    <AppText
                      variant="medium"
                      style={[styles.pickerTitle, { color: text }]}
                    >
                      {m}
                    </AppText>
                    {ativo && (
                      <Ionicons name="checkmark" size={18} color={principal} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: {
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: 100,
    gap: 8,
  },
  headerBlock: { marginBottom: 4 },
  periodoCard: {
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
  },
  periodoHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  periodoTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  periodoLabel: {
    fontSize: 13,
  },
  kpiCard: {
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  plusBtnRight: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  kpiInfoCol: {
    flex: 1,
  },
  kpiLabel: { fontSize: 12, marginBottom: 2 },
  kpiValue: { fontSize: 22 },
  decisaoBox: {
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
  },
  decisaoHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  decisaoHeaderRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  decisaoCorpoAberto: {
    marginTop: 10,
  },
  statusMetaRow: {
    marginBottom: 6,
  },
  secaoListaHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingHorizontal: 4,
    marginBottom: 2,
  },
  secaoListaSub: {
    fontSize: 12,
  },
  subNota: {
    fontSize: 11,
    lineHeight: 15,
  },
  badge: {
    borderRadius: 10,
  },
  badgeText: {
    fontSize: 13,
  },
  baseMesesTxt: {
    fontSize: 11,
  },
  statusResumo: {
    fontSize: 13,
    lineHeight: 18,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 10,
  },
  linhaDetalhe: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 3,
  },
  detalheLabel: {
    fontSize: 12,
    flex: 1,
  },
  detalheValor: {
    fontSize: 12,
  },
  totalLabel: {
    fontSize: 13,
  },
  totalValor: {
    fontSize: 14,
  },
  empty: {
    marginTop: 18,
    marginBottom: 12,
    alignItems: "center",
    paddingHorizontal: 24,
  },
  emptyTitle: { marginTop: 12, fontSize: 15 },
  emptyText: {
    marginTop: 6,
    fontSize: 13,
    textAlign: "center",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    padding: 16,
  },
  modalCard: { borderRadius: 20, padding: 16, maxHeight: "92%" },
  pickerCard: { borderRadius: 20, padding: 16, maxHeight: "80%" },
  modalTitle: { fontSize: 17, marginBottom: 12 },
  field: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
  },
  fieldLabel: {
    fontSize: 11,
    marginBottom: 4,
  },
  fieldRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  fieldValue: { fontSize: 15, flex: 1 },
  fieldInput: { fontSize: 15, padding: 0 },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
    marginBottom: 8,
  },
  btnCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  btnCancelText: { fontSize: 14 },
  btnOk: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  btnOkText: { fontSize: 14, color: "#fff" },
  pickerItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    gap: 12,
  },
  pickerTitle: { fontSize: 15 },
  pickerEx: {
    marginTop: 3,
    fontSize: 12,
    lineHeight: 16,
  },
});