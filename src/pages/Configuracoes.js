/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Configurações do App e da Igreja Ativa.
 * - Permite gerenciar o nome da igreja e definir o saldo inicial financeiro.
 * - Controla as configurações de privacidade e ocultação de nomes de dizimistas no documento da igreja.
 * - Gerencia o fluxo de agendamento e cancelamento de exclusão definitiva da igreja.
 */
import { useEffect, useRef, useState, useCallback } from "react";
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  TouchableOpacity,
  Switch,
} from "react-native";
import { useTheme, useFocusEffect } from "@react-navigation/native";
import {
  collection,
  addDoc,
  doc,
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

const DIAS_EXCLUSAO = PLAN_CONFIG.DIAS_EXCLUSAO_IGREJA || 3;
const MS_DIAS_EXCLUSAO = DIAS_EXCLUSAO * 24 * 60 * 60 * 1000;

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

function parseNumero(txt) {
  if (txt === null || txt === undefined) return 0;
  let s = String(txt).trim();
  if (!s) return 0;
  if (s.includes(",") && s.includes(".")) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  } else if (s.includes(".")) {
    const parts = s.split(".");
    if (!(parts.length === 2 && parts[1].length <= 2)) {
      s = s.replace(/\./g, "");
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function arred(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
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
  const [carregando, setCarregando] = useState(true);
  const [criando, setCriando] = useState(false);
  const [processandoExclusao, setProcessandoExclusao] = useState(false);

  const [privacidadeIgreja, setPrivacidadeIgreja] = useState(() =>
    resolverPrivacidade(igrejaAtiva?.privacidade)
  );

  const nomeSalvoRef = useRef("");
  const saldoSalvoRef = useRef(null);
  const saldoIdRef = useRef(null);
  const nomeAtualRef = useRef("");
  const valorAtualRef = useRef("");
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

  useEffect(() => {
    nomeAtualRef.current = nome;
  }, [nome]);

  useEffect(() => {
    valorAtualRef.current = valorSaldo;
  }, [valorSaldo]);

  useEffect(() => {
    saldoIdRef.current = saldoInicialId;
  }, [saldoInicialId]);

  useEffect(() => {
    privacidadeRef.current = privacidadeIgreja;
  }, [privacidadeIgreja]);

  useEffect(() => {
    if (!igrejaAtiva?.privacidade) return;
    const resolvida = resolverPrivacidade(igrejaAtiva.privacidade);
    setPrivacidadeIgreja((atual) => {
      if (
        atual.ocultarNomesDoadores === resolvida.ocultarNomesDoadores &&
        atual.ocultarNomesApp === resolvida.ocultarNomesApp &&
        atual.ocultarNomesLeitores === resolvida.ocultarNomesLeitores
      ) {
        return atual;
      }
      return resolvida;
    });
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
        return;
      }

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
        )}. Você pode cancelar antes disso nesta tela.`,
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
          if (podeFinanceiro) persistirSaldo(valorAtualRef.current);
        }
      };
    }, [semIgreja, isAdmin, podeFinanceiro, uid, igrejaId])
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
            <Text style={[styles.rowLabel, { color: colors.text }]}>
              Nome da igreja
            </Text>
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
            <Text style={styles.createBtnText}>Criar igreja</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    );
  }

  return (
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
          <Text
            style={[
              styles.warningTitle,
              { color: dark ? "#FFB74D" : "#E65100" },
            ]}
          >
            Exclusão agendada
          </Text>
          <Text
            style={[
              styles.warningText,
              { color: dark ? "#FFCCBC" : "#BF360C" },
            ]}
          >
            Esta igreja será excluída em{" "}
            {dias > 0 ? `${dias} dia(s)` : "breve"} (
            {formatarData(exclusaoPrevistaEm)}). Até lá você pode cancelar.
          </Text>
        </View>
      )}

      <Text style={[styles.sectionHeader, { color: muted }]}>
        INFORMAÇÕES DA IGREJA
      </Text>
      <View style={[styles.card, { backgroundColor: colors.card }]}>
        <View style={styles.row}>
          <Text style={[styles.rowLabel, { color: colors.text }]}>
            Nome da igreja
          </Text>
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

        <View style={[styles.separator, { backgroundColor: colors.border }]} />

        <View style={styles.row}>
          <Text style={[styles.rowLabel, { color: colors.text }]}>
            Saldo inicial
          </Text>
          <View style={styles.valorWrap}>
            <Text style={[styles.prefixo, { color: muted }]}>R$</Text>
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
      </View>

      {podeFinanceiro && (
        <>
          <Text style={[styles.sectionHeader, { color: muted, marginTop: 24 }]}>
            PRIVACIDADE
          </Text>
          <View style={[styles.card, { backgroundColor: colors.card }]}>
            <View style={styles.rowSwitch}>
              <View style={styles.switchTextWrap}>
                <Text style={[styles.rowLabel, { color: colors.text }]}>
                  Ocultar dizimistas no relatório
                </Text>
              </View>
              <Switch
                value={!!privacidadeIgreja.ocultarNomesDoadores}
                onValueChange={(v) =>
                  handleTogglePrivacidade("ocultarNomesDoadores", v)
                }
                disabled={exclusaoAgendada}
                trackColor={{
                  false: dark ? "#555" : "#ccc",
                  true: "#555",
                }}
                thumbColor={
                  privacidadeIgreja.ocultarNomesDoadores ? principal : "#f4f3f4"
                }
              />
            </View>

            <View
              style={[styles.separator, { backgroundColor: colors.border }]}
            />

            <View style={styles.rowSwitch}>
              <View style={styles.switchTextWrap}>
                <Text style={[styles.rowLabel, { color: colors.text }]}>
                  Ocultar dizimistas no app
                </Text>
              </View>
              <Switch
                value={!!privacidadeIgreja.ocultarNomesApp}
                onValueChange={(v) =>
                  handleTogglePrivacidade("ocultarNomesApp", v)
                }
                disabled={exclusaoAgendada}
                trackColor={{
                  false: dark ? "#555" : "#ccc",
                  true: "#555",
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
                <Text style={[styles.rowLabel, { color: colors.text }]}>
                  Ocultar dizimistas de conta 'leitura'
                </Text>
              </View>
              <Switch
                value={!!privacidadeIgreja.ocultarNomesLeitores}
                onValueChange={(v) =>
                  handleTogglePrivacidade("ocultarNomesLeitores", v)
                }
                disabled={exclusaoAgendada}
                trackColor={{
                  false: dark ? "#555" : "#ccc",
                  true: "#555",
                }}
                thumbColor={
                  privacidadeIgreja.ocultarNomesLeitores ? principal : "#f4f3f4"
                }
              />
            </View>
          </View>
        </>
      )}

      <Text style={[styles.hint, { color: muted }]}>
        {podeFinanceiro
          ? "As alterações são salvas automaticamente."
          : "Perfil de leitura: Apenas visualização."}
      </Text>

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
                  <Text
                    style={[styles.cancelDeleteBtnText, { color: principal }]}
                  >
                    Cancelar exclusão
                  </Text>
                )}
              </TouchableOpacity>
              <Text style={[styles.deleteHint, { color: muted }]}>
                A exclusão definitiva está marcada para{" "}
                {formatarData(exclusaoPrevistaEm)}.
              </Text>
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
                  <Text
                    style={[
                      styles.deleteBtnText,
                      { color: colors.negativo || "#C62828" },
                    ]}
                  >
                    Excluir igreja em {DIAS_EXCLUSAO} dias
                  </Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </View>
      )}
    </ScrollView>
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
    fontFamily: "Roboto-Bold",
    marginBottom: 4,
  },
  warningText: {
    fontSize: 13,
    fontFamily: "Roboto-Regular",
    lineHeight: 18,
  },
  sectionHeader: {
    fontSize: 11,
    fontFamily: "Roboto-Bold",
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
    fontFamily: "Roboto-Light",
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
    fontFamily: "Roboto-Regular",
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
    fontFamily: "Roboto-Bold",
  },
  hint: {
    marginTop: 12,
    paddingHorizontal: 4,
    fontSize: 12,
    fontFamily: "Roboto-Regular",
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
    fontFamily: "Roboto-Medium",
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
    fontFamily: "Roboto-Medium",
  },
  deleteHint: {
    marginTop: 10,
    paddingHorizontal: 4,
    fontSize: 12,
    fontFamily: "Roboto-Regular",
    lineHeight: 18,
  },
});