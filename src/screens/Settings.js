import { useEffect, useRef, useState, useCallback } from "react";
import {
  View,
  ActivityIndicator,
  ScrollView,
  TouchableOpacity,
  Switch,
  Pressable,
  StyleSheet,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useTheme, useFocusEffect, useNavigation } from "@react-navigation/native";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { useFinancial } from "../context/FinancialContext";
import { useChurch } from "../context/ChurchContext";
import { roundCurrency, parseNumber } from "../utils/financial";
import {
  resolvePrivacy,
  loadSettingsData,
  saveInitialBalanceConfig,
  savePixKeyConfig,
  saveChurchPrivacy,
  scheduleChurchDeletion,
  cancelChurchDeletion,
} from "../services/settingsService";
import { PLAN_CONFIG } from "../constants/appConfig";
import { Shield } from "lucide-react-native";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";

// Exclusão da igreja (voltou do Menu para cá, decisão do Wilson,
// 28 Dez 2026). Correção 11: o prazo de exclusão tem UMA fonte,
// `PLAN_CONFIG.CHURCH_DELETION_DAYS` (7 dias). Não há fallback local:
// se o appConfig não definir, o erro aparece em vez de um segundo
// valor silencioso.
const DELETION_DAYS = PLAN_CONFIG.CHURCH_DELETION_DAYS;
const DELETION_MS = DELETION_DAYS * 24 * 60 * 60 * 1000;

function formatDate(ts) {
  if (!ts) return "—";
  return new Date(ts).toLocaleDateString("pt-BR");
}

// ATENÇÃO (exclusão por inatividade, correção 9): o "21 dias" dos
// avisos abaixo está em TEXTO DIRETO, sem ler nenhuma constante do
// AppConfig — por decisão do Wilson, o prazo não tem controle no
// appConfig porque nada lá o usaria. A ÚNICA fonte do prazo é
// DIAS_INATIVIDADE_EXCLUSAO em `functions/index.js` (lado do
// servidor, onde a exclusão é executada). Se o prazo no servidor
// mudar um dia, o texto dos avisos precisa ser atualizado junto.

// Linha de campo no estilo Muse: rótulo à esquerda, valor à direita
// com setinha. Tocar na linha abre a edição inline do campo.
// Definida fora do componente para não remontar o TextInput a cada
// render (o que faria o teclado fechar enquanto o usuário digita).
function EditableFieldRow({
  label,
  displayValue,
  value,
  onChangeText,
  placeholder,
  placeholderTextColor,
  editable,
  editing,
  onOpen,
  onBlur,
  onSubmitEditing,
  maxLength,
  keyboardType,
  autoCapitalize,
  returnKeyType,
  rightElement,
  inputRef,
  muted,
  textColor,
}) {
  if (editing) {
    return (
      <View style={styles.editingRow}>
        <Pressable onPress={() => inputRef?.current?.focus?.()}>
          <AppText
            variant="regular"
            style={[styles.fieldLabel, { color: textColor }]}
          >
            {label}
          </AppText>
        </Pressable>
        <AppTextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={placeholderTextColor}
          autoFocus
          maxLength={maxLength}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          returnKeyType={returnKeyType}
          onBlur={onBlur}
          onSubmitEditing={onSubmitEditing}
          rightElement={rightElement}
          containerStyle={styles.inlineField}
          inputStyle={styles.inlineFieldInput}
        />
      </View>
    );
  }

  return (
    <TouchableOpacity
      style={[styles.row, !editable && styles.disabledInput]}
      onPress={onOpen}
      disabled={!editable}
      activeOpacity={0.7}
    >
      <AppText
        variant="regular"
        style={[styles.fieldLabel, { color: textColor }]}
      >
        {label}
      </AppText>
      <AppText
        variant="regular"
        style={[styles.rowValue, { color: muted }]}
        numberOfLines={1}
      >
        {displayValue}
      </AppText>
      {editable && (
        <AppText
          variant="regular"
          style={[styles.rowArrow, { color: muted }]}
        >
          ›
        </AppText>
      )}
    </TouchableOpacity>
  );
}

