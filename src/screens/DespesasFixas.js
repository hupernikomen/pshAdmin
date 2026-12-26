import { useCallback, useEffect, useState } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Modal,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
} from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import Ionicons from "react-native-vector-icons/Ionicons";

import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import AppPicker from "../componentes/AppPicker";
import SwipeCard from "../componentes/SwipeCard";
import Load from "../componentes/Load";

import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { useIgreja } from "../context/IgrejaContext";
import { useFinanceiro } from "../context/FinanceiroContext";
import { MINISTERIOS } from "../constants/ministerios";

import {
  criarDespesaFixa,
  atualizarDespesaFixa,
  excluirDespesaFixa,
  enriquecerDespesaFixa,
  parseValorFixo,
  normalizarDiaVencimento,
} from "../services/despesasFixasService";

const OPCOES_TIPO_VALOR = [
  { label: "Valor fixo", value: "fixo" },
  { label: "Valor variável", value: "variavel" },
];

const OPCOES_MINISTERIO = (MINISTERIOS || []).map((m) => ({
  label: m,
  value: m,
}));

function formatarDiasTexto(dias) {
  if (dias === 0) return "Vence hoje";
  if (dias === 1) return "Vence amanhã";
  return `Vence em ${dias} dias`;
}

export default function DespesasFixas() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();

  const { uid } = useAuth();
  const { showAlert } = useAppAlert();
  const { getIgrejaId, podeEditarFinanceiro, igrejaAtiva } = useIgreja();
  const {
    despesasFixas: itens,
    dadosFinancas,
    CarregarDespesasFixas,
    financasProntas,
  } = useFinanceiro();

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const bg = colors.background;
  const placeholder = dark ? "#656565ff" : "#b7babcff";
  const danger = colors.negativo || colors.saida || "#DC2626";
  const iconFixa = "#F59E0B";
  const tintFixa = dark ? "#281D10" : "#FFFBEB";

  const igrejaId = getIgrejaId?.() || igrejaAtiva?.id || null;
  const podeEditar = podeEditarFinanceiro?.() !== false;

  const [refreshing, setRefreshing] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [abertoId, setAbertoId] = useState(null);

  const [modalAberto, setModalAberto] = useState(false);
  const [editandoId, setEditandoId] = useState(null);
  const [nome, setNome] = useState("");
  const [tipoValor, setTipoValor] = useState("fixo");
  const [valorFixo, setValorFixo] = useState("");
  const [diaVencimento, setDiaVencimento] = useState("10");
  const [ministerio, setMinisterio] = useState("");
  const [observacao, setObservacao] = useState("");

  const ehVariavel = tipoValor === "variavel";

  const recarregarContexto = useCallback(async () => {
    if (!igrejaId) return;
    try {
      await CarregarDespesasFixas?.(dadosFinancas);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível carregar as despesas fixas.",
      });
    }
  }, [igrejaId, CarregarDespesasFixas, dadosFinancas, showAlert]);

  useEffect(() => {
    const unsubscribe = navigation.addListener("focus", () => {
      recarregarContexto().catch(() => {});
    });
    return unsubscribe;
  }, [navigation, recarregarContexto]);

  async function onRefresh() {
    setRefreshing(true);
    await recarregarContexto();
    setRefreshing(false);
  }

  function abrirNovoModal() {
    if (!podeEditar) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil é de Conselheiro Fiscal nesta igreja.",
      });
      return;
    }
    setEditandoId(null);
    setNome("");
    setTipoValor("fixo");
    setValorFixo("");
    setDiaVencimento("10");
    setMinisterio("");
    setObservacao("");
    setModalAberto(true);
  }

  function abrirEditarModal(item) {
    if (!podeEditar) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil é de Conselheiro Fiscal nesta igreja.",
      });
      return;
    }
    const isVariavel = Boolean(item.valorVariavel);

    setEditandoId(item.id);
    setNome(item.nome || "");
    setTipoValor(isVariavel ? "variavel" : "fixo");
    setValorFixo(
      !isVariavel && item.valorFixo != null
        ? String(item.valorFixo).replace(".", ",")
        : ""
    );
    setDiaVencimento(String(item.diaVencimento || 10));
    setMinisterio(item.ministerio || "");
    setObservacao(item.observacao || "");
    setModalAberto(true);
  }

  function handleSelecionarTipoValor(novoTipo) {
    if (!novoTipo) return;
    setTipoValor(novoTipo);
    if (novoTipo === "variavel") {
      setValorFixo("");
    }
  }

  async function handleSalvar() {
    if (!igrejaId) {
      showAlert({ title: "Atenção", message: "Nenhuma igreja selecionada." });
      return;
    }
    const nomeLimpo = nome.trim();
    const valorNum = ehVariavel ? 0 : parseValorFixo(valorFixo);
    const diaNum = parseInt(diaVencimento, 10);

    if (!nomeLimpo) {
      showAlert({
        title: "Atenção",
        message: "Informe o nome padrão da despesa.",
      });
      return;
    }
    if (!ehVariavel && !(valorNum > 0)) {
      showAlert({
        title: "Atenção",
        message:
          "Informe um valor fixo maior que zero ou selecione Valor variável.",
      });
      return;
    }
    if (!Number.isFinite(diaNum) || diaNum < 1 || diaNum > 31) {
      showAlert({
        title: "Atenção",
        message: "Informe um dia de vencimento entre 1 e 31.",
      });
      return;
    }

    setSalvando(true);
    try {
      const payload = {
        igrejaId,
        idUsuario: uid,
        nome: nomeLimpo,
        valorVariavel: ehVariavel,
        valorFixo: valorNum,
        diaVencimento: normalizarDiaVencimento(diaNum),
        categoriaBem: "fixa",
        despesaFixa: true,
        ministerio,
        observacao,
      };

      if (editandoId) {
        await atualizarDespesaFixa(editandoId, payload);
      } else {
        await criarDespesaFixa(payload);
      }

      setModalAberto(false);
      await recarregarContexto();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar a despesa fixa.",
      });
    } finally {
      setSalvando(false);
    }
  }

  function confirmarExcluir(item) {
    if (!podeEditar) return;
    showAlert({
      title: "Excluir despesa fixa",
      message: `Deseja remover "${item.nome}"?`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: async () => {
            try {
              await excluirDespesaFixa(item.id);
              await recarregarContexto();
            } catch (e) {
              showAlert({
                title: "Erro",
                message: e?.message || "Não foi possível excluir.",
              });
            }
          },
        },
      ],
    });
  }

  function handleRegistrarPagamento(item) {
    const isVariavel = Boolean(item?.valorVariavel);
    const valorNum = isVariavel
      ? 0
      : parseValorFixo(item?.valorFixo ?? item?.valor ?? 0);

    setAbertoId(null);

    navigation.navigate("Registro", {
      preencherGasto: {
        tipoMovimento: "saida",
        tipo: "À vista",
        condicaoPagamento: "À vista",
        valorVariavel: isVariavel,
        categoriaBem: "fixa",
        despesaFixa: true,
        despesaFixaId: item?.id || null,
        descricao: item?.nome || "Despesa fixa",
        ministerio: item?.ministerio || "",
        valor: valorNum,
        valorPrevisto: valorNum,
        observacao: item?.observacao || "",
        data: new Date().getTime(),
      },
    });
  }

  if (!financasProntas && !refreshing) return <Load />;

  const bottomPadding = 12;
  const agora = new Date();
  const listaItens = (itens || []).map((item) =>
    enriquecerDespesaFixa(item, agora, dadosFinancas || [])
  );

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom: podeEditar ? bottomPadding + 68 : bottomPadding + 24,
          },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[principal]}
            tintColor={principal}
          />
        }
      >
        {listaItens.length === 0 ? (
          <View style={styles.emptyBox}>
            <View style={[styles.emptyIcon, { backgroundColor: card }]}>
              <Ionicons name="calendar-outline" size={28} color={muted} />
            </View>
            <AppText
              variant="medium"
              style={[styles.emptyTitulo, { color: text }]}
            >
              Nenhuma despesa fixa cadastrada
            </AppText>
            <AppText
              variant="regular"
              style={[styles.emptySub, { color: muted }]}
            >
              Cadastre despesas recorrentes com valor fixo ou variável e dia de
              vencimento.
            </AppText>
          </View>
        ) : (
          listaItens.map((item) => {
            const isVariavel = Boolean(item.valorVariavel);

            const vencStr = item.proximoVencimentoDate
              ? new Date(item.proximoVencimentoDate).toLocaleDateString("pt-BR")
              : `Dia ${item.diaVencimento}`;

            const statusTexto = `${vencStr} (${formatarDiasTexto(
              item.diasRestantes
            )})`;

            const subtitulo = [
              statusTexto,
              isVariavel ? "Valor variável" : null,
              item.observacao ? String(item.observacao).trim() : null,
            ]
              .filter(Boolean)
              .join(" · ");

            const actions = podeEditar
              ? [
                  {
                    key: "pagar",
                    label: "Registrar",
                    icon: "checkmark-circle-outline",
                    backgroundColor: principal,
                    onPress: () => handleRegistrarPagamento(item),
                  },
                  {
                    key: "edit",
                    label: "Editar",
                    icon: "create-outline",
                    backgroundColor: "#1976D2",
                    onPress: () => abrirEditarModal(item),
                  },
                  {
                    key: "delete",
                    label: "Excluir",
                    icon: "trash-outline",
                    backgroundColor: danger,
                    onPress: () => confirmarExcluir(item),
                  },
                ]
              : [];

            return (
              <SwipeCard
                key={item.id}
                canEdit={podeEditar}
                icon="calendar-outline"
                iconColor={iconFixa}
                tint={tintFixa}
                title={item.nome}
                subtitle={subtitulo}
                value={isVariavel ? "Variável" : Number(item.valorFixo) || 0}
                valueVariant={isVariavel ? "texto" : "moeda"}
                actions={actions}
                open={abertoId === item.id}
                onOpenChange={(isOpen) =>
                  setAbertoId(isOpen ? item.id : null)
                }
                onPress={
                  podeEditar ? () => abrirEditarModal(item) : undefined
                }
              />
            );
          })
        )}
      </ScrollView>

      {podeEditar && (
        <View
          style={[
            styles.rodapeFixo,
            {
              backgroundColor: bg,
              paddingBottom: bottomPadding,
            },
          ]}
        >
          <TouchableOpacity
            style={[styles.criarBtn, { backgroundColor: principal }]}
            onPress={abrirNovoModal}
            activeOpacity={0.85}
          >
            <Ionicons name="add" size={20} color="#fff" />
            <AppText variant="bold" style={styles.criarBtnText}>
              Criar Despesa Fixa
            </AppText>
          </TouchableOpacity>
        </View>
      )}

      <Modal
        visible={modalAberto}
        transparent
        animationType="slide"
        onRequestClose={() => setModalAberto(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View style={[styles.modalSheet, { backgroundColor: bg }]}>
            <View style={styles.modalHeader}>
              <AppText variant="bold" style={[styles.modalTitulo, { color: text }]}>
                {editandoId ? "Editar Despesa Fixa" : "Criar Despesa Fixa"}
              </AppText>
              <TouchableOpacity
                onPress={() => setModalAberto(false)}
                style={[styles.iconBtn, { backgroundColor: card }]}
              >
                <Ionicons name="close" size={20} color={text} />
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalForm}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <AppTextInput
                label="Despesa"
                value={nome}
                onChangeText={setNome}
                placeholder="Ex.: Aluguel, Internet, Energia"
                placeholderTextColor={placeholder}
                containerStyle={styles.semMargemInferior}
              />

              <AppPicker
                label="Tipo de valor"
                value={tipoValor}
                options={OPCOES_TIPO_VALOR}
                onChange={handleSelecionarTipoValor}
                containerStyle={styles.semMargemInferior}
              />

              {!ehVariavel && (
                <AppTextInput
                  label="Valor"
                  value={valorFixo}
                  onChangeText={setValorFixo}
                  keyboardType="decimal-pad"
                  placeholder="0,00"
                  placeholderTextColor={placeholder}
                  containerStyle={styles.semMargemInferior}
                />
              )}

              <AppTextInput
                label="Dia de vencimento (1 a 31)"
                value={diaVencimento}
                onChangeText={setDiaVencimento}
                keyboardType="number-pad"
                placeholder="10"
                placeholderTextColor={placeholder}
                containerStyle={styles.semMargemInferior}
              />

              <AppPicker
                label="Ministério (opcional)"
                value={ministerio || null}
                options={OPCOES_MINISTERIO}
                clearLabel="Nenhum"
                onChange={(val) => setMinisterio(val || "")}
                containerStyle={styles.semMargemInferior}
              />

              <AppTextInput
                label="Observação (opcional)"
                value={observacao}
                onChangeText={setObservacao}
                multiline
                placeholder="Ex.: Referente ao templo sede"
                placeholderTextColor={placeholder}
                containerStyle={styles.semMargemInferior}
              />

              <TouchableOpacity
                style={[styles.salvarBtn, { backgroundColor: principal }]}
                onPress={handleSalvar}
                disabled={salvando}
                activeOpacity={0.85}
              >
                <AppText variant="bold" style={styles.salvarText}>
                  {salvando ? "Salvando..." : "Salvar"}
                </AppText>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 14 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  content: { gap: 7 },
  emptyBox: { marginTop: 80, alignItems: "center", paddingHorizontal: 24 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitulo: { marginTop: 14, fontSize: 16 },
  emptySub: { marginTop: 6, fontSize: 13, textAlign: "center" },
  rodapeFixo: {
    position: "absolute",
    left: 14,
    right: 14,
    bottom: 0,
    paddingTop: 10,
  },
  criarBtn: {
    height: 50,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  criarBtnText: { color: "#fff", fontSize: 15 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 16,
    maxHeight: "90%",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  modalTitulo: { fontSize: 17 },
  modalForm: { gap: 10, paddingBottom: 32 },
  semMargemInferior: { marginBottom: 0 },
  salvarBtn: {
    height: 50,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  salvarText: { color: "#fff", fontSize: 15 },
});