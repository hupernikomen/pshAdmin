/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Cadastro de Novos Lançamentos (Entradas e Saídas).
 * - Permite registrar dízimos, ofertas, despesas fixas, avulsas ou compras parceladas.
 * - Classifica saídas como "consumo" (padrão) ou "duravel" para análises de projeção via Picker.
 * - Suporta forma de recebimento (Pix ou Espécie) nas entradas, vinculação de ministérios,
 *   seleção de caixinhas elegíveis via Picker após o valor e upload de recibos.
 * - Trata preenchimento automático caso o lançamento venha de uma projeção de gastos.
 */
import { useState, useEffect, useMemo, useRef } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Image,
  Platform,
  KeyboardAvoidingView,
  Keyboard,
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
import AppTextInput from "../componentes/AppTextInput";
import AppPicker from "../componentes/AppPicker";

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
  { id: "Vendas", exemplo: "Lanches, Materiais, etc" },
  { id: "Outros", exemplo: "Doações, etc." },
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

const FORMAS_RECEBIMENTO = [
  { id: "Pix", label: "Pix", descricao: "Transferência ou chave Pix" },
  { id: "Espécie", label: "Espécie", descricao: "Dinheiro vivo em cédulas/moedas" },
];

function normalizarMinisterioOpcao(valorMinisterio) {
  const bruto = String(valorMinisterio || "").trim();
  if (!bruto) return "";
  const match = (MINISTERIOS || []).find(
    (m) => String(m).trim().toLowerCase() === bruto.toLowerCase()
  );
  return match || bruto;
}

function formatarValorParaInput(valorBruto) {
  if (valorBruto === null || valorBruto === undefined || valorBruto === "") {
    return "";
  }
  const num =
    typeof valorBruto === "number" ? valorBruto : parseNumero(valorBruto);
  if (!Number.isFinite(num) || num <= 0) return "";
  return Number(num).toFixed(2).replace(".", ",");
}

