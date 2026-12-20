/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Gestão de Valores "A Receber".
 * - Lista todas as entradas pendentes e futuras da igreja.
 * - Permite registrar recebimentos parciais ou totais por meio de modal interativo.
 * - Gerencia permissões de edição e envio de registros para a lixeira.
 */
import { useMemo, useState } from "react";
import {
  View,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
} from "react-native";
import { useTheme } from "@react-navigation/native";
import DateTimePicker from "@react-native-community/datetimepicker";
import Ionicons from "react-native-vector-icons/Ionicons";
import { db } from "../firebaseConnection";
import {
  doc,
  updateDoc,
  deleteDoc,
  addDoc,
  collection,
} from "firebase/firestore";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import AppText from "../componentes/AppText";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { fimDoDiaTs, tsDoDia } from "../utils/financeiro";
import { arred } from "../domain/saldoRegras";

// 👈 Importando os novos hooks especializados
import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";

// 👈 Importando regras puras de domínio de A Receber
import { montarItensAReceber } from "../domain/contasRegras";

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

export default function AReceber() {
  // 👈 Consumindo do FinanceiroContext
  const {
    dadosFinancas,
    load,
    setLoad,
    financasProntas,
    HistoricoMovimentos,
    formatoMoeda,
    ResumoFinanceiro,
  } = useFinanceiro();

  // 👈 Consumindo do IgrejaContext
  const { igrejaAtiva, getIgrejaId, podeEditarFinanceiro } = useIgreja();

  const { showAlert } = useAppAlert();
  const { colors, dark } = useTheme();
  const { uid, authPronto } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [abertoId, setAbertoId] = useState(null);

  const [modalVisible, setModalVisible] = useState(false);
  const [itemSel, setItemSel] = useState(null);
  const [valorRecebido, setValorRecebido] = useState("");
  const [dataRecebimento, setDataRecebimento] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const podeEditar = podeEditarFinanceiro?.() !== false;
  const limiteHoje = fimDoDiaTs();
  const igrejaId = getIgrejaId?.() || igrejaAtiva?.id || null;

  const principal = colors.principal || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const surface = dark ? "#2a2a2a" : "#f4f5f7";
  const border = colors.border || (dark ? "#333" : "#ececec");
  const okGreen = dark ? "#81C784" : "#2E7D32";
  const warnOrange = dark ? "#FFB74D" : "#EF6C00";
  const danger = dark ? "#E57373" : "#C62828";
  const tintOk = dark ? "#1B3D2F" : "#E8F5E9";
  const tintWarn = dark ? "#3D2A14" : "#FFF3E0";

  const onRefresh = async () => {
    if (!uid) return;
    setRefreshing(true);
    await HistoricoMovimentos();
    setRefreshing(false);
  };

  const pendentes = useMemo(
    () => montarItensAReceber(dadosFinancas, limiteHoje),
    [dadosFinancas, limiteHoje]
  );

  function abrirReceber(item) {
    if (!podeEditar) {
      showAlert({
        title: "Somente leitura",
        message: "Seu perfil não permite registrar recebimentos.",
      });
      return;
    }
    setItemSel(item);
    setValorRecebido(String(item.falta).replace(".", ","));
    setDataRecebimento(new Date());
    setShowDatePicker(false);
    setModalVisible(true);
    setAbertoId(null);
  }

  function fecharModal() {
    setModalVisible(false);
    setItemSel(null);
    setValorRecebido("");
    setShowDatePicker(false);
  }

  function onChangeData(event, selected) {
    if (Platform.OS === "android") setShowDatePicker(false);
    if (event?.type === "dismissed") return;
    if (selected) setDataRecebimento(selected);
  }

  function pedirExcluir(item) {
    if (!podeEditar) {
      showAlert({
        title: "Somente leitura",
        message: "Seu perfil não permite excluir.",
      });
      return;
    }

    const recebido = Number(item.valorRecebidoTotal) || 0;
    const extra =
      recebido > 0
        ? `\n\nJá existem R$ ${formatoMoeda.format(
            recebido
          )} recebidos. Todo o lançamento será removido.`
        : "";

    showAlert({
      title: "Excluir registro",
      message: `Remover "${item.descricao || "esta entrada"}"?${extra}`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: () => excluirRegistro(item),
        },
      ],
    });
    setAbertoId(null);
  }

  async function excluirRegistro(item) {
    if (!item?.id) return;
    try {
      setLoad(true);
      try {
        const { id: _id, rowId, falta, isFuturo, ...resto } = item;
        await addDoc(collection(db, "lixeira"), {
          ...resto,
          registroIdOriginal: item.id,
          dataexclusao: Date.now(),
          igrejaId: item.igrejaId || igrejaId || null,
          idUsuario: item.idUsuario || uid || null,
        });
      } catch (e) {
        console.log("Aviso lixeira:", e);
      }

      await deleteDoc(doc(db, "registros", item.id));
      await Promise.all([HistoricoMovimentos(), ResumoFinanceiro?.()]);
      showAlert({ title: "Excluído", message: "Registro removido." });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível excluir.",
      });
    } finally {
      setLoad(false);
    }
  }

  async function confirmarRecebimento() {
    if (!uid) {
      showAlert({ title: "Atenção", message: "Faça login novamente." });
      return;
    }
    if (!podeEditar) {
      showAlert({ title: "Somente leitura", message: "Sem permissão." });
      return;
    }
    if (!itemSel) return;

    const valor = parseNumero(valorRecebido);
    if (valor <= 0) {
      showAlert({ title: "Atenção", message: "Informe um valor válido." });
      return;
    }
    if (valor > itemSel.falta + 0.001) {
      showAlert({
        title: "Atenção",
        message: `Máximo: R$ ${formatoMoeda.format(itemSel.falta)}`,
      });
      return;
    }

    const listaAtual = itemSel.valoresRecebidos || [];
    const dataRecTs = tsDoDia(dataRecebimento);
    const idRec = `${dataRecTs}_${Date.now()}`;
    const novoTotal = arred(
      (Number(itemSel.valorRecebidoTotal) || 0) + valor
    );
    const totalDoc = Number(itemSel.valorTotal) || 0;
    const status =
      totalDoc > 0 && novoTotal >= totalDoc - 0.001 ? "quitada" : "aberta";

    setSalvando(true);
    try {
      const payload = {
        valoresRecebidos: [
          ...listaAtual,
          {
            valor,
            data: dataRecTs,
            id: idRec,
          },
        ],
        valorRecebidoTotal: novoTotal,
        status,
        updatedAt: Date.now(),
      };

      if (itemSel.isFuturo) {
        payload.data = dataRecTs;
        if (!(totalDoc > 0)) {
          payload.valorTotal = novoTotal;
        }
      }

      await updateDoc(doc(db, "registros", itemSel.id), payload);

      await Promise.all([HistoricoMovimentos(), ResumoFinanceiro?.()]);
      fecharModal();
      showAlert({ title: "Sucesso", message: "Recebimento registrado." });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível registrar.",
      });
    } finally {
      setSalvando(false);
    }
  }

  if (!authPronto) return <Load />;
  if (!financasProntas && !refreshing) return <Load />;
  if (load && !refreshing) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={pendentes}
        keyExtractor={(item) => item.rowId}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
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
              <Ionicons
                name="checkmark-circle-outline"
                size={28}
                color={muted}
              />
            </View>
            <AppText
              variant="medium"
              style={[styles.emptyTitle, { color: muted }]}
            >
              Nada a receber
            </AppText>
            <AppText
              variant="regular"
              style={[styles.emptyText, { color: muted }]}
            >
              {!uid
                ? "Faça login para ver os valores."
                : "Quando houver entradas em aberto ou com data futura, elas aparecem aqui."}
            </AppText>
          </View>
        }
        renderItem={({ item }) => {
          const dataStr = item.data
            ? new Date(item.data).toLocaleDateString("pt-BR", {
                day: "2-digit",
                month: "2-digit",
                year: "2-digit",
              })
            : "--/--/--";

          const meta = item.isFuturo
            ? `${item.tipo || "Entrada"} · ${dataStr} · Data futura`
            : `${item.tipo || "Entrada"} · ${dataStr}`;

          const actions = podeEditar
            ? [
                {
                  key: "receber",
                  icon: item.isFuturo ? "calendar-outline" : "download-outline",
                  label: item.isFuturo ? "Baixar" : "Receber",
                  backgroundColor: principal,
                  onPress: () => abrirReceber(item),
                },
                {
                  key: "excluir",
                  icon: "trash-outline",
                  label: "Excluir",
                  backgroundColor: danger,
                  onPress: () => pedirExcluir(item),
                },
              ]
            : [];

          return (
            <SwipeCard
              icon={item.isFuturo ? "time-outline" : "arrow-down-outline"}
              iconColor={item.isFuturo ? warnOrange : okGreen}
              tint={item.isFuturo ? tintWarn : tintOk}
              title={item.descricao || "Sem descrição"}
              subtitle={meta}
              value={`R$ ${formatoMoeda.format(item.falta)}`}
              actions={actions}
              open={abertoId === item.rowId}
              onOpenChange={(isOpen) =>
                setAbertoId(isOpen ? item.rowId : null)
              }
            />
          );
        }}
        ItemSeparatorComponent={() => <View style={{ height: 2 }} />}
        ListFooterComponent={<View style={{ height: 28 }} />}
      />

      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={fecharModal}
      >
        <Pressable style={styles.modalOverlay} onPress={fecharModal}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ width: "100%", alignItems: "center" }}
          >
            <Pressable
              style={[styles.modalCard, { backgroundColor: card }]}
              onPress={() => {}}
            >
              <AppText
                variant="bold"
                style={[styles.modalTitle, { color: text }]}
              >
                {itemSel?.isFuturo
                  ? "Baixar entrada futura"
                  : "Registrar recebimento"}
              </AppText>
              <AppText
                variant="regular"
                style={[styles.modalSub, { color: muted }]}
              >
                {itemSel?.descricao || ""} · R${" "}
                {formatoMoeda.format(itemSel?.falta || 0)}
              </AppText>

              {!!itemSel?.isFuturo && (
                <AppText
                  variant="regular"
                  style={[styles.hintFuturo, { color: warnOrange }]}
                >
                  Esta entrada tem data futura. Ao confirmar, a data do registro
                  passa a ser a data do recebimento e o valor entra no caixa
                  nessa data.
                </AppText>
              )}

              <AppText
                variant="regular"
                style={[styles.inputLabel, { color: muted }]}
              >
                Data do recebimento
              </AppText>
              <TouchableOpacity
                style={[styles.dateBox, { backgroundColor: surface }]}
                onPress={() => setShowDatePicker(true)}
                activeOpacity={0.8}
              >
                <Ionicons name="calendar-outline" size={18} color={muted} />
                <AppText
                  variant="medium"
                  style={[styles.dateText, { color: text }]}
                >
                  {dataRecebimento.toLocaleDateString("pt-BR")}
                </AppText>
              </TouchableOpacity>

              {showDatePicker && (
                <DateTimePicker
                  value={dataRecebimento}
                  mode="date"
                  display={Platform.OS === "ios" ? "spinner" : "default"}
                  maximumDate={new Date()}
                  onChange={onChangeData}
                />
              )}

              {Platform.OS === "ios" && showDatePicker && (
                <TouchableOpacity
                  style={styles.dateOk}
                  onPress={() => setShowDatePicker(false)}
                >
                  <AppText
                    variant="bold"
                    style={[styles.dateOkText, { color: principal }]}
                  >
                    OK
                  </AppText>
                </TouchableOpacity>
              )}

              <AppText
                variant="regular"
                style={[styles.inputLabel, { color: muted }]}
              >
                Valor recebido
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
                value={valorRecebido}
                onChangeText={setValorRecebido}
                keyboardType="decimal-pad"
                placeholder="0,00"
                placeholderTextColor={muted}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.btnCancel, { backgroundColor: surface }]}
                  onPress={fecharModal}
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
                  onPress={confirmarRecebimento}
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 14 },
  content: { paddingTop: 12, paddingBottom: 20 },
  emptyBox: {
    marginTop: 40,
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
    borderRadius: 22,
    padding: 18,
  },
  modalTitle: {
    fontSize: 17,
  },
  modalSub: {
    marginTop: 4,
    marginBottom: 10,
    fontSize: 13,
  },
  hintFuturo: {
    fontSize: 12,
    marginBottom: 12,
    lineHeight: 18,
  },
  inputLabel: {
    fontSize: 12,
    marginBottom: 4,
  },
  input: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: "Roboto-Regular",
    marginBottom: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dateBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
  },
  dateText: {
    fontSize: 15,
  },
  dateOk: {
    alignSelf: "flex-end",
    marginBottom: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  dateOkText: {
    fontSize: 15,
  },
  modalActions: { flexDirection: "row", gap: 10, marginTop: 8 },
  btnCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: "center",
  },
  btnCancelText: {
    fontSize: 14,
  },
  btnOk: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: "center",
  },
  btnOkText: {
    fontSize: 14,
    color: "#fff",
  },
});