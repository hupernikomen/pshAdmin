import { useEffect, useRef, useState, useCallback } from "react";
import {
  View,
  ActivityIndicator,
  ScrollView,
  TouchableOpacity,
  Switch,
  Pressable,
  StyleSheet,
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
} from "../services/settingsService";
import { Shield } from "lucide-react-native";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";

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
  } = useChurch();

  const [name, setName] = useState("");
  const [initialBalanceId, setInitialBalanceId] = useState(null);
  const [balanceAmount, setBalanceAmount] = useState("");
  const [pixKey, setPixKey] = useState("");
  const [basePixConfig, setBasePixConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [editingField, setEditingField] = useState(null);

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
    </ScrollView>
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