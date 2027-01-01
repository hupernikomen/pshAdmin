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
import Load from "../componentes/Load";
import { Camera } from "lucide-react-native";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { MINISTRIES } from "../constants/ministries";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import AppPicker from "../componentes/AppPicker";

// 👈 Importando os hooks especializados
import { useFinancial } from "../context/FinancialContext";
import { useChurch } from "../context/ChurchContext";

// 👈 Importando o serviço isolado de Registro
import {
  parseNumber,
  roundCurrency,
  startOfDay,
  addOneMonth,
  isFutureDate,
  buildInstallments,
  saveImageToStorage,
  // CORREÇÃO 31 — escritas no Firestore fora da tela: a criação do
  // registro com débito da caixinha, a baixa na origem e a remoção da
  // projeção vivem no serviço; a tela só orquestra e valida.
  saveRecordWithDebit,
  removeLinkedProjection,
  settleLinkedSource,
} from "../services/recordService";
import { classifyExpenseCategory } from "../domain/expenseCategoryRules";
// Pedido de avaliação na Play Store: conta os registros inseridos e,
// ao chegar no terceiro, pede a avaliação (uma única vez).
import { registrarRegistroInserido } from "../utils/appReview";
// CORREÇÃO 27 — opções do registro e galeria de recibo num único lugar:
// TIPOS_ENTRADA, CONDICOES_PAGAMENTO e NATUREZAS_DESPESA viviam copiados
// aqui e em EditarRegistro.js; agora vêm de constants/opcoesRegistro.js.
import {
  INCOME_TYPES,
  PAYMENT_TERMS,
  EXPENSE_NATURES,
} from "../constants/recordOptions";
import { chooseImageFromGallery } from "../utils/receiptImage";

const RECEIPT_METHODS = [
  { id: "Pix", label: "Pix", descricao: "Transferência ou chave Pix" },
  { id: "Espécie", label: "Espécie", descricao: "Dinheiro vivo em cédulas/moedas" },
];

function normalizeMinistryOption(ministryValue) {
  const raw = String(ministryValue || "").trim();
  if (!raw) return "";
  const match = (MINISTRIES || []).find(
    (m) => String(m).trim().toLowerCase() === raw.toLowerCase()
  );
  return match || raw;
}

function formatValueForInput(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === "") {
    return "";
  }
  const num =
    typeof rawValue === "number" ? rawValue : parseNumber(rawValue);
  if (!Number.isFinite(num) || num <= 0) return "";
  return Number(num).toFixed(2).replace(".", ",");
}

