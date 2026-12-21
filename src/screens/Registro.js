/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Cadastro de Novos Lançamentos (Entradas e Saídas).
 * - Permite registrar dízimos, ofertas, despesas (À vista ou Parcelado) e classificá-las por natureza (Consumo, Durável ou Fixa).
 * - Suporta forma de recebimento (Pix ou Espécie) nas entradas, vinculação de ministérios,
 *   seleção de caixinhas elegíveis via Picker após o valor e upload de recibos.
 * - Trata preenchimento automático caso o lançamento venha de uma projeção de gastos ou vencimento.
 * - MELHORIA PICKER CAIXINHA (21/12/2026, pedida pelo Wilson): o picker de
 *   caixinha de origem aparece com debounce (~500ms após a última tecla) e
 *   animação suave (LayoutAnimation, mesmo padrão de SwipeCard.js), sem dar
 *   "pulos" na tela enquanto o usuário digita o valor; e a tela garante que
 *   as caixinhas estejam carregadas ao abrir, para o picker não sumir por
 *   lista vazia. Nenhuma regra de negócio mudou.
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
  LayoutAnimation,
  UIManager,
} from "react-native";

// LayoutAnimation precisa ser habilitado no Android (mesmo padrão de
// src/componentes/SwipeCard.js); sem isso a animação do picker não roda.
if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { useTheme, useNavigation, useRoute } from "@react-navigation/native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { launchImageLibrary } from "react-native-image-picker";
import { db } from "../firebaseConnection";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  runTransaction,
  updateDoc,
} from "firebase/firestore";
import Load from "../componentes/Load";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { MINISTERIOS } from "../constants/ministerios";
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
import { classificarCategoriaDespesa } from "../domain/categoriaDespesaRegras";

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
    exemplo: "Pagamento único realizado na data do lançamento.",
  },
  {
    id: "Parcelado",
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
    descricao: "Bens que duram anos; não entram na base de consumo.",
  },
  {
    id: "fixa",
    label: "Fixa",
    descricao: "Despesa mensal contínua (energia, água, internet, aluguel, prebenda).",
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

function calcularProximoVencimentoFixa(diaVencimento, dataBaseTs = Date.now()) {
  const dia = Math.max(1, Math.min(31, Number(diaVencimento) || 10));
  const base = new Date(Number(dataBaseTs) || Date.now());
  const proximoMes = new Date(base.getFullYear(), base.getMonth() + 1, 1);
  const ultimoDiaProximoMes = new Date(
    proximoMes.getFullYear(),
    proximoMes.getMonth() + 1,
    0
  ).getDate();
  const diaAjustado = Math.min(dia, ultimoDiaProximoMes);
  return new Date(
    proximoMes.getFullYear(),
    proximoMes.getMonth(),
    diaAjustado,
    12,
    0,
    0,
    0
  ).getTime();
}

export default function Registro() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const route = useRoute();
  const scrollViewRef = useRef(null);

  // Guarda do carregamento das caixinhas na abertura (melhoria picker):
  // garante que o efeito de carga rode no máximo uma vez por montagem.
  const caixinhasVerificadasRef = useRef(false);

  // 👈 Consumindo do FinanceiroContext
  const {
    setAviso,
    load,
    setLoad,
    financasProntas,
    HistoricoMovimentos,
    ResumoFinanceiro,
    CarregarDespesasFixas,
    caixinhas,
    saldoDisponivel,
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
  const [despesaFixaId, setDespesaFixaId] = useState(null);
  const [origemContaId, setOrigemContaId] = useState(null);
  const [parcelaNumeroOrigem, setParcelaNumeroOrigem] = useState(null);

  useEffect(() => {
    const gasto = route.params?.preencherGasto;
    if (gasto) {
      const mov = gasto.tipoMovimento || "saida";
      setTipoMovimento(mov);
      setTipo(
        mov === "saida"
          ? gasto.tipo === "Parcelado" || gasto.tipo === "Parcelada"
            ? "Parcelado"
            : "À vista"
          : gasto.tipo || null
      );
      // Correção 21: classificação canônica (antes cópia local que só
      // olhava categoriaBem; agora tipo "Fixa"/despesaFixa do gasto
      // projetado também preenchem a natureza correta).
      setCategoriaBem(classificarCategoriaDespesa(gasto) ?? "consumo");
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
      setDespesaFixaId(gasto.despesaFixaId || null);
      setOrigemContaId(gasto.origemContaId || null);
      setParcelaNumeroOrigem(gasto.parcelaNumero ?? null);
    } else {
      setCategoriaBem("consumo");
      setVeioDaProjecao(false);
      setProjecaoId(null);
      setDespesaFixaId(null);
      setOrigemContaId(null);
      setParcelaNumeroOrigem(null);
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

  // MELHORIA PICKER CAIXINHA — garante que a lista de caixinhas esteja
  // carregada quando a tela abre. O FinanceiroContext carrega as caixinhas
  // quando a igreja ativa muda, mas se a tela abrir antes disso terminar
  // (ou se a carga inicial falhar), `caixinhas` chega vazia aqui e o picker
  // nunca aparece. Só recarrega quando a carga inicial já terminou
  // (`financasProntas`) e a lista continua vazia — se já houver caixinhas,
  // não recarrega à toa.
  useEffect(() => {
    if (!financasProntas || caixinhasVerificadasRef.current) return;
    caixinhasVerificadasRef.current = true;
    if ((caixinhas || []).length === 0) {
      CarregarCaixinhas?.();
    }
  }, [financasProntas, caixinhas, CarregarCaixinhas]);

  const isSaida = tipoMovimento === "saida";
  const listaTipos = isSaida ? CONDICOES_PAGAMENTO : TIPOS_ENTRADA;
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
    tipo === "Parcelado" && qtdNum > 0 && totalNum > 0
      ? arred(totalNum / qtdNum)
      : 0;

  const valorReferenciaCaixinha = useMemo(() => {
    if (tipo === "Parcelado") {
      return previewParcela > 0 ? previewParcela : 0;
    }
    return totalNum > 0 ? totalNum : 0;
  }, [tipo, previewParcela, totalNum]);

  // MELHORIA PICKER CAIXINHA — valor de referência com debounce: o valor ao
  // vivo muda a cada tecla digitada e faria o picker piscar (aparecer e
  // sumir) enquanto o usuário digita. A elegibilidade e a visibilidade do
  // picker usam este valor, atualizado só ~500ms após a última tecla. O
  // salvamento e a validação final continuam usando o valor ao vivo
  // (`totalNum`/`previewParcela`) — a validação de saldo insuficiente em
  // `salvarRegistroComDebito` não muda.
  const [valorReferenciaDebounced, setValorReferenciaDebounced] =
    useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setValorReferenciaDebounced(valorReferenciaCaixinha);
    }, 500);
    return () => clearTimeout(timer);
  }, [valorReferenciaCaixinha]);

  const caixinhasElegiveis = useMemo(() => {
    if (tipoMovimento !== "saida" || !(valorReferenciaDebounced > 0)) {
      return [];
    }
    return (caixinhas || []).filter((c) => {
      const saldo = Number(c.valor) || 0;
      return saldo > 0 && saldo + 0.001 >= valorReferenciaDebounced;
    });
  }, [caixinhas, tipoMovimento, valorReferenciaDebounced]);

  const mostrarPickerCaixinha =
    tipoMovimento === "saida" &&
    valorReferenciaDebounced > 0 &&
    caixinhasElegiveis.length > 0;

  // MELHORIA PICKER CAIXINHA — visibilidade animada: `pickerVisivel`
  // espelha `mostrarPickerCaixinha`, mas a troca é animada com
  // LayoutAnimation (mesmo padrão de `src/componentes/SwipeCard.js`), para o
  // campo deslizar/aparecer de forma suave em vez de empurrar o resto da
  // tela de repente. É `pickerVisivel` que decide a renderização do
  // `<AppPicker>` abaixo.
  const [pickerVisivel, setPickerVisivel] = useState(false);

  useEffect(() => {
    if (mostrarPickerCaixinha === pickerVisivel) return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setPickerVisivel(mostrarPickerCaixinha);
  }, [mostrarPickerCaixinha, pickerVisivel]);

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

    // Observa a visibilidade efetiva do picker (debounce + animação): quando
    // ele some, a seleção é limpa para nunca ficar inconsistente com a
    // elegibilidade.
    if (!pickerVisivel) {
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
  }, [tipoMovimento, pickerVisivel, caixinhaId, caixinhasElegiveis]);

  function escolherTipo(t) {
    setTipo(t);
    if (t === "Parcelado") {
      if (!qtdParcelas || qtdParcelas === "1") setQtdParcelas("2");
      setDataPrimeiraParcela(maisUmMes(data));
    }
  }

  function valorPagoNaCriacao(total) {
    if (tipo === "Parcelado") return 0;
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

  // CORREÇÃO 7 — cria o registro e debita a caixinha de origem na MESMA
  // transação do Firestore: não existe mais registro sem débito nem
  // débito sem registro. Se o débito falhar (caixinha sem saldo), a
  // criação do registro é revertida junto. O upload do recibo continua
  // fora da transação (o Storage não participa de transação do
  // Firestore) e acontece antes, como já acontecia.
  async function salvarRegistroComDebito(payloadRegistro, valorPagoAgora) {
    const precisaDebitar =
      tipoMovimento === "saida" &&
      origemPagamento === "caixinha" &&
      caixinhaId &&
      valorPagoAgora > 0;

    const registroRef = doc(collection(db, "registros"));
    const movimentoRef = precisaDebitar
      ? doc(collection(db, "registros"))
      : null;

    await runTransaction(db, async (tx) => {
      tx.set(registroRef, payloadRegistro);

      if (!precisaDebitar) return;

      const cxRef = doc(db, "caixinhas", caixinhaId);
      const cxSnap = await tx.get(cxRef);
      if (!cxSnap.exists()) throw new Error("Caixinha não encontrada.");

      const dadosCx = cxSnap.data() || {};
      const atual = Number(dadosCx.valor) || 0;
      if (valorPagoAgora > atual + 0.001) {
        throw new Error("Saldo insuficiente na caixinha.");
      }

      tx.update(cxRef, { valor: increment(-valorPagoAgora) });

      const agora = Date.now();
      const nomeCaixinha = String(dadosCx.nome || "Caixinha").trim();
      tx.set(movimentoRef, {
        igrejaId,
        idUsuario: uid,
        tipoMovimento: "caixinha",
        tipoRegistro: "caixinha",
        isCaixinha: true,
        acaoCaixinha: "retirar",
        caixinhaId,
        nomeCaixinha,
        caixinhaNome: nomeCaixinha,
        tipo: "Caixinha",
        descricao: `Retirada · ${nomeCaixinha}`,
        valor: arred(valorPagoAgora),
        valorTotal: arred(valorPagoAgora),
        data: agora,
        reg: agora,
        createdAt: agora,
      });
    });

    return registroRef.id;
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

  async function baixarOrigemVinculada({
    valorPagoAgora,
    dataPagTs,
    origemEfetiva,
    caixinhaIdEfetivo,
    caixinhaNomeEfetivo,
  }) {
    if (!(valorPagoAgora > 0)) return;

    if (despesaFixaId) {
      try {
        const fixaRef = doc(db, "despesasFixas", despesaFixaId);
        const fixaSnap = await getDoc(fixaRef);
        if (fixaSnap.exists()) {
          const fixaDados = fixaSnap.data() || {};
          const proxMs = calcularProximoVencimentoFixa(
            fixaDados.diaVencimento,
            dataPagTs || Date.now()
          );
          await updateDoc(fixaRef, {
            proximoVencimentoMs: proxMs,
            proximoVencimentoDate: proxMs,
            ultimoPagamentoEm: dataPagTs || Date.now(),
            atualizadoEm: Date.now(),
          });
        }
      } catch (eFixa) {
        console.log("Erro ao avançar vencimento da despesa fixa:", eFixa);
      }
    }

    if (origemContaId) {
      try {
        const regRef = doc(db, "registros", origemContaId);
        const regSnap = await getDoc(regRef);
        if (regSnap.exists()) {
          const regDados = regSnap.data() || {};
          const parcelas = Array.isArray(regDados.parcelas)
            ? regDados.parcelas
            : [];
          const pagamentosAtuais = Array.isArray(regDados.valoresPagos)
            ? regDados.valoresPagos
            : [];
          const novoTotalPago = arred(
            (Number(regDados.valorPagoTotal) || 0) + valorPagoAgora
          );
          const totalRegistro = Number(regDados.valorTotal) || 0;

          if (parcelas.length > 0 && parcelaNumeroOrigem != null) {
            const parcelasAtualizadas = parcelas.map((p) => {
              if (Number(p.numero) !== Number(parcelaNumeroOrigem)) return p;
              return {
                ...p,
                status: "paga",
                pagoEm: dataPagTs,
                dataPagamento: dataPagTs,
                origemPagamento: origemEfetiva,
                caixinhaId: caixinhaIdEfetivo,
                caixinhaNome: caixinhaNomeEfetivo,
              };
            });
            const todasPagas = parcelasAtualizadas.every(
              (p) => p.status === "paga" || p.status === "quitada"
            );

            await updateDoc(regRef, {
              parcelas: parcelasAtualizadas,
              valoresPagos: [
                ...pagamentosAtuais,
                {
                  valor: valorPagoAgora,
                  data: dataPagTs,
                  id: `${dataPagTs}_${Date.now()}`,
                  parcelaNumero: parcelaNumeroOrigem,
                  origemPagamento: origemEfetiva,
                  caixinhaId: caixinhaIdEfetivo,
                  caixinhaNome: caixinhaNomeEfetivo,
                },
              ],
              valorPagoTotal: novoTotalPago,
              status: todasPagas ? "quitada" : "aberta",
              updatedAt: Date.now(),
            });
          } else {
            await updateDoc(regRef, {
              valoresPagos: [
                ...pagamentosAtuais,
                {
                  valor: valorPagoAgora,
                  data: dataPagTs,
                  id: `${dataPagTs}_${Date.now()}`,
                  origemPagamento: origemEfetiva,
                  caixinhaId: caixinhaIdEfetivo,
                  caixinhaNome: caixinhaNomeEfetivo,
                },
              ],
              valorPagoTotal: novoTotalPago,
              status:
                novoTotalPago >= totalRegistro - 0.001 ? "quitada" : "aberta",
              updatedAt: Date.now(),
            });
          }
        }
      } catch (eConta) {
        console.log("Erro ao dar baixa na conta de origem:", eConta);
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
    // Correção 21: classificação canônica no lugar da cópia local.
    // O estado do picker só assume "consumo" | "duravel" | "fixa",
    // então o resultado é o mesmo de antes.
    const categoriaFinal =
      classificarCategoriaDespesa({ tipoMovimento: "saida", categoriaBem }) ??
      "consumo";
    const ehDespesaFixa = categoriaFinal === "fixa";

    if (tipo === "Parcelado") {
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

        await salvarRegistroComDebito({
          igrejaId,
          idUsuario: uid,
          tipoMovimento: "saida",
          tipo: "Parcelado",
          condicaoPagamento: "Parcelado",
          categoriaBem: categoriaFinal,
          despesaFixa: ehDespesaFixa,
          despesaFixaId: despesaFixaId || null,
          origemContaId: origemContaId || null,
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
        }, montado.valorPagoTotal);
        await baixarOrigemVinculada({
          valorPagoAgora: montado.valorPagoTotal,
          dataPagTs: inicioDoDia(data),
          origemEfetiva,
          caixinhaIdEfetivo,
          caixinhaNomeEfetivo,
        });
        await removerProjecaoVinculada();

        const listaAtualizada = await HistoricoMovimentos();
        await Promise.all([
          ResumoFinanceiro(),
          CarregarDespesasFixas?.(listaAtualizada),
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
        base.condicaoPagamento = "À vista";
        base.categoriaBem = categoriaFinal;
        base.despesaFixa = ehDespesaFixa;
        base.despesaFixaId = despesaFixaId || null;
        base.origemContaId = origemContaId || null;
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

      await salvarRegistroComDebito(base, parcial);
      await baixarOrigemVinculada({
        valorPagoAgora: parcial,
        dataPagTs: inicioDoDia(data),
        origemEfetiva,
        caixinhaIdEfetivo,
        caixinhaNomeEfetivo,
      });
      await removerProjecaoVinculada();

      const listaAtualizada = await HistoricoMovimentos();
      await Promise.all([
        ResumoFinanceiro(),
        CarregarDespesasFixas?.(listaAtualizada),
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
                  setTipo(item === "saida" ? "À vista" : null);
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
                label={isSaida ? "Condição de pagamento" : "Tipo"}
                value={tipo}
                placeholder={
                  isSaida ? "Selecione À vista ou Parcelado" : "Selecione o tipo"
                }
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

              {isSaida && (
                <AppPicker
                  label="Natureza da despesa"
                  value={categoriaBem}
                  options={NATUREZAS_DESPESA.map((cat) => ({
                    label: cat.label,
                    value: cat.id,
                    description: cat.descricao,
                  }))}
                  onChange={(val) => setCategoriaBem(val)}
                />
              )}

              {tipo !== "Parcelado" && (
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

              {isSaida && (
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

              {tipo === "Parcelado" && (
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
                      display="default"
                      onChange={(e, selected) => {
                        setShowDatePrimeira(false);
                        if (selected) {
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

              {pickerVisivel && (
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
                  Comprovante / Recibo (opcional)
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