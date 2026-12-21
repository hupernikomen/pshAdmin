/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Edição e Exclusão de Registros Financeiros.
 * - Permite editar condição de pagamento (À vista/Parcelado) ou tipo (entradas),
 *   natureza da despesa (Consumo/Durável/Fixa em saídas), data, ministério,
 *   descrição, valor total, recibo (em saídas) e observações dentro da janela permitida.
 * - Só os últimos 3 registros (PLAN_CONFIG.ULTIMOS_REGISTROS_EDITAVEIS) podem
 *   ser editados/excluídos, e só dentro de 48 horas (PLAN_CONFIG.TEMPO_EDICAO_RG)
 *   — regras verificadas aqui em carregar(), salvar() e confirmarExcluir(),
 *   para não bastar abrir a tela direto com qualquer id (correções 6 e 12).
 * - Trata o recálculo automático de parcelas e alinhamento de datas em pagamentos parciais.
 * - Valores pagos/recebidos nunca são reescritos pela edição do total: só o pagamento único que é o total muda junto; parcelas pagas mantêm valor e data, e o total pago é a soma real dos pagamentos (correção 8).
 * - Gerencia a exclusão segura do registro, incluindo estorno de valores para caixinhas e remoção de recibos na nuvem.
 */
import { useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Image,
  Platform,
  Modal,
  Pressable,
  KeyboardAvoidingView,
} from "react-native";
import { useNavigation, useRoute, useTheme } from "@react-navigation/native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { launchImageLibrary } from "react-native-image-picker";
import Ionicons from "react-native-vector-icons/Ionicons";
import {
  doc,
  getDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  collection,
} from "firebase/firestore";
import { db } from "../firebaseConnection";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import AppText from "../componentes/AppText";
// CORREÇÕES 6 e 12 — regras de edição num único lugar (registroEdit.js):
// `podeEditarRegistro()` é a única trava de tempo (48h, do appConfig) e
// `estaEntreUltimosEditaveis()` é a única regra dos últimos N registros
// (3, do appConfig). Nada de import quebrado nem de
// constante local de prazo.
import {
  podeEditarRegistro,
  estaEntreUltimosEditaveis,
  getPrazoEdicaoHoras,
  getQuantidadeUltimosEditaveis,
} from "../utils/registroEdit";
import { montarLinhasHistorico } from "../services/transactions_srv";
import { classificarCategoriaDespesa } from "../domain/categoriaDespesaRegras";
import { MINISTERIOS } from "../constants/ministerios";

// 👈 Importando os hooks especializados
import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";

// 👈 Importando serviços isolados
import {
  parseNumero,
  tsParaDate,
  formatarData,
  alinharParcelasPagas,
  recalcularParcelas,
  ajustarListaPagamentos,
  somarValoresLista,
  somarParcelasPagas,
  simularSaldoLivreAposEdicao,
  devolverParaCaixinhas,
  removerReciboDoStorage,
  montarDevolucoesCaixinha,
} from "../services/editarRegistroService";
import { salvarImagemNoStorage } from "../services/registroService";

const TIPOS_ENTRADA = [
  { id: "Dízimo", exemplo: "" },
  { id: "Oferta", exemplo: "Oferta de culto, oferta alçada, etc." },
  { id: "Campanhas", exemplo: "Campanha de construção, arrecadações, etc." },
  { id: "Vendas", exemplo: "Lanches, Materiais, etc" },
  { id: "Outros", exemplo: "Doações, etc." },
];

const CONDICOES_PAGAMENTO = [
  {
    id: "À vista",
    label: "À vista",
    exemplo: "Pagamento único realizado na data do lançamento.",
  },
  {
    id: "Parcelado",
    label: "Parcelado",
    exemplo: "Compras no cartão ou acordos divididos em parcelas.",
  },
];

