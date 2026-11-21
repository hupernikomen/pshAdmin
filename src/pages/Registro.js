/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Cadastro de Novos Lançamentos (Entradas e Saídas).
 * - Permite registrar dízimos, ofertas, despesas fixas, avulsas ou compras parceladas.
 * - Classifica saídas como "consumo" (padrão) ou "duravel" para análises de projeção.
 * - Suporta vinculação de ministérios, seleção de caixinhas para pagamento e upload opcional de recibos (Recursos Liberados).
 * - Trata preenchimento automático caso o lançamento venha de uma projeção de gastos.
 */
import { useState, useEffect } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Image,
  Platform,
  KeyboardAvoidingView,
  Modal,
  Pressable,
} from "react-native";
import { useTheme, useNavigation, useRoute } from "@react-navigation/native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { launchImageLibrary } from "react-native-image-picker";
import { db } from "../firebaseConnection";
import { collection, addDoc, deleteDoc, doc } from "firebase/firestore";
import Load from "../componentes/Load";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { MINISTERIOS } from "../constants/ministerios";
import { verificarStatusAssinatura } from "../utils/assinatura";
import AppText from "../componentes/AppText";

// 👈 Importando os hooks especializados
import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";

// 👈 Importando o serviço isolado de Registro
import {
  parseNumero,
  arred,
  inicioDoDia,
  maisUmMes,
  isDataFutura,
  montarParcelas,
  salvarImagemNoStorage,
} from "../services/registroService";

const TIPOS_ENTRADA = [
  { id: "Dízimo", exemplo: "" },
  { id: "Oferta", exemplo: "Oferta de culto, oferta alçada, etc." },
  { id: "Campanhas", exemplo: "Campanha de construção, arrecadações, etc." },
  { id: "Outros", exemplo: "Doações, vendas, etc." },
];

const TIPOS_SAIDA = [
  { id: "Fixa", exemplo: "Energia, internet, aluguel, prebenda, etc." },
  { id: "Avulsa", exemplo: "Manutenção, material de limpeza, serviços, etc." },
  { id: "Parcelada", exemplo: "Compras no cartão ou acordadas." },
];

const CATEGORIAS_BEM = [
  {
    id: "consumo",
    label: "Consumo",
    descricao: "Itens de circulação rápida e uso recorrente no dia a dia.",
  },
  {
    id: "duravel",
    label: "Durável",
    descricao: "Bens que duram anos",
  },
];