export default function Settings() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const { uid } = useAuth();
  const { showAlert } = useAppAlert();

  const { fetchMovementHistory, fetchFinancialSummary } = useFinancial();

  const {
    activeChurch,
    updateChurchName,
    createChurch,
    getChurchId,
    canEditFinances,
    loadUserChurches,
  } = useChurch();

  const [name, setName] = useState("");
  const [initialBalanceId, setInitialBalanceId] = useState(null);
  const [balanceAmount, setBalanceAmount] = useState("");
  const [pixKey, setPixKey] = useState("");
  const [basePixConfig, setBasePixConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [editingField, setEditingField] = useState(null);

  const [processingDeletion, setProcessingDeletion] = useState(false);
  const [newChurchModalOpen, setNewChurchModalOpen] = useState(false);
  const [newChurchName, setNewChurchName] = useState("");
  const [creatingNewChurch, setCreatingNewChurch] = useState(false);

  const [churchPrivacy, setChurchPrivacy] = useState(() =>
    resolvePrivacy(activeChurch?.privacidade)
  );

  const nameFieldRef = useRef(null);
  const balanceFieldRef = useRef(null);
  const pixFieldRef = useRef(null);
  const switchingFieldRef = useRef(false);
  const savedNameRef = useRef("");
  const savedBalanceRef = useRef(null);
  const balanceIdRef = useRef(null);
  const savedPixKeyRef = useRef("");
  const basePixConfigRef = useRef(null);
  const currentNameRef = useRef("");
  const currentAmountRef = useRef("");
  const currentPixKeyRef = useRef("");
  const savingRef = useRef(false);
  const savingBalanceRef = useRef(false);
  const privacyRef = useRef(churchPrivacy);

  const noChurch = !activeChurch?.id;
  const isAdmin = activeChurch?.papel === "admin";

  const canManageFinances = canEditFinances
    ? canEditFinances()
    : activeChurch?.papel === "admin" || activeChurch?.papel === "tesoureiro";

  const churchId = getChurchId?.() || activeChurch?.id || null;

  const deletionScheduledAt = Number(activeChurch?.exclusaoPrevistaEm) || 0;
  const deletionScheduled = deletionScheduledAt > 0;

  const brand = colors.brand || colors.primary || "#65C556";
  const placeholder = colors.muted || (dark ? "#666" : "#bbb");
  const muted = colors.muted || placeholder;

  useEffect(() => {
    navigation?.setOptions?.({
      title: noChurch ? "Criação de Igreja" : "Configurações",
    });
  }, [navigation, noChurch]);

  useEffect(() => {
    currentNameRef.current = name;
  }, [name]);

  useEffect(() => {
    currentAmountRef.current = balanceAmount;
  }, [balanceAmount]);

  useEffect(() => {
    currentPixKeyRef.current = pixKey;
  }, [pixKey]);

  useEffect(() => {
    balanceIdRef.current = initialBalanceId;
  }, [initialBalanceId]);

  useEffect(() => {
    basePixConfigRef.current = basePixConfig;
  }, [basePixConfig]);

  useEffect(() => {
    privacyRef.current = churchPrivacy;
  }, [churchPrivacy]);

  useEffect(() => {
    const resolved = resolvePrivacy(activeChurch?.privacidade);
    privacyRef.current = resolved;
    setChurchPrivacy(resolved);
  }, [
    churchId,
    activeChurch?.privacidade?.ocultarNomesDoadores,
    activeChurch?.privacidade?.ocultarNomesApp,
    activeChurch?.privacidade?.ocultarNomesLeitores,
  ]);

  useEffect(() => {
    loadData();
  }, [churchId, activeChurch?.nome, activeChurch?.exclusaoPrevistaEm]);

  async function loadData() {
    setLoading(true);
    try {
      const n = activeChurch?.nome || "";
      setName(n);
      savedNameRef.current = n;
      currentNameRef.current = n;

      const data = await loadSettingsData(churchId);
      setInitialBalanceId(data.initialBalanceId);
      balanceIdRef.current = data.initialBalanceId;
      setBalanceAmount(data.balanceValue);
      currentAmountRef.current = data.balanceValue;
      savedBalanceRef.current = data.savedBalance;

      setBasePixConfig(data.basePixConfig);
      basePixConfigRef.current = data.basePixConfig;
      setPixKey(data.pixKey);
      savedPixKeyRef.current = data.pixKey;
      currentPixKeyRef.current = data.pixKey;
    } catch (e) {
      console.log("Erro carregar Configurações:", e);
    } finally {
      setLoading(false);
    }
  }

  async function saveInitialBalanceToDatabase({
    targetChurchId,
    userId,
    amountText,
  }) {
    if (!targetChurchId || !userId) return;
    if (savingBalanceRef.current) return;

    const cleanText = String(amountText || "").trim();
    if (!cleanText) return;

    const amount = roundCurrency(parseNumber(cleanText));
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error("Informe um saldo inicial válido.");
    }

    if (
      savedBalanceRef.current != null &&
      Math.abs(amount - savedBalanceRef.current) < 0.001
    ) {
      return;
    }

    savingBalanceRef.current = true;
    try {
      const result = await saveInitialBalanceConfig({
        targetChurchId,
        userId,
        amountText: cleanText,
        currentBalanceId: balanceIdRef.current,
      });
      setInitialBalanceId(result.initialBalanceId);
      balanceIdRef.current = result.initialBalanceId;
      savedBalanceRef.current = result.savedBalance;
    } finally {
      savingBalanceRef.current = false;
    }
  }

  async function handleCreateChurch() {
    const cleanName = String(name || "").trim();
    if (!cleanName) {
      showAlert({ title: "Atenção", message: "Informe o nome da igreja." });
      return;
    }
    if (!createChurch) {
      showAlert({
        title: "Erro",
        message: "Função de criar igreja indisponível.",
      });
      return;
    }
    if (creating) return;

    const balanceText = String(balanceAmount || "").trim();
    const initialAmount = balanceText ? roundCurrency(parseNumber(balanceText)) : 0;
    if (balanceText && (!Number.isFinite(initialAmount) || initialAmount < 0)) {
      showAlert({
        title: "Valor inválido",
        message: "Informe um saldo inicial válido (zero ou maior).",
      });
      return;
    }

    try {
      setCreating(true);
      const newChurchId = await createChurch(cleanName);

      if (balanceText && uid && newChurchId) {
        try {
          await saveInitialBalanceToDatabase({
            targetChurchId: newChurchId,
            userId: uid,
            amountText: balanceText,
          });
          await Promise.all([fetchMovementHistory(), fetchFinancialSummary?.()]);
        } catch (balanceError) {
          showAlert({
            title: "Igreja criada com aviso",
            message:
              balanceError?.message ||
              "A igreja foi criada, mas não foi possível salvar o saldo inicial.",
          });
        }
      }
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível criar a igreja.",
      });
    } finally {
      setCreating(false);
    }
  }

  async function persistName(newName) {
    if (noChurch || !isAdmin) return;
    const cleanName = String(newName || "").trim();
    if (!cleanName) return;
    if (cleanName === savedNameRef.current) return;
    if (savingRef.current) return;

    try {
      savingRef.current = true;
      await updateChurchName(cleanName);
      savedNameRef.current = cleanName;
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar o nome.",
      });
    } finally {
      savingRef.current = false;
    }
  }

  async function persistBalance(amountText) {
    if (noChurch || !canManageFinances || !uid || !churchId) return;

    const amount = roundCurrency(parseNumber(amountText));
    if (!Number.isFinite(amount) || amount < 0) return;

    if (!String(amountText || "").trim() && savedBalanceRef.current == null) {
      return;
    }

    if (
      savedBalanceRef.current != null &&
      Math.abs(amount - savedBalanceRef.current) < 0.001
    ) {
      return;
    }

    try {
      await saveInitialBalanceToDatabase({
        targetChurchId: churchId,
        userId: uid,
        amountText,
      });
      await Promise.all([fetchMovementHistory(), fetchFinancialSummary?.()]);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar o saldo inicial.",
      });
    }
  }

  async function persistPixKey(keyText) {
    if (noChurch || !canManageFinances || !churchId || deletionScheduled) return;

    const cleanKey = String(keyText || "").trim();
    if (cleanKey === savedPixKeyRef.current) return;
    if (savingRef.current) return;

    try {
      savingRef.current = true;
      const result = await savePixKeyConfig({
        churchId,
        churchName: activeChurch?.nome,
        currentName: currentNameRef.current,
        keyText: cleanKey,
        basePixConfig: basePixConfigRef.current,
      });
      if (result) {
        savedPixKeyRef.current = result.pixKey;
        basePixConfigRef.current = result.basePixConfig;
        setBasePixConfig(result.basePixConfig);
      }
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar a chave Pix.",
      });
    } finally {
      savingRef.current = false;
    }
  }

  async function handleTogglePrivacy(field, newValue) {
    if (noChurch || !canManageFinances || !churchId || deletionScheduled) {
      return;
    }

    const previous = privacyRef.current;
    const updated = {
      ...previous,
      [field]: Boolean(newValue),
    };

    privacyRef.current = updated;
    setChurchPrivacy(updated);

    try {
      await saveChurchPrivacy(churchId, updated);
    } catch (e) {
      console.log("Erro ao salvar privacidade da igreja:", e);
      privacyRef.current = previous;
      setChurchPrivacy(previous);
      showAlert({
        title: "Erro",
        message:
          e?.message || "Não foi possível salvar a configuração de privacidade.",
      });
    }
  }

  useFocusEffect(
    useCallback(() => {
      return () => {
        if (!noChurch) {
          if (isAdmin) persistName(currentNameRef.current);
          if (canManageFinances) {
            persistBalance(currentAmountRef.current);
            persistPixKey(currentPixKeyRef.current);
          }
        }
      };
    }, [noChurch, isAdmin, canManageFinances, uid, churchId, deletionScheduled])
  );

  function requestScheduleDeletion() {
    if (!isAdmin || !churchId || processingDeletion) return;

    const churchName = activeChurch?.nome || "esta igreja";
    const scheduledDate = formatDate(Date.now() + DELETION_MS);

    showAlert({
      title: "Agendar exclusão",
      message: `A igreja "${churchName}" será excluída permanentemente em ${DELETION_DAYS} dias (${scheduledDate}).\n\nAté lá você pode cancelar a exclusão. Depois dessa data, todos os dados da igreja serão apagados do servidor (registros, caixinhas, membros, despesas fixas, vendas e QR, projeções e lixeira) e você poderá criar uma nova Igreja.`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Agendar exclusão",
          style: "destructive",
          onPress: scheduleDeletion,
        },
      ],
    });
  }

  async function scheduleDeletion() {
    if (!churchId) return;

    try {
      setProcessingDeletion(true);
      await scheduleChurchDeletion(churchId, uid);

      if (typeof loadUserChurches === "function") {
        await loadUserChurches();
      }

      showAlert({
        title: "Exclusão agendada",
        message: `A igreja será excluída em ${formatDate(
          Date.now() + DELETION_MS
        )}. Você pode cancelar antes disso ou criar uma nova igreja aqui nesta tela.`,
      });
    } catch (e) {
      console.log("Erro agendar exclusão:", e);
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível agendar a exclusão.",
      });
    } finally {
      setProcessingDeletion(false);
    }
  }

  function requestCancelDeletion() {
    if (!isAdmin || !churchId || processingDeletion) return;

    showAlert({
      title: "Cancelar exclusão",
      message:
        "A igreja deixará de estar marcada para exclusão e continuará ativa normalmente.",
      buttons: [
        { text: "Voltar", style: "cancel" },
        {
          text: "Manter igreja",
          onPress: cancelDeletion,
        },
      ],
    });
  }

  async function cancelDeletion() {
    if (!churchId) return;

    try {
      setProcessingDeletion(true);
      await cancelChurchDeletion(churchId);

      if (typeof loadUserChurches === "function") {
        await loadUserChurches();
      }

      showAlert({
        title: "Exclusão cancelada",
        message: "A igreja permanece ativa.",
      });
    } catch (e) {
      console.log("Erro cancelar exclusão:", e);
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível cancelar a exclusão.",
      });
    } finally {
      setProcessingDeletion(false);
    }
  }

  function openNewChurchModal() {
    if (!createChurch) {
      showAlert({
        title: "Erro",
        message: "Função de criar igreja indisponível.",
      });
      return;
    }
    setNewChurchName("");
    setNewChurchModalOpen(true);
  }

  async function handleConfirmNewChurch() {
    const cleanName = String(newChurchName || "").trim();
    if (!cleanName) {
      showAlert({ title: "Atenção", message: "Informe o nome da nova igreja." });
      return;
    }
    if (!createChurch) {
      showAlert({
        title: "Erro",
        message: "Função de criar igreja indisponível.",
      });
      return;
    }
    if (creatingNewChurch) return;

    try {
      setCreatingNewChurch(true);
      await createChurch(cleanName);
      setNewChurchModalOpen(false);
      setNewChurchName("");
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível criar a nova igreja.",
      });
    } finally {
      setCreatingNewChurch(false);
    }
  }

  if (loading) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={brand} />
      </View>
    );
  }

  if (noChurch) {
    return (
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.card, { backgroundColor: colors.soft }]}>
          <EditableFieldRow
            label="Nome da igreja"
            displayValue={name || "Ex.: Igreja Central"}
            value={name}
            onChangeText={setName}
            placeholder="Ex.: Igreja Central"
            placeholderTextColor={placeholder}
            editable
            editing={editingField === "nome"}
            onOpen={() => setEditingField("nome")}
            onBlur={() => {
              if (switchingFieldRef.current) {
                switchingFieldRef.current = false;
                return;
              }
              setEditingField(null);
            }}
            onSubmitEditing={() => {
              switchingFieldRef.current = true;
              setEditingField("saldo");
            }}
            inputRef={nameFieldRef}
            maxLength={25}
            autoCapitalize="words"
            returnKeyType="next"
            muted={muted}
            textColor={colors.text}
          />

          <View
            style={[styles.separator, { backgroundColor: colors.border }]}
          />

          <EditableFieldRow
            label="Saldo inicial"
            displayValue={balanceAmount || "0,00"}
            value={balanceAmount}
            onChangeText={setBalanceAmount}
            placeholder="0,00"
            placeholderTextColor={placeholder}
            editable
            editing={editingField === "saldo"}
            onOpen={() => setEditingField("saldo")}
            onBlur={() => setEditingField(null)}
            onSubmitEditing={handleCreateChurch}
            inputRef={balanceFieldRef}
            keyboardType="decimal-pad"
            returnKeyType="done"
            rightElement={
              <AppText
                variant="regular"
                style={[styles.prefix, { color: muted }]}
              >
                R$
              </AppText>
            }
            muted={muted}
            textColor={colors.text}
          />
        </View>

        <TouchableOpacity
          style={[
            styles.createButton,
            { backgroundColor: brand },
            creating && { opacity: 0.7 },
          ]}
          onPress={handleCreateChurch}
          disabled={creating}
          activeOpacity={0.85}
        >
          {creating ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <AppText variant="bold" style={styles.createButtonText}>
              Criar igreja
            </AppText>
          )}
        </TouchableOpacity>

        <View style={[styles.note, { backgroundColor: colors.soft }]}>
          <View style={styles.noteRow}>
            <View
              style={[styles.noteIconContainer, { backgroundColor: colors.text }]}
            >
              <Shield
                size={18}
                color={colors.background}
               strokeWidth={1.75}
              />
            </View>
            <View style={styles.noteTextWrapper}>
              <AppText
                variant="bold"
                style={[styles.noteTitle, { color: colors.text }]}
              >
                Atenção: exclusão por inatividade
              </AppText>
              <AppText
                variant="regular"
                style={[styles.noteText, { color: muted }]}
              >
                Igrejas sem nenhuma movimentação por 21 dias são excluídas
                automaticamente, junto com todos os data. Faça ao menos um
                lançamento de tempos em tempos para manter a igreja ativa.
                Exceto igrejas com acesso vitalício ou com pagamento ativo.
              </AppText>
            </View>
          </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <>
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={[styles.card, { backgroundColor: colors.soft }]}>
        <EditableFieldRow
          label="Nome da igreja"
          displayValue={name || "—"}
          value={name}
          onChangeText={setName}
          placeholder="—"
          placeholderTextColor={placeholder}
          editable={isAdmin && !deletionScheduled}
          editing={editingField === "nome"}
          onOpen={() => setEditingField("nome")}
          onBlur={() => {
            persistName(name);
            setEditingField(null);
          }}
          onSubmitEditing={() => {
            persistName(name);
            setEditingField(null);
          }}
          inputRef={nameFieldRef}
          maxLength={25}
          autoCapitalize="words"
          returnKeyType="done"
          muted={muted}
          textColor={colors.text}
        />

        <View style={[styles.separator, { backgroundColor: colors.border }]} />

        <EditableFieldRow
          label="Saldo inicial"
          displayValue={balanceAmount || "0,00"}
          value={balanceAmount}
          onChangeText={setBalanceAmount}
          placeholder="0,00"
          placeholderTextColor={placeholder}
          editable={canManageFinances && !deletionScheduled}
          editing={editingField === "saldo"}
          onOpen={() => setEditingField("saldo")}
          onBlur={() => {
            persistBalance(balanceAmount);
            setEditingField(null);
          }}
          onSubmitEditing={() => {
            persistBalance(balanceAmount);
            setEditingField(null);
          }}
          inputRef={balanceFieldRef}
          keyboardType="decimal-pad"
          returnKeyType="done"
          rightElement={
            <AppText
              variant="regular"
              style={[styles.prefix, { color: muted }]}
            >
              R$
            </AppText>
          }
          muted={muted}
          textColor={colors.text}
        />

        <View style={[styles.separator, { backgroundColor: colors.border }]} />

        <EditableFieldRow
          label="Chave Pix"
          displayValue={pixKey || "Para uso em 'Caixa Venda'"}
          value={pixKey}
          onChangeText={setPixKey}
          placeholder="Para uso em 'Caixa Venda'"
          placeholderTextColor={placeholder}
          editable={canManageFinances && !deletionScheduled}
          editing={editingField === "pix"}
          onOpen={() => setEditingField("pix")}
          onBlur={() => {
            persistPixKey(pixKey);
            setEditingField(null);
          }}
          onSubmitEditing={() => {
            persistPixKey(pixKey);
            setEditingField(null);
          }}
          inputRef={pixFieldRef}
          autoCapitalize="none"
          returnKeyType="done"
          muted={muted}
          textColor={colors.text}
        />
      </View>

      {canManageFinances && (
        <View style={[styles.card, { backgroundColor: colors.soft }]}>
          <View style={styles.switchRow}>
            <View style={styles.switchTextWrapper}>
              <AppText
                variant="light"
                style={[styles.rowLabel, { color: colors.text }]}
              >
                Ocultar dizimistas no relatório
              </AppText>
            </View>
            <Switch
              value={!!churchPrivacy.ocultarNomesDoadores}
              onValueChange={(v) =>
                handleTogglePrivacy("ocultarNomesDoadores", v)
              }
              disabled={deletionScheduled}
              trackColor={{
                false: dark ? "#555" : "#ccc",
                true: dark ? "#555" : "#ccc",
              }}
              thumbColor={
                churchPrivacy.ocultarNomesDoadores
                  ? brand
                  : "#f4f3f4"
              }
            />
          </View>

          <View style={[styles.separator, { backgroundColor: colors.border }]} />

          <View style={styles.switchRow}>
            <View style={styles.switchTextWrapper}>
              <AppText
                variant="light"
                style={[styles.rowLabel, { color: colors.text }]}
              >
                Ocultar dizimistas no app
              </AppText>
            </View>
            <Switch
              value={!!churchPrivacy.ocultarNomesApp}
              onValueChange={(v) =>
                handleTogglePrivacy("ocultarNomesApp", v)
              }
              disabled={deletionScheduled}
              trackColor={{
                false: dark ? "#555" : "#ccc",
                true: dark ? "#555" : "#ccc",
              }}
              thumbColor={
                churchPrivacy.ocultarNomesApp ? brand : "#f4f3f4"
              }
            />
          </View>

          <View style={[styles.separator, { backgroundColor: colors.border }]} />

          <View style={styles.switchRow}>
            <View style={styles.switchTextWrapper}>
              <AppText
                variant="light"
                style={[styles.rowLabel, { color: colors.text }]}
              >
                Ocultar dizimistas de conta 'Conselheiro Fiscal'
              </AppText>
            </View>
            <Switch
              value={!!churchPrivacy.ocultarNomesLeitores}
              onValueChange={(v) =>
                handleTogglePrivacy("ocultarNomesLeitores", v)
              }
              disabled={deletionScheduled}
              trackColor={{
                false: dark ? "#555" : "#ccc",
                true: dark ? "#555" : "#ccc",
              }}
              thumbColor={
                churchPrivacy.ocultarNomesLeitores
                  ? brand
                  : "#f4f3f4"
              }
            />
          </View>
        </View>
      )}

      <AppText variant="regular" style={[styles.hint, { color: muted }]}>
        {canManageFinances
          ? "As alterações são salvas automaticamente."
          : "Perfil de Conselheiro Fiscal: Apenas visualização."}
      </AppText>

      <View style={[styles.note, { backgroundColor: colors.soft }]}>
        <View style={styles.noteRow}>
          <View style={[styles.noteIconContainer, { backgroundColor: colors.text }]}>
            <Shield
              size={18}
              color={colors.background}
             strokeWidth={1.75}
            />
          </View>
          <View style={styles.noteTextWrapper}>
            <AppText
              variant="bold"
              style={[styles.noteTitle, { color: colors.text }]}
            >
              Exclusão por inatividade
            </AppText>
            <AppText
              variant="regular"
              style={[styles.noteText, { color: muted }]}
            >
              Igrejas sem nenhuma movimentação por 21 dias são excluídas
              automaticamente, junto com todos os data. Faça ao menos um
              lançamento de tempos em tempos para manter a igreja ativa.
              Exceto igrejas com acesso vitalício ou com pagamento ativo.
            </AppText>
          </View>
        </View>
      </View>

      {isAdmin && (
        <View style={[styles.card, { backgroundColor: colors.soft }]}>
          {deletionScheduled ? (
            <TouchableOpacity
              style={[styles.row, processingDeletion && { opacity: 0.6 }]}
              onPress={requestCancelDeletion}
              disabled={processingDeletion}
              activeOpacity={0.7}
            >
              {processingDeletion ? (
                <ActivityIndicator color={brand} />
              ) : (
                <AppText
                  variant="medium"
                  style={[styles.rowTitle, { color: brand }]}
                >
                  Cancelar exclusão
                </AppText>
              )}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.row, processingDeletion && { opacity: 0.6 }]}
              onPress={requestScheduleDeletion}
              disabled={processingDeletion}
              activeOpacity={0.7}
            >
              {processingDeletion ? (
                <ActivityIndicator color={colors.negative || "#C62828"} />
              ) : (
                <AppText
                  variant="medium"
                  style={[
                    styles.rowTitle,
                    { color: colors.negative || "#C62828" },
                  ]}
                >
                  Excluir igreja
                </AppText>
              )}
            </TouchableOpacity>
          )}
        </View>
      )}

      {isAdmin && deletionScheduled && (
        <>
          <AppText
            variant="regular"
            style={[styles.description, { color: muted }]}
          >
            A exclusão definitiva está marcada para{" "}
            {formatDate(deletionScheduledAt)}.
          </AppText>

          <TouchableOpacity
            style={[
              styles.newChurchButton,
              { backgroundColor: brand },
              (processingDeletion || creatingNewChurch) && { opacity: 0.7 },
            ]}
            onPress={openNewChurchModal}
            disabled={processingDeletion || creatingNewChurch}
            activeOpacity={0.85}
          >
            <AppText variant="bold" style={styles.newChurchButtonText}>
              Criar nova igreja
            </AppText>
          </TouchableOpacity>
        </>
      )}
    </ScrollView>

    <Modal
      visible={newChurchModalOpen}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!creatingNewChurch) setNewChurchModalOpen(false);
      }}
    >
      <Pressable
        style={styles.modalOverlay}
        onPress={() => {
          if (!creatingNewChurch) setNewChurchModalOpen(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.modalOverlay}
        >
          <View
            style={[styles.modalCard, { backgroundColor: colors.soft }]}
            onStartShouldSetResponder={() => true}
          >
            <AppText variant="bold" style={[styles.modalTitle, { color: colors.text }]}>
              Criar nova igreja
            </AppText>
            <AppText variant="regular" style={[styles.modalSub, { color: muted }]}>
              Essa é uma nova igreja vinculada à sua conta. A igreja atual
              permanece agendada para exclusão em 21 dias, conforme a data
              informada, e você pode cancelar a exclusão se quiser.
            </AppText>

            <AppTextInput
              style={styles.modalAppInput}
              value={newChurchName}
              onChangeText={setNewChurchName}
              placeholder="Nome da igreja"
              placeholderTextColor={placeholder}
              editable={!creatingNewChurch}
              returnKeyType="done"
              onSubmitEditing={handleConfirmNewChurch}
            />

            <View style={styles.modalActions}>
              <Pressable
                style={[styles.modalBtnCancel, { borderColor: colors.border }]}
                onPress={() => {
                  if (!creatingNewChurch) setNewChurchModalOpen(false);
                }}
              >
                <AppText
                  variant="medium"
                  style={[styles.modalBtnCancelText, { color: muted }]}
                >
                  Cancelar
                </AppText>
              </Pressable>

              <Pressable
                style={[
                  styles.modalBtnOk,
                  { backgroundColor: brand },
                  creatingNewChurch && { opacity: 0.7 },
                ]}
                onPress={handleConfirmNewChurch}
                disabled={creatingNewChurch}
              >
                {creatingNewChurch ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <AppText
                    variant="bold"
                    style={[styles.modalBtnOkText, { color: "#fff" }]}
                  >
                    Criar igreja
                  </AppText>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 20,
  },
  content: {
    paddingVertical: 24,
    paddingBottom: 48,
  },
  loadingContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 6,
    marginBottom: 16,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 13,
  },
  rowTitle: {
    fontSize: 15,
    flex: 1,
  },
  description: {
    fontSize: 13,
    lineHeight: 20,
    paddingHorizontal: 8,
    marginBottom: 12,
  },
  newChurchButton: {
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    marginBottom: 12,
  },
  newChurchButtonText: {
    color: "#fff",
    fontSize: 15,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  modalCard: {
    width: "100%",
    borderRadius: 16,
    padding: 20,
  },
  modalTitle: {
    fontSize: 18,
    marginBottom: 8,
  },
  modalSub: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 16,
  },
  modalAppInput: {
    marginBottom: 16,
  },
  modalActions: {
    flexDirection: "row",
    gap: 12,
  },
  modalBtnCancel: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
  },
  modalBtnCancelText: {
    fontSize: 15,
  },
  modalBtnOk: {
    flex: 1,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
  },
  modalBtnOkText: {
    fontSize: 15,
  },
  editingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
  },
  fieldLabel: {
    fontSize: 15,
    flexShrink: 0,
  },
  rowValue: {
    fontSize: 15,
    flex: 1,
    textAlign: "right",
  },
  rowArrow: {
    fontSize: 20,
    lineHeight: 20,
  },
  inlineField: {
    flex: 1,
    backgroundColor: "transparent",
    paddingHorizontal: 0,
    paddingVertical: 0,
    marginBottom: 0,
    borderRadius: 0,
    height: "auto",
    minHeight: 0,
    justifyContent: "center",
  },
  inlineFieldInput: {
    flex: 1,
    textAlign: "right",
  },
  separator: {
    height: StyleSheet.hairlineWidth,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    paddingVertical: 12,
    gap: 12,
  },
  switchTextWrapper: {
    flex: 1,
    paddingRight: 8,
  },
  rowLabel: {
    fontSize: 14,
    flexShrink: 0,
  },
  prefix: {
    fontSize: 14,
  },
  disabledInput: {
    opacity: 0.55,
  },
  createButton: {
    marginTop: 24,
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  createButtonText: {
    color: "#fff",
    fontSize: 15,
  },
  hint: {
    marginTop: 16,
    paddingHorizontal: 4,
    fontSize: 12,
    lineHeight: 18,
  },
  note: {
    borderRadius: 16,
    padding: 16,
    marginTop: 24,
  },
  noteRow: {
    flexDirection: "row",
    gap: 12,
    alignItems: "flex-start",
  },
  noteIconContainer: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  noteTextWrapper: {
    flex: 1,
  },
  noteTitle: {
    fontSize: 14,
    marginBottom: 4,
  },
  noteText: {
    fontSize: 13,
    lineHeight: 19,
  },
});