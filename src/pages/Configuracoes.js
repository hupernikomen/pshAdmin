/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Configurações do App e da Igreja Ativa.
 * - Permite gerenciar o nome da igreja, definir o saldo inicial financeiro e configurar a chave Pix padrão do caixa.
 * - Controla as configurações de privacidade e ocultação de nomes de dizimistas no documento da igreja.
 * - Gerencia o fluxo de agendamento, cancelamento de exclusão definitiva e criação de nova igreja.
 */
import { useEffect, useRef, useState, useCallback } from "react";
import {
  View,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  TouchableOpacity,
  Switch,
  Modal,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useTheme, useFocusEffect } from "@react-navigation/native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  collection,
  addDoc,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import { db } from "../firebaseConnection";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { PLAN_CONFIG } from "../constants/appConfig";
import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";
import { arred, parseNumero } from "../utils/financeiro";
import { CONFIG_PIX_TESTE } from "../services/caixaService";
import AppText from "../componentes/AppText";

const DIAS_EXCLUSAO = PLAN_CONFIG.DIAS_EXCLUSAO_IGREJA || 3;
const MS_DIAS_EXCLUSAO = DIAS_EXCLUSAO * 24 * 60 * 60 * 1000;
const CHAVE_CONFIG_CAIXA_QR = "@tig_config_caixa_qr";

const PRIVACIDADE_PADRAO = {
  ocultarNomesDoadores: true,
  ocultarNomesApp: false,
  ocultarNomesLeitores: true,
};

