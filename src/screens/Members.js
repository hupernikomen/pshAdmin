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
import { Shield, Trash, User, UserPlus } from "lucide-react-native";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import AppText from "../componentes/AppText";
import { PLAN_CONFIG } from "../constants/appConfig";

// 👈 Importando o novo hook especializado da Igreja
import { useChurch } from "../context/ChurchContext";

// 👈 Importando o serviço isolado de Membros
import {
  fetchChurchMembers,
  registerChurchMember,
  updateMemberRole,
  removeMember,
} from "../services/membersService";

const ROLES = [
  { id: "admin", label: "Admin" },
  { id: "tesoureiro", label: "Tesoureiro" },
  { id: "fiscal", label: "Conselheiro Fiscal" },
];

function roleTint(role, dark) {
  if (role === "admin") {
    return dark
      ? { tint: "#1B3D2F", color: "#81C784" }
      : { tint: "#E8F5E9", color: "#2E7D32" };
  }
  if (role === "tesoureiro") {
    return dark
      ? { tint: "#1A2A3D", color: "#64B5F6" }
      : { tint: "#E3F2FD", color: "#1565C0" };
  }
  return dark
    ? { tint: "#2a2a2a", color: "#9aa0a6" }
    : { tint: "#F5F5F5", color: "#666" };
}

export default function Members() {
  // 👈 Consumindo do IgrejaContext
  const { activeChurch, getChurchId } = useChurch();

  const { showAlert } = useAppAlert();
  const { colors, dark } = useTheme();
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [openId, setOpenId] = useState(null);

  const [modalVisible, setModalVisible] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("tesoureiro");
  const [saving, setSaving] = useState(false);

  const isAdmin = activeChurch?.papel === "admin";
  const churchId = getChurchId?.() || activeChurch?.id || null;

  const principal = colors.brand || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const inputBg = dark ? "#2a2a2a" : "#f4f5f7";

  const loadData = useCallback(async () => {
    if (!churchId) {
      setMembers([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const lista = await fetchChurchMembers(churchId);
      setMembers(lista || []);
    } catch (e) {
      console.log("Erro listarMembros:", e);
      showAlert({
        title: "Erro",
        message: "Não foi possível carregar os membros.",
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [churchId, showAlert]);

  useEffect(() => {
    loadData();
  }, [loadData, churchId]);

  const onRefresh = () => {
    setRefreshing(true);
    setOpenId(null);
    loadData();
  };

  function openNew() {
    if (!isAdmin) {
      showAlert({
        title: "Sem permissão",
        message: "Apenas administradores.",
      });
      return;
    }

    const planStatus = PLAN_CONFIG.checkStatus(activeChurch);
    const userLimit = planStatus.isPremium
      ? PLAN_CONFIG.PREMIUM_LIMITS.MAX_USERS
      : PLAN_CONFIG.FREE_LIMITS.MAX_USERS;

    if (members.length >= userLimit) {
      showAlert({
        title: "Limite de Membros Atingido",
        message: `Seu plano atual permite cadastrar no máximo ${userLimit} ${
          userLimit === 1 ? "usuário" : "usuários"
        }. Faça o upgrade para o Premium para cadastrar mais membros.`,
      });
      return;
    }

    setEmail("");
    setRole("tesoureiro");
    setModalVisible(true);
  }

  async function saveMember() {
    if (!churchId) return;
    try {
      setSaving(true);
      await registerChurchMember({ churchId, email, role });
      setModalVisible(false);
      await loadData();
      showAlert({ title: "Sucesso", message: "Membro cadastrado." });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível cadastrar.",
      });
    } finally {
      setSaving(false);
    }
  }

  function confirmRemove(item) {
    if (!isAdmin) return;
    if (item.id === activeChurch?.membroId) {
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
              setOpenId(null);
              await removeMember(item.id);
              await loadData();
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

  function changeRole(item) {
    if (!isAdmin) return;

    showAlert({
      title: "Alterar papel",
      message: item.email,
      buttons: [
        ...ROLES.map((p) => ({
          text: p.label + (item.papel === p.id ? " ✓" : ""),
          onPress: async () => {
            try {
              setOpenId(null);
              await updateMemberRole(item.id, p.id);
              await loadData();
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

  function roleLabel(p) {
    return ROLES.find((x) => x.id === p)?.label || p || "—";
  }

  if (loading && !refreshing) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={members}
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
          const look = roleTint(item.papel, dark);
          const sub = [
            roleLabel(item.papel),
            !item.uid ? "Ainda não entrou no app" : null,
          ]
            .filter(Boolean)
            .join(" · ");

          const actions = isAdmin
            ? [
                {
                  key: "papel",
                  icon: Shield,
                  label: "Papel",
                  backgroundColor: "#1565C0",
                  onPress: () => changeRole(item),
                },
                {
                  key: "remover",
                  icon: Trash,
                  label: "Remover",
                  backgroundColor: "#C62828",
                  onPress: () => confirmRemove(item),
                },
              ]
            : [];

          return (
            <SwipeCard
              icon={User}
              iconColor={look.color}
              tint={look.tint}
              title={item.email}
              subtitle={sub}
              value={roleLabel(item.papel)}
              actions={actions}
              open={openId === item.id}
              onOpenChange={(open) => setOpenId(open ? item.id : null)}
            />
          );
        }}
      />

      {isAdmin && (
        <TouchableOpacity
          style={[styles.fab, { backgroundColor: principal }]}
          onPress={openNew}
          activeOpacity={0.85}
        >
          <UserPlus size={22} color="#fff" strokeWidth={1.75} />
          <AppText variant="bold" style={styles.fabText}>
            Cadastrar e-mail
          </AppText>
        </TouchableOpacity>
      )}

      {!isAdmin && (
        <AppText
          variant="regular"
          style={[styles.footerNote, { color: muted }]}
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
                {ROLES.map((p) => {
                  const ativo = role === p.id;
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={[
                        styles.segmentBtn,
                        ativo && { backgroundColor: principal },
                      ]}
                      onPress={() => setRole(p.id)}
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
                    saving && { opacity: 0.7 },
                  ]}
                  onPress={saveMember}
                  disabled={saving}
                >
                  <AppText variant="bold" style={styles.btnOkText}>
                    {saving ? "Salvando..." : "Salvar"}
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
  footerNote: {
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