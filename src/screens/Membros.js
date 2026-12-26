/**
 * RESPONSABILIDADE DESTE ARQUIVO (Screen):
 * Tela de Gestão de Membros e Permissões da Igreja.
 * - Lista os membros cadastrados na igreja ativa e seus respectivos papéis (Admin, Tesoureiro, Conselheiro Fiscal).
 * - Permite adicionar novos membros por e-mail, respeitando os limites do plano (Paywall).
 * - Permite alterar permissões ou remover membros da equipe.
 */
import { useEffect, useState, useCallback } from "react";
import {
  View,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  Pressable,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useTheme } from "@react-navigation/native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import AppText from "../componentes/AppText";
import { PLAN_CONFIG } from "../constants/appConfig";

// 👈 Importando o novo hook especializado da Igreja
import { useIgreja } from "../context/IgrejaContext";

// 👈 Importando o serviço isolado de Membros
import {
  buscarMembrosDaIgreja,
  cadastrarMembroNaIgreja,
  alterarPapelMembroFirestore,
  removerMembroFirestore,
} from "../services/membrosService";

const PAPEIS = [
  { id: "admin", label: "Admin" },
  { id: "tesoureiro", label: "Tesoureiro" },
  { id: "fiscal", label: "Conselheiro Fiscal" },
];

function tintPapel(papel, dark) {
  if (papel === "admin") {
    return dark
      ? { tint: "#1B3D2F", color: "#81C784" }
      : { tint: "#E8F5E9", color: "#2E7D32" };
  }
  if (papel === "tesoureiro") {
    return dark
      ? { tint: "#1A2A3D", color: "#64B5F6" }
      : { tint: "#E3F2FD", color: "#1565C0" };
  }
  return dark
    ? { tint: "#2a2a2a", color: "#9aa0a6" }
    : { tint: "#F5F5F5", color: "#666" };
}