export default function Registro() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const route = useRoute();
  const scrollViewRef = useRef(null);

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
  const muted = colors.muted || (dark ? "#9aa0a6" : "#adb0b6ff");
  const card = colors.card;
  const bg = colors.background;
  const placeholder = dark ? "#656565ff" : "#b7babcff";
  const danger = colors.negativo || "#C62828";

  const [tipoMovimento, setTipoMovimento] = useState(null);
  const [tipo, setTipo] = useState(null);
  const [formaRecebimento, setFormaRecebimento] = useState(null);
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

  const [veioDaProjecao, setVeioDaProjecao] = useState(false);
  const [projecaoId, setProjecaoId] = useState(null);

  useEffect(() => {
    const gasto = route.params?.preencherGasto;
    if (gasto) {
      const mov = gasto.tipoMovimento || "saida";
      setTipoMovimento(mov);
      setTipo(gasto.tipo || (mov === "saida" ? "Avulsa" : null));
      setCategoriaBem(gasto.categoriaBem === "duravel" ? "duravel" : "consumo");
      setDescricao(gasto.descricao || "");
      setMinisterio(normalizarMinisterioOpcao(gasto.ministerio));
      setObservacao(gasto.observacao || "");

      const valorRecebido =
        gasto.valor ?? gasto.valorPrevisto ?? gasto.valorTotal ?? "";
      const valorFormatado = formatarValorParaInput(valorRecebido);
      if (valorFormatado) {
        setValorTotal(valorFormatado);
      }

      if (gasto.quantidadeParcelas) {
        setQtdParcelas(String(gasto.quantidadeParcelas));
      }

      if (gasto.data) {
        const dt = new Date(Number(gasto.data) || gasto.data);
        if (!Number.isNaN(dt.getTime())) {
          setData(isDataFutura(dt) ? new Date() : dt);
        } else {
          setData(new Date());
        }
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

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const sub = Keyboard.addListener(showEvent, () => {
      requestAnimationFrame(() => {
        setTimeout(() => {
          scrollViewRef.current?.scrollToEnd({ animated: true });
        }, 80);
      });
    });

    return () => sub.remove();
  }, []);

  const listaTipos = tipoMovimento === "entrada" ? TIPOS_ENTRADA : TIPOS_SAIDA;
  const igrejaId = getIgrejaId?.() || igrejaAtiva?.id || null;

  const opcoesMinisterio = useMemo(() => {
    const base = [...(MINISTERIOS || [])];
    if (ministerio && !base.includes(ministerio)) {
      base.unshift(ministerio);
    }
    return base.map((m) => ({
      label: m,
      value: m,
    }));
  }, [ministerio]);

  const qtdNum = parseInt(qtdParcelas, 10) || 0;
  const totalNum = parseNumero(valorTotal);
  const previewParcela =
    tipo === "Parcelada" && qtdNum > 0 && totalNum > 0
      ? arred(totalNum / qtdNum)
      : 0;

  const valorReferenciaCaixinha = useMemo(() => {
    if (tipo === "Parcelada") {
      return previewParcela > 0 ? previewParcela : 0;
    }
    return totalNum > 0 ? totalNum : 0;
  }, [tipo, previewParcela, totalNum]);

  const caixinhasElegiveis = useMemo(() => {
    if (tipoMovimento !== "saida" || !(valorReferenciaCaixinha > 0)) {
      return [];
    }
    return (caixinhas || []).filter((c) => {
      const saldo = Number(c.valor) || 0;
      return saldo > 0 && saldo + 0.001 >= valorReferenciaCaixinha;
    });
  }, [caixinhas, tipoMovimento, valorReferenciaCaixinha]);

  const mostrarPickerCaixinha =
    tipoMovimento === "saida" &&
    valorReferenciaCaixinha > 0 &&
    caixinhasElegiveis.length > 0;

  useEffect(() => {
    if (!tipoMovimento) return;

    if (tipoMovimento !== "entrada") {
      setFormaRecebimento(null);
    }

    if (tipoMovimento !== "saida") {
      setOrigemPagamento("geral");
      setCaixinhaId(null);
      setMinisterio("");
      setCategoriaBem("consumo");
      return;
    }

    if (!mostrarPickerCaixinha) {
      setOrigemPagamento("geral");
      setCaixinhaId(null);
      return;
    }

    if (caixinhaId) {
      const aindaElegivel = caixinhasElegiveis.some((c) => c.id === caixinhaId);
      if (!aindaElegivel) {
        setCaixinhaId(null);
        setOrigemPagamento("geral");
      }
    }
  }, [tipoMovimento, mostrarPickerCaixinha, caixinhaId, caixinhasElegiveis]);

  function escolherTipo(t) {
    setTipo(t);
    if (t === "Parcelada") {
      if (!qtdParcelas) setQtdParcelas("2");
      setDataPrimeiraParcela(maisUmMes(data));
    }
  }

  function valorPagoNaCriacao(total) {
    if (tipo === "Parcelada") return 0;
    if (isDataFutura(data)) return 0;
    return total;
  }

  function calcularSaldoAposRegistro({ movimento, valorEfetivo }) {
    const saldoAtual = Number(saldoDisponivel) || 0;
    const delta = Number(valorEfetivo) || 0;
    if (movimento === "entrada") {
      return arred(saldoAtual + delta);
    }
    if (origemPagamento === "caixinha" && caixinhaId) {
      return arred(saldoAtual);
    }
    return arred(saldoAtual - delta);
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
        quality: 0.3,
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

    if (origemPagamento === "geral" || !caixinhaId) {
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

    const cx = caixinhasElegiveis.find((c) => c.id === caixinhaId);
    if (!cx) {
      showAlert({
        title: "Caixinha indisponível",
        message:
          "A caixinha selecionada não possui saldo suficiente para este pagamento.",
      });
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

    const caixinhaSel = caixinhasElegiveis.find((c) => c.id === caixinhaId);
    const origemEfetiva = caixinhaSel ? "caixinha" : "geral";
    const caixinhaIdEfetivo = caixinhaSel ? caixinhaSel.id : null;
    const caixinhaNomeEfetivo = caixinhaSel ? caixinhaSel.nome || null : null;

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
          origemPagamento: origemEfetiva,
          caixinhaId: caixinhaIdEfetivo,
          caixinhaNome: caixinhaNomeEfetivo,
        });

        const reciboUrlCloud = reciboUri
          ? await salvarImagemNoStorage(reciboUri, igrejaId)
          : null;

        const saldoApos = calcularSaldoAposRegistro({
          movimento: "saida",
          valorEfetivo: montado.valorPagoTotal,
        });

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
          saldoAposRegistro: saldoApos,
          status: montado.status,
          origemPagamento: origemEfetiva,
          caixinhaId: caixinhaIdEfetivo,
          caixinhaNome: caixinhaNomeEfetivo,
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

      const saldoApos = calcularSaldoAposRegistro({
        movimento: tipoMovimento,
        valorEfetivo: parcial,
      });

      const base = {
        igrejaId,
        idUsuario: uid,
        tipoMovimento,
        tipo,
        data: inicioDoDia(data),
        descricao: descricao.trim(),
        valorTotal: valor,
        observacao: observacao.trim(),
        reciboUrl: reciboUrlCloud,
        saldoAposRegistro: saldoApos,
        status: parcial >= valor ? "quitada" : "aberta",
        veioDaProjecao,
        projecaoId,
        reg: Date.now(),
        createdAt: Date.now(),
      };

      if (tipoMovimento === "entrada") {
        base.formaRecebimento = formaRecebimento || null;
        base.valoresRecebidos =
          parcial > 0
            ? [
                {
                  valor: parcial,
                  data: inicioDoDia(data),
                  id: Date.now().toString(),
                  formaRecebimento: formaRecebimento || null,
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
                  origemPagamento: origemEfetiva,
                  caixinhaId: caixinhaIdEfetivo,
                  caixinhaNome: caixinhaNomeEfetivo,
                },
              ]
            : [];
        base.valorPagoTotal = parcial;
        base.quantidadeParcelas = 1;
        base.origemPagamento = origemEfetiva;
        base.caixinhaId = caixinhaIdEfetivo;
        base.caixinhaNome = caixinhaNomeEfetivo;
        base.ministerio = ministerio || null;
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

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: bg }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
    >
      <ScrollView
        ref={scrollViewRef}
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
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
            <View style={styles.section}>
              <AppPicker
                label="Tipo"
                value={tipo}
                placeholder="Selecione o tipo"
                options={listaTipos.map((item) => ({
                  label: item.id,
                  value: item.id,
                  description: item.exemplo,
                }))}
                onChange={(val) => escolherTipo(val)}
              />

              {tipoMovimento === "entrada" && (
                <AppPicker
                  label="Forma de recebimento"
                  value={formaRecebimento}
                  placeholder="Selecione Pix ou Espécie"
                  clearLabel="Não informada"
                  options={FORMAS_RECEBIMENTO.map((forma) => ({
                    label: forma.label,
                    value: forma.id,
                    description: forma.descricao,
                  }))}
                  onChange={(val) => setFormaRecebimento(val)}
                />
              )}

              {tipoMovimento === "saida" && (
                <AppPicker
                  label="Natureza do item"
                  value={categoriaBem}
                  options={CATEGORIAS_BEM.map((cat) => ({
                    label: cat.label,
                    value: cat.id,
                    description: cat.descricao,
                  }))}
                  onChange={(val) => setCategoriaBem(val)}
                />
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
                <AppPicker
                  label="Ministério (opcional)"
                  value={ministerio || null}
                  placeholder="Selecione o ministério"
                  clearLabel="Nenhum"
                  options={opcoesMinisterio}
                  onChange={(val) => setMinisterio(val || "")}
                />
              )}

              <AppTextInput
                label="Descrição"
                value={descricao}
                onChangeText={setDescricao}
                placeholder="Descreva o registro"
                placeholderTextColor={placeholder}
              />

              <AppTextInput
                label="Valor total"
                value={valorTotal}
                onChangeText={setValorTotal}
                keyboardType="decimal-pad"
                placeholder="0,00"
                placeholderTextColor={placeholder}
                onFocus={() => {
                  setTimeout(() => {
                    scrollViewRef.current?.scrollToEnd({ animated: true });
                  }, 150);
                }}
              />

              {tipo === "Parcelada" && (
                <>
                  <AppTextInput
                    label="Quantidade de parcelas"
                    value={qtdParcelas}
                    onChangeText={setQtdParcelas}
                    keyboardType="number-pad"
                    placeholder="2"
                    placeholderTextColor={placeholder}
                    onFocus={() => {
                      setTimeout(() => {
                        scrollViewRef.current?.scrollToEnd({ animated: true });
                      }, 150);
                    }}
                  />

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

              {mostrarPickerCaixinha && (
                <AppPicker
                  label="Caixinha de origem (opcional)"
                  value={caixinhaId}
                  placeholder="Pagar com caixinha (opcional)"
                  clearLabel="Nenhuma (usar caixa livre)"
                  options={caixinhasElegiveis.map((cx) => ({
                    label: cx.nome,
                    value: cx.id,
                    subtitle: `Saldo disponível: R$ ${formatoMoeda.format(
                      cx.valor || 0
                    )}`,
                  }))}
                  onChange={(val) => {
                    setCaixinhaId(val);
                    setOrigemPagamento(val ? "caixinha" : "geral");
                  }}
                />
              )}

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
                            style={[styles.reciboAcaoText, { color: danger }]}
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

              <AppTextInput
                label="Observação"
                value={observacao}
                onChangeText={setObservacao}
                multiline
                placeholder="Opcional"
                placeholderTextColor={placeholder}
                onFocus={() => {
                  requestAnimationFrame(() => {
                    setTimeout(() => {
                      scrollViewRef.current?.scrollToEnd({ animated: true });
                    }, 220);
                  });
                }}
              />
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
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 14 },
  content: { paddingTop: 12, paddingBottom: 200 },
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
  hint: {
    fontSize: 13,
    marginTop: 4,
    marginBottom: 8,
  },
  field: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
  },
  fieldLabel: { fontSize: 11, marginBottom: 4 },
  fieldValue: { fontSize: 15 },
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
});