function resolverPrivacidade(privacidadeSalva) {
  const p = privacidadeSalva || {};
  return {
    ocultarNomesDoadores:
      typeof p.ocultarNomesDoadores === "boolean"
        ? p.ocultarNomesDoadores
        : PRIVACIDADE_PADRAO.ocultarNomesDoadores,
    ocultarNomesApp:
      typeof p.ocultarNomesApp === "boolean"
        ? p.ocultarNomesApp
        : PRIVACIDADE_PADRAO.ocultarNomesApp,
    ocultarNomesLeitores:
      typeof p.ocultarNomesLeitores === "boolean"
        ? p.ocultarNomesLeitores
        : PRIVACIDADE_PADRAO.ocultarNomesLeitores,
  };
}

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
  const [chavePix, setChavePix] = useState(CONFIG_PIX_TESTE.chavePix);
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

  const nomeSalvoRef = useRef("");
  const saldoSalvoRef = useRef(null);
  const saldoIdRef = useRef(null);
  const chavePixSalvaRef = useRef(CONFIG_PIX_TESTE.chavePix);
  const configPixBaseRef = useRef(null);
  const nomeAtualRef = useRef("");
  const valorAtualRef = useRef("");
  const chavePixAtualRef = useRef(CONFIG_PIX_TESTE.chavePix);
  const salvandoRef = useRef(false);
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

      if (!igrejaId) {
        setSaldoInicialId(null);
        setValorSaldo("");
        saldoSalvoRef.current = null;
        saldoIdRef.current = null;
        valorAtualRef.current = "";
        setChavePix(CONFIG_PIX_TESTE.chavePix);
        chavePixSalvaRef.current = CONFIG_PIX_TESTE.chavePix;
        chavePixAtualRef.current = CONFIG_PIX_TESTE.chavePix;
        setConfigPixBase(null);
        configPixBaseRef.current = null;
        return;
      }

      let configPadrao = null;
      try {
        const brutoLocal = await AsyncStorage.getItem(
          `${CHAVE_CONFIG_CAIXA_QR}_${igrejaId}`
        );
        if (brutoLocal) {
          configPadrao = JSON.parse(brutoLocal);
        }
      } catch {}

      try {
        const snapConfig = await getDoc(
          doc(db, "configuracoesCaixaQr", igrejaId)
        );
        if (snapConfig.exists()) {
          configPadrao = {
            ...(configPadrao || {}),
            ...(snapConfig.data() || {}),
          };
        }
      } catch {}

      const q = query(
        collection(db, "registros"),
        where("igrejaId", "==", igrejaId),
        where("tipo", "==", "Saldo inicial")
      );
      const snap = await getDocs(q);
      if (snap.empty) {
        setSaldoInicialId(null);
        setValorSaldo("");
        saldoSalvoRef.current = null;
        saldoIdRef.current = null;
        valorAtualRef.current = "";
      } else {
        const d = snap.docs[0];
        const data = d.data();
        const valor =
          Number(data.valorRecebidoTotal) || Number(data.valorTotal) || 0;
        const txt = String(valor).replace(".", ",");
        setSaldoInicialId(d.id);
        setValorSaldo(txt);
        saldoSalvoRef.current = arred(valor);
        saldoIdRef.current = d.id;
        valorAtualRef.current = txt;
      }

      const chaveSalva = String(
        configPadrao?.chavePix || CONFIG_PIX_TESTE.chavePix
      ).trim();
      setConfigPixBase(configPadrao);
      configPixBaseRef.current = configPadrao;
      setChavePix(chaveSalva);
      chavePixSalvaRef.current = chaveSalva;
      chavePixAtualRef.current = chaveSalva;
    } catch (e) {
      console.log("Erro carregar Configurações:", e);
    } finally {
      setCarregando(false);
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

    try {
      setCriando(true);
      await criarIgreja(limpo);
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
    if (valor < 0) return;

    if (!String(textoValor || "").trim() && saldoSalvoRef.current == null) {
      return;
    }

    if (
      saldoSalvoRef.current != null &&
      Math.abs(valor - saldoSalvoRef.current) < 0.001
    ) {
      return;
    }

    if (salvandoRef.current) return;

    try {
      salvandoRef.current = true;
      const idAtual = saldoIdRef.current;

      if (idAtual) {
        await updateDoc(doc(db, "registros", idAtual), {
          valorTotal: valor,
          valorRecebidoTotal: valor,
          valoresRecebidos: [
            { valor, data: Date.now(), id: Date.now().toString() },
          ],
          status: "quitada",
          updatedAt: Date.now(),
        });
      } else {
        const agora = Date.now();
        const ref = await addDoc(collection(db, "registros"), {
          igrejaId,
          idUsuario: uid,
          tipoMovimento: "entrada",
          tipo: "Saldo inicial",
          data: agora,
          descricao: "Saldo inicial",
          valorTotal: valor,
          valoresRecebidos: [{ valor, data: agora, id: String(agora) }],
          valorRecebidoTotal: valor,
          observacao: "",
          status: "quitada",
          reg: agora,
          createdAt: agora,
        });
        setSaldoInicialId(ref.id);
        saldoIdRef.current = ref.id;
      }

      saldoSalvoRef.current = valor;
      await Promise.all([HistoricoMovimentos(), ResumoFinanceiro?.()]);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar o saldo inicial.",
      });
    } finally {
      salvandoRef.current = false;
    }
  }

  async function persistirChavePix(textoChave) {
    if (semIgreja || !podeFinanceiro || !igrejaId || exclusaoAgendada) return;

    const chaveLimpa = String(textoChave || "").trim();
    if (!chaveLimpa) {
      setChavePix(chavePixSalvaRef.current);
      return;
    }
    if (chaveLimpa === chavePixSalvaRef.current) return;
    if (salvandoRef.current) return;

    try {
      salvandoRef.current = true;
      const baseAtual = configPixBaseRef.current || {};
      const recebedorLimpo = String(
        baseAtual.nomeRecebedor ||
          CONFIG_PIX_TESTE.nomeRecebedor ||
          igrejaAtiva?.nome ||
          ""
      ).trim();

      const payloadPadrao = {
        ...baseAtual,
        igrejaId,
        nomeCaixa:
          String(baseAtual.nomeCaixa || nomeAtualRef.current || "").trim() ||
          "Caixa Principal",
        chavePix: chaveLimpa,
        nomeRecebedor: recebedorLimpo || CONFIG_PIX_TESTE.nomeRecebedor,
        caixaIdPadrao: baseAtual.caixaIdPadrao || "",
        atualizadoEm: Date.now(),
      };

      try {
        await AsyncStorage.setItem(
          `${CHAVE_CONFIG_CAIXA_QR}_${igrejaId}`,
          JSON.stringify(payloadPadrao)
        );
      } catch {}

      await setDoc(doc(db, "configuracoesCaixaQr", igrejaId), payloadPadrao, {
        merge: true,
      });

      if (baseAtual.caixaIdPadrao) {
        try {
          await updateDoc(doc(db, "caixasQr", baseAtual.caixaIdPadrao), {
            chavePix: chaveLimpa,
            nomeRecebedor: payloadPadrao.nomeRecebedor,
            atualizadoEm: Date.now(),
          });
        } catch {}
      }

      chavePixSalvaRef.current = chaveLimpa;
      configPixBaseRef.current = payloadPadrao;
      setConfigPixBase(payloadPadrao);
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
      await updateDoc(doc(db, "igrejas", igrejaId), {
        privacidade: atualizado,
        updatedAt: Date.now(),
      });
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
      message: `A igreja "${nomeIg}" será excluída permanentemente em ${DIAS_EXCLUSAO} dias (${prevista}).\n\nAté lá você pode cancelar a exclusão. Depois dessa data, registros, caixinhas e membros serão apagados e você poderá criar uma nova Igreja.`,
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
      const agora = Date.now();
      await updateDoc(doc(db, "igrejas", igrejaId), {
        exclusaoAgendadaEm: agora,
        exclusaoPrevistaEm: agora + MS_DIAS_EXCLUSAO,
        exclusaoSolicitadaPor: uid || null,
        updatedAt: agora,
      });

      if (typeof carregarIgrejasDoUsuario === "function") {
        await carregarIgrejasDoUsuario();
      }

      showAlert({
        title: "Exclusão agendada",
        message: `A igreja será excluída em ${formatarData(
          agora + MS_DIAS_EXCLUSAO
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
      await updateDoc(doc(db, "igrejas", igrejaId), {
        exclusaoAgendadaEm: null,
        exclusaoPrevistaEm: null,
        exclusaoSolicitadaPor: null,
        updatedAt: Date.now(),
      });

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
          <View style={styles.row}>
            <AppText
              variant="light"
              style={[styles.rowLabel, { color: colors.text }]}
            >
              Nome da igreja
            </AppText>
            <TextInput
              style={[styles.rowInput, { color: colors.text }]}
              value={nome}
              maxLength={25}
              onChangeText={setNome}
              placeholder="Ex.: Igreja Central"
              placeholderTextColor={placeholder}
              autoCapitalize="words"
              textAlign="right"
              returnKeyType="done"
              onSubmitEditing={handleCriarIgreja}
            />
          </View>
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
          <View style={styles.row}>
            <AppText
              variant="light"
              style={[styles.rowLabel, { color: colors.text }]}
            >
              Nome da igreja
            </AppText>
            <TextInput
              style={[
                styles.rowInput,
                { color: colors.text },
                (!isAdmin || exclusaoAgendada) && styles.inputDisabled,
              ]}
              value={nome}
              maxLength={25}
              onChangeText={setNome}
              placeholder="—"
              placeholderTextColor={placeholder}
              editable={isAdmin && !exclusaoAgendada}
              autoCapitalize="words"
              textAlign="right"
              onBlur={() => persistirNome(nome)}
              returnKeyType="done"
              onSubmitEditing={() => persistirNome(nome)}
            />
          </View>

          <View
            style={[styles.separator, { backgroundColor: colors.border }]}
          />

          <View style={styles.row}>
            <AppText
              variant="light"
              style={[styles.rowLabel, { color: colors.text }]}
            >
              Saldo inicial
            </AppText>
            <View style={styles.valorWrap}>
              <AppText
                variant="regular"
                style={[styles.prefixo, { color: muted }]}
              >
                R$
              </AppText>
              <TextInput
                style={[
                  styles.rowInput,
                  { color: colors.text },
                  (!podeFinanceiro || exclusaoAgendada) && styles.inputDisabled,
                ]}
                value={valorSaldo}
                onChangeText={setValorSaldo}
                placeholder="0,00"
                placeholderTextColor={placeholder}
                keyboardType="decimal-pad"
                editable={podeFinanceiro && !exclusaoAgendada}
                textAlign="right"
                onBlur={() => persistirSaldo(valorSaldo)}
                returnKeyType="done"
                onSubmitEditing={() => persistirSaldo(valorSaldo)}
              />
            </View>
          </View>

          <View
            style={[styles.separator, { backgroundColor: colors.border }]}
          />

          <View style={styles.row}>
            <AppText
              variant="light"
              style={[styles.rowLabel, { color: colors.text }]}
            >
              Chave Pix
            </AppText>
            <TextInput
              style={[
                styles.rowInput,
                { color: colors.text },
                (!podeFinanceiro || exclusaoAgendada) && styles.inputDisabled,
              ]}
              value={chavePix}
              onChangeText={setChavePix}
              placeholder="E-mail, CPF/CNPJ, telefone ou aleatória"
              placeholderTextColor={placeholder}
              autoCapitalize="none"
              editable={podeFinanceiro && !exclusaoAgendada}
              textAlign="right"
              onBlur={() => persistirChavePix(chavePix)}
              returnKeyType="done"
              onSubmitEditing={() => persistirChavePix(chavePix)}
            />
          </View>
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
              onPress={() => {}}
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
                style={[styles.modalLabel, { color: muted }]}
              >
                Nome da igreja
              </AppText>

              <TextInput
                style={[
                  styles.modalInput,
                  {
                    backgroundColor: surface,
                    color: colors.text,
                    borderColor: colors.border || (dark ? "#333" : "#ececec"),
                  },
                ]}
                value={nomeNovaIgreja}
                maxLength={25}
                onChangeText={setNomeNovaIgreja}
                placeholder="Ex.: Igreja Central"
                placeholderTextColor={placeholder}
                autoCapitalize="words"
                editable={!criandoNovaIgreja}
                returnKeyType="done"
                onSubmitEditing={handleConfirmarNovaIgreja}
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
    paddingHorizontal: 16,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    paddingVertical: 10,
    gap: 12,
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
  rowInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Roboto-Medium",
    paddingVertical: 0,
    paddingHorizontal: 0,
    minWidth: 80,
  },
  valorWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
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
  modalLabel: {
    fontSize: 12,
    marginBottom: 6,
  },
  modalInput: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: "Roboto-Regular",
    marginBottom: 16,
    borderWidth: StyleSheet.hairlineWidth,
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