export default function Registro() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const route = useRoute();

  // 👈 Consumindo do FinanceiroContext
  const {
    setAviso,
    load,
    setLoad,
    HistoricoMovimentos,
    ResumoFinanceiro,
    caixinhas,
    saldoDisponivel,
    RetirarDaCaixinha,
    CarregarCaixinhas,
    formatoMoeda,
  } = useFinanceiro();

  // 👈 Consumindo do IgrejaContext
  const { getIgrejaId, podeEditarFinanceiro, igrejaAtiva } = useIgreja();

  const { showAlert } = useAppAlert();
  const { uid } = useAuth();

  const principal = colors.principal || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#8a8f98");
  const card = colors.card;
  const bg = colors.background;
  const surface = dark ? "#2a2a2a" : "#f4f5f7";
  const placeholder = muted;
  const separator = dark ? "#3a3a3a" : "#ececec";
  const danger = colors.negativo || "#C62828";

  const [tipoMovimento, setTipoMovimento] = useState(null);
  const [tipo, setTipo] = useState(null);
  const [categoriaBem, setCategoriaBem] = useState("consumo");
  const [data, setData] = useState(new Date());
  const [dataPrimeiraParcela, setDataPrimeiraParcela] = useState(() =>
    maisUmMes(new Date())
  );
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showDatePrimeira, setShowDatePrimeira] = useState(false);
  const [descricao, setDescricao] = useState("");
  const [valorTotal, setValorTotal] = useState("");
  const [observacao, setObservacao] = useState("");
  const [qtdParcelas, setQtdParcelas] = useState("1");
  const [reciboUri, setReciboUri] = useState(null);
  const [origemPagamento, setOrigemPagamento] = useState("geral");
  const [caixinhaId, setCaixinhaId] = useState(null);
  const [ministerio, setMinisterio] = useState("");
  const [modalMinisterio, setModalMinisterio] = useState(false);
  const [modalTipo, setModalTipo] = useState(false);

  const [veioDaProjecao, setVeioDaProjecao] = useState(false);
  const [projecaoId, setProjecaoId] = useState(null);

  useEffect(() => {
    const gasto = route.params?.preencherGasto;
    if (gasto) {
      setTipoMovimento(gasto.tipoMovimento || "saida");
      setTipo(gasto.tipo || "Avulsa");
      setCategoriaBem(gasto.categoriaBem === "duravel" ? "duravel" : "consumo");
      setDescricao(gasto.descricao || "");
      setMinisterio(gasto.ministerio || "");
      setObservacao(gasto.observacao || "");
      if (gasto.quantidadeParcelas) setQtdParcelas(gasto.quantidadeParcelas);

      if (gasto.data) {
        setData(new Date(gasto.data));
      } else {
        setData(new Date());
      }

      setVeioDaProjecao(Boolean(gasto.veioDaProjecao));
      setProjecaoId(gasto.projecaoId || null);
    } else {
      setCategoriaBem("consumo");
      setVeioDaProjecao(false);
      setProjecaoId(null);
    }
  }, [route.params]);

  const listaTipos = tipoMovimento === "entrada" ? TIPOS_ENTRADA : TIPOS_SAIDA;
  const igrejaId = getIgrejaId?.() || igrejaAtiva?.id || null;

  const temCaixinhaComSaldo = (caixinhas || []).some(
    (c) => (Number(c.valor) || 0) > 0
  );

  const mostrarOrigemSaida = tipoMovimento === "saida" && temCaixinhaComSaldo;

  useEffect(() => {
    const tem = (caixinhas || []).some((c) => (Number(c.valor) || 0) > 0);
    if (tipoMovimento !== "saida" || !tem) {
      setOrigemPagamento("geral");
      setCaixinhaId(null);
    }
    if (tipoMovimento !== "saida") {
      setMinisterio("");
      setCategoriaBem("consumo");
    }
  }, [tipoMovimento, caixinhas]);

  function escolherTipo(t) {
    setTipo(t);
    if (t === "Parcelada") {
      if (!qtdParcelas) setQtdParcelas("2");
      setDataPrimeiraParcela(maisUmMes(data));
    }
    setModalTipo(false);
  }

  function valorPagoNaCriacao(total) {
    if (tipo === "Parcelada") return 0;
    if (isDataFutura(data)) return 0;
    return total;
  }

  async function escolherDaGaleria() {
    const statusAssinatura = verificarStatusAssinatura(igrejaAtiva);
    if (!statusAssinatura.isPremium) {
      showAlert({
        title: "Recurso liberado no plano ativo",
        message:
          "A inserção de recibos e comprovantes está disponível nos Recursos Liberados. Todos os outros recursos do app são gratuitos.",
      });
      navigation.navigate("Paywall");
      return;
    }

    try {
      const result = await launchImageLibrary({
        mediaType: "photo",
        quality: 0.7,
        maxWidth: 1200,
        maxHeight: 1200,
        selectionLimit: 1,
      });
      if (result.didCancel || result.errorCode) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) return;
      setReciboUri(asset.uri);
    } catch (error) {
      showAlert({ title: "Erro", message: "Não foi possível abrir a galeria." });
    }
  }

  function validarOrigemSaida(valorPagoAgora) {
    if (tipoMovimento !== "saida") return true;
    if (!(valorPagoAgora > 0)) return true;

    if (origemPagamento === "geral") {
      if (valorPagoAgora > (Number(saldoDisponivel) || 0) + 0.001) {
        showAlert({
          title: "Saldo insuficiente",
          message: `Caixa livre disponível: R$ ${formatoMoeda.format(
            saldoDisponivel || 0
          )}`,
        });
        return false;
      }
      return true;
    }
    if (!caixinhaId) {
      showAlert({ title: "Atenção", message: "Selecione a caixinha de origem." });
      return false;
    }
    const cx = (caixinhas || []).find((c) => c.id === caixinhaId);
    if (!cx) {
      showAlert({ title: "Atenção", message: "Caixinha não encontrada." });
      return false;
    }
    if (valorPagoAgora > (Number(cx.valor) || 0) + 0.001) {
      showAlert({
        title: "Saldo insuficiente",
        message: `"${cx.nome}" tem R$ ${formatoMoeda.format(cx.valor || 0)}`,
      });
      return false;
    }
    return true;
  }

  async function debitarOrigemSeSaida(valorPagoAgora) {
    if (tipoMovimento !== "saida") return;
    if (origemPagamento === "caixinha" && caixinhaId && valorPagoAgora > 0) {
      await RetirarDaCaixinha(caixinhaId, valorPagoAgora);
    }
  }

  async function removerProjecaoVinculada() {
    if (veioDaProjecao && projecaoId) {
      try {
        await deleteDoc(doc(db, "gastosProjetados", projecaoId));
      } catch (eProj) {
        console.log("Erro ao remover gasto projetado após registro:", eProj);
      }
    }
  }

  async function salvar() {
    if (!uid) {
      showAlert({ title: "Atenção", message: "Faça login novamente." });
      return;
    }
    if (!igrejaId) {
      showAlert({ title: "Atenção", message: "Nenhuma igreja selecionada." });
      return;
    }
    const podeEditar = podeEditarFinanceiro?.() !== false;
    if (!podeEditar) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil é somente leitura nesta igreja.",
      });
      return;
    }
    if (!tipoMovimento) {
      showAlert({ title: "Atenção", message: "Selecione Entrada ou Saída." });
      return;
    }
    if (!tipo || !descricao || !valorTotal) {
      showAlert({
        title: "Atenção",
        message: "Preencha os campos obrigatórios.",
      });
      return;
    }

    if (isDataFutura(data)) {
      showAlert({
        title: "Data inválida",
        message:
          "Não é permitido registrar lançamentos com data superior a hoje.",
      });
      return;
    }

    const statusAssinatura = verificarStatusAssinatura(igrejaAtiva);
    if (reciboUri && !statusAssinatura.isPremium) {
      showAlert({
        title: "Recurso liberado no plano ativo",
        message:
          "A inserção de recibos nos registros está bloqueada no momento. Todos os outros recursos do app são gratuitos.",
      });
      navigation.navigate("Paywall");
      return;
    }

    const caixinhaSel = (caixinhas || []).find((c) => c.id === caixinhaId);
    const valor = parseNumero(valorTotal);

    if (!(valor > 0)) {
      showAlert({ title: "Atenção", message: "Informe o valor total." });
      return;
    }

    const parcial = valorPagoNaCriacao(valor);
    const categoriaFinal = categoriaBem === "duravel" ? "duravel" : "consumo";

    if (tipo === "Parcelada") {
      const qtd = parseInt(qtdParcelas, 10) || 1;
      if (qtd < 1) {
        showAlert({
          title: "Atenção",
          message: "Informe a quantidade de parcelas.",
        });
        return;
      }
      if (!dataPrimeiraParcela) {
        showAlert({
          title: "Atenção",
          message: "Informe a data da primeira parcela.",
        });
        return;
      }
      if (!validarOrigemSaida(parcial)) return;

      setLoad(true);
      try {
        const montado = montarParcelas({
          valorTotal: valor,
          qtd,
          dataBase: dataPrimeiraParcela,
          valorPagoAgora: parcial,
          origemPagamento,
          caixinhaId,
          caixinhaNome: caixinhaSel?.nome || null,
        });

        const reciboUrlCloud = reciboUri
          ? await salvarImagemNoStorage(reciboUri, igrejaId)
          : null;

        await addDoc(collection(db, "registros"), {
          igrejaId,
          idUsuario: uid,
          tipoMovimento: "saida",
          tipo: "Parcelada",
          categoriaBem: categoriaFinal,
          data: inicioDoDia(data),
          dataPrimeiraParcela: inicioDoDia(dataPrimeiraParcela),
          descricao: descricao.trim(),
          valorTotal: valor,
          observacao: observacao.trim(),
          quantidadeParcelas: qtd,
          parcelas: montado.parcelas,
          valoresPagos: montado.valoresPagos,
          valorPagoTotal: montado.valorPagoTotal,
          status: montado.status,
          origemPagamento,
          caixinhaId: origemPagamento === "caixinha" ? caixinhaId : null,
          caixinhaNome:
            origemPagamento === "caixinha" ? caixinhaSel?.nome || null : null,
          ministerio: ministerio || null,
          reciboUrl: reciboUrlCloud,
          veioDaProjecao,
          projecaoId,
          reg: Date.now(),
          createdAt: Date.now(),
        });

        await debitarOrigemSeSaida(montado.valorPagoTotal);
        await removerProjecaoVinculada();

        await Promise.all([
          HistoricoMovimentos(),
          ResumoFinanceiro(),
          CarregarCaixinhas?.(),
        ]);

        setAviso({
          titulo: "Sucesso",
          mensagem: "Compra parcelada registrada!",
        });
        navigation.goBack();
      } catch (e) {
        showAlert({
          title: "Erro",
          message: e.message || "Não foi possível salvar",
        });
      } finally {
        setLoad(false);
      }
      return;
    }

    if (!validarOrigemSaida(parcial)) return;
    setLoad(true);
    try {
      const reciboUrlCloud = reciboUri
        ? await salvarImagemNoStorage(reciboUri, igrejaId)
        : null;

      const base = {
        igrejaId,
        idUsuario: uid,
        tipoMovimento,
        tipo,
        data: inicioDoDia(data),
        descricao: descricao.trim(),
        valorTotal: valor,
        observacao: observacao.trim(),
        status: parcial >= valor ? "quitada" : "aberta",
        veioDaProjecao,
        projecaoId,
        reg: Date.now(),
        createdAt: Date.now(),
      };

      if (tipoMovimento === "entrada") {
        base.valoresRecebidos =
          parcial > 0
            ? [
                {
                  valor: parcial,
                  data: inicioDoDia(data),
                  id: Date.now().toString(),
                },
              ]
            : [];
        base.valorRecebidoTotal = parcial;
      } else {
        base.categoriaBem = categoriaFinal;
        base.valoresPagos =
          parcial > 0
            ? [
                {
                  valor: parcial,
                  data: inicioDoDia(data),
                  id: Date.now().toString(),
                  origemPagamento,
                  caixinhaId: origemPagamento === "caixinha" ? caixinhaId : null,
                  caixinhaNome:
                    origemPagamento === "caixinha"
                      ? caixinhaSel?.nome || null
                      : null,
                },
              ]
            : [];
        base.valorPagoTotal = parcial;
        base.quantidadeParcelas = 1;
        base.origemPagamento = origemPagamento;
        base.caixinhaId = origemPagamento === "caixinha" ? caixinhaId : null;
        base.caixinhaNome =
          origemPagamento === "caixinha" ? caixinhaSel?.nome || null : null;
        base.ministerio = ministerio || null;
        base.reciboUrl = reciboUrlCloud;
      }

      await addDoc(collection(db, "registros"), base);
      await debitarOrigemSeSaida(parcial);
      await removerProjecaoVinculada();

      await Promise.all([
        HistoricoMovimentos(),
        ResumoFinanceiro(),
        CarregarCaixinhas?.(),
      ]);

      setAviso({ titulo: "Sucesso", mensagem: "Registro salvo!" });
      navigation.goBack();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e.message || "Não foi possível salvar",
      });
    } finally {
      setLoad(false);
    }
  }

  if (load) return <Load />;

  const caixinhasComSaldo = (caixinhas || []).filter(
    (c) => (Number(c.valor) || 0) > 0
  );

  const qtdNum = parseInt(qtdParcelas, 10) || 0;
  const totalNum = parseNumero(valorTotal);
  const previewParcela =
    tipo === "Parcelada" && qtdNum > 0 && totalNum > 0
      ? arred(totalNum / qtdNum)
      : 0;

  const categoriaAtualInfo =
    CATEGORIAS_BEM.find((c) => c.id === categoriaBem) || CATEGORIAS_BEM[0];

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: bg }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 24}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        automaticallyAdjustKeyboardInsets
      >
        <View style={[styles.segment, { backgroundColor: card }]}>
          {["entrada", "saida"].map((item) => {
            const ativo = tipoMovimento === item;
            const desativado = veioDaProjecao;

            return (
              <TouchableOpacity
                key={item}
                style={[
                  styles.segmentBtn,
                  ativo && { backgroundColor: principal },
                  desativado && { opacity: 0.5 },
                ]}
                disabled={desativado}
                onPress={() => {
                  if (desativado) return;
                  setTipoMovimento(item);
                  setTipo(null);
                }}
              >
                <AppText
                  variant="medium"
                  style={[
                    styles.segmentText,
                    { color: muted },
                    ativo && { color: "#fff" },
                  ]}
                >
                  {item === "entrada" ? "Entrada" : "Saída"}
                </AppText>
              </TouchableOpacity>
            );
          })}
        </View>

        {tipoMovimento && (
          <>
            {mostrarOrigemSaida && (
              <View style={styles.section}>
                <View style={[styles.segment, { backgroundColor: card }]}>
                  {[
                    { id: "geral", label: "Caixa livre" },
                    { id: "caixinha", label: "Caixinha" },
                  ].map((opt) => {
                    const ativo = origemPagamento === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[
                          styles.segmentBtn,
                          ativo && { backgroundColor: principal },
                        ]}
                        onPress={() => {
                          setOrigemPagamento(opt.id);
                          if (opt.id === "geral") setCaixinhaId(null);
                        }}
                      >
                        <AppText
                          variant="medium"
                          style={[
                            styles.segmentText,
                            { color: muted },
                            ativo && { color: "#fff" },
                          ]}
                        >
                          {opt.label}
                        </AppText>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {origemPagamento === "geral" ? null : caixinhasComSaldo.length ===
                  0 ? (
                  <AppText
                    variant="regular"
                    style={[styles.empty, { color: muted }]}
                  >
                    Nenhuma caixinha com saldo
                  </AppText>
                ) : (
                  caixinhasComSaldo.map((cx) => {
                    const ativo = caixinhaId === cx.id;
                    return (
                      <TouchableOpacity
                        key={cx.id}
                        style={[
                          styles.selectCard,
                          {
                            backgroundColor: card,
                            borderColor: ativo ? principal : "transparent",
                          },
                        ]}
                        onPress={() => setCaixinhaId(cx.id)}
                      >
                        <View
                          style={[
                            styles.selectIcon,
                            { backgroundColor: surface },
                          ]}
                        >
                          <Ionicons
                            name="wallet-outline"
                            size={16}
                            color={ativo ? principal : muted}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <AppText
                            variant="medium"
                            style={[styles.selectTitle, { color: text }]}
                          >
                            {cx.nome}
                          </AppText>
                          <AppText
                            variant="regular"
                            style={[styles.selectSub, { color: muted }]}
                          >
                            R$ {formatoMoeda.format(cx.valor || 0)}
                          </AppText>
                        </View>
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>
            )}

            <View style={styles.section}>
              <AppText
                variant="medium"
                style={[styles.sectionTitle, { color: muted }]}
              >
                Dados
              </AppText>
              <TouchableOpacity
                style={[
                  styles.field,
                  { backgroundColor: card, marginBottom: 24 },
                ]}
                onPress={() => setModalTipo(true)}
                activeOpacity={0.8}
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
                    style={[styles.fieldValue, { color: tipo ? text : muted }]}
                  >
                    {tipo || "Selecione o tipo"}
                  </AppText>
                  <Ionicons name="chevron-down" size={18} color={muted} />
                </View>
              </TouchableOpacity>

              {tipoMovimento === "saida" && (
                <View style={[styles.field, { backgroundColor: card }]}>
    
                  <View
                    style={[
                      styles.segment,
                      {
                        backgroundColor: surface,
                        marginBottom: 8,
                        marginTop: 4,
                      },
                    ]}
                  >
                    {CATEGORIAS_BEM.map((cat) => {
                      const ativo = categoriaBem === cat.id;
                      return (
                        <TouchableOpacity
                          key={cat.id}
                          style={[
                            styles.segmentBtn,
                            ativo && { backgroundColor: principal },
                          ]}
                          onPress={() => setCategoriaBem(cat.id)}
                          activeOpacity={0.8}
                        >
                          <AppText
                            variant="medium"
                            style={[
                              styles.segmentText,
                              { color: muted },
                              ativo && { color: "#fff" },
                            ]}
                          >
                            {cat.label}
                          </AppText>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <AppText
                    variant="regular"
                    style={[styles.categoriaExplicacaoTexto, { color: muted }]}
                  >
                    <AppText variant="bold" style={{ color: text }}>
                      {categoriaAtualInfo.label}:
                    </AppText>{" "}
                    {categoriaAtualInfo.descricao}
                  </AppText>
                </View>
              )}

              {tipo !== "Parcelada" && (
                <TouchableOpacity
                  style={[styles.field, { backgroundColor: card }]}
                  onPress={() => setShowDatePicker(true)}
                >
                  <AppText
                    variant="regular"
                    style={[styles.fieldLabel, { color: muted }]}
                  >
                    Data
                  </AppText>
                  <AppText
                    variant="medium"
                    style={[styles.fieldValue, { color: text }]}
                  >
                    {data.toLocaleDateString("pt-BR")}
                  </AppText>
                </TouchableOpacity>
              )}

              {showDatePicker && (
                <DateTimePicker
                  value={data}
                  mode="date"
                  maximumDate={new Date()}
                  display="default"
                  onChange={(e, selected) => {
                    setShowDatePicker(false);
                    if (selected) {
                      if (isDataFutura(selected)) {
                        showAlert({
                          title: "Data inválida",
                          message:
                            "Não é permitido escolher uma data superior a hoje.",
                        });
                        return;
                      }
                      setData(selected);
                      setDataPrimeiraParcela(maisUmMes(selected));
                    }
                  }}
                />
              )}

              {tipoMovimento === "saida" && (
                <TouchableOpacity
                  style={[styles.field, { backgroundColor: card }]}
                  onPress={() => setModalMinisterio(true)}
                  activeOpacity={0.8}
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
              )}

              <View style={[styles.field, { backgroundColor: card }]}>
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
                  placeholder="Descreva o registro"
                  placeholderTextColor={placeholder}
                />
              </View>

              <View style={[styles.field, { backgroundColor: card }]}>
                <AppText
                  variant="regular"
                  style={[styles.fieldLabel, { color: muted }]}
                >
                  Valor total
                </AppText>
                <TextInput
                  style={[styles.fieldInput, { color: text }]}
                  value={valorTotal}
                  onChangeText={setValorTotal}
                  keyboardType="decimal-pad"
                  placeholder="0,00"
                  placeholderTextColor={placeholder}
                />
              </View>

              {tipo === "Parcelada" && (
                <>
                  <View style={[styles.field, { backgroundColor: card }]}>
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
                      placeholderTextColor={placeholder}
                    />
                  </View>

                  <TouchableOpacity
                    style={[styles.field, { backgroundColor: card }]}
                    onPress={() => setShowDatePrimeira(true)}
                  >
                    <AppText
                      variant="regular"
                      style={[styles.fieldLabel, { color: muted }]}
                    >
                      Data primeira parcela
                    </AppText>
                    <AppText
                      variant="medium"
                      style={[styles.fieldValue, { color: text }]}
                    >
                      {dataPrimeiraParcela.toLocaleDateString("pt-BR")}
                    </AppText>
                  </TouchableOpacity>

                  {showDatePrimeira && (
                    <DateTimePicker
                      value={dataPrimeiraParcela}
                      mode="date"
                      maximumDate={new Date()}
                      display="default"
                      onChange={(e, selected) => {
                        setShowDatePrimeira(false);
                        if (selected) {
                          if (isDataFutura(selected)) {
                            showAlert({
                              title: "Data inválida",
                              message:
                                "Não é permitido escolher uma data superior a hoje.",
                            });
                            return;
                          }
                          setDataPrimeiraParcela(selected);
                        }
                      }}
                    />
                  )}

                  {previewParcela > 0 && (
                    <AppText
                      variant="regular"
                      style={[styles.hint, { color: muted }]}
                    >
                      {qtdNum}x de R$ {formatoMoeda.format(previewParcela)}
                    </AppText>
                  )}
                </>
              )}

              {tipoMovimento === "saida" && (
                <View style={[styles.field, { backgroundColor: card }]}>
                  <AppText
                    variant="regular"
                    style={[styles.fieldLabel, { color: muted }]}
                  >
                    Comprovante / Recibo (opcional - Recursos Liberados)
                  </AppText>
                  <View style={styles.reciboContainer}>
                    {reciboUri ? (
                      <View style={styles.reciboPreviewRow}>
                        <Image
                          source={{ uri: reciboUri }}
                          style={styles.reciboMini}
                        />
                        <View style={{ flex: 1, gap: 4 }}>
                          <TouchableOpacity onPress={escolherDaGaleria}>
                            <AppText
                              variant="medium"
                              style={[
                                styles.reciboAcaoText,
                                { color: principal },
                              ]}
                            >
                              Trocar foto
                            </AppText>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => setReciboUri(null)}>
                            <AppText
                              variant="medium"
                              style={[
                                styles.reciboAcaoText,
                                { color: danger },
                              ]}
                            >
                              Remover foto
                            </AppText>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={[styles.uploadBtn, { borderColor: muted }]}
                        onPress={escolherDaGaleria}
                      >
                        <Ionicons
                          name="camera-outline"
                          size={20}
                          color={principal}
                        />
                        <AppText
                          variant="medium"
                          style={[styles.uploadText, { color: text }]}
                        >
                          Adicionar foto do recibo
                        </AppText>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}

              <View
                style={[
                  styles.field,
                  { minHeight: 88, backgroundColor: card },
                ]}
              >
                <AppText
                  variant="regular"
                  style={[styles.fieldLabel, { color: muted }]}
                >
                  Observação
                </AppText>
                <TextInput
                  style={[styles.fieldInput, { color: text, minHeight: 48 }]}
                  value={observacao}
                  onChangeText={setObservacao}
                  multiline
                  placeholder="Opcional"
                  placeholderTextColor={placeholder}
                />
              </View>
            </View>

            <TouchableOpacity
              style={[styles.saveBtn, { backgroundColor: principal }]}
              onPress={salvar}
              activeOpacity={0.85}
            >
              <AppText variant="bold" style={styles.saveText}>
                Salvar
              </AppText>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>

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
            style={[styles.modalCard, { backgroundColor: card }]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.modalTitle, { color: text }]}
            >
              Tipo
            </AppText>
            <ScrollView
              style={styles.modalList}
              contentContainerStyle={styles.modalListContent}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
            >
              {listaTipos.map((item, index) => {
                const ativo = tipo === item.id;
                const ultimo = index === listaTipos.length - 1;
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[
                      styles.modalItem,
                      !ultimo && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: separator,
                      },
                    ]}
                    onPress={() => escolherTipo(item.id)}
                  >
                    <View style={styles.modalItemLeft}>
                      <AppText
                        variant="medium"
                        style={[styles.modalItemText, { color: text }]}
                      >
                        {item.id}
                      </AppText>
                      <AppText
                        variant="regular"
                        style={[styles.modalItemExemplo, { color: muted }]}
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
            </ScrollView>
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
            style={[styles.modalCard, { backgroundColor: card }]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.modalTitle, { color: text }]}
            >
              Ministério
            </AppText>
            <ScrollView
              style={styles.modalList}
              contentContainerStyle={styles.modalListContent}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
            >
              <TouchableOpacity
                style={[
                  styles.modalItem,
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
                  style={[styles.modalItemText, { color: muted }]}
                >
                  Nenhum
                </AppText>
                {!ministerio && (
                  <Ionicons name="checkmark" size={18} color={principal} />
                )}
              </TouchableOpacity>

              {MINISTERIOS.map((m, index) => {
                const ativo = ministerio === m;
                const ultimo = index === MINISTERIOS.length - 1;
                return (
                  <TouchableOpacity
                    key={m}
                    style={[
                      styles.modalItem,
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
                      style={[styles.modalItemText, { color: text }]}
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
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 14 },
  content: { paddingTop: 12, paddingBottom: 120 },
  segment: {
    flexDirection: "row",
    borderRadius: 16,
    padding: 4,
    marginBottom: 14,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: "center",
  },
  segmentText: { fontSize: 13 },
  categoriaExplicacaoTexto: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  section: { marginBottom: 18 },
  sectionTitle: {
    fontSize: 13,
    marginBottom: 10,
    marginLeft: 2,
  },
  selectCard: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1.5,
  },
  selectIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  selectTitle: { fontSize: 14 },
  selectSub: { fontSize: 12, marginTop: 2 },
  hint: {
    fontSize: 13,
    marginTop: 4,
    marginBottom: 8,
  },
  empty: { fontSize: 13 },
  field: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
  },
  fieldLabel: { fontSize: 11, marginBottom: 4 },
  fieldRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  fieldValue: { fontSize: 15, flex: 1 },
  fieldInput: { fontSize: 15, padding: 0 },
  reciboContainer: { marginTop: 4 },
  uploadBtn: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: "dashed",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  uploadText: { fontSize: 14 },
  reciboPreviewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 4,
  },
  reciboMini: { width: 48, height: 60, borderRadius: 8, backgroundColor: "#eee" },
  reciboAcaoText: { fontSize: 13 },
  saveBtn: {
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  saveText: { color: "#fff", fontSize: 16 },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 400,
    borderRadius: 20,
    padding: 16,
    maxHeight: "80%",
  },
  modalTitle: { fontSize: 17, marginBottom: 8 },
  modalList: { maxHeight: 360 },
  modalListContent: { paddingBottom: 4 },
  modalItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 4,
    gap: 12,
  },
  modalItemLeft: { flex: 1, paddingRight: 8 },
  modalItemText: { fontSize: 15 },
  modalItemExemplo: {
    marginTop: 3,
    fontSize: 12,
    lineHeight: 16,
  },
});