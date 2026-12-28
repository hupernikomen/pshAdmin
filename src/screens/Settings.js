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
import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";
import { arred, parseNumero } from "../utils/financeiro";
import {
  resolverPrivacidade,
  carregarDadosConfiguracoes,
  salvarSaldoInicialConfig,
  salvarChavePixConfig,
  salvarPrivacidadeIgreja,
} from "../services/configuracoesService";
import Ionicons from "react-native-vector-icons/Ionicons";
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
function LinhaCampoEditavel({
  label,
  valorExibicao,
  valor,
  onChangeText,
  placeholder,
  placeholderTextColor,
  editavel,
  editando,
  onAbrir,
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
  if (editando) {
    return (
      <View style={styles.linhaEdicao}>
        <Pressable onPress={() => inputRef?.current?.focus?.()}>
          <AppText
            variant="regular"
            style={[styles.linhaRotulo, { color: textColor }]}
          >
            {label}
          </AppText>
        </Pressable>
        <AppTextInput
          ref={inputRef}
          value={valor}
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
          containerStyle={styles.campoInline}
          inputStyle={styles.campoInlineInput}
        />
      </View>
    );
  }

  return (
    <TouchableOpacity
      style={[styles.linha, !editavel && styles.inputDisabled]}
      onPress={onAbrir}
      disabled={!editavel}
      activeOpacity={0.7}
    >
      <AppText
        variant="regular"
        style={[styles.linhaRotulo, { color: textColor }]}
      >
        {label}
      </AppText>
      <AppText
        variant="regular"
        style={[styles.linhaValor, { color: muted }]}
        numberOfLines={1}
      >
        {valorExibicao}
      </AppText>
      {editavel && (
        <AppText
          variant="regular"
          style={[styles.linhaSeta, { color: muted }]}
        >
          ›
        </AppText>
      )}
    </TouchableOpacity>
  );
}

export default function Configuracoes() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const { uid } = useAuth();
  const { showAlert } = useAppAlert();

  const { HistoricoMovimentos, ResumoFinanceiro } = useFinanceiro();

  const {
    igrejaAtiva,
    atualizarNomeIgreja,
    criarIgreja,
    getIgrejaId,
    podeEditarFinanceiro,
  } = useIgreja();

  const [nome, setNome] = useState("");
  const [saldoInicialId, setSaldoInicialId] = useState(null);
  const [valorSaldo, setValorSaldo] = useState("");
  const [chavePix, setChavePix] = useState("");
  const [configPixBase, setConfigPixBase] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [criando, setCriando] = useState(false);
  const [campoEditando, setCampoEditando] = useState(null);

  const [privacidadeIgreja, setPrivacidadeIgreja] = useState(() =>
    resolverPrivacidade(igrejaAtiva?.privacidade)
  );

  const campoNomeRef = useRef(null);
  const campoSaldoRef = useRef(null);
  const campoPixRef = useRef(null);
  const trocandoCampoRef = useRef(false);
  const nomeSalvoRef = useRef("");
  const saldoSalvoRef = useRef(null);
  const saldoIdRef = useRef(null);
  const chavePixSalvaRef = useRef("");
  const configPixBaseRef = useRef(null);
  const nomeAtualRef = useRef("");
  const valorAtualRef = useRef("");
  const chavePixAtualRef = useRef("");
  const salvandoRef = useRef(false);
  const salvandoSaldoRef = useRef(false);
  const privacidadeRef = useRef(privacidadeIgreja);

  const semIgreja = !igrejaAtiva?.id;
  const isAdmin = igrejaAtiva?.papel === "admin";

  const podeFinanceiro = podeEditarFinanceiro
    ? podeEditarFinanceiro()
    : igrejaAtiva?.papel === "admin" || igrejaAtiva?.papel === "tesoureiro";

  const igrejaId = getIgrejaId?.() || igrejaAtiva?.id || null;

  const exclusaoPrevistaEm = Number(igrejaAtiva?.exclusaoPrevistaEm) || 0;
  const exclusaoAgendada = exclusaoPrevistaEm > 0;

  const principal = colors.principal || colors.primary || "#65C556";
  const placeholder = colors.muted || (dark ? "#666" : "#bbb");
  const muted = colors.muted || placeholder;

  useEffect(() => {
    navigation?.setOptions?.({
      title: semIgreja ? "Criação de Igreja" : "Configurações",
    });
  }, [navigation, semIgreja]);

  useEffect(() => {
    nomeAtualRef.current = nome;
  }, [nome]);

  useEffect(() => {
    valorAtualRef.current = valorSaldo;
  }, [valorSaldo]);

  useEffect(() => {
    chavePixAtualRef.current = chavePix;
  }, [chavePix]);

  useEffect(() => {
    saldoIdRef.current = saldoInicialId;
  }, [saldoInicialId]);

  useEffect(() => {
    configPixBaseRef.current = configPixBase;
  }, [configPixBase]);

  useEffect(() => {
    privacidadeRef.current = privacidadeIgreja;
  }, [privacidadeIgreja]);

  useEffect(() => {
    const resolvida = resolverPrivacidade(igrejaAtiva?.privacidade);
    privacidadeRef.current = resolvida;
    setPrivacidadeIgreja(resolvida);
  }, [
    igrejaId,
    igrejaAtiva?.privacidade?.ocultarNomesDoadores,
    igrejaAtiva?.privacidade?.ocultarNomesApp,
    igrejaAtiva?.privacidade?.ocultarNomesLeitores,
  ]);

  useEffect(() => {
    carregar();
  }, [igrejaId, igrejaAtiva?.nome, igrejaAtiva?.exclusaoPrevistaEm]);

  async function carregar() {
    setCarregando(true);
    try {
      const n = igrejaAtiva?.nome || "";
      setNome(n);
      nomeSalvoRef.current = n;
      nomeAtualRef.current = n;

      const dados = await carregarDadosConfiguracoes(igrejaId);
      setSaldoInicialId(dados.saldoInicialId);
      saldoIdRef.current = dados.saldoInicialId;
      setValorSaldo(dados.valorSaldo);
      valorAtualRef.current = dados.valorSaldo;
      saldoSalvoRef.current = dados.saldoSalvo;

      setConfigPixBase(dados.configPixBase);
      configPixBaseRef.current = dados.configPixBase;
      setChavePix(dados.chavePix);
      chavePixSalvaRef.current = dados.chavePix;
      chavePixAtualRef.current = dados.chavePix;
    } catch (e) {
      console.log("Erro carregar Configurações:", e);
    } finally {
      setCarregando(false);
    }
  }

  async function salvarSaldoInicialNoBanco({
    igrejaAlvoId,
    usuarioId,
    textoValor,
  }) {
    if (!igrejaAlvoId || !usuarioId) return;
    if (salvandoSaldoRef.current) return;

    const textoLimpo = String(textoValor || "").trim();
    if (!textoLimpo) return;

    const valor = arred(parseNumero(textoLimpo));
    if (!Number.isFinite(valor) || valor < 0) {
      throw new Error("Informe um saldo inicial válido.");
    }

    if (
      saldoSalvoRef.current != null &&
      Math.abs(valor - saldoSalvoRef.current) < 0.001
    ) {
      return;
    }

    salvandoSaldoRef.current = true;
    try {
      const res = await salvarSaldoInicialConfig({
        igrejaAlvoId,
        usuarioId,
        textoValor: textoLimpo,
        saldoIdAtual: saldoIdRef.current,
      });
      setSaldoInicialId(res.saldoInicialId);
      saldoIdRef.current = res.saldoInicialId;
      saldoSalvoRef.current = res.valorSalvo;
    } finally {
      salvandoSaldoRef.current = false;
    }
  }

  async function handleCriarIgreja() {
    const limpo = String(nome || "").trim();
    if (!limpo) {
      showAlert({ title: "Atenção", message: "Informe o nome da igreja." });
      return;
    }
    if (!criarIgreja) {
      showAlert({
        title: "Erro",
        message: "Função de criar igreja indisponível.",
      });
      return;
    }
    if (criando) return;

    const textoSaldo = String(valorSaldo || "").trim();
    const valorInicial = textoSaldo ? arred(parseNumero(textoSaldo)) : 0;
    if (textoSaldo && (!Number.isFinite(valorInicial) || valorInicial < 0)) {
      showAlert({
        title: "Valor inválido",
        message: "Informe um saldo inicial válido (zero ou maior).",
      });
      return;
    }

    try {
      setCriando(true);
      const novaIgrejaId = await criarIgreja(limpo);

      if (textoSaldo && uid && novaIgrejaId) {
        try {
          await salvarSaldoInicialNoBanco({
            igrejaAlvoId: novaIgrejaId,
            usuarioId: uid,
            textoValor: textoSaldo,
          });
          await Promise.all([HistoricoMovimentos(), ResumoFinanceiro?.()]);
        } catch (errSaldo) {
          showAlert({
            title: "Igreja criada com aviso",
            message:
              errSaldo?.message ||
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
      setCriando(false);
    }
  }

  async function persistirNome(nomeNovo) {
    if (semIgreja || !isAdmin) return;
    const limpo = String(nomeNovo || "").trim();
    if (!limpo) return;
    if (limpo === nomeSalvoRef.current) return;
    if (salvandoRef.current) return;

    try {
      salvandoRef.current = true;
      await atualizarNomeIgreja(limpo);
      nomeSalvoRef.current = limpo;
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar o nome.",
      });
    } finally {
      salvandoRef.current = false;
    }
  }

  async function persistirSaldo(textoValor) {
    if (semIgreja || !podeFinanceiro || !uid || !igrejaId) return;

    const valor = arred(parseNumero(textoValor));
    if (!Number.isFinite(valor) || valor < 0) return;

    if (!String(textoValor || "").trim() && saldoSalvoRef.current == null) {
      return;
    }

    if (
      saldoSalvoRef.current != null &&
      Math.abs(valor - saldoSalvoRef.current) < 0.001
    ) {
      return;
    }

    try {
      await salvarSaldoInicialNoBanco({
        igrejaAlvoId: igrejaId,
        usuarioId: uid,
        textoValor,
      });
      await Promise.all([HistoricoMovimentos(), ResumoFinanceiro?.()]);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar o saldo inicial.",
      });
    }
  }

  async function persistirChavePix(textoChave) {
    if (semIgreja || !podeFinanceiro || !igrejaId || exclusaoAgendada) return;

    const chaveLimpa = String(textoChave || "").trim();
    if (chaveLimpa === chavePixSalvaRef.current) return;
    if (salvandoRef.current) return;

    try {
      salvandoRef.current = true;
      const res = await salvarChavePixConfig({
        igrejaId,
        nomeIgreja: igrejaAtiva?.nome,
        nomeAtual: nomeAtualRef.current,
        textoChave: chaveLimpa,
        configPixBase: configPixBaseRef.current,
      });
      if (res) {
        chavePixSalvaRef.current = res.chavePix;
        configPixBaseRef.current = res.configPixBase;
        setConfigPixBase(res.configPixBase);
      }
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar a chave Pix.",
      });
    } finally {
      salvandoRef.current = false;
    }
  }

  async function handleTogglePrivacidade(campo, novoValor) {
    if (semIgreja || !podeFinanceiro || !igrejaId || exclusaoAgendada) {
      return;
    }

    const anterior = privacidadeRef.current;
    const atualizado = {
      ...anterior,
      [campo]: Boolean(novoValor),
    };

    privacidadeRef.current = atualizado;
    setPrivacidadeIgreja(atualizado);

    try {
      await salvarPrivacidadeIgreja(igrejaId, atualizado);
    } catch (e) {
      console.log("Erro ao salvar privacidade da igreja:", e);
      privacidadeRef.current = anterior;
      setPrivacidadeIgreja(anterior);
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
        if (!semIgreja) {
          if (isAdmin) persistirNome(nomeAtualRef.current);
          if (podeFinanceiro) {
            persistirSaldo(valorAtualRef.current);
            persistirChavePix(chavePixAtualRef.current);
          }
        }
      };
    }, [semIgreja, isAdmin, podeFinanceiro, uid, igrejaId, exclusaoAgendada])
  );

  if (carregando) {
    return (
      <View style={[styles.loadingBox, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={principal} />
      </View>
    );
  }

  if (semIgreja) {
    return (
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.card, { backgroundColor: colors.suave }]}>
          <LinhaCampoEditavel
            label="Nome da igreja"
            valorExibicao={nome || "Ex.: Igreja Central"}
            valor={nome}
            onChangeText={setNome}
            placeholder="Ex.: Igreja Central"
            placeholderTextColor={placeholder}
            editavel
            editando={campoEditando === "nome"}
            onAbrir={() => setCampoEditando("nome")}
            onBlur={() => {
              if (trocandoCampoRef.current) {
                trocandoCampoRef.current = false;
                return;
              }
              setCampoEditando(null);
            }}
            onSubmitEditing={() => {
              trocandoCampoRef.current = true;
              setCampoEditando("saldo");
            }}
            inputRef={campoNomeRef}
            maxLength={25}
            autoCapitalize="words"
            returnKeyType="next"
            muted={muted}
            textColor={colors.text}
          />

          <View
            style={[styles.separator, { backgroundColor: colors.border }]}
          />

          <LinhaCampoEditavel
            label="Saldo inicial"
            valorExibicao={valorSaldo || "0,00"}
            valor={valorSaldo}
            onChangeText={setValorSaldo}
            placeholder="0,00"
            placeholderTextColor={placeholder}
            editavel
            editando={campoEditando === "saldo"}
            onAbrir={() => setCampoEditando("saldo")}
            onBlur={() => setCampoEditando(null)}
            onSubmitEditing={handleCriarIgreja}
            inputRef={campoSaldoRef}
            keyboardType="decimal-pad"
            returnKeyType="done"
            rightElement={
              <AppText
                variant="regular"
                style={[styles.prefixo, { color: muted }]}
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
            styles.createBtn,
            { backgroundColor: principal },
            criando && { opacity: 0.7 },
          ]}
          onPress={handleCriarIgreja}
          disabled={criando}
          activeOpacity={0.85}
        >
          {criando ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <AppText variant="bold" style={styles.createBtnText}>
              Criar igreja
            </AppText>
          )}
        </TouchableOpacity>

        <View style={[styles.note, { backgroundColor: colors.suave }]}>
          <View style={styles.noteRow}>
            <View
              style={[styles.noteIconBox, { backgroundColor: colors.text }]}
            >
              <Ionicons
                name="shield-outline"
                size={18}
                color={colors.background}
              />
            </View>
            <View style={styles.noteTextWrap}>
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
                automaticamente, junto com todos os dados. Faça ao menos um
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
      <View style={[styles.card, { backgroundColor: colors.suave }]}>
        <LinhaCampoEditavel
          label="Nome da igreja"
          valorExibicao={nome || "—"}
          valor={nome}
          onChangeText={setNome}
          placeholder="—"
          placeholderTextColor={placeholder}
          editavel={isAdmin && !exclusaoAgendada}
          editando={campoEditando === "nome"}
          onAbrir={() => setCampoEditando("nome")}
          onBlur={() => {
            persistirNome(nome);
            setCampoEditando(null);
          }}
          onSubmitEditing={() => {
            persistirNome(nome);
            setCampoEditando(null);
          }}
          inputRef={campoNomeRef}
          maxLength={25}
          autoCapitalize="words"
          returnKeyType="done"
          muted={muted}
          textColor={colors.text}
        />

        <View style={[styles.separator, { backgroundColor: colors.border }]} />

        <LinhaCampoEditavel
          label="Saldo inicial"
          valorExibicao={valorSaldo || "0,00"}
          valor={valorSaldo}
          onChangeText={setValorSaldo}
          placeholder="0,00"
          placeholderTextColor={placeholder}
          editavel={podeFinanceiro && !exclusaoAgendada}
          editando={campoEditando === "saldo"}
          onAbrir={() => setCampoEditando("saldo")}
          onBlur={() => {
            persistirSaldo(valorSaldo);
            setCampoEditando(null);
          }}
          onSubmitEditing={() => {
            persistirSaldo(valorSaldo);
            setCampoEditando(null);
          }}
          inputRef={campoSaldoRef}
          keyboardType="decimal-pad"
          returnKeyType="done"
          rightElement={
            <AppText
              variant="regular"
              style={[styles.prefixo, { color: muted }]}
            >
              R$
            </AppText>
          }
          muted={muted}
          textColor={colors.text}
        />

        <View style={[styles.separator, { backgroundColor: colors.border }]} />

        <LinhaCampoEditavel
          label="Chave Pix"
          valorExibicao={chavePix || "Para uso em 'Caixa Venda'"}
          valor={chavePix}
          onChangeText={setChavePix}
          placeholder="Para uso em 'Caixa Venda'"
          placeholderTextColor={placeholder}
          editavel={podeFinanceiro && !exclusaoAgendada}
          editando={campoEditando === "pix"}
          onAbrir={() => setCampoEditando("pix")}
          onBlur={() => {
            persistirChavePix(chavePix);
            setCampoEditando(null);
          }}
          onSubmitEditing={() => {
            persistirChavePix(chavePix);
            setCampoEditando(null);
          }}
          inputRef={campoPixRef}
          autoCapitalize="none"
          returnKeyType="done"
          muted={muted}
          textColor={colors.text}
        />
      </View>

      {podeFinanceiro && (
        <View style={[styles.card, { backgroundColor: colors.suave }]}>
          <View style={styles.rowSwitch}>
            <View style={styles.switchTextWrap}>
              <AppText
                variant="light"
                style={[styles.rowLabel, { color: colors.text }]}
              >
                Ocultar dizimistas no relatório
              </AppText>
            </View>
            <Switch
              value={!!privacidadeIgreja.ocultarNomesDoadores}
              onValueChange={(v) =>
                handleTogglePrivacidade("ocultarNomesDoadores", v)
              }
              disabled={exclusaoAgendada}
              trackColor={{
                false: dark ? "#555" : "#ccc",
                true: dark ? "#555" : "#ccc",
              }}
              thumbColor={
                privacidadeIgreja.ocultarNomesDoadores
                  ? principal
                  : "#f4f3f4"
              }
            />
          </View>

          <View style={[styles.separator, { backgroundColor: colors.border }]} />

          <View style={styles.rowSwitch}>
            <View style={styles.switchTextWrap}>
              <AppText
                variant="light"
                style={[styles.rowLabel, { color: colors.text }]}
              >
                Ocultar dizimistas no app
              </AppText>
            </View>
            <Switch
              value={!!privacidadeIgreja.ocultarNomesApp}
              onValueChange={(v) =>
                handleTogglePrivacidade("ocultarNomesApp", v)
              }
              disabled={exclusaoAgendada}
              trackColor={{
                false: dark ? "#555" : "#ccc",
                true: dark ? "#555" : "#ccc",
              }}
              thumbColor={
                privacidadeIgreja.ocultarNomesApp ? principal : "#f4f3f4"
              }
            />
          </View>

          <View style={[styles.separator, { backgroundColor: colors.border }]} />

          <View style={styles.rowSwitch}>
            <View style={styles.switchTextWrap}>
              <AppText
                variant="light"
                style={[styles.rowLabel, { color: colors.text }]}
              >
                Ocultar dizimistas de conta 'Conselheiro Fiscal'
              </AppText>
            </View>
            <Switch
              value={!!privacidadeIgreja.ocultarNomesLeitores}
              onValueChange={(v) =>
                handleTogglePrivacidade("ocultarNomesLeitores", v)
              }
              disabled={exclusaoAgendada}
              trackColor={{
                false: dark ? "#555" : "#ccc",
                true: dark ? "#555" : "#ccc",
              }}
              thumbColor={
                privacidadeIgreja.ocultarNomesLeitores
                  ? principal
                  : "#f4f3f4"
              }
            />
          </View>
        </View>
      )}

      <AppText variant="regular" style={[styles.hint, { color: muted }]}>
        {podeFinanceiro
          ? "As alterações são salvas automaticamente."
          : "Perfil de Conselheiro Fiscal: Apenas visualização."}
      </AppText>

      <View style={[styles.note, { backgroundColor: colors.suave }]}>
        <View style={styles.noteRow}>
          <View style={[styles.noteIconBox, { backgroundColor: colors.text }]}>
            <Ionicons
              name="shield-outline"
              size={18}
              color={colors.background}
            />
          </View>
          <View style={styles.noteTextWrap}>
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
              automaticamente, junto com todos os dados. Faça ao menos um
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
  loadingBox: {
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
  linha: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 13,
  },
  linhaEdicao: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
  },
  linhaRotulo: {
    fontSize: 15,
    flexShrink: 0,
  },
  linhaValor: {
    fontSize: 15,
    flex: 1,
    textAlign: "right",
  },
  linhaSeta: {
    fontSize: 20,
    lineHeight: 20,
  },
  campoInline: {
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
  campoInlineInput: {
    flex: 1,
    textAlign: "right",
  },
  separator: {
    height: StyleSheet.hairlineWidth,
  },
  rowSwitch: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    paddingVertical: 12,
    gap: 12,
  },
  switchTextWrap: {
    flex: 1,
    paddingRight: 8,
  },
  rowLabel: {
    fontSize: 14,
    flexShrink: 0,
  },
  prefixo: {
    fontSize: 14,
  },
  inputDisabled: {
    opacity: 0.55,
  },
  createBtn: {
    marginTop: 24,
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  createBtnText: {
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
  noteIconBox: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  noteTextWrap: {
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