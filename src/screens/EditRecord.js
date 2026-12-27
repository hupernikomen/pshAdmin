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
import { Camera, Check, ChevronDown } from "lucide-react-native";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import AppText from "../componentes/AppText";
// CORREÇÕES 6 e 12 — regras de edição num único lugar (registroEdit.js):
// `podeEditarRegistro()` é a única trava de tempo (48h, do appConfig) e
// `estaEntreUltimosEditaveis()` é a única regra dos últimos N registros
// (3, do appConfig). Nada de import quebrado nem de
// constante local de prazo.
import {
  canEditRecord,
  isAmongLatestEditable,
  getEditWindowHours,
  getLatestEditableCount,
} from "../utils/recordEdit";
import { buildHistoryRows } from "../services/transactionsService";
import { classifyExpenseCategory } from "../domain/expenseCategoryRules";
import { MINISTRIES } from "../constants/ministries";
// CORREÇÃO 27 — opções do registro e galeria de recibo num único lugar:
// TIPOS_ENTRADA, CONDICOES_PAGAMENTO e NATUREZAS_DESPESA viviam copiados
// aqui e em Registro.js; agora vêm de constants/opcoesRegistro.js.
import {
  INCOME_TYPES,
  PAYMENT_TERMS,
  EXPENSE_NATURES,
} from "../constants/recordOptions";
import { chooseImageFromGallery } from "../utils/receiptImage";

// 👈 Importando os hooks especializados
import { useFinancial } from "../context/FinancialContext";
import { useChurch } from "../context/ChurchContext";

// 👈 Importando serviços isolados
import {
  parseNumber,
  timestampToDate,
  formatDate,
  alignPaidInstallments,
  recalculateInstallments,
  adjustPaymentList,
  sumValueList,
  sumPaidInstallments,
  simulateFreeBalanceAfterEdit,
  refundToCashBoxes,
  removeReceiptFromStorage,
  buildCashBoxRefunds,
  // CORREÇÃO 31 — leituras/escritas no Firestore fora da tela: a
  // tela valida e monta o `patch`; o serviço lê, grava e exclui.
  loadRecordById,
  updateRecord,
  deleteRecordToTrash,
} from "../services/editRecordService";
import { saveImageToStorage } from "../services/recordService";

function normalizeExpenseConditionForScreen(tipoBanco) {
  if (tipoBanco === "Parcelado" || tipoBanco === "Parcelada") {
    return "Parcelado";
  }
  return "À vista";
}

