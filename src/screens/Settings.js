import { useEffect, useRef, useState, useCallback } from "react";
import {
  View,
  ActivityIndicator,
  ScrollView,
  TouchableOpacity,
  Switch,
  StyleSheet,
  Modal,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useTheme, useFocusEffect, useNavigation } from "@react-navigation/native";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { PLAN_CONFIG } from "../constants/appConfig";
import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";
import { arred, parseNumero } from "../utils/financeiro";
import {
  PRIVACIDADE_PADRAO,
  resolverPrivacidade,
  carregarDadosConfiguracoes,
  salvarSaldoInicialConfig,
  salvarChavePixConfig,
  salvarPrivacidadeIgreja,
  agendarExclusaoIgreja,
  cancelarExclusaoIgreja,
} from "../services/configuracoesService";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";

// Correção 11: o prazo de exclusão tem UMA fonte, `PLAN_CONFIG.DIAS_EXCLUSAO_IGREJA`
// (7 dias). Não há fallback local: se o appConfig não definir, o erro aparece
// em vez de um segundo valor silencioso.
const DIAS_EXCLUSAO = PLAN_CONFIG.DIAS_EXCLUSAO_IGREJA;
const MS_DIAS_EXCLUSAO = DIAS_EXCLUSAO * 24 * 60 * 60 * 1000;

// ATENÇÃO (exclusão por inatividade, correção 9): o "30 dias" dos
// avisos abaixo está em TEXTO DIRETO, sem ler nenhuma constante do
// AppConfig — por decisão do Wilson, o prazo não tem controle no
// appConfig porque nada lá o usaria. A ÚNICA fonte do prazo é
// DIAS_INATIVIDADE_EXCLUSAO em `functions/index.js` (lado do
// servidor, onde a exclusão é executada). Se o prazo no servidor
// mudar um dia, o texto dos avisos precisa ser atualizado junto.

function formatarData(ts) {
  if (!ts) return "—";
  return new Date(ts).toLocaleDateString("pt-BR");
}