const NATUREZAS_DESPESA = [
  {
    id: "consumo",
    label: "Consumo",
    descricao: "Itens de circulação rápida e uso recorrente no dia a dia.",
  },
  {
    id: "duravel",
    label: "Durável",
    descricao: "Bens que duram anos; não entram na base de consumo da projeção.",
  },
  {
    id: "fixa",
    label: "Fixa",
    descricao:
      "Despesa mensal contínua (energia, água, internet, aluguel, prebenda).",
  },
];

function normalizarCondicaoSaidaParaTela(tipoBanco) {
  if (tipoBanco === "Parcelado" || tipoBanco === "Parcelada") {
    return "Parcelado";
  }
  return "À vista";
}

export default function EditarRegistro() {
  const { id } = useRoute().params || {};
  const navigation = useNavigation();
  const { colors, dark } = useTheme();
  const { showAlert } = useAppAlert();

  // 👈 Consumindo do FinanceiroContext
  const financeiroCtx = useFinanceiro();
  const {
    HistoricoMovimentos,
    ResumoFinanceiro,
    CarregarDespesasFixas,
    formatoMoeda,
    CarregarCaixinhas,
    DepositarNaCaixinha,
  } = financeiroCtx;

  // 👈 Consumindo do IgrejaContext
  const { getIgrejaId, igrejaAtiva, podeEditarFinanceiro } = useIgreja();

  const [load, setLoad] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [item, setItem] = useState(null);

  const [tipo, setTipo] = useState("");
  const [categoriaBem, setCategoriaBem] = useState("consumo");
  const [ministerio, setMinisterio] = useState("");
  const [descricao, setDescricao] = useState("");
  const [observacao, setObservacao] = useState("");
  const [valorTotal, setValorTotal] = useState("");
  const [data, setData] = useState(new Date());
  const [showDate, setShowDate] = useState(false);

  const [reciboAtualUrl, setReciboAtualUrl] = useState(null);
  const [novoReciboUri, setNovoReciboUri] = useState(null);
  const [removerReciboMarcado, setRemoverReciboMarcado] = useState(false);

  const [modalTipo, setModalTipo] = useState(false);
  const [modalMinisterio, setModalMinisterio] = useState(false);

  const igrejaId = getIgrejaId?.() || igrejaAtiva?.id || null;
  const podeEditar = podeEditarFinanceiro?.() !== false;

  const principal = colors.principal || colors.primary;
  const text = colors.text;
  const muted = colors.muted || "#9aa0a6";
  const card = colors.card;
  const bg = colors.background;
  const surface = dark ? "#2a2a2a" : "#f4f5f7";
  const separator = dark ? "#3a3a3a" : "#ececec";
  const placeholder = muted;
  const deleteBorder = dark ? "#5c2b2b" : "#ffcdd2";
  const deleteTextColor = dark ? "#E57373" : "#C62828";
  const deleteBg = dark ? "#2a1a1a" : card;

  useEffect(() => {
    carregar();
  }, [id, igrejaId]);

  // Verifica as duas regras de edição (correções 6 e 12) para um
  // documento de registro: prazo de tempo (48h) e últimos N registros
  // (3). A lista é recarregada do Firestore para a verificação não
  // depender de dados em cache. Se a leitura da lista falhar e vier
  // vazia, a regra dos últimos N não é aplicada — a trava de tempo
  // continua valendo (não se bloqueia o usuário por falha de leitura).
  async function verificarRegrasEdicao(docRegistro) {
    if (!podeEditarRegistro(docRegistro)) {
      return {
        ok: false,
        titulo: "Edição bloqueada",
        mensagem: `O prazo de ${getPrazoEdicaoHoras()} horas para edição encerrou.`,
      };
    }

    const lista = (await HistoricoMovimentos()) || [];
    if (lista.length > 0) {
      const linhas = montarLinhasHistorico(lista, false, false, false);
      if (
        !estaEntreUltimosEditaveis(
          docRegistro.id,
          linhas,
          getQuantidadeUltimosEditaveis()
        )
      ) {
        return {
          ok: false,
          titulo: "Edição bloqueada",
          mensagem: `Somente os últimos ${getQuantidadeUltimosEditaveis()} registros podem ser editados.`,
        };
      }
    }

    return { ok: true };
  }

  async function carregar() {
    try {
      setLoad(true);

      if (!podeEditar) {
        showAlert({
          title: "Somente leitura",
          message: "Seu perfil não permite editar registros.",
        });
        navigation.goBack();
        return;
      }

      if (!id) {
        showAlert({ title: "Erro", message: "Registro inválido." });
        navigation.goBack();
        return;
      }

      const snap = await getDoc(doc(db, "registros", id));
      if (!snap.exists()) {
        showAlert({ title: "Erro", message: "Registro não encontrado." });
        navigation.goBack();
        return;
      }

      const dataDoc = { id: snap.id, ...snap.data() };

      if (igrejaId && dataDoc.igrejaId && dataDoc.igrejaId !== igrejaId) {
        showAlert({
          title: "Acesso negado",
          message: "Este registro não pertence à igreja selecionada.",
        });
        navigation.goBack();
        return;
      }

      // Correções 6 e 12: trava de tempo (48h) + últimos 3 registros.
      // Sem essas verificações, abrir a tela direto com qualquer id
      // permitiria editar — a lista sozinha não basta como proteção.
      const bloqueio = await verificarRegrasEdicao(dataDoc);
      if (!bloqueio.ok) {
        showAlert({ title: bloqueio.titulo, message: bloqueio.mensagem });
        navigation.goBack();
        return;
      }

      setItem(dataDoc);
      setTipo(
        dataDoc.tipoMovimento === "saida"
          ? normalizarCondicaoSaidaParaTela(dataDoc.tipo)
          : dataDoc.tipo || ""
      );
      // Correção 21: classificação canônica (antes normalizarNaturezaBanco local).
      setCategoriaBem(classificarCategoriaDespesa(dataDoc) ?? "consumo");
      setMinisterio(dataDoc.ministerio || "");
      setDescricao(dataDoc.descricao || "");
      setObservacao(dataDoc.observacao || "");
      setValorTotal(String(dataDoc.valorTotal ?? "").replace(".", ","));
      setData(tsParaDate(dataDoc.data || dataDoc.createdAt || dataDoc.reg));
      setReciboAtualUrl(dataDoc.reciboUrl || null);
      setNovoReciboUri(null);
      setRemoverReciboMarcado(false);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: "Não foi possível carregar o registro.",
      });
      navigation.goBack();
    } finally {
      setLoad(false);
    }
  }

  function onChangeData(event, selected) {
    if (Platform.OS === "android") setShowDate(false);
    if (event?.type === "dismissed") return;
    if (selected) {
      if (item?.veioDaProjecao) {
        const hoje = new Date();
        hoje.setHours(23, 59, 59, 999);
        if (selected.getTime() > hoje.getTime()) {
          showAlert({
            title: "Data inválida",
            message:
              "Não é permitido definir uma data futura para gastos vindos da projeção.",
          });
          return;
        }
      }
      setData(selected);
    }
  }

  async function escolherDaGaleria() {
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
      setNovoReciboUri(asset.uri);
      setRemoverReciboMarcado(false);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: "Não foi possível abrir a galeria.",
      });
    }
  }

  async function salvar() {
    if (!item) return;

    if (!podeEditar) {
      showAlert({
        title: "Somente leitura",
        message: "Seu perfil não permite editar registros.",
      });
      return;
    }

    if (igrejaId && item.igrejaId && item.igrejaId !== igrejaId) {
      showAlert({
        title: "Acesso negado",
        message: "Este registro não pertence à igreja selecionada.",
      });
      return;
    }

    // Correções 6 e 12: revalida prazo (48h) e últimos 3 registros
    // antes de salvar — a lista pode ter mudado desde que a tela abriu.
    const bloqueioSalvar = await verificarRegrasEdicao(item);
    if (!bloqueioSalvar.ok) {
      showAlert({
        title: bloqueioSalvar.titulo,
        message: bloqueioSalvar.mensagem,
      });
      return;
    }

    const novoTotal = parseNumero(valorTotal);
    if (!tipo.trim()) {
      showAlert({
        title: "Atenção",
        message:
          item.tipoMovimento === "saida"
            ? "Selecione a condição de pagamento."
            : "Selecione o tipo.",
      });
      return;
    }
    if (!descricao.trim()) {
      showAlert({ title: "Atenção", message: "Informe a descrição." });
      return;
    }
    if (novoTotal <= 0) {
      showAlert({
        title: "Atenção",
        message: "Informe um valor total válido.",
      });
      return;
    }
    if (!data || Number.isNaN(data.getTime())) {
      showAlert({ title: "Atenção", message: "Informe uma data válida." });
      return;
    }

    if (item?.veioDaProjecao) {
      const hoje = new Date();
      hoje.setHours(23, 59, 59, 999);
      if (data.getTime() > hoje.getTime()) {
        showAlert({
          title: "Data inválida",
          message: "A data não pode ser superior a hoje para este lançamento.",
        });
        return;
      }
    }

    const valorAnterior = Number(item.valorTotal || 0) || 0;
    const pagoAtual =
      Number(item.valorPagoTotal || item.valorRecebidoTotal || 0) || 0;

    // CORREÇÃO 8 — o já pago é o MAIOR entre as três visões do mesmo
    // dinheiro (campo do registro, soma da lista de pagamentos e soma
    // das parcelas pagas): se os dados divergirem por uma edição
    // antiga, a trava usa o valor mais conservador. O total novo
    // nunca pode ficar abaixo do já pago.
    const listaPagamentos =
      item.tipoMovimento === "entrada"
        ? item.valoresRecebidos
        : item.valoresPagos;
    const somaListaPagamentos = somarValoresLista(listaPagamentos);
    const somaParcelasPagas = somarParcelasPagas(item.parcelas);
    const jaPago = Math.max(
      pagoAtual,
      somaListaPagamentos,
      somaParcelasPagas
    );

    // Único caso em que editar o total edita um pagamento: registro
    // sem parcelas, com um só pagamento que cobre o total antigo —
    // essa entrada É o total. Em qualquer outro caso (parcial, vários
    // pagamentos ou parcelado), os pagamentos feitos mantêm o valor.
    const ehPagamentoUnicoTotal =
      valorAnterior > 0 &&
      (!item.parcelas || item.parcelas.length === 0) &&
      Array.isArray(listaPagamentos) &&
      listaPagamentos.length === 1 &&
      somaListaPagamentos >= valorAnterior * 0.99;

    const novoValorEfetivo = ehPagamentoUnicoTotal ? novoTotal : jaPago;

    if (novoTotal < novoValorEfetivo) {
      showAlert({
        title: "Atenção",
        message: `O total não pode ser menor que o já pago/recebido (R$ ${formatoMoeda.format(
          novoValorEfetivo
        )}).`,
      });
      return;
    }

    const simulacaoSaldo = simularSaldoLivreAposEdicao(
      financeiroCtx,
      item,
      valorAnterior,
      novoTotal
    );

    if (simulacaoSaldo.conhecido && simulacaoSaldo.saldoProjetado < 0) {
      showAlert({
        title: "Saldo livre insuficiente",
        message: `O novo valor deixaria o saldo livre negativo (R$ ${formatoMoeda.format(
          simulacaoSaldo.saldoProjetado
        )}). Edição não permitida.`,
      });
      return;
    }

    setSalvando(true);
    try {
      const dataAntiga = Number(item.data || 0);
      const dataNova = data.getTime();
      const status = novoTotal <= novoValorEfetivo ? "quitada" : "aberta";
      // Correção 21: classificação canônica no lugar da cópia local.
      // O estado do picker só assume "consumo" | "duravel" | "fixa",
      // então o resultado é o mesmo de antes.
      const categoriaFinal =
        classificarCategoriaDespesa({ tipoMovimento: "saida", categoriaBem }) ??
        "consumo";
      const ehDespesaFixa = categoriaFinal === "fixa";

      let reciboUrlFinal = reciboAtualUrl || null;
      if (novoReciboUri) {
        const alvoIgreja = item.igrejaId || igrejaId;
        if (reciboAtualUrl) {
          await removerReciboDoStorage(reciboAtualUrl);
        }
        reciboUrlFinal = alvoIgreja
          ? await salvarImagemNoStorage(novoReciboUri, alvoIgreja)
          : novoReciboUri;
      } else if (removerReciboMarcado) {
        if (reciboAtualUrl) {
          await removerReciboDoStorage(reciboAtualUrl);
        }
        reciboUrlFinal = null;
      }

      const patch = {
        tipo: tipo.trim(),
        descricao: descricao.trim(),
        observacao: (observacao || "").trim(),
        valorTotal: novoTotal,
        data: dataNova,
        status,
        atualizadoEm: Date.now(),
      };

      // CORREÇÃO 8 — um único caminho produz a lista final de
      // pagamentos/recebimentos e o total pago/recebido (a soma real
      // da lista). Pagamentos já feitos mantêm o valor; só o
      // pagamento único que é o total é reescrito com o novo total.
      // Antes, dois trechos se contradiziam: um sobrescrevia o
      // primeiro pagamento com o novo total e outro descartava essa
      // alteração — e o total era atribuído direto ao novo total,
      // mesmo com o registro só parcialmente pago.
      if (item.tipoMovimento === "entrada") {
        const ajusteRecebidos = ajustarListaPagamentos(
          item.valoresRecebidos,
          { dataAntiga, dataNova, novoTotal, ehPagamentoUnicoTotal }
        );
        if (
          Array.isArray(item.valoresRecebidos) &&
          item.valoresRecebidos.length > 0
        ) {
          patch.valoresRecebidos = ajusteRecebidos.lista;
        }
        patch.valorRecebidoTotal = ajusteRecebidos.total;
      } else if (item.tipoMovimento === "saida") {
        const condicaoFinal =
          tipo.trim() === "Parcelado" ? "Parcelado" : "À vista";
        patch.tipo = condicaoFinal;
        patch.condicaoPagamento = condicaoFinal;
        patch.categoriaBem = categoriaFinal;
        patch.despesaFixa = ehDespesaFixa;
        patch.ministerio = ministerio || null;
        patch.reciboUrl = reciboUrlFinal;

        const ajustePagos = ajustarListaPagamentos(item.valoresPagos, {
          dataAntiga,
          dataNova,
          novoTotal,
          ehPagamentoUnicoTotal,
        });
        if (Array.isArray(item.valoresPagos) && item.valoresPagos.length > 0) {
          patch.valoresPagos = ajustePagos.lista;
        }
        patch.valorPagoTotal = ajustePagos.total;
      }

      if (Array.isArray(item.parcelas) && item.parcelas.length > 0) {
        patch.parcelas = recalcularParcelas(item.parcelas, novoTotal);
        patch.parcelas = alinharParcelasPagas(
          patch.parcelas,
          dataAntiga,
          dataNova
        );
      }

      await updateDoc(doc(db, "registros", item.id), patch);

      if (item.projecaoId) {
        try {
          await deleteDoc(doc(db, "gastosProjetados", item.projecaoId));
        } catch (eProj) {
          console.log("Erro ao remover gasto projetado associado:", eProj);
        }
      }

      const listaAtualizada = await HistoricoMovimentos();
      await Promise.all([
        ResumoFinanceiro?.(),
        CarregarDespesasFixas?.(listaAtualizada),
      ]);
      navigation.goBack();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar.",
      });
    } finally {
      setSalvando(false);
    }
  }

  async function confirmarExcluir() {
    if (!item || !podeEditar) return;

    // Correções 6 e 12: a exclusão segue as mesmas regras da edição
    // (prazo de 48h + últimos 3 registros).
    const bloqueioExcluir = await verificarRegrasEdicao(item);
    if (!bloqueioExcluir.ok) {
      showAlert({
        title: bloqueioExcluir.titulo,
        message: bloqueioExcluir.mensagem,
      });
      return;
    }

    const devolucoes =
      typeof montarDevolucoesCaixinha === "function"
        ? montarDevolucoesCaixinha(item)
        : new Map();
    let extra = "";
    if (devolucoes.size > 0) {
      const totalDev = [...devolucoes.values()].reduce((a, b) => a + b, 0);
      extra = `\n\nValores pagos com caixinha (R$ ${formatoMoeda.format(
        totalDev
      )}) serão devolvidos às caixinhas.`;
    }

    showAlert({
      title: "Excluir registro",
      message: `Tem certeza? O lançamento será removido e o saldo será recalculado.${extra}`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: excluir,
        },
      ],
    });
  }

  async function excluir() {
    if (!item) return;

    setExcluindo(true);
    try {
      await devolverParaCaixinhas(item, DepositarNaCaixinha);

      if (item.reciboUrl) {
        await removerReciboDoStorage(item.reciboUrl);
      }

      try {
        const { id: _id, ...resto } = item;
        await addDoc(collection(db, "lixeira"), {
          ...resto,
          registroIdOriginal: item.id,
          dataexclusao: Date.now(),
          igrejaId: item.igrejaId || igrejaId || null,
          idUsuario: item.idUsuario || null,
        });
      } catch (eLixo) {
        console.log("Aviso lixeira:", eLixo);
      }

      await deleteDoc(doc(db, "registros", item.id));

      const listaAtualizada = await HistoricoMovimentos();
      await Promise.all([
        ResumoFinanceiro?.(),
        CarregarDespesasFixas?.(listaAtualizada),
        CarregarCaixinhas?.(),
      ]);

      showAlert({
        title: "Excluído",
        message:
          "Registro removido, saldo atualizado e recibo limpo da nuvem.",
      });
      navigation.goBack();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível excluir.",
      });
    } finally {
      setExcluindo(false);
    }
  }

  if (load) return <Load />;

  const ocupado = salvando || excluindo;
  const isSaida = item?.tipoMovimento === "saida";
  const listaTipos = isSaida ? CONDICOES_PAGAMENTO : TIPOS_ENTRADA;
  const categoriaAtualInfo =
    NATUREZAS_DESPESA.find((c) => c.id === categoriaBem) ||
    NATUREZAS_DESPESA[0];
  const fotoExibida =
    novoReciboUri || (!removerReciboMarcado ? reciboAtualUrl : null);

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: bg }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 100 : 0}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="always"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        automaticallyAdjustKeyboardInsets
      >
        <TouchableOpacity
          style={[styles.field, { backgroundColor: card }]}
          onPress={() => !ocupado && setModalTipo(true)}
          activeOpacity={0.8}
          disabled={ocupado}
        >
          <Text style={[styles.label, { color: muted }]}>
            {isSaida ? "Condição de pagamento" : "Tipo"}
          </Text>
          <View style={styles.fieldRow}>
            <Text
              style={[styles.input, { color: tipo ? text : muted, flex: 1 }]}
            >
              {tipo ||
                (isSaida
                  ? "Selecione À vista ou Parcelado"
                  : "Selecione o tipo")}
            </Text>
            <Ionicons name="chevron-down" size={18} color={muted} />
          </View>
        </TouchableOpacity>

        {isSaida && (
          <View style={[styles.field, { backgroundColor: card }]}>
            <Text style={[styles.label, { color: muted }]}>
              Natureza da despesa
            </Text>
            <View
              style={[
                styles.segment,
                { backgroundColor: surface, marginTop: 2, marginBottom: 8 },
              ]}
            >
              {NATUREZAS_DESPESA.map((cat) => {
                const ativo = categoriaBem === cat.id;
                return (
                  <TouchableOpacity
                    key={cat.id}
                    style={[
                      styles.segmentBtn,
                      ativo && { backgroundColor: principal },
                    ]}
                    onPress={() => !ocupado && setCategoriaBem(cat.id)}
                    disabled={ocupado}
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

        <TouchableOpacity
          style={[styles.field, { backgroundColor: card }]}
          onPress={() => !ocupado && setShowDate(true)}
          activeOpacity={0.8}
          disabled={ocupado}
        >
          <Text style={[styles.label, { color: muted }]}>Data</Text>
          <Text style={[styles.input, { color: text }]}>
            {formatarData(data)}
          </Text>
        </TouchableOpacity>

        {showDate && (
          <DateTimePicker
            value={data}
            mode="date"
            maximumDate={item?.veioDaProjecao ? new Date() : undefined}
            display={Platform.OS === "ios" ? "spinner" : "default"}
            onChange={onChangeData}
          />
        )}

        {Platform.OS === "ios" && showDate ? (
          <TouchableOpacity
            style={styles.dateOk}
            onPress={() => setShowDate(false)}
          >
            <Text style={[styles.dateOkText, { color: principal }]}>
              Confirmar data
            </Text>
          </TouchableOpacity>
        ) : null}

        {isSaida && (
          <TouchableOpacity
            style={[styles.field, { backgroundColor: card }]}
            onPress={() => !ocupado && setModalMinisterio(true)}
            activeOpacity={0.8}
            disabled={ocupado}
          >
            <Text style={[styles.label, { color: muted }]}>
              Ministério (opcional)
            </Text>
            <View style={styles.fieldRow}>
              <Text
                style={[
                  styles.input,
                  { color: ministerio ? text : muted, flex: 1 },
                ]}
              >
                {ministerio || "Selecione o ministério"}
              </Text>
              <Ionicons name="chevron-down" size={18} color={muted} />
            </View>
          </TouchableOpacity>
        )}

        <View style={[styles.field, { backgroundColor: card }]}>
          <Text style={[styles.label, { color: muted }]}>Descrição</Text>
          <TextInput
            style={[styles.input, { color: text }]}
            value={descricao}
            onChangeText={setDescricao}
            placeholder="Descrição"
            placeholderTextColor={placeholder}
            editable={!ocupado}
          />
        </View>

        <View style={[styles.field, { backgroundColor: card }]}>
          <Text style={[styles.label, { color: muted }]}>Valor total</Text>
          <TextInput
            style={[styles.input, { color: text }]}
            value={valorTotal}
            onChangeText={setValorTotal}
            keyboardType="decimal-pad"
            placeholder="0,00"
            placeholderTextColor={placeholder}
            editable={!ocupado}
          />
        </View>

        {isSaida && (
          <View style={[styles.field, { backgroundColor: card }]}>
            <Text style={[styles.label, { color: muted }]}>
              Comprovante / Recibo (opcional)
            </Text>
            <View style={styles.reciboContainer}>
              {fotoExibida ? (
                <View style={styles.reciboPreviewRow}>
                  <Image
                    source={{ uri: fotoExibida }}
                    style={styles.reciboMini}
                  />
                  <View style={{ flex: 1, gap: 6 }}>
                    <TouchableOpacity
                      onPress={escolherDaGaleria}
                      disabled={ocupado}
                    >
                      <AppText
                        variant="medium"
                        style={[styles.reciboAcaoText, { color: principal }]}
                      >
                        Trocar foto
                      </AppText>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        setNovoReciboUri(null);
                        setRemoverReciboMarcado(true);
                      }}
                      disabled={ocupado}
                    >
                      <AppText
                        variant="medium"
                        style={[
                          styles.reciboAcaoText,
                          { color: deleteTextColor },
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
                  disabled={ocupado}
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

        <View style={[styles.field, { backgroundColor: card }]}>
          <Text style={[styles.label, { color: muted }]}>Observação</Text>
          <TextInput
            style={[
              styles.input,
              { color: text, minHeight: 80, textAlignVertical: "top" },
            ]}
            value={observacao}
            onChangeText={setObservacao}
            multiline
            placeholder="Opcional"
            placeholderTextColor={placeholder}
            editable={!ocupado}
          />
        </View>

        <TouchableOpacity
          style={[
            styles.saveBtn,
            { backgroundColor: principal },
            ocupado && { opacity: 0.7 },
          ]}
          onPress={salvar}
          disabled={ocupado}
        >
          <Text style={styles.saveText}>
            {salvando ? "Salvando..." : "Salvar alterações"}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.deleteBtn,
            {
              backgroundColor: deleteBg,
              borderColor: deleteBorder,
            },
            ocupado && { opacity: 0.7 },
          ]}
          onPress={confirmarExcluir}
          disabled={ocupado}
        >
          <Text style={[styles.deleteText, { color: deleteTextColor }]}>
            {excluindo ? "Excluindo..." : "Excluir registro"}
          </Text>
        </TouchableOpacity>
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
              {isSaida ? "Condição de pagamento" : "Tipo"}
            </AppText>
            <ScrollView
              style={styles.modalList}
              contentContainerStyle={styles.modalListContent}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
            >
              {listaTipos.map((itemTipo, index) => {
                const ativo = tipo === itemTipo.id;
                const ultimo = index === listaTipos.length - 1;
                return (
                  <TouchableOpacity
                    key={itemTipo.id}
                    style={[
                      styles.modalItem,
                      !ultimo && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: separator,
                      },
                    ]}
                    onPress={() => {
                      setTipo(itemTipo.id);
                      setModalTipo(false);
                    }}
                  >
                    <View style={styles.modalItemLeft}>
                      <AppText
                        variant="medium"
                        style={[styles.modalItemText, { color: text }]}
                      >
                        {itemTipo.label || itemTipo.id}
                      </AppText>
                      {!!itemTipo.exemplo && (
                        <AppText
                          variant="regular"
                          style={[styles.modalItemExemplo, { color: muted }]}
                        >
                          {itemTipo.exemplo}
                        </AppText>
                      )}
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

              {(MINISTERIOS || []).map((m, index) => {
                const ativo = ministerio === m;
                const ultimo = index === (MINISTERIOS || []).length - 1;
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
  container: {
    flex: 1,
    paddingHorizontal: 14,
  },
  content: {
    paddingTop: 14,
    paddingBottom: 180,
  },
  field: {
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
  },
  fieldRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  label: {
    fontSize: 11,
    fontFamily: "Roboto-Regular",
    marginBottom: 6,
  },
  input: {
    fontSize: 15,
    fontFamily: "Roboto-Regular",
    padding: 0,
  },
  segment: {
    flexDirection: "row",
    borderRadius: 14,
    padding: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 11,
    alignItems: "center",
  },
  segmentText: {
    fontSize: 13,
  },
  categoriaExplicacaoTexto: {
    fontSize: 12,
    lineHeight: 16,
  },
  reciboContainer: {
    marginTop: 2,
  },
  uploadBtn: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: "dashed",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  uploadText: {
    fontSize: 13.5,
  },
  reciboPreviewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 2,
  },
  reciboMini: {
    width: 48,
    height: 60,
    borderRadius: 8,
    backgroundColor: "#eee",
  },
  reciboAcaoText: {
    fontSize: 13,
  },
  dateOk: {
    alignSelf: "flex-end",
    paddingVertical: 8,
    paddingHorizontal: 4,
    marginBottom: 10,
  },
  dateOkText: {
    fontSize: 14,
    fontFamily: "Roboto-Medium",
  },
  saveBtn: {
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 10,
  },
  saveText: {
    color: "#fff",
    fontSize: 16,
    fontFamily: "Roboto-Bold",
  },
  deleteBtn: {
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 10,
    borderWidth: 1,
  },
  deleteText: {
    fontSize: 15,
    fontFamily: "Roboto-Medium",
  },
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
  modalTitle: {
    fontSize: 17,
    marginBottom: 8,
  },
  modalList: {
    maxHeight: 360,
  },
  modalListContent: {
    paddingBottom: 4,
  },
  modalItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 4,
    gap: 12,
  },
  modalItemLeft: {
    flex: 1,
    paddingRight: 8,
  },
  modalItemText: {
    fontSize: 15,
  },
  modalItemExemplo: {
    marginTop: 3,
    fontSize: 12,
    lineHeight: 16,
  },
});