export default function EditRecord() {
  const { id } = useRoute().params || {};
  const navigation = useNavigation();
  const { colors, dark } = useTheme();
  const { showAlert } = useAppAlert();

  // 👈 Consumindo do FinanceiroContext
  const financeCtx = useFinancial();
  const {
    fetchMovementHistory,
    fetchFinancialSummary,
    loadFixedExpenses,
    currencyFormatter,
    loadCashBoxes,
    depositToCashBox,
  } = financeCtx;

  // 👈 Consumindo do IgrejaContext
  const { getChurchId, activeChurch, canEditFinances } = useChurch();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [item, setItem] = useState(null);

  const [type, setType] = useState("");
  const [expenseNature, setExpenseNature] = useState("consumo");
  const [ministry, setMinistry] = useState("");
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [totalAmount, setTotalAmount] = useState("");
  const [date, setDate] = useState(new Date());
  const [showDate, setShowDate] = useState(false);

  const [currentReceiptUrl, setCurrentReceiptUrl] = useState(null);
  const [newReceiptUri, setNewReceiptUri] = useState(null);
  const [removeReceiptMarked, setRemoveReceiptMarked] = useState(false);

  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [ministryModalOpen, setMinistryModalOpen] = useState(false);

  const churchId = getChurchId?.() || activeChurch?.id || null;
  const canEdit = canEditFinances?.() !== false;

  const principal = colors.brand || colors.primary;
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
    loadData();
  }, [id, churchId]);

  // Verifica as duas regras de edição (correções 6 e 12) para um
  // documento de registro: prazo de tempo (48h) e últimos N registros
  // (3). A lista é recarregada do Firestore para a verificação não
  // depender de dados em cache. Se a leitura da lista falhar e vier
  // vazia, a regra dos últimos N não é aplicada — a trava de tempo
  // continua valendo (não se bloqueia o usuário por falha de leitura).
  async function checkEditRules(docRegistro) {
    if (!canEditRecord(docRegistro)) {
      return {
        ok: false,
        titulo: "Edição bloqueada",
        mensagem: `O prazo de ${getEditWindowHours()} horas para edição encerrou.`,
      };
    }

    const lista = (await fetchMovementHistory()) || [];
    if (lista.length > 0) {
      const linhas = buildHistoryRows(lista, false, false, false);
      if (
        !isAmongLatestEditable(
          docRegistro.id,
          linhas,
          getLatestEditableCount()
        )
      ) {
        return {
          ok: false,
          titulo: "Edição bloqueada",
          mensagem: `Somente os últimos ${getLatestEditableCount()} registros podem ser editados.`,
        };
      }
    }

    return { ok: true };
  }

  async function loadData() {
    try {
      setLoading(true);

      if (!canEdit) {
        showAlert({
          title: "Conselheiro Fiscal",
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

      const docData = await loadRecordById(id);
      if (!docData) {
        showAlert({ title: "Erro", message: "Registro não encontrado." });
        navigation.goBack();
        return;
      }

      if (churchId && docData.igrejaId && docData.igrejaId !== churchId) {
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
      const block = await checkEditRules(docData);
      if (!block.ok) {
        showAlert({ title: block.titulo, message: block.mensagem });
        navigation.goBack();
        return;
      }

      setItem(docData);
      setType(
        docData.tipoMovimento === "saida"
          ? normalizeExpenseConditionForScreen(docData.tipo)
          : docData.tipo || ""
      );
      // Correção 21: classificação canônica (antes normalizarNaturezaBanco local).
      setExpenseNature(classifyExpenseCategory(docData) ?? "consumo");
      setMinistry(docData.ministerio || "");
      setDescription(docData.descricao || "");
      setNotes(docData.observacao || "");
      setTotalAmount(String(docData.valorTotal ?? "").replace(".", ","));
      setDate(timestampToDate(docData.data || docData.createdAt || docData.reg));
      setCurrentReceiptUrl(docData.reciboUrl || null);
      setNewReceiptUri(null);
      setRemoveReceiptMarked(false);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: "Não foi possível carregar o registro.",
      });
      navigation.goBack();
    } finally {
      setLoading(false);
    }
  }

  function onChangeDate(event, selected) {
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
      setDate(selected);
    }
  }

  // CORREÇÃO 27 — a abertura da galeria vive em utils/reciboImagem.js
  // (mesma implementação que Registro.js usava); aqui só aplicamos a URI
  // ao estado de recibo desta tela e limpamos o marcador de remoção.
  async function pickFromGallery() {
    try {
      const uri = await chooseImageFromGallery();
      if (!uri) return;
      setNewReceiptUri(uri);
      setRemoveReceiptMarked(false);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: "Não foi possível abrir a galeria.",
      });
    }
  }

  async function saveRecord() {
    if (!item) return;

    if (!canEdit) {
      showAlert({
        title: "Conselheiro Fiscal",
        message: "Seu perfil não permite editar registros.",
      });
      return;
    }

    if (churchId && item.igrejaId && item.igrejaId !== churchId) {
      showAlert({
        title: "Acesso negado",
        message: "Este registro não pertence à igreja selecionada.",
      });
      return;
    }

    // Correções 6 e 12: revalida prazo (48h) e últimos 3 registros
    // antes de salvar — a lista pode ter mudado desde que a tela abriu.
    const saveBlock = await checkEditRules(item);
    if (!saveBlock.ok) {
      showAlert({
        title: saveBlock.titulo,
        message: saveBlock.mensagem,
      });
      return;
    }

    const newTotal = parseNumber(totalAmount);
    if (!type.trim()) {
      showAlert({
        title: "Atenção",
        message:
          item.tipoMovimento === "saida"
            ? "Selecione a condição de pagamento."
            : "Selecione o tipo.",
      });
      return;
    }
    if (!description.trim()) {
      showAlert({ title: "Atenção", message: "Informe a descrição." });
      return;
    }
    if (newTotal <= 0) {
      showAlert({
        title: "Atenção",
        message: "Informe um valor total válido.",
      });
      return;
    }
    if (!date || Number.isNaN(date.getTime())) {
      showAlert({ title: "Atenção", message: "Informe uma data válida." });
      return;
    }

    if (item?.veioDaProjecao) {
      const hoje = new Date();
      hoje.setHours(23, 59, 59, 999);
      if (date.getTime() > hoje.getTime()) {
        showAlert({
          title: "Data inválida",
          message: "A data não pode ser superior a hoje para este lançamento.",
        });
        return;
      }
    }

    const previousAmount = Number(item.valorTotal || 0) || 0;
    const currentlyPaid =
      Number(item.valorPagoTotal || item.valorRecebidoTotal || 0) || 0;

    // CORREÇÃO 8 — o já pago é o MAIOR entre as três visões do mesmo
    // dinheiro (campo do registro, soma da lista de pagamentos e soma
    // das parcelas pagas): se os dados divergirem por uma edição
    // antiga, a trava usa o valor mais conservador. O total novo
    // nunca pode ficar abaixo do já pago.
    const paymentList =
      item.tipoMovimento === "entrada"
        ? item.valoresRecebidos
        : item.valoresPagos;
    const paymentListSum = sumValueList(paymentList);
    const paidInstallmentsSum = sumPaidInstallments(item.parcelas);
    const alreadyPaid = Math.max(
      currentlyPaid,
      paymentListSum,
      paidInstallmentsSum
    );

    // Único caso em que editar o total edita um pagamento: registro
    // sem parcelas, com um só pagamento que cobre o total antigo —
    // essa entrada É o total. Em qualquer outro caso (parcial, vários
    // pagamentos ou parcelado), os pagamentos feitos mantêm o valor.
    const isSingleFullPayment =
      previousAmount > 0 &&
      (!item.parcelas || item.parcelas.length === 0) &&
      Array.isArray(paymentList) &&
      paymentList.length === 1 &&
      paymentListSum >= previousAmount * 0.99;

    const newEffectiveAmount = isSingleFullPayment ? newTotal : alreadyPaid;

    if (newTotal < newEffectiveAmount) {
      showAlert({
        title: "Atenção",
        message: `O total não pode ser menor que o já pago/recebido (R$ ${currencyFormatter.format(
          newEffectiveAmount
        )}).`,
      });
      return;
    }

    const balanceSimulation = simulateFreeBalanceAfterEdit(
      financeCtx,
      item,
      previousAmount,
      newTotal
    );

    if (balanceSimulation.known && balanceSimulation.projectedBalance < 0) {
      showAlert({
        title: "Saldo livre insuficiente",
        message: `O novo valor deixaria o saldo livre negativo (R$ ${currencyFormatter.format(
          balanceSimulation.projectedBalance
        )}). Edição não permitida.`,
      });
      return;
    }

    setSaving(true);
    try {
      const oldDate = Number(item.data || 0);
      const newDate = date.getTime();
      const status = newTotal <= newEffectiveAmount ? "quitada" : "aberta";
      // Correção 21: classificação canônica no lugar da cópia local.
      // O estado do picker só assume "consumo" | "duravel" | "fixa",
      // então o resultado é o mesmo de antes.
      const finalCategory =
        classifyExpenseCategory({ tipoMovimento: "saida", expenseNature }) ??
        "consumo";
      const isFixedExpense = finalCategory === "fixa";

      let finalReceiptUrl = currentReceiptUrl || null;
      if (newReceiptUri) {
        const targetChurch = item.igrejaId || churchId;
        if (currentReceiptUrl) {
          await removeReceiptFromStorage(currentReceiptUrl);
        }
        finalReceiptUrl = targetChurch
          ? await saveImageToStorage(newReceiptUri, targetChurch)
          : newReceiptUri;
      } else if (removeReceiptMarked) {
        if (currentReceiptUrl) {
          await removeReceiptFromStorage(currentReceiptUrl);
        }
        finalReceiptUrl = null;
      }

      const patch = {
        tipo: type.trim(),
        descricao: description.trim(),
        observacao: (notes || "").trim(),
        valorTotal: newTotal,
        data: newDate,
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
        const receivedAdjustment = adjustPaymentList(
          item.valoresRecebidos,
          { oldDate, newDate, newTotal, isSingleFullPayment }
        );
        if (
          Array.isArray(item.valoresRecebidos) &&
          item.valoresRecebidos.length > 0
        ) {
          patch.valoresRecebidos = receivedAdjustment.list;
        }
        patch.valorRecebidoTotal = receivedAdjustment.total;
      } else if (item.tipoMovimento === "saida") {
        const finalCondition =
          type.trim() === "Parcelado" ? "Parcelado" : "À vista";
        patch.tipo = finalCondition;
        patch.condicaoPagamento = finalCondition;
        patch.categoriaBem = finalCategory;
        patch.despesaFixa = isFixedExpense;
        patch.ministerio = ministry || null;
        patch.reciboUrl = finalReceiptUrl;

        const paidAdjustment = adjustPaymentList(item.valoresPagos, {
          oldDate,
          newDate,
          newTotal,
          isSingleFullPayment,
        });
        if (Array.isArray(item.valoresPagos) && item.valoresPagos.length > 0) {
          patch.valoresPagos = paidAdjustment.list;
        }
        patch.valorPagoTotal = paidAdjustment.total;
      }

      if (Array.isArray(item.parcelas) && item.parcelas.length > 0) {
        patch.parcelas = recalculateInstallments(item.parcelas, newTotal);
        patch.parcelas = alignPaidInstallments(
          patch.parcelas,
          oldDate,
          newDate
        );
      }

      await updateRecord({ id: item.id, patch, projecaoId: item.projecaoId });

      const updatedList = await fetchMovementHistory();
      await Promise.all([
        fetchFinancialSummary?.(),
        loadFixedExpenses?.(updatedList),
      ]);
      navigation.goBack();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!item || !canEdit) return;

    // Correções 6 e 12: a exclusão segue as mesmas regras da edição
    // (prazo de 48h + últimos 3 registros).
    const deleteBlock = await checkEditRules(item);
    if (!deleteBlock.ok) {
      showAlert({
        title: deleteBlock.titulo,
        message: deleteBlock.mensagem,
      });
      return;
    }

    const refunds =
      typeof buildCashBoxRefunds === "function"
        ? buildCashBoxRefunds(item)
        : new Map();
    let extra = "";
    if (refunds.size > 0) {
      const refundTotal = [...refunds.values()].reduce((a, b) => a + b, 0);
      extra = `\n\nValores pagos com caixinha (R$ ${currencyFormatter.format(
        refundTotal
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
          onPress: deleteRecord,
        },
      ],
    });
  }

  async function deleteRecord() {
    if (!item) return;

    setDeleting(true);
    try {
      await refundToCashBoxes(item, depositToCashBox);

      if (item.reciboUrl) {
        await removeReceiptFromStorage(item.reciboUrl);
      }

      await deleteRecordToTrash({ item, churchId });

      const updatedList = await fetchMovementHistory();
      await Promise.all([
        fetchFinancialSummary?.(),
        loadFixedExpenses?.(updatedList),
        loadCashBoxes?.(),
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
      setDeleting(false);
    }
  }

  if (loading) return <Load />;

  const busy = saving || deleting;
  const isExpense = item?.tipoMovimento === "saida";
  const typeOptions = isExpense ? PAYMENT_TERMS : INCOME_TYPES;
  const currentCategoryInfo =
    EXPENSE_NATURES.find((c) => c.id === expenseNature) ||
    EXPENSE_NATURES[0];
  const displayedPhoto =
    newReceiptUri || (!removeReceiptMarked ? currentReceiptUrl : null);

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
          onPress={() => !busy && setTypeModalOpen(true)}
          activeOpacity={0.8}
          disabled={busy}
        >
          <Text style={[styles.label, { color: muted }]}>
            {isExpense ? "Condição de pagamento" : "Tipo"}
          </Text>
          <View style={styles.fieldRow}>
            <Text
              style={[styles.input, { color: type ? text : muted, flex: 1 }]}
            >
              {type ||
                (isExpense
                  ? "Selecione À vista ou Parcelado"
                  : "Selecione o tipo")}
            </Text>
            <ChevronDown size={18} color={muted} strokeWidth={1.75} />
          </View>
        </TouchableOpacity>

        {isExpense && (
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
              {EXPENSE_NATURES.map((cat) => {
                const ativo = expenseNature === cat.id;
                return (
                  <TouchableOpacity
                    key={cat.id}
                    style={[
                      styles.segmentBtn,
                      ativo && { backgroundColor: principal },
                    ]}
                    onPress={() => !busy && setExpenseNature(cat.id)}
                    disabled={busy}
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
              style={[styles.categoryExplanationText, { color: muted }]}
            >
              <AppText variant="bold" style={{ color: text }}>
                {currentCategoryInfo.label}:
              </AppText>{" "}
              {currentCategoryInfo.descricao}
            </AppText>
          </View>
        )}

        <TouchableOpacity
          style={[styles.field, { backgroundColor: card }]}
          onPress={() => !busy && setShowDate(true)}
          activeOpacity={0.8}
          disabled={busy}
        >
          <Text style={[styles.label, { color: muted }]}>Data</Text>
          <Text style={[styles.input, { color: text }]}>
            {formatDate(date)}
          </Text>
        </TouchableOpacity>

        {showDate && (
          <DateTimePicker
            value={date}
            mode="date"
            maximumDate={item?.veioDaProjecao ? new Date() : undefined}
            display={Platform.OS === "ios" ? "spinner" : "default"}
            onChange={onChangeDate}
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

        {isExpense && (
          <TouchableOpacity
            style={[styles.field, { backgroundColor: card }]}
            onPress={() => !busy && setMinistryModalOpen(true)}
            activeOpacity={0.8}
            disabled={busy}
          >
            <Text style={[styles.label, { color: muted }]}>
              Ministério (opcional)
            </Text>
            <View style={styles.fieldRow}>
              <Text
                style={[
                  styles.input,
                  { color: ministry ? text : muted, flex: 1 },
                ]}
              >
                {ministry || "Selecione o ministério"}
              </Text>
              <ChevronDown size={18} color={muted} strokeWidth={1.75} />
            </View>
          </TouchableOpacity>
        )}

        <View style={[styles.field, { backgroundColor: card }]}>
          <Text style={[styles.label, { color: muted }]}>Descrição</Text>
          <TextInput
            style={[styles.input, { color: text }]}
            value={description}
            onChangeText={setDescription}
            placeholder="Descrição"
            placeholderTextColor={placeholder}
            editable={!busy}
          />
        </View>

        <View style={[styles.field, { backgroundColor: card }]}>
          <Text style={[styles.label, { color: muted }]}>Valor total</Text>
          <TextInput
            style={[styles.input, { color: text }]}
            value={totalAmount}
            onChangeText={setTotalAmount}
            keyboardType="decimal-pad"
            placeholder="0,00"
            placeholderTextColor={placeholder}
            editable={!busy}
          />
        </View>

        {isExpense && (
          <View style={[styles.field, { backgroundColor: card }]}>
            <Text style={[styles.label, { color: muted }]}>
              Comprovante / Recibo (opcional)
            </Text>
            <View style={styles.receiptContainer}>
              {displayedPhoto ? (
                <View style={styles.receiptPreviewRow}>
                  <Image
                    source={{ uri: displayedPhoto }}
                    style={styles.receiptThumbnail}
                  />
                  <View style={{ flex: 1, gap: 6 }}>
                    <TouchableOpacity
                      onPress={pickFromGallery}
                      disabled={busy}
                    >
                      <AppText
                        variant="medium"
                        style={[styles.receiptActionText, { color: principal }]}
                      >
                        Trocar foto
                      </AppText>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        setNewReceiptUri(null);
                        setRemoveReceiptMarked(true);
                      }}
                      disabled={busy}
                    >
                      <AppText
                        variant="medium"
                        style={[
                          styles.receiptActionText,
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
                  style={[styles.uploadButton, { borderColor: muted }]}
                  onPress={pickFromGallery}
                  disabled={busy}
                >
                  <Camera
                    size={20}
                    color={principal}
                   strokeWidth={1.75}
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
            value={notes}
            onChangeText={setNotes}
            multiline
            placeholder="Opcional"
            placeholderTextColor={placeholder}
            editable={!busy}
          />
        </View>

        <TouchableOpacity
          style={[
            styles.saveButton,
            { backgroundColor: principal },
            busy && { opacity: 0.7 },
          ]}
          onPress={saveRecord}
          disabled={busy}
        >
          <Text style={styles.saveText}>
            {saving ? "Salvando..." : "Salvar alterações"}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.deleteButton,
            {
              backgroundColor: deleteBg,
              borderColor: deleteBorder,
            },
            busy && { opacity: 0.7 },
          ]}
          onPress={confirmDelete}
          disabled={busy}
        >
          <Text style={[styles.deleteText, { color: deleteTextColor }]}>
            {deleting ? "Excluindo..." : "Excluir registro"}
          </Text>
        </TouchableOpacity>
      </ScrollView>

      <Modal
        visible={typeModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setTypeModalOpen(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setTypeModalOpen(false)}
        >
          <Pressable
            style={[styles.modalCard, { backgroundColor: card }]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.modalTitle, { color: text }]}
            >
              {isExpense ? "Condição de pagamento" : "Tipo"}
            </AppText>
            <ScrollView
              style={styles.modalList}
              contentContainerStyle={styles.modalListContent}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
            >
              {typeOptions.map((itemTipo, index) => {
                const ativo = type === itemTipo.id;
                const ultimo = index === typeOptions.length - 1;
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
                      setType(itemTipo.id);
                      setTypeModalOpen(false);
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
                          style={[styles.modalItemExample, { color: muted }]}
                        >
                          {itemTipo.exemplo}
                        </AppText>
                      )}
                    </View>
                    {ativo && (
                      <Check size={18} color={principal} strokeWidth={1.75} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={ministryModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMinistryModalOpen(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setMinistryModalOpen(false)}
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
                  setMinistry("");
                  setMinistryModalOpen(false);
                }}
              >
                <AppText
                  variant="medium"
                  style={[styles.modalItemText, { color: muted }]}
                >
                  Nenhum
                </AppText>
                {!ministry && (
                  <Check size={18} color={principal} strokeWidth={1.75} />
                )}
              </TouchableOpacity>

              {(MINISTRIES || []).map((m, index) => {
                const ativo = ministry === m;
                const ultimo = index === (MINISTRIES || []).length - 1;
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
                      setMinistry(m);
                      setMinistryModalOpen(false);
                    }}
                  >
                    <AppText
                      variant="medium"
                      style={[styles.modalItemText, { color: text }]}
                    >
                      {m}
                    </AppText>
                    {ativo && (
                      <Check size={18} color={principal} strokeWidth={1.75} />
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
  categoryExplanationText: {
    fontSize: 12,
    lineHeight: 16,
  },
  receiptContainer: {
    marginTop: 2,
  },
  uploadButton: {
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
  receiptPreviewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 2,
  },
  receiptThumbnail: {
    width: 48,
    height: 60,
    borderRadius: 8,
    backgroundColor: "#eee",
  },
  receiptActionText: {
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
  saveButton: {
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
  deleteButton: {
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
  modalItemExample: {
    marginTop: 3,
    fontSize: 12,
    lineHeight: 16,
  },
});