export default function Membros() {
  // 👈 Consumindo do IgrejaContext
  const { igrejaAtiva, getIgrejaId } = useIgreja();

  const { showAlert } = useAppAlert();
  const { colors, dark } = useTheme();
  const [membros, setMembros] = useState([]);
  const [load, setLoad] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [abertoId, setAbertoId] = useState(null);

  const [modalVisible, setModalVisible] = useState(false);
  const [email, setEmail] = useState("");
  const [papel, setPapel] = useState("tesoureiro");
  const [salvando, setSalvando] = useState(false);

  const isAdmin = igrejaAtiva?.papel === "admin";
  const igrejaId = getIgrejaId?.() || igrejaAtiva?.id || null;

  const principal = colors.principal || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const inputBg = dark ? "#2a2a2a" : "#f4f5f7";

  const carregar = useCallback(async () => {
    if (!igrejaId) {
      setMembros([]);
      setLoad(false);
      setRefreshing(false);
      return;
    }
    try {
      const lista = await buscarMembrosDaIgreja(igrejaId);
      setMembros(lista || []);
    } catch (e) {
      console.log("Erro listarMembros:", e);
      showAlert({
        title: "Erro",
        message: "Não foi possível carregar os membros.",
      });
    } finally {
      setLoad(false);
      setRefreshing(false);
    }
  }, [igrejaId, showAlert]);

  useEffect(() => {
    carregar();
  }, [carregar, igrejaId]);

  const onRefresh = () => {
    setRefreshing(true);
    setAbertoId(null);
    carregar();
  };

  function abrirNovo() {
    if (!isAdmin) {
      showAlert({
        title: "Sem permissão",
        message: "Apenas administradores.",
      });
      return;
    }

    const statusPlano = PLAN_CONFIG.verificarStatus(igrejaAtiva);
    const limiteUsuarios = statusPlano.isPremium
      ? PLAN_CONFIG.PREMIUM_LIMITES.MAX_USUARIOS
      : PLAN_CONFIG.FREE_LIMITES.MAX_USUARIOS;

    if (membros.length >= limiteUsuarios) {
      showAlert({
        title: "Limite de Membros Atingido",
        message: `Seu plano atual permite cadastrar no máximo ${limiteUsuarios} ${
          limiteUsuarios === 1 ? "usuário" : "usuários"
        }. Faça o upgrade para o Premium para cadastrar mais membros.`,
      });
      return;
    }

    setEmail("");
    setPapel("tesoureiro");
    setModalVisible(true);
  }

  async function salvarMembro() {
    if (!igrejaId) return;
    try {
      setSalvando(true);
      await cadastrarMembroNaIgreja({ igrejaId, email, papel });
      setModalVisible(false);
      await carregar();
      showAlert({ title: "Sucesso", message: "Membro cadastrado." });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível cadastrar.",
      });
    } finally {
      setSalvando(false);
    }
  }

  function confirmarRemover(item) {
    if (!isAdmin) return;
    if (item.id === igrejaAtiva?.membroId) {
      showAlert({
        title: "Atenção",
        message: "Você não pode remover a si mesmo por aqui.",
      });
      return;
    }
    showAlert({
      title: "Remover membro",
      message: `Remover ${item.email} desta igreja?`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Remover",
          style: "destructive",
          onPress: async () => {
            try {
              setAbertoId(null);
              await removerMembroFirestore(item.id);
              await carregar();
            } catch (e) {
              showAlert({
                title: "Erro",
                message: e?.message || "Falha ao remover.",
              });
            }
          },
        },
      ],
    });
  }

  function alterarPapel(item) {
    if (!isAdmin) return;

    showAlert({
      title: "Alterar papel",
      message: item.email,
      buttons: [
        ...PAPEIS.map((p) => ({
          text: p.label + (item.papel === p.id ? " ✓" : ""),
          onPress: async () => {
            try {
              setAbertoId(null);
              await alterarPapelMembroFirestore(item.id, p.id);
              await carregar();
            } catch (e) {
              showAlert({
                title: "Erro",
                message: e?.message || "Falha ao atualizar.",
              });
            }
          },
        })),
        { text: "Cancelar", style: "cancel" },
      ],
    });
  }

  function labelPapel(p) {
    return PAPEIS.find((x) => x.id === p)?.label || p || "—";
  }

  if (load && !refreshing) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={membros}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[principal]}
            tintColor={principal}
          />
        }
        ListEmptyComponent={
          <AppText
            variant="regular"
            style={[styles.empty, { color: muted }]}
          >
            Nenhum membro cadastrado.
          </AppText>
        }
        renderItem={({ item }) => {
          const visual = tintPapel(item.papel, dark);
          const sub = [
            labelPapel(item.papel),
            !item.uid ? "Ainda não entrou no app" : null,
          ]
            .filter(Boolean)
            .join(" · ");

          const actions = isAdmin
            ? [
                {
                  key: "papel",
                  icon: "shield-outline",
                  label: "Papel",
                  backgroundColor: "#1565C0",
                  onPress: () => alterarPapel(item),
                },
                {
                  key: "remover",
                  icon: "trash-outline",
                  label: "Remover",
                  backgroundColor: "#C62828",
                  onPress: () => confirmarRemover(item),
                },
              ]
            : [];

          return (
            <SwipeCard
              icon="person-outline"
              iconColor={visual.color}
              tint={visual.tint}
              title={item.email}
              subtitle={sub}
              value={labelPapel(item.papel)}
              actions={actions}
              open={abertoId === item.id}
              onOpenChange={(open) => setAbertoId(open ? item.id : null)}
            />
          );
        }}
      />

      {isAdmin && (
        <TouchableOpacity
          style={[styles.fab, { backgroundColor: principal }]}
          onPress={abrirNovo}
          activeOpacity={0.85}
        >
          <Ionicons name="person-add-outline" size={22} color="#fff" />
          <AppText variant="bold" style={styles.fabText}>
            Cadastrar e-mail
          </AppText>
        </TouchableOpacity>
      )}

      {!isAdmin && (
        <AppText
          variant="regular"
          style={[styles.notaRodape, { color: muted }]}
        >
          Apenas administradores gerenciam membros.
        </AppText>
      )}

      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <Pressable
          style={styles.overlay}
          onPress={() => setModalVisible(false)}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ width: "100%", alignItems: "center" }}
          >
            <Pressable
              style={[styles.modal, { backgroundColor: card }]}
              onPress={() => {}}
            >
              <AppText
                variant="bold"
                style={[styles.modalTitle, { color: text }]}
              >
                Novo membro
              </AppText>
              <AppText
                variant="regular"
                style={[styles.modalSub, { color: muted }]}
              >
                Use o mesmo e-mail da conta Google da pessoa.
              </AppText>

              <AppText
                variant="regular"
                style={[styles.label, { color: muted }]}
              >
                E-mail
              </AppText>
              <TextInput
                style={[
                  styles.input,
                  { backgroundColor: inputBg, color: text },
                ]}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="email@gmail.com"
                placeholderTextColor={muted}
              />

              <AppText
                variant="regular"
                style={[styles.label, { color: muted }]}
              >
                Papel
              </AppText>
              <View style={[styles.segment, { backgroundColor: inputBg }]}>
                {PAPEIS.map((p) => {
                  const ativo = papel === p.id;
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={[
                        styles.segmentBtn,
                        ativo && { backgroundColor: principal },
                      ]}
                      onPress={() => setPapel(p.id)}
                    >
                      <AppText
                        variant="medium"
                        style={[
                          styles.segmentText,
                          { color: muted },
                          ativo && { color: "#fff" },
                        ]}
                      >
                        {p.label}
                      </AppText>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.btnCancel, { backgroundColor: inputBg }]}
                  onPress={() => setModalVisible(false)}
                >
                  <AppText
                    variant="medium"
                    style={[styles.btnCancelText, { color: text }]}
                  >
                    Cancelar
                  </AppText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.btnOk,
                    { backgroundColor: principal },
                    salvando && { opacity: 0.7 },
                  ]}
                  onPress={salvarMembro}
                  disabled={salvando}
                >
                  <AppText variant="bold" style={styles.btnOkText}>
                    {salvando ? "Salvando..." : "Salvar"}
                  </AppText>
                </TouchableOpacity>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 14, paddingTop: 14 },
  list: { paddingBottom: 100 },
  empty: {
    textAlign: "center",
    marginTop: 40,
  },
  fab: {
    position: "absolute",
    bottom: 24,
    left: 18,
    right: 18,
    height: 52,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  fabText: {
    color: "#fff",
    fontSize: 15,
  },
  notaRodape: {
    textAlign: "center",
    padding: 16,
    fontSize: 13,
  },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modal: {
    width: "100%",
    maxWidth: 400,
    borderRadius: 20,
    padding: 18,
  },
  modalTitle: {
    fontSize: 17,
  },
  modalSub: {
    marginTop: 4,
    marginBottom: 14,
    fontSize: 13,
  },
  label: {
    fontSize: 12,
    marginBottom: 4,
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: "Roboto-Regular",
    marginBottom: 12,
  },
  segment: {
    flexDirection: "row",
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "center",
  },
  segmentText: {
    fontSize: 12,
  },
  modalActions: { flexDirection: "row", gap: 10 },
  btnCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  btnCancelText: {
    fontSize: 14,
  },
  btnOk: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  btnOkText: {
    fontSize: 14,
    color: "#fff",
  },
});