// src/pages/DespesasFixas.js
import { useCallback, useState } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
} from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import Ionicons from "react-native-vector-icons/Ionicons";

import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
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
  parseValorFixo,
  normalizarDiaVencimento,
} from "../services/despesasFixasService";

const CATEGORIAS_BEM = [
  { id: "consumo", label: "Consumo" },
  { id: "duravel", label: "Durável" },
];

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
    CarregarDespesasFixas,
    financasProntas,
  } = useFinanceiro();

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const bg = colors.background;
  const placeholder = dark ? "#656565ff" : "#b7babcff";
  const separator = dark ? "#3a3a3a" : "#ececec";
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
  const [valorFixo, setValorFixo] = useState("");
  const [diaVencimento, setDiaVencimento] = useState("10");
  const [categoriaBem, setCategoriaBem] = useState("consumo");
  const [ministerio, setMinisterio] = useState("");
  const [observacao, setObservacao] = useState("");
  const [modalMinisterio, setModalMinisterio] = useState(false);

  const recarregarContexto = useCallback(async () => {
    if (!igrejaId) return;
    try {
      await CarregarDespesasFixas?.();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível carregar as despesas fixas.",
      });
    }
  }, [igrejaId, CarregarDespesasFixas, showAlert]);

  async function onRefresh() {
    setRefreshing(true);
    await recarregarContexto();
    setRefreshing(false);
  }

  function abrirNovoModal() {
    if (!podeEditar) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil é somente leitura nesta igreja.",
      });
      return;
    }
    setEditandoId(null);
    setNome("");
    setValorFixo("");
    setDiaVencimento("10");
    setCategoriaBem("consumo");
    setMinisterio("");
    setObservacao("");
    setModalAberto(true);
  }

  function abrirEditarModal(item) {
    if (!podeEditar) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil é somente leitura nesta igreja.",
      });
      return;
    }
    setEditandoId(item.id);
    setNome(item.nome || "");
    setValorFixo(
      item.valorFixo != null ? String(item.valorFixo).replace(".", ",") : ""
    );
    setDiaVencimento(String(item.diaVencimento || 10));
    setCategoriaBem(item.categoriaBem === "duravel" ? "duravel" : "consumo");
    setMinisterio(item.ministerio || "");
    setObservacao(item.observacao || "");
    setModalAberto(true);
  }

  async function handleSalvar() {
    if (!igrejaId) {
      showAlert({ title: "Atenção", message: "Nenhuma igreja selecionada." });
      return;
    }
    const nomeLimpo = nome.trim();
    const valorNum = parseValorFixo(valorFixo);
    const diaNum = parseInt(diaVencimento, 10);

    if (!nomeLimpo) {
      showAlert({
        title: "Atenção",
        message: "Informe o nome padrão da despesa.",
      });
      return;
    }
    if (!(valorNum > 0)) {
      showAlert({
        title: "Atenção",
        message: "Informe um valor fixo maior que zero.",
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
        valorFixo: valorNum,
        diaVencimento: normalizarDiaVencimento(diaNum),
        categoriaBem,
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

  async function handleAlternarAtivo(item) {
    if (!podeEditar) return;
    try {
      await atualizarDespesaFixa(item.id, { ativo: !item.ativo });
      await recarregarContexto();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível atualizar o status.",
      });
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
    navigation.navigate("Registro", {
      preencherGasto: {
        tipoMovimento: "saida",
        tipo: "Fixa",
        categoriaBem: item.categoriaBem || "consumo",
        descricao: item.nome,
        ministerio: item.ministerio || "",
        observacao: item.observacao || "",
        data: new Date().getTime(),
      },
    });
  }

  if (!financasProntas && !refreshing) return <Load />;

  const bottomPadding = 12;
  const listaItens = itens || [];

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
              Cadastre despesas recorrentes com valor fixo e dia de vencimento.
            </AppText>
          </View>
        ) : (
          listaItens.map((item) => {
            const vencStr = item.proximoVencimentoDate
              ? new Date(item.proximoVencimentoDate).toLocaleDateString("pt-BR")
              : `Dia ${item.diaVencimento}`;

            const statusTexto = item.ativo
              ? `${vencStr} (${formatarDiasTexto(item.diasRestantes)})`
              : "Pausada";

            const subtitulo = [
              statusTexto,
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
                    key: "toggle",
                    label: item.ativo ? "Pausar" : "Ativar",
                    icon: item.ativo ? "pause-outline" : "play-outline",
                    backgroundColor: "#6b7280",
                    onPress: () => handleAlternarAtivo(item),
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
              <View key={item.id} style={{ opacity: item.ativo ? 1 : 0.6 }}>
                <SwipeCard
                  canEdit={podeEditar}
                  icon="calendar-outline"
                  iconColor={iconFixa}
                  tint={tintFixa}
                  title={item.nome}
                  subtitle={subtitulo}
                  value={Number(item.valorFixo) || 0}
                  valueVariant="moeda"
                  actions={actions}
                  open={abertoId === item.id}
                  onOpenChange={(isOpen) =>
                    setAbertoId(isOpen ? item.id : null)
                  }
                  onPress={
                    podeEditar ? () => abrirEditarModal(item) : undefined
                  }
                />
              </View>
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

      {/* Modal de Cadastro / Edição */}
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
                label="Nome padrão da despesa"
                value={nome}
                onChangeText={setNome}
                placeholder="Ex.: Aluguel, Internet, Energia"
                placeholderTextColor={placeholder}
              />

              <AppTextInput
                label="Valor fixo"
                value={valorFixo}
                onChangeText={setValorFixo}
                keyboardType="decimal-pad"
                placeholder="0,00"
                placeholderTextColor={placeholder}
              />

              <AppTextInput
                label="Dia de vencimento (1 a 31)"
                value={diaVencimento}
                onChangeText={setDiaVencimento}
                keyboardType="number-pad"
                placeholder="10"
                placeholderTextColor={placeholder}
              />

              <View style={[styles.segment, { backgroundColor: card }]}>
                {CATEGORIAS_BEM.map((cat) => {
                  const ativo = categoriaBem === cat.id;
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      style={[
                        styles.segmentBtn,
                        ativo && { backgroundColor: principal },
                      ]}
                      onPress={() => setCategoriaBem(cat.id)}
                    >
                      <AppText
                        variant="medium"
                        style={[
                          styles.segmentText,
                          { color: ativo ? "#fff" : muted },
                        ]}
                      >
                        {cat.label}
                      </AppText>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={[styles.selectField, { backgroundColor: card }]}
                onPress={() => setModalMinisterio(true)}
                activeOpacity={0.8}
              >
                <AppText
                  variant="regular"
                  style={[styles.selectLabel, { color: muted }]}
                >
                  Ministério (opcional)
                </AppText>
                <View style={styles.selectRow}>
                  <AppText
                    variant="medium"
                    style={[
                      styles.selectValue,
                      { color: ministerio ? text : muted },
                    ]}
                  >
                    {ministerio || "Nenhum"}
                  </AppText>
                  <Ionicons name="chevron-down" size={18} color={muted} />
                </View>
              </TouchableOpacity>

              <AppTextInput
                label="Observação (opcional)"
                value={observacao}
                onChangeText={setObservacao}
                multiline
                placeholder="Ex.: Referente ao templo sede"
                placeholderTextColor={placeholder}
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

      {/* Modal de Seleção de Ministério */}
      <Modal
        visible={modalMinisterio}
        transparent
        animationType="fade"
        onRequestClose={() => setModalMinisterio(false)}
      >
        <Pressable
          style={styles.centerOverlay}
          onPress={() => setModalMinisterio(false)}
        >
          <Pressable
            style={[styles.minModalCard, { backgroundColor: card }]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.minModalTitle, { color: text }]}
            >
              Ministério
            </AppText>
            <ScrollView style={{ maxHeight: 340 }}>
              <TouchableOpacity
                style={[
                  styles.minItem,
                  {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: separator,
                  },
                ]}
                onPress={() => {
                  setMinisterio("");
                  setModalMinisterio(false);
                }}
              >
                <AppText
                  variant="medium"
                  style={{ color: muted, fontSize: 15 }}
                >
                  Nenhum
                </AppText>
                {!ministerio && (
                  <Ionicons name="checkmark" size={18} color={principal} />
                )}
              </TouchableOpacity>

              {(MINISTERIOS || []).map((m, idx) => {
                const ativo = ministerio === m;
                const ultimo = idx === (MINISTERIOS || []).length - 1;
                return (
                  <TouchableOpacity
                    key={m}
                    style={[
                      styles.minItem,
                      !ultimo && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: separator,
                      },
                    ]}
                    onPress={() => {
                      setMinisterio(m);
                      setModalMinisterio(false);
                    }}
                  >
                    <AppText
                      variant="medium"
                      style={{ color: text, fontSize: 15 }}
                    >
                      {m}
                    </AppText>
                    {ativo && (
                      <Ionicons name="checkmark" size={18} color={principal} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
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
  segment: {
    flexDirection: "row",
    borderRadius: 14,
    padding: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "center",
  },
  segmentText: { fontSize: 13 },
  selectField: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  selectLabel: { fontSize: 11, marginBottom: 4 },
  selectRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  selectValue: { fontSize: 15 },
  salvarBtn: {
    height: 50,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  salvarText: { color: "#fff", fontSize: 15 },
  centerOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  minModalCard: {
    width: "100%",
    maxWidth: 400,
    borderRadius: 20,
    padding: 16,
  },
  minModalTitle: { fontSize: 17, marginBottom: 8 },
  minItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 13,
  },
});