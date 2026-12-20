/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Gestão de Caixinhas e Reservas de Valores.
 * - Lista as caixinhas da igreja ativa (como Reserva de emergência e projetos específicos).
 * - Permite criar novas caixinhas, realizar depósitos (reservas) e retiradas utilizando o caixa livre.
 * - Permite configurar o agendamento mensal (dia e valor) da Reserva de emergência.
 * - Controla permissões de edição e restrições de assinatura (Paywall).
 */
import { useEffect, useState } from "react";
import {
  View,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Modal,
  RefreshControl,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import AppText from "../componentes/AppText";

import { PLAN_CONFIG } from "../constants/appConfig";
import { verificarStatusAssinatura } from "../utils/assinatura";

import {
  useFinanceiro,
  NOME_RESERVA_EMERGENCIA,
} from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";

function parseValor(txt) {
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

export default function Caixinhas() {
  const {
    caixinhas,
    saldoDisponivel,
    load,
    setLoad,
    CarregarCaixinhas,
    CriarCaixinha,
    DepositarNaCaixinha,
    RetirarDaCaixinha,
    ExcluirCaixinha,
    ConfigurarReservaEmergencia,
    formatoMoeda,
  } = useFinanceiro();

  const { igrejaAtiva, podeEditarFinanceiro } = useIgreja();

  const { showAlert } = useAppAlert();
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const [refreshing, setRefreshing] = useState(false);
  const [abertoId, setAbertoId] = useState(null);

  const [modalVisible, setModalVisible] = useState(false);
  const [modoModal, setModoModal] = useState("criar"); // criar | depositar | retirar
  const [cxSel, setCxSel] = useState(null);
  const [nome, setNome] = useState("");
  const [valor, setValor] = useState("");
  const [salvando, setSalvando] = useState(false);

  const [configModalVisible, setConfigModalVisible] = useState(false);
  const [cxConfigSel, setCxConfigSel] = useState(null);
  const [diaConfig, setDiaConfig] = useState("");
  const [valorMensalConfig, setValorMensalConfig] = useState("");
  const [salvandoConfig, setSalvandoConfig] = useState(false);

  const podeEditar = podeEditarFinanceiro?.() !== false;

  const principal = colors.principal || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const surface = dark ? "#2a2a2a" : "#f4f5f7";
  const border = colors.border || (dark ? "#333" : "#ececec");

  const danger = dark ? "#FF5252" : "#D32F2F";
  const okGreen = "#4CAF50";
  const warnOrange = "#FF9800";
  const infoBlue = "#60A5FA";
  const iconMuted = dark ? "#9aa0a6" : "#555";
  const tintCard = dark ? "#2c2c2c" : "#f0f0f0";

  const { FREE_LIMITES } = PLAN_CONFIG;
  const statusAssinatura = verificarStatusAssinatura(igrejaAtiva);
  const isCaixinhasBloqueado =
    !FREE_LIMITES?.PERMITE_CAIXINHAS && !statusAssinatura.isPremium;

  const lockConfig = PLAN_CONFIG.PREMIUM_LOCK || {};
  const lockColor = "#fff";

  useEffect(() => {
    navigation.setOptions({
      title: "Caixinhas",
    });
  }, [navigation]);

  useEffect(() => {
    carregar();
  }, [igrejaAtiva?.id]);

  async function carregar() {
    setLoad(true);
    await CarregarCaixinhas?.();
    setLoad(false);
  }

  const onRefresh = async () => {
    setRefreshing(true);
    await CarregarCaixinhas?.();
    setRefreshing(false);
  };

  function abrirCriar() {
    if (!podeEditar) {
      showAlert({
        title: "Somente leitura",
        message: "Seu perfil não permite alterar caixinhas.",
      });
      return;
    }

    if (isCaixinhasBloqueado) {
      navigation.navigate("Paywall");
      return;
    }

    setModoModal("criar");
    setCxSel(null);
    setNome("");
    setValor("");
    setModalVisible(true);
  }

  function abrirDepositar(cx) {
    if (!podeEditar) {
      showAlert({
        title: "Somente leitura",
        message: "Seu perfil não permite depositar.",
      });
      return;
    }
    setModoModal("depositar");
    setCxSel(cx);
    setNome(cx.nome);
    setValor("");
    setModalVisible(true);
  }

  function abrirRetirar(cx) {
    if (!podeEditar) {
      showAlert({
        title: "Somente leitura",
        message: "Seu perfil não permite retirar.",
      });
      return;
    }
    setModoModal("retirar");
    setCxSel(cx);
    setNome(cx.nome);
    setValor("");
    setModalVisible(true);
  }

  function abrirConfigEmergencia(cx) {
    if (!podeEditar) {
      showAlert({
        title: "Somente leitura",
        message: "Seu perfil não permite alterar configurações.",
      });
      return;
    }

    setAbertoId(null);
    setCxConfigSel(cx);
    setDiaConfig(cx?.diaReservaEmergencia ? String(cx.diaReservaEmergencia) : "");
    setValorMensalConfig(
      Number(cx?.valorMensalEmergencia) > 0
        ? formatoMoeda.format(Number(cx.valorMensalEmergencia))
        : ""
    );
    setConfigModalVisible(true);
  }

  async function salvarConfigEmergencia() {
    const diaNum = parseInt(String(diaConfig || "").replace(/\D/g, ""), 10);
    const valorNum = parseValor(valorMensalConfig);

    if (valorNum > 0 && (!diaNum || diaNum < 1 || diaNum > 31)) {
      showAlert({
        title: "Dia inválido",
        message: "Informe um dia do mês entre 1 e 31.",
      });
      return;
    }

    if (diaNum && (diaNum < 1 || diaNum > 31)) {
      showAlert({
        title: "Dia inválido",
        message: "Informe um dia do mês entre 1 e 31.",
      });
      return;
    }

    try {
      setSalvandoConfig(true);
      await ConfigurarReservaEmergencia(
        valorNum > 0 ? diaNum : diaNum || null,
        valorNum
      );
      setConfigModalVisible(false);
      showAlert({
        title: "Agendamento salvo",
        message:
          valorNum > 0 && diaNum
            ? `Todo dia ${diaNum} o app exibirá o lembrete para reservar R$ ${formatoMoeda.format(
              valorNum
            )}.`
            : "Configuração mensal atualizada.",
      });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar a configuração.",
      });
    } finally {
      setSalvandoConfig(false);
    }
  }

  function confirmarExcluir(cx) {
    if (!podeEditar) {
      showAlert({
        title: "Somente leitura",
        message: "Seu perfil não permite excluir.",
      });
      return;
    }

    if (cx.naoExcluir || cx.nome === NOME_RESERVA_EMERGENCIA) {
      showAlert({
        title: "Caixinha Protegida",
        message:
          "A Reserva de emergência é uma caixinha padrão do sistema e não pode ser excluída.",
      });
      return;
    }

    showAlert({
      title: "Excluir caixinha",
      message: `Excluir "${cx.nome}"? O valor volta a contar só no caixa livre (não gera lançamento automático).`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: async () => {
            try {
              await ExcluirCaixinha(cx.id);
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

  async function confirmarModal() {
    const v = parseValor(valor);

    try {
      setSalvando(true);

      if (modoModal === "criar") {
        const n = String(nome || "").trim();
        if (!n) {
          showAlert({
            title: "Atenção",
            message: "Informe o nome da caixinha.",
          });
          return;
        }
        if (v < 0) {
          showAlert({ title: "Atenção", message: "Valor inválido." });
          return;
        }
        if (v > (Number(saldoDisponivel) || 0) + 0.001) {
          showAlert({
            title: "Saldo insuficiente",
            message: `Caixa livre disponível: R$ ${formatoMoeda.format(
              saldoDisponivel || 0
            )}`,
          });
          return;
        }
        await CriarCaixinha(n, v);
      } else if (modoModal === "depositar") {
        if (v <= 0) {
          showAlert({
            title: "Atenção",
            message: "Informe um valor válido.",
          });
          return;
        }
        if (v > (Number(saldoDisponivel) || 0) + 0.001) {
          showAlert({
            title: "Saldo insuficiente",
            message: `Caixa livre disponível: R$ ${formatoMoeda.format(
              saldoDisponivel || 0
            )}`,
          });
          return;
        }
        await DepositarNaCaixinha(cxSel.id, v);
      } else if (modoModal === "retirar") {
        if (v <= 0) {
          showAlert({
            title: "Atenção",
            message: "Informe um valor válido.",
          });
          return;
        }
        if (v > (Number(cxSel?.valor) || 0) + 0.001) {
          showAlert({
            title: "Saldo insuficiente",
            message: `Na caixinha: R$ ${formatoMoeda.format(cxSel?.valor || 0)}`,
          });
          return;
        }
        await RetirarDaCaixinha(cxSel.id, v);
      }

      setModalVisible(false);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar.",
      });
    } finally {
      setSalvando(false);
    }
  }

  const tituloModal =
    modoModal === "criar"
      ? "Nova caixinha"
      : modoModal === "depositar"
        ? "Reservar na caixinha"
        : "Retirar da caixinha";

  if (load && !refreshing) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={caixinhas || []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[principal]}
            tintColor={principal}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <View style={[styles.emptyIcon, { backgroundColor: card }]}>
              <Ionicons name="wallet-outline" size={26} color={muted} />
            </View>
            <AppText
              variant="medium"
              style={[styles.emptyTitle, { color: muted }]}
            >
              Nenhuma caixinha
            </AppText>
            <AppText
              variant="regular"
              style={[styles.emptyText, { color: muted }]}
            >
              Reserve valores do caixa livre para ministérios ou projetos.
            </AppText>
            {podeEditar && (
              <TouchableOpacity
                style={[
                  styles.emptyBtn,
                  {
                    backgroundColor: isCaixinhasBloqueado
                      ? dark
                        ? lockConfig.colorDark
                        : lockConfig.colorLight
                      : principal,
                  },
                ]}
                onPress={abrirCriar}
              >
                {isCaixinhasBloqueado && (
                  <Ionicons
                    name={lockConfig.icon || "star"}
                    size={lockConfig.size || 14}
                    color={lockColor}
                    style={{ marginRight: 6 }}
                  />
                )}
                <AppText variant="bold" style={styles.emptyBtnText}>
                  Criar caixinha
                </AppText>
              </TouchableOpacity>
            )}
          </View>
        }
        renderItem={({ item }) => {
          const ehReservaEmergencia =
            item.naoExcluir || item.nome === NOME_RESERVA_EMERGENCIA;

          const diaAgendado = Number(item.diaReservaEmergencia) || 0;
          const valorAgendado = Number(item.valorMensalEmergencia) || 0;
          const temAgendamento =
            ehReservaEmergencia && diaAgendado >= 1 && valorAgendado > 0;

          const subtituloItem = ehReservaEmergencia
            ? temAgendamento
              ? `Todo dia ${diaAgendado} · R$ ${formatoMoeda.format(valorAgendado)}/mês`
              : "Caixinha protegida"
            : "Reservado";

          const actions = [];

          if (podeEditar) {
            actions.push(
              {
                key: "reservar",
                icon: "arrow-down-outline",
                label: "Reservar",
                backgroundColor: okGreen,
                onPress: () => abrirDepositar(item),
              },
              {
                key: "retirar",
                icon: "arrow-up-outline",
                label: "Retirar",
                backgroundColor: warnOrange,
                onPress: () => abrirRetirar(item),
              }
            );

            if (ehReservaEmergencia) {
              actions.push({
                key: "configurar",
                icon: "calendar-outline",
                label: "Agendar",
                backgroundColor: infoBlue,
                onPress: () => abrirConfigEmergencia(item),
              });
            } else {
              actions.push({
                key: "excluir",
                icon: "trash-outline",
                label: "Excluir",
                backgroundColor: danger,
                onPress: () => confirmarExcluir(item),
              });
            }
          }

          return (
            <View style={styles.itemWrapper}>
              <SwipeCard
                icon="wallet-outline"
                iconColor={iconMuted}
                tint={tintCard}
                title={item.nome}
                subtitle={subtituloItem}
                value={`R$ ${formatoMoeda.format(item.valor || 0)}`}
                actions={actions}
                open={abertoId === item.id}
                onOpenChange={(isOpen) => setAbertoId(isOpen ? item.id : null)}
              />


            </View>
          );
        }}
        ItemSeparatorComponent={() => <View style={{ height: 4 }} />}
        ListFooterComponent={<View style={{ height: 100 }} />}
      />

      {podeEditar && (caixinhas || []).length > 0 && (
        <TouchableOpacity
          style={[
            styles.fab,
            {
              backgroundColor: isCaixinhasBloqueado
                ? dark
                  ? lockConfig.colorDark
                  : lockConfig.colorLight
                : principal,
            },
          ]}
          onPress={abrirCriar}
          activeOpacity={0.85}
        >
          {isCaixinhasBloqueado ? (
            <Ionicons
              name={lockConfig.icon || "star"}
              size={lockConfig.size || 14}
              color={lockColor}
            />
          ) : (
            <Ionicons name="add" size={22} color="#fff" />
          )}
          <AppText variant="bold" style={styles.fabText}>
            Nova caixinha
          </AppText>
        </TouchableOpacity>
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
              onPress={() => { }}
            >
              <AppText variant="bold" style={[styles.modalTitle, { color: text }]}>
                {tituloModal}
              </AppText>

              {modoModal === "criar" && (
                <>
                  <AppText variant="regular" style={[styles.label, { color: muted }]}>
                    Nome
                  </AppText>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: surface,
                        color: text,
                        borderColor: border,
                      },
                    ]}
                    value={nome}
                    onChangeText={setNome}
                    placeholder="Ex: Missões, Jovens..."
                    placeholderTextColor={muted}
                  />
                </>
              )}

              {modoModal !== "criar" && (
                <AppText variant="regular" style={[styles.modalSub, { color: muted }]}>
                  {cxSel?.nome}
                </AppText>
              )}

              <AppText variant="regular" style={[styles.label, { color: muted }]}>
                {modoModal === "retirar" ? "Valor a retirar" : "Valor"}
              </AppText>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: surface,
                    color: text,
                    borderColor: border,
                  },
                ]}
                value={valor}
                onChangeText={setValor}
                keyboardType="decimal-pad"
                placeholder="0,00"
                placeholderTextColor={muted}
              />

              {modoModal !== "retirar" && (
                <AppText variant="regular" style={[styles.hint, { color: muted }]}>
                  Disponível no caixa livre: R${" "}
                  {formatoMoeda.format(saldoDisponivel || 0)}
                </AppText>
              )}
              {modoModal === "retirar" && (
                <AppText variant="regular" style={[styles.hint, { color: muted }]}>
                  Na caixinha: R$ {formatoMoeda.format(cxSel?.valor || 0)}
                </AppText>
              )}

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.btnCancel, { backgroundColor: surface }]}
                  onPress={() => setModalVisible(false)}
                >
                  <AppText
                    variant="medium"
                    style={[styles.btnCancelText, { color: muted }]}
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
                  onPress={confirmarModal}
                  disabled={salvando}
                >
                  <AppText variant="bold" style={styles.btnOkText}>
                    {salvando ? "Salvando..." : "Confirmar"}
                  </AppText>
                </TouchableOpacity>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>

      <Modal
        visible={configModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setConfigModalVisible(false)}
      >
        <Pressable
          style={styles.overlay}
          onPress={() => setConfigModalVisible(false)}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ width: "100%", alignItems: "center" }}
          >
            <Pressable
              style={[styles.modal, { backgroundColor: card }]}
              onPress={() => { }}
            >
              <AppText variant="bold" style={[styles.modalTitle, { color: text }]}>
                Reserva mensal de emergência
              </AppText>

              <AppText variant="regular" style={[styles.modalSub, { color: muted }]}>
                {cxConfigSel?.nome || NOME_RESERVA_EMERGENCIA}
              </AppText>

              <AppText variant="regular" style={[styles.label, { color: muted }]}>
                Dia do mês (1 a 31)
              </AppText>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: surface,
                    color: text,
                    borderColor: border,
                  },
                ]}
                value={diaConfig}
                onChangeText={(txt) =>
                  setDiaConfig(txt.replace(/\D/g, "").slice(0, 2))
                }
                keyboardType="number-pad"
                placeholder="Ex: 10"
                placeholderTextColor={muted}
                maxLength={2}
              />

              <AppText variant="regular" style={[styles.label, { color: muted }]}>
                Valor mensal a guardar
              </AppText>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: surface,
                    color: text,
                    borderColor: border,
                  },
                ]}
                value={valorMensalConfig}
                onChangeText={setValorMensalConfig}
                keyboardType="decimal-pad"
                placeholder="0,00"
                placeholderTextColor={muted}
              />

              <AppText variant="regular" style={[styles.hint, { color: muted }]}>
                No dia agendado, um card aparecerá no início para reservar ou desistir.
              </AppText>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.btnCancel, { backgroundColor: surface }]}
                  onPress={() => setConfigModalVisible(false)}
                >
                  <AppText
                    variant="medium"
                    style={[styles.btnCancelText, { color: muted }]}
                  >
                    Cancelar
                  </AppText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.btnOk,
                    { backgroundColor: principal },
                    salvandoConfig && { opacity: 0.7 },
                  ]}
                  onPress={salvarConfigEmergencia}
                  disabled={salvandoConfig}
                >
                  <AppText variant="bold" style={styles.btnOkText}>
                    {salvandoConfig ? "Salvando..." : "Salvar"}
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
  container: { flex: 1, paddingTop: 14, paddingHorizontal: 14 },
  list: { paddingBottom: 20 },
  itemWrapper: {
    marginBottom: 4,
  },
  configBtnInline: {
    marginTop: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  configBtnInlineText: {
    flex: 1,
    fontSize: 13,
  },
  configBtnInlineStatus: {
    fontSize: 12,
  },
  emptyBox: {
    marginTop: 48,
    alignItems: "center",
    paddingHorizontal: 24,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    marginTop: 14,
    fontSize: 16,
  },
  emptyText: {
    marginTop: 6,
    fontSize: 13,
    textAlign: "center",
  },
  emptyBtn: {
    marginTop: 16,
    flexDirection: "row",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  emptyBtnText: {
    color: "#fff",
    fontSize: 14,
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
    marginBottom: 12,
  },
  modalSub: {
    fontSize: 13,
    marginBottom: 10,
  },
  label: {
    fontSize: 12,
    marginBottom: "4%",
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: "Roboto-Regular",
    marginBottom: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  hint: {
    fontSize: 12,
    marginBottom: 12,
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