export default function NewRecord() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const route = useRoute();
  const scrollViewRef = useRef(null);

  // Guarda do carregamento das caixinhas na abertura (melhoria picker):
  // garante que o efeito de carga rode no máximo uma vez por montagem.
  const cashBoxesCheckedRef = useRef(false);

  // 👈 Consumindo do FinanceiroContext
  const {
    loading,
    setLoading,
    financesReady,
    fetchMovementHistory,
    fetchFinancialSummary,
    loadFixedExpenses,
    cashBoxes,
    availableBalance,
    loadCashBoxes,
    currencyFormatter,
  } = useFinancial();

  // 👈 Consumindo do IgrejaContext
  const { getChurchId, canEditFinances, activeChurch } = useChurch();

  const { showAlert } = useAppAlert();
  const { uid } = useAuth();

  const brand = colors.brand;
  const text = colors.text;
  const muted = colors.muted;
  const card = colors.card;
  const bg = colors.background;
  const placeholder = "#b7babcff";
  const danger = colors.negative;

  const [movementType, setMovementType] = useState(null);
  const [type, setType] = useState(null);
  const [receiptMethod, setReceiptMethod] = useState(null);
  const [expenseNature, setExpenseNature] = useState("consumo");
  const [date, setDate] = useState(new Date());
  const [firstInstallmentDate, setFirstInstallmentDate] = useState(() =>
    addOneMonth(new Date())
  );
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showFirstDatePicker, setShowFirstDatePicker] = useState(false);
  const [description, setDescription] = useState("");
  const [totalAmount, setTotalAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [installmentCount, setInstallmentCount] = useState("1");
  const [receiptUri, setReceiptUri] = useState(null);
  const [paymentOrigin, setPaymentOrigin] = useState("geral");
  const [cashBoxId, setCashBoxId] = useState(null);
  const [ministry, setMinistry] = useState("");

  const [cameFromProjection, setCameFromProjection] = useState(false);
  const [projectionId, setProjectionId] = useState(null);
  const [fixedExpenseId, setFixedExpenseId] = useState(null);
  const [sourceBillId, setSourceBillId] = useState(null);
  const [sourceInstallmentNumber, setSourceInstallmentNumber] = useState(null);

  useEffect(() => {
    const expense = route.params?.preencherGasto;
    if (expense) {
      const movement = expense.tipoMovimento || "saida";
      setMovementType(movement);
      setType(
        movement === "saida"
          ? expense.tipo === "Parcelado" || expense.tipo === "Parcelada"
            ? "Parcelado"
            : "À vista"
          : expense.tipo || null
      );
      // Correção 21: classificação canônica (antes cópia local que só
      // olhava categoriaBem; agora tipo "Fixa"/despesaFixa do gasto
      // projetado também preenchem a natureza correta).
      setExpenseNature(classifyExpenseCategory(expense) ?? "consumo");
      setDescription(expense.descricao || "");
      setMinistry(normalizeMinistryOption(expense.ministerio));
      setNotes(expense.observacao || "");

      const receivedAmount =
        expense.valor ?? expense.valorPrevisto ?? expense.valorTotal ?? "";
      const formattedAmount = formatValueForInput(receivedAmount);
      if (formattedAmount) {
        setTotalAmount(formattedAmount);
      }

      if (expense.quantidadeParcelas) {
        setInstallmentCount(String(expense.quantidadeParcelas));
      }

      if (expense.data) {
        const dt = new Date(Number(expense.data) || expense.data);
        if (!Number.isNaN(dt.getTime())) {
          setDate(isFutureDate(dt) ? new Date() : dt);
        } else {
          setDate(new Date());
        }
      } else {
        setDate(new Date());
      }

      setCameFromProjection(Boolean(expense.veioDaProjecao));
      setProjectionId(expense.projecaoId || null);
      setFixedExpenseId(expense.despesaFixaId || null);
      setSourceBillId(expense.origemContaId || null);
      setSourceInstallmentNumber(expense.parcelaNumero ?? null);
    } else {
      setExpenseNature("consumo");
      setCameFromProjection(false);
      setProjectionId(null);
      setFixedExpenseId(null);
      setSourceBillId(null);
      setSourceInstallmentNumber(null);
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
    if (!financesReady || cashBoxesCheckedRef.current) return;
    cashBoxesCheckedRef.current = true;
    if ((cashBoxes || []).length === 0) {
      loadCashBoxes?.();
    }
  }, [financesReady, cashBoxes, loadCashBoxes]);

  const isExpense = movementType === "saida";
  const typeOptions = isExpense ? PAYMENT_TERMS : INCOME_TYPES;
  const churchId = getChurchId?.() || activeChurch?.id || null;

  const ministryOptions = useMemo(() => {
    const base = [...(MINISTRIES || [])];
    if (ministry && !base.includes(ministry)) {
      base.unshift(ministry);
    }
    return base.map((m) => ({
      label: m,
      value: m,
    }));
  }, [ministry]);

  const installmentCountNum = parseInt(installmentCount, 10) || 0;
  const totalValue = parseNumber(totalAmount);
  const installmentPreview =
    type === "Parcelado" && installmentCountNum > 0 && totalValue > 0
      ? roundCurrency(totalValue / installmentCountNum)
      : 0;

  const cashBoxReferenceAmount = useMemo(() => {
    if (type === "Parcelado") {
      return installmentPreview > 0 ? installmentPreview : 0;
    }
    return totalValue > 0 ? totalValue : 0;
  }, [type, installmentPreview, totalValue]);

  // MELHORIA PICKER CAIXINHA — valor de referência com debounce: o valor ao
  // vivo muda a cada tecla digitada e faria o picker piscar (aparecer e
  // sumir) enquanto o usuário digita. A elegibilidade e a visibilidade do
  // picker usam este valor, atualizado só ~500ms após a última tecla. O
  // salvamento e a validação final continuam usando o valor ao vivo
  // (`totalNum`/`previewParcela`) — a validação de saldo insuficiente em
  // `salvarRegistroComDebito` não muda.
  const [debouncedCashBoxReferenceAmount, setDebouncedCashBoxReferenceAmount] =
    useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedCashBoxReferenceAmount(cashBoxReferenceAmount);
    }, 500);
    return () => clearTimeout(timer);
  }, [cashBoxReferenceAmount]);

  const eligibleCashBoxes = useMemo(() => {
    if (movementType !== "saida" || !(debouncedCashBoxReferenceAmount > 0)) {
      return [];
    }
    return (cashBoxes || []).filter((c) => {
      const saldo = Number(c.valor) || 0;
      return saldo > 0 && saldo + 0.001 >= debouncedCashBoxReferenceAmount;
    });
  }, [cashBoxes, movementType, debouncedCashBoxReferenceAmount]);

  const showCashBoxPicker =
    movementType === "saida" &&
    debouncedCashBoxReferenceAmount > 0 &&
    eligibleCashBoxes.length > 0;

  // MELHORIA PICKER CAIXINHA — visibilidade animada: `pickerVisivel`
  // espelha `mostrarPickerCaixinha`, mas a troca é animada com
  // LayoutAnimation (mesmo padrão de `src/componentes/SwipeCard.js`), para o
  // campo deslizar/aparecer de forma suave em vez de empurrar o resto da
  // tela de repente. É `pickerVisivel` que decide a renderização do
  // `<AppPicker>` abaixo.
  const [pickerVisible, setPickerVisible] = useState(false);

  useEffect(() => {
    if (showCashBoxPicker === pickerVisible) return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setPickerVisible(showCashBoxPicker);
  }, [showCashBoxPicker, pickerVisible]);

  useEffect(() => {
    if (!movementType) return;

    if (movementType !== "entrada") {
      setReceiptMethod(null);
    }

    if (movementType !== "saida") {
      setPaymentOrigin("geral");
      setCashBoxId(null);
      setMinistry("");
      setExpenseNature("consumo");
      return;
    }

    // Observa a visibilidade efetiva do picker (debounce + animação): quando
    // ele some, a seleção é limpa para nunca ficar inconsistente com a
    // elegibilidade.
    if (!pickerVisible) {
      setPaymentOrigin("geral");
      setCashBoxId(null);
      return;
    }

    if (cashBoxId) {
      const aindaElegivel = eligibleCashBoxes.some((c) => c.id === cashBoxId);
      if (!aindaElegivel) {
        setCashBoxId(null);
        setPaymentOrigin("geral");
      }
    }
  }, [movementType, pickerVisible, cashBoxId, eligibleCashBoxes]);

  function chooseType(type) {
    setType(type);
    if (type === "Parcelado") {
      if (!installmentCount || installmentCount === "1") setInstallmentCount("2");
      setFirstInstallmentDate(addOneMonth(date));
    }
  }

  function paidAmountOnCreation(amount) {
    if (type === "Parcelado") return 0;
    if (isFutureDate(date)) return 0;
    return amount;
  }

  function calculateBalanceAfterRecord({ movement, effectiveAmount }) {
    const currentBalance = Number(availableBalance) || 0;
    const delta = Number(effectiveAmount) || 0;
    if (movement === "entrada") {
      return roundCurrency(currentBalance + delta);
    }
    if (paymentOrigin === "caixinha" && cashBoxId) {
      return roundCurrency(currentBalance);
    }
    return roundCurrency(currentBalance - delta);
  }

  // CORREÇÃO 27 — a abertura da galeria vive em utils/reciboImagem.js
  // (mesma implementação que EditarRegistro.js usava); aqui só aplicamos
  // a URI ao estado de recibo desta tela.
  async function chooseFromGallery() {
    try {
      const uri = await chooseImageFromGallery();
      if (!uri) return;
      setReceiptUri(uri);
    } catch (error) {
      showAlert({ title: "Erro", message: "Não foi possível abrir a galeria." });
    }
  }

  function validateExpenseOrigin(amountPaidNow) {
    if (movementType !== "saida") return true;
    if (!(amountPaidNow > 0)) return true;

    if (paymentOrigin === "geral" || !cashBoxId) {
      if (amountPaidNow > (Number(availableBalance) || 0) + 0.001) {
        showAlert({
          title: "Saldo insuficiente",
          message: `Caixa livre disponível: R$ ${currencyFormatter.format(
            availableBalance || 0
          )}`,
        });
        return false;
      }
      return true;
    }

    const box = eligibleCashBoxes.find((c) => c.id === cashBoxId);
    if (!box) {
      showAlert({
        title: "Caixinha indisponível",
        message:
          "A caixinha selecionada não possui saldo suficiente para este pagamento.",
      });
      return false;
    }

    if (amountPaidNow > (Number(box.valor) || 0) + 0.001) {
      showAlert({
        title: "Saldo insuficiente",
        message: `"${box.nome}" tem R$ ${currencyFormatter.format(box.valor || 0)}`,
      });
      return false;
    }

    return true;
  }

  
  
  async function saveRecord() {
    if (!uid) {
      showAlert({ title: "Atenção", message: "Faça login novamente." });
      return;
    }
    if (!churchId) {
      showAlert({ title: "Atenção", message: "Nenhuma igreja selecionada." });
      return;
    }
    const canEdit = canEditFinances?.() !== false;
    if (!canEdit) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil é de Conselheiro Fiscal nesta igreja.",
      });
      return;
    }
    if (!movementType) {
      showAlert({ title: "Atenção", message: "Selecione Entrada ou Saída." });
      return;
    }
    if (!type || !description || !totalAmount) {
      showAlert({
        title: "Atenção",
        message: "Preencha os campos obrigatórios.",
      });
      return;
    }

    if (isFutureDate(date)) {
      showAlert({
        title: "Data inválida",
        message:
          "Não é permitido registrar lançamentos com data superior a hoje.",
      });
      return;
    }

    const selectedCashBox = eligibleCashBoxes.find((c) => c.id === cashBoxId);
    const effectiveOrigin = selectedCashBox ? "caixinha" : "geral";
    const effectiveCashBoxId = selectedCashBox ? selectedCashBox.id : null;
    const effectiveCashBoxName = selectedCashBox ? selectedCashBox.nome || null : null;

    const amount = parseNumber(totalAmount);

    if (!(amount > 0)) {
      showAlert({ title: "Atenção", message: "Informe o valor total." });
      return;
    }

    const partial = paidAmountOnCreation(amount);
    // Correção 21: classificação canônica no lugar da cópia local.
    // O estado do picker só assume "consumo" | "duravel" | "fixa",
    // então o resultado é o mesmo de antes.
    const finalCategory =
      classifyExpenseCategory({ tipoMovimento: "saida", categoriaBem: expenseNature }) ??
      "consumo";
    const isFixedExpense = finalCategory === "fixa";

    if (type === "Parcelado") {
      const count = parseInt(installmentCount, 10) || 1;
      if (count < 1) {
        showAlert({
          title: "Atenção",
          message: "Informe a quantidade de parcelas.",
        });
        return;
      }
      if (!firstInstallmentDate) {
        showAlert({
          title: "Atenção",
          message: "Informe a data da primeira parcela.",
        });
        return;
      }
      if (!validateExpenseOrigin(partial)) return;

      setLoading(true);
      try {
        const built = buildInstallments({
          totalAmount: amount,
          quantity: count,
          baseDate: firstInstallmentDate,
          paidNowAmount: partial,
          paymentOrigin: effectiveOrigin,
          cashBoxId: effectiveCashBoxId,
          cashBoxName: effectiveCashBoxName,
        });

        const cloudReceiptUrl = receiptUri
          ? await saveImageToStorage(receiptUri, churchId)
          : null;

        const balanceAfter = calculateBalanceAfterRecord({
          movement: "saida",
          effectiveAmount: built.valorPagoTotal,
        });

        await saveRecordWithDebit({
          igrejaId: churchId,
          idUsuario: uid,
          tipoMovimento: "saida",
          tipo: "Parcelado",
          condicaoPagamento: "Parcelado",
          categoriaBem: finalCategory,
          despesaFixa: isFixedExpense,
          despesaFixaId: fixedExpenseId || null,
          origemContaId: sourceBillId || null,
          data: startOfDay(date),
          dataPrimeiraParcela: startOfDay(firstInstallmentDate),
          descricao: description.trim(),
          valorTotal: amount,
          observacao: notes.trim(),
          quantidadeParcelas: count,
          parcelas: built.parcelas,
          valoresPagos: built.valoresPagos,
          valorPagoTotal: built.valorPagoTotal,
          saldoAposRegistro: balanceAfter,
          status: built.status,
          origemPagamento: effectiveOrigin,
          caixinhaId: effectiveCashBoxId,
          caixinhaNome: effectiveCashBoxName,
          ministerio: ministry || null,
          reciboUrl: cloudReceiptUrl,
          veioDaProjecao: cameFromProjection,
          projecaoId: projectionId,
          reg: Date.now(),
          createdAt: Date.now(),
        }, built.valorPagoTotal, {
          churchId,
          userId: uid,
          movementType,
          paymentOrigin,
          cashBoxId,
        });
        await settleLinkedSource({
          paidNowAmount: built.valorPagoTotal,
          fixedExpenseId,
          sourceAccountId: sourceBillId,
          sourceInstallmentNumber,
          paymentDateTimestamp: startOfDay(date),
          effectiveOrigin,
          effectiveCashBoxId,
          effectiveCashBoxName,
        });
        await removeLinkedProjection(cameFromProjection, projectionId);

        const updatedList = await fetchMovementHistory();
        await Promise.all([
          fetchFinancialSummary(),
          loadFixedExpenses?.(updatedList),
          loadCashBoxes?.(),
        ]);

        navigation.goBack();
        // Conta o registro inserido: no terceiro, pede a avaliação na
        // Play Store (uma única vez). Sem `await` para não atrasar a volta.
        registrarRegistroInserido();
      } catch (e) {
        showAlert({
          title: "Erro",
          message: e.message || "Não foi possível salvar",
        });
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!validateExpenseOrigin(partial)) return;
    setLoading(true);
    try {
      const cloudReceiptUrl = receiptUri
        ? await saveImageToStorage(receiptUri, churchId)
        : null;

      const balanceAfter = calculateBalanceAfterRecord({
        movement: movementType,
        effectiveAmount: partial,
      });

      const base = {
        igrejaId: churchId,
        idUsuario: uid,
        tipoMovimento: movementType,
        tipo: type,
        data: startOfDay(date),
        descricao: description.trim(),
        valorTotal: amount,
        observacao: notes.trim(),
        reciboUrl: cloudReceiptUrl,
        saldoAposRegistro: balanceAfter,
        status: partial >= amount ? "quitada" : "aberta",
        veioDaProjecao: cameFromProjection,
        projecaoId: projectionId,
        reg: Date.now(),
        createdAt: Date.now(),
      };

      if (movementType === "entrada") {
        base.formaRecebimento = receiptMethod || null;
        base.valoresRecebidos =
          partial > 0
            ? [
                {
                  valor: partial,
                  data: startOfDay(date),
                  id: Date.now().toString(),
                  formaRecebimento: receiptMethod || null,
                },
              ]
            : [];
        base.valorRecebidoTotal = partial;
      } else {
        base.condicaoPagamento = "À vista";
        base.categoriaBem = finalCategory;
        base.despesaFixa = isFixedExpense;
        base.despesaFixaId = fixedExpenseId || null;
        base.origemContaId = sourceBillId || null;
        base.valoresPagos =
          partial > 0
            ? [
                {
                  valor: partial,
                  data: startOfDay(date),
                  id: Date.now().toString(),
                  origemPagamento: effectiveOrigin,
                  caixinhaId: effectiveCashBoxId,
                  caixinhaNome: effectiveCashBoxName,
                },
              ]
            : [];
        base.valorPagoTotal = partial;
        base.quantidadeParcelas = 1;
        base.origemPagamento = effectiveOrigin;
        base.caixinhaId = effectiveCashBoxId;
        base.caixinhaNome = effectiveCashBoxName;
        base.ministerio = ministry || null;
      }

      await saveRecordWithDebit(base, partial, {
        churchId,
        userId: uid,
        movementType,
        paymentOrigin,
        cashBoxId,
      });
      await settleLinkedSource({
        paidNowAmount: partial,
        fixedExpenseId,
        sourceAccountId: sourceBillId,
        sourceInstallmentNumber,
        paymentDateTimestamp: startOfDay(date),
        effectiveOrigin,
        effectiveCashBoxId,
        effectiveCashBoxName,
      });
      await removeLinkedProjection(cameFromProjection, projectionId);

      const updatedList = await fetchMovementHistory();
      await Promise.all([
        fetchFinancialSummary(),
        loadFixedExpenses?.(updatedList),
        loadCashBoxes?.(),
      ]);

      navigation.goBack();
      // Conta o registro inserido: no terceiro, pede a avaliação na
      // Play Store (uma única vez). Sem `await` para não atrasar a volta.
      registrarRegistroInserido();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e.message || "Não foi possível salvar",
      });
    } finally {
      setLoading(false);
    }
  }

  if (loading) return <Load />;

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
            const active = movementType === item;
            const disabled = cameFromProjection;

            return (
              <TouchableOpacity
                key={item}
                style={[
                  styles.segmentBtn,
                  active && { backgroundColor: brand },
                  disabled && { opacity: 0.5 },
                ]}
                disabled={disabled}
                onPress={() => {
                  if (disabled) return;
                  setMovementType(item);
                  setType(item === "saida" ? "À vista" : null);
                }}
              >
                <AppText
                  variant="medium"
                  style={[
                    styles.segmentText,
                    { color: muted },
                    active && { color: "#fff" },
                  ]}
                >
                  {item === "entrada" ? "Entrada" : "Saída"}
                </AppText>
              </TouchableOpacity>
            );
          })}
        </View>

        {movementType && (
          <>
            <View style={styles.section}>
              <AppPicker
                label={isExpense ? "Condição de pagamento" : "Tipo"}
                value={type}
                placeholder={
                  isExpense ? "Selecione À vista ou Parcelado" : "Selecione o tipo"
                }
                options={typeOptions.map((item) => ({
                  label: item.id,
                  value: item.id,
                  description: item.exemplo,
                }))}
                onChange={(value) => chooseType(value)}
              />

              {movementType === "entrada" && (
                <AppPicker
                  label="Forma de recebimento"
                  value={receiptMethod}
                  placeholder="Selecione Pix ou Espécie"
                  clearLabel="Não informada"
                  options={RECEIPT_METHODS.map((method) => ({
                    label: method.label,
                    value: method.id,
                    description: method.descricao,
                  }))}
                  onChange={(value) => setReceiptMethod(value)}
                />
              )}

              {isExpense && (
                <AppPicker
                  label="Natureza da despesa"
                  value={expenseNature}
                  options={EXPENSE_NATURES.map((category) => ({
                    label: category.label,
                    value: category.id,
                    description: category.descricao,
                  }))}
                  onChange={(value) => setExpenseNature(value)}
                />
              )}

              {type !== "Parcelado" && (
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
                    {date.toLocaleDateString("pt-BR")}
                  </AppText>
                </TouchableOpacity>
              )}

              {showDatePicker && (
                <DateTimePicker
                  value={date}
                  mode="date"
                  maximumDate={new Date()}
                  display="default"
                  onChange={(e, selected) => {
                    setShowDatePicker(false);
                    if (selected) {
                      if (isFutureDate(selected)) {
                        showAlert({
                          title: "Data inválida",
                          message:
                            "Não é permitido escolher uma data superior a hoje.",
                        });
                        return;
                      }
                      setDate(selected);
                      setFirstInstallmentDate(addOneMonth(selected));
                    }
                  }}
                />
              )}

              {isExpense && (
                <AppPicker
                  label="Ministério (opcional)"
                  value={ministry || null}
                  placeholder="Selecione o ministério"
                  clearLabel="Nenhum"
                  options={ministryOptions}
                  onChange={(value) => setMinistry(value || "")}
                />
              )}

              <AppTextInput
                label="Descrição"
                value={description}
                onChangeText={setDescription}
                placeholder="Descreva o registro"
                placeholderTextColor={placeholder}
              />

              <AppTextInput
                label="Valor total"
                value={totalAmount}
                onChangeText={setTotalAmount}
                keyboardType="decimal-pad"
                placeholder="0,00"
                placeholderTextColor={placeholder}
                onFocus={() => {
                  setTimeout(() => {
                    scrollViewRef.current?.scrollToEnd({ animated: true });
                  }, 150);
                }}
              />

              {type === "Parcelado" && (
                <>
                  <AppTextInput
                    label="Quantidade de parcelas"
                    value={installmentCount}
                    onChangeText={setInstallmentCount}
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
                    onPress={() => setShowFirstDatePicker(true)}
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
                      {firstInstallmentDate.toLocaleDateString("pt-BR")}
                    </AppText>
                  </TouchableOpacity>

                  {showFirstDatePicker && (
                    <DateTimePicker
                      value={firstInstallmentDate}
                      mode="date"
                      display="default"
                      onChange={(e, selected) => {
                        setShowFirstDatePicker(false);
                        if (selected) {
                          setFirstInstallmentDate(selected);
                        }
                      }}
                    />
                  )}

                  {installmentPreview > 0 && (
                    <AppText
                      variant="regular"
                      style={[styles.hint, { color: muted }]}
                    >
                      {installmentCountNum}x de R$ {currencyFormatter.format(installmentPreview)}
                    </AppText>
                  )}
                </>
              )}

              {pickerVisible && (
                <AppPicker
                  label="Caixinha de origem (opcional)"
                  value={cashBoxId}
                  placeholder="Pagar com caixinha (opcional)"
                  clearLabel="Nenhuma (usar caixa livre)"
                  options={eligibleCashBoxes.map((box) => ({
                    label: box.nome,
                    value: box.id,
                    subtitle: `Saldo disponível: R$ ${currencyFormatter.format(
                      box.valor || 0
                    )}`,
                  }))}
                  onChange={(value) => {
                    setCashBoxId(value);
                    setPaymentOrigin(value ? "caixinha" : "geral");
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
                <View style={styles.receiptContainer}>
                  {receiptUri ? (
                    <View style={styles.receiptPreviewRow}>
                      <Image
                        source={{ uri: receiptUri }}
                        style={styles.receiptThumbnail}
                      />
                      <View style={{ flex: 1, gap: 4 }}>
                        <TouchableOpacity onPress={chooseFromGallery}>
                          <AppText
                            variant="medium"
                            style={[
                              styles.receiptActionText,
                              { color: brand },
                            ]}
                          >
                            Trocar foto
                          </AppText>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => setReceiptUri(null)}>
                          <AppText
                            variant="medium"
                            style={[styles.receiptActionText, { color: danger }]}
                          >
                            Remover foto
                          </AppText>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={[styles.uploadButton, { borderColor: muted }]}
                      onPress={chooseFromGallery}
                    >
                      <Camera
                        size={20}
                        color={brand}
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

              <AppTextInput
                label="Observação"
                value={notes}
                onChangeText={setNotes}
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
              style={[styles.saveButton, { backgroundColor: brand }]}
              onPress={saveRecord}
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
  receiptContainer: { marginTop: 4 },
  uploadButton: {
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
  receiptPreviewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 4,
  },
  receiptThumbnail: { width: 48, height: 60, borderRadius: 8, backgroundColor: "#eee" },
  receiptActionText: { fontSize: 13 },
  saveButton: {
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  saveText: { color: "#fff", fontSize: 16 },
});