function diasRestantes(previstaEm) {
  if (!previstaEm) return 0;
  const diff = previstaEm - Date.now();
  if (diff <= 0) return 0;
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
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
    carregarIgrejasDoUsuario,
    podeEditarFinanceiro,
  } = useIgreja();

  const [nome, setNome] = useState("");
  const [saldoInicialId, setSaldoInicialId] = useState(null);
  const [valorSaldo, setValorSaldo] = useState("");
  const [chavePix, setChavePix] = useState("");
  const [configPixBase, setConfigPixBase] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [criando, setCriando] = useState(false);
  const [processandoExclusao, setProcessandoExclusao] = useState(false);

  const [modalNovaIgreja, setModalNovaIgreja] = useState(false);
  const [nomeNovaIgreja, setNomeNovaIgreja] = useState("");
  const [criandoNovaIgreja, setCriandoNovaIgreja] = useState(false);

  const [privacidadeIgreja, setPrivacidadeIgreja] = useState(() =>
    resolverPrivacidade(igrejaAtiva?.privacidade)
  );

  const saldoInicialInputRef = useRef(null);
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
  const dias = diasRestantes(exclusaoPrevistaEm);

  const principal = colors.principal || colors.primary || "#65C556";
  const placeholder = colors.muted || (dark ? "#666" : "#bbb");
  const muted = colors.muted || placeholder;
  const surface = dark ? "#2a2a2a" : "#f4f5f7";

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

  function abrirModalNovaIgreja() {
    if (!criarIgreja) {
      showAlert({
        title: "Erro",
        message: "Função de criar igreja indisponível.",
      });
      return;
    }
    setNomeNovaIgreja("");
    setModalNovaIgreja(true);
  }

  async function handleConfirmarNovaIgreja() {
    const limpo = String(nomeNovaIgreja || "").trim();
    if (!limpo) {
      showAlert({ title: "Atenção", message: "Informe o nome da nova igreja." });
      return;
    }
    if (!criarIgreja) {
      showAlert({
        title: "Erro",
        message: "Função de criar igreja indisponível.",
      });
      return;
    }
    if (criandoNovaIgreja) return;

    try {
      setCriandoNovaIgreja(true);
      await criarIgreja(limpo);
      setModalNovaIgreja(false);
      setNomeNovaIgreja("");
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível criar a nova igreja.",
      });
    } finally {
      setCriandoNovaIgreja(false);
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

  function pedirAgendarExclusao() {
    if (!isAdmin || !igrejaId || processandoExclusao) return;

    const nomeIg = igrejaAtiva?.nome || "esta igreja";
    const prevista = formatarData(Date.now() + MS_DIAS_EXCLUSAO);

    showAlert({
      title: "Agendar exclusão",
      message: `A igreja "${nomeIg}" será excluída permanentemente em ${DIAS_EXCLUSAO} dias (${prevista}).\n\nAté lá você pode cancelar a exclusão. Depois dessa data, todos os dados da igreja serão apagados do servidor (registros, caixinhas, membros, despesas fixas, vendas e QR, projeções e lixeira) e você poderá criar uma nova Igreja.`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Agendar exclusão",
          style: "destructive",
          onPress: agendarExclusao,
        },
      ],
    });
  }

  async function agendarExclusao() {
    if (!igrejaId) return;

    try {
      setProcessandoExclusao(true);
      await agendarExclusaoIgreja(igrejaId, uid);

      if (typeof carregarIgrejasDoUsuario === "function") {
        await carregarIgrejasDoUsuario();
      }

      showAlert({
        title: "Exclusão agendada",
        message: `A igreja será excluída em ${formatarData(
          Date.now() + MS_DIAS_EXCLUSAO
        )}. Você pode cancelar antes disso ou criar uma nova igreja aqui nesta tela.`,
      });
    } catch (e) {
      console.log("Erro agendar exclusão:", e);
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível agendar a exclusão.",
      });
    } finally {
      setProcessandoExclusao(false);
    }
  }

  function pedirCancelarExclusao() {
    if (!isAdmin || !igrejaId || processandoExclusao) return;

    showAlert({
      title: "Cancelar exclusão",
      message:
        "A igreja deixará de estar marcada para exclusão e continuará ativa normalmente.",
      buttons: [
        { text: "Voltar", style: "cancel" },
        {
          text: "Manter igreja",
          onPress: cancelarExclusao,
        },
      ],
    });
  }

  async function cancelarExclusao() {
    if (!igrejaId) return;

    try {
      setProcessandoExclusao(true);
      await cancelarExclusaoIgreja(igrejaId);

      if (typeof carregarIgrejasDoUsuario === "function") {
        await carregarIgrejasDoUsuario();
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
      setProcessandoExclusao(false);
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
        <View style={[styles.card, { backgroundColor: colors.card }]}>
          <AppTextInput
            label="Nome da igreja"
            value={nome}
            maxLength={25}
            onChangeText={setNome}
            placeholder="Ex.: Igreja Central"
            placeholderTextColor={placeholder}
            autoCapitalize="words"
            returnKeyType="next"
            onSubmitEditing={() => saldoInicialInputRef.current?.focus()}
            containerStyle={[styles.appInput, { backgroundColor: surface }]}
          />

          <AppTextInput
            ref={saldoInicialInputRef}
            label="Saldo inicial"
            value={valorSaldo}
            onChangeText={setValorSaldo}
            placeholder="0,00"
            placeholderTextColor={placeholder}
            keyboardType="decimal-pad"
            returnKeyType="done"
            onSubmitEditing={handleCriarIgreja}
            containerStyle={[
              styles.appInput,
              styles.appInputLast,
              { backgroundColor: surface },
            ]}
            rightElement={
              <AppText
                variant="regular"
                style={[styles.prefixo, { color: muted }]}
              >
                R$
              </AppText>
            }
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

        <View
          style={[
            styles.warningBanner,
            {
              backgroundColor: dark ? "#3e2723" : "#FFF3E0",
            },
          ]}
        >
          <AppText
            variant="bold"
            style={[
              styles.warningTitle,
              { color: dark ? "#FFB74D" : "#E65100" },
            ]}
          >
            Atenção: exclusão por inatividade
          </AppText>
          <AppText
            variant="regular"
            style={[
              styles.warningText,
              { color: dark ? "#FFCCBC" : "#BF360C" },
            ]}
          >
            Igrejas sem nenhuma movimentação por 30 dias são excluídas
            automaticamente, junto com todos os dados. Faça ao menos um
            lançamento de tempos em tempos para manter a igreja ativa.
          </AppText>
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
        {exclusaoAgendada && (
          <View
            style={[
              styles.warningBanner,
              {
                backgroundColor: dark ? "#3e2723" : "#FFF3E0",
              },
            ]}
          >
            <AppText
              variant="bold"
              style={[
                styles.warningTitle,
                { color: dark ? "#FFB74D" : "#E65100" },
              ]}
            >
              Exclusão agendada
            </AppText>
            <AppText
              variant="regular"
              style={[
                styles.warningText,
                { color: dark ? "#FFCCBC" : "#BF360C" },
              ]}
            >
              Esta igreja será excluída em{" "}
              {dias > 0 ? `${dias} dia(s)` : "breve"} (
              {formatarData(exclusaoPrevistaEm)}). Até lá você pode cancelar ou
              criar uma nova igreja.
            </AppText>
          </View>
        )}

        <AppText
          variant="bold"
          style={[styles.sectionHeader, { color: muted }]}
        >
          INFORMAÇÕES DA IGREJA
        </AppText>
        <View style={[styles.card, { backgroundColor: colors.card }]}>
          <AppTextInput
            label="Nome da igreja"
            value={nome}
            maxLength={25}
            onChangeText={setNome}
            placeholder="—"
            placeholderTextColor={placeholder}
            editable={isAdmin && !exclusaoAgendada}
            autoCapitalize="words"
            onBlur={() => persistirNome(nome)}
            returnKeyType="done"
            onSubmitEditing={() => persistirNome(nome)}
            containerStyle={[
              styles.appInput,
              { backgroundColor: surface },
              (!isAdmin || exclusaoAgendada) && styles.inputDisabled,
            ]}
          />

          <AppTextInput
            label="Saldo inicial"
            value={valorSaldo}
            onChangeText={setValorSaldo}
            placeholder="0,00"
            placeholderTextColor={placeholder}
            keyboardType="decimal-pad"
            editable={podeFinanceiro && !exclusaoAgendada}
            onBlur={() => persistirSaldo(valorSaldo)}
            returnKeyType="done"
            onSubmitEditing={() => persistirSaldo(valorSaldo)}
            containerStyle={[
              styles.appInput,
              { backgroundColor: surface },
              (!podeFinanceiro || exclusaoAgendada) && styles.inputDisabled,
            ]}
            rightElement={
              <AppText
                variant="regular"
                style={[styles.prefixo, { color: muted }]}
              >
                R$
              </AppText>
            }
          />

          <AppTextInput
            label="Chave Pix"
            value={chavePix}
            onChangeText={setChavePix}
            placeholder="Para uso em 'Caixa Venda'"
            placeholderTextColor={placeholder}
            autoCapitalize="none"
            editable={podeFinanceiro && !exclusaoAgendada}
            onBlur={() => persistirChavePix(chavePix)}
            returnKeyType="done"
            onSubmitEditing={() => persistirChavePix(chavePix)}
            containerStyle={[
              styles.appInput,
              styles.appInputLast,
              { backgroundColor: surface },
              (!podeFinanceiro || exclusaoAgendada) && styles.inputDisabled,
            ]}
          />
        </View>

        {podeFinanceiro && (
          <>
            <AppText
              variant="bold"
              style={[styles.sectionHeader, { color: muted, marginTop: 24 }]}
            >
              PRIVACIDADE
            </AppText>
            <View style={[styles.card, { backgroundColor: colors.card }]}>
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

              <View
                style={[styles.separator, { backgroundColor: colors.border }]}
              />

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

              <View
                style={[styles.separator, { backgroundColor: colors.border }]}
              />

              <View style={styles.rowSwitch}>
                <View style={styles.switchTextWrap}>
                  <AppText
                    variant="light"
                    style={[styles.rowLabel, { color: colors.text }]}
                  >
                    Ocultar dizimistas de conta 'leitura'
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
          </>
        )}

        <AppText variant="regular" style={[styles.hint, { color: muted }]}>
          {podeFinanceiro
            ? "As alterações são salvas automaticamente."
            : "Perfil de leitura: Apenas visualização."}
        </AppText>

        {isAdmin && (
          <View style={styles.dangerZone}>
            {exclusaoAgendada ? (
              <>
                <TouchableOpacity
                  style={[
                    styles.cancelDeleteBtn,
                    {
                      borderColor: principal,
                      backgroundColor: colors.card,
                    },
                    processandoExclusao && { opacity: 0.6 },
                  ]}
                  onPress={pedirCancelarExclusao}
                  disabled={processandoExclusao}
                  activeOpacity={0.85}
                >
                  {processandoExclusao ? (
                    <ActivityIndicator color={principal} />
                  ) : (
                    <AppText
                      variant="medium"
                      style={[
                        styles.cancelDeleteBtnText,
                        { color: principal },
                      ]}
                    >
                      Cancelar exclusão
                    </AppText>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.newChurchBtn,
                    { backgroundColor: principal },
                    (processandoExclusao || criandoNovaIgreja) && {
                      opacity: 0.7,
                    },
                  ]}
                  onPress={abrirModalNovaIgreja}
                  disabled={processandoExclusao || criandoNovaIgreja}
                  activeOpacity={0.85}
                >
                  <AppText variant="bold" style={styles.newChurchBtnText}>
                    Criar nova igreja
                  </AppText>
                </TouchableOpacity>

                <AppText
                  variant="regular"
                  style={[styles.deleteHint, { color: muted }]}
                >
                  A exclusão definitiva está marcada para{" "}
                  {formatarData(exclusaoPrevistaEm)}.
                </AppText>
              </>
            ) : (
              <>
                <TouchableOpacity
                  style={[
                    styles.deleteBtn,
                    {
                      backgroundColor: colors.card,
                      borderColor: dark ? "#5d1f1f" : "#ffcdd2",
                    },
                    processandoExclusao && { opacity: 0.6 },
                  ]}
                  onPress={pedirAgendarExclusao}
                  disabled={processandoExclusao}
                  activeOpacity={0.85}
                >
                  {processandoExclusao ? (
                    <ActivityIndicator color={colors.negativo || "#C62828"} />
                  ) : (
                    <AppText
                      variant="medium"
                      style={[
                        styles.deleteBtnText,
                        { color: colors.negativo || "#C62828" },
                      ]}
                    >
                      Excluir igreja em {DIAS_EXCLUSAO} dias
                    </AppText>
                  )}
                </TouchableOpacity>

                <AppText
                  variant="regular"
                  style={[styles.deleteHint, { color: muted }]}
                >
                  Igrejas sem nenhuma movimentação por 30 dias também são
                  excluídas automaticamente, junto com todos os dados.
                </AppText>
              </>
            )}
          </View>
        )}
      </ScrollView>

      <Modal
        visible={modalNovaIgreja}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!criandoNovaIgreja) setModalNovaIgreja(false);
        }}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => {
            if (!criandoNovaIgreja) setModalNovaIgreja(false);
          }}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ width: "100%", alignItems: "center" }}
          >
            <Pressable
              style={[styles.modalCard, { backgroundColor: colors.card }]}
              onPress={() => { }}
            >
              <AppText
                variant="bold"
                style={[styles.modalTitle, { color: colors.text }]}
              >
                Criar nova igreja
              </AppText>

              <AppText
                variant="regular"
                style={[styles.modalSub, { color: muted }]}
              >
                A igreja atual continuará agendada para exclusão até o prazo
                previsto.
              </AppText>

              <AppText
                variant="regular"
                style={[styles.modalSub, { color: muted }]}
              >
                Atenção: igrejas sem nenhuma movimentação por 30 dias são
                excluídas automaticamente, junto com todos os dados.
              </AppText>

              <AppTextInput
                label="Nome da igreja"
                value={nomeNovaIgreja}
                maxLength={25}
                onChangeText={setNomeNovaIgreja}
                placeholder="Ex.: Igreja Central"
                placeholderTextColor={placeholder}
                autoCapitalize="words"
                editable={!criandoNovaIgreja}
                returnKeyType="done"
                onSubmitEditing={handleConfirmarNovaIgreja}
                containerStyle={[
                  styles.modalAppInput,
                  { backgroundColor: surface },
                ]}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.modalBtnCancel, { backgroundColor: surface }]}
                  onPress={() => setModalNovaIgreja(false)}
                  disabled={criandoNovaIgreja}
                >
                  <AppText
                    variant="medium"
                    style={[styles.modalBtnCancelText, { color: muted }]}
                  >
                    Cancelar
                  </AppText>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.modalBtnOk,
                    { backgroundColor: principal },
                    criandoNovaIgreja && { opacity: 0.7 },
                  ]}
                  onPress={handleConfirmarNovaIgreja}
                  disabled={criandoNovaIgreja}
                >
                  {criandoNovaIgreja ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <AppText variant="bold" style={styles.modalBtnOkText}>
                      Criar
                    </AppText>
                  )}
                </TouchableOpacity>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 14,
  },
  content: {
    paddingVertical: 16,
    paddingBottom: 40,
  },
  loadingBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  warningBanner: {
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  warningTitle: {
    fontSize: 14,
    marginBottom: 4,
  },
  warningText: {
    fontSize: 13,
    lineHeight: 18,
  },
  sectionHeader: {
    fontSize: 11,
    marginBottom: 8,
    paddingHorizontal: 4,
    letterSpacing: 0.5,
  },
  card: {
    borderRadius: 16,
    padding: 12,
    overflow: "hidden",
  },
  appInput: {
    marginBottom: 10,
  },
  appInputLast: {
    marginBottom: 0,
  },
  rowSwitch: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    paddingVertical: 12,
    paddingHorizontal: 4,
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
  separator: {
    height: StyleSheet.hairlineWidth,
  },
  createBtn: {
    marginTop: 16,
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
    marginTop: 12,
    paddingHorizontal: 4,
    fontSize: 12,
    lineHeight: 18,
  },
  dangerZone: {
    marginTop: 32,
    paddingTop: 8,
  },
  deleteBtn: {
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  deleteBtnText: {
    fontSize: 15,
  },
  cancelDeleteBtn: {
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
  },
  cancelDeleteBtnText: {
    fontSize: 15,
  },
  newChurchBtn: {
    marginTop: 10,
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  newChurchBtnText: {
    color: "#fff",
    fontSize: 15,
  },
  deleteHint: {
    marginTop: 10,
    paddingHorizontal: 4,
    fontSize: 12,
    lineHeight: 18,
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
    padding: 18,
  },
  modalTitle: {
    fontSize: 17,
    marginBottom: 6,
  },
  modalSub: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 14,
  },
  modalAppInput: {
    marginBottom: 16,
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
  },
  modalBtnCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  modalBtnCancelText: {
    fontSize: 14,
  },
  modalBtnOk: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  modalBtnOkText: {
    color: "#fff",
    fontSize: 14,
  },
});