/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Edição e Exclusão de Registros Financeiros.
 * - Permite editar descrição, valor total, data e observações de entradas ou saídas recentes (janela de 24h).
 * - Trata o recálculo automático de parcelas e alinhamento de datas em pagamentos parciais.
 * - Gerencia a exclusão segura do registro, incluindo estorno de valores para caixinhas e remoção de recibos na nuvem.
 */
import { useContext, useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Platform,
} from "react-native";
import { useNavigation, useRoute, useTheme } from "@react-navigation/native";
import DateTimePicker from "@react-native-community/datetimepicker";
import {
  doc,
  getDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  collection,
} from "firebase/firestore";
import { db } from "../firebaseConnection";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import { LIMITE_MS } from "../utils/registroEdit";

// 👈 Importando os novos hooks especializados
import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";

// 👈 Importando o serviço isolado de edição de registro
import {
  parseNumero,
  arred,
  tsParaDate,
  formatarData,
  alinharDatasLista,
  alinharParcelasPagas,
  recalcularParcelas,
  devolverParaCaixinhas,
  removerReciboDoStorage,
} from "../services/editarRegistroService";

export default function EditarRegistro() {
  const { id } = useRoute().params || {};
  const navigation = useNavigation();
  const { colors, dark } = useTheme();
  const { showAlert } = useAppAlert();

  // 👈 Consumindo do FinanceiroContext
  const {
    HistoricoMovimentos,
    ResumoFinanceiro,
    formatoMoeda,
    CarregarCaixinhas,
    DepositarNaCaixinha,
  } = useFinanceiro();

  // 👈 Consumindo do IgrejaContext
  const { getIgrejaId, igrejaAtiva, podeEditarFinanceiro } = useIgreja();

  const [load, setLoad] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [item, setItem] = useState(null);
  const [descricao, setDescricao] = useState("");
  const [observacao, setObservacao] = useState("");
  const [valorTotal, setValorTotal] = useState("");
  const [data, setData] = useState(new Date());
  const [showDate, setShowDate] = useState(false);

  const igrejaId = getIgrejaId?.() || igrejaAtiva?.id || null;
  const podeEditar = podeEditarFinanceiro?.() !== false;

  const principal = colors.principal || colors.primary;
  const text = colors.text;
  const muted = colors.muted || "#9aa0a6";
  const card = colors.card;
  const bg = colors.background;
  const placeholder = muted;
  const deleteBorder = dark ? "#5c2b2b" : "#ffcdd2";
  const deleteTextColor = dark ? "#E57373" : "#C62828";
  const deleteBg = dark ? "#2a1a1a" : card;

  useEffect(() => {
    carregar();
  }, [id, igrejaId]);

  async function carregar() {
    try {
      setLoad(true);

      if (!podeEditar) {
        showAlert({
          title: "Somente leitura",
          message: "Seu perfil não permite editar registros.",
        });
        navigation.goBack();
        return;
      }

      if (!id) {
        showAlert({ title: "Erro", message: "Registro inválido." });
        navigation.goBack();
        return;
      }

      const snap = await getDoc(doc(db, "registros", id));
      if (!snap.exists()) {
        showAlert({ title: "Erro", message: "Registro não encontrado." });
        navigation.goBack();
        return;
      }

      const dataDoc = { id: snap.id, ...snap.data() };

      if (igrejaId && dataDoc.igrejaId && dataDoc.igrejaId !== igrejaId) {
        showAlert({
          title: "Acesso negado",
          message: "Este registro não pertence à igreja selecionada.",
        });
        navigation.goBack();
        return;
      }

      const criado = dataDoc.createdAt || dataDoc.reg || 0;
      if (Date.now() - Number(criado) > LIMITE_MS) {
        showAlert({
          title: "Edição bloqueada",
          message: "Só é possível editar registros nas primeiras 24 horas.",
        });
        navigation.goBack();
        return;
      }

      setItem(dataDoc);
      setDescricao(dataDoc.descricao || "");
      setObservacao(dataDoc.observacao || "");
      setValorTotal(String(dataDoc.valorTotal ?? "").replace(".", ","));
      setData(tsParaDate(dataDoc.data || dataDoc.createdAt || dataDoc.reg));
    } catch (e) {
      showAlert({
        title: "Erro",
        message: "Não foi possível carregar o registro.",
      });
      navigation.goBack();
    } finally {
      setLoad(false);
    }
  }

  function onChangeData(event, selected) {
    if (Platform.OS === "android") setShowDate(false);
    if (event?.type === "dismissed") return;
    if (selected) {
      if (item?.veioDaProjecao) {
        const hoje = new Date();
        hoje.setHours(23, 59, 59, 999);
        if (selected.getTime() > hoje.getTime()) {
          showAlert({
            title: "Data inválida",
            message:
              "Não é permitido definir uma data futura para gastos vindos da projeção.",
          });
          return;
        }
      }
      setData(selected);
    }
  }

  async function salvar() {
    if (!item) return;

    if (!podeEditar) {
      showAlert({
        title: "Somente leitura",
        message: "Seu perfil não permite editar registros.",
      });
      return;
    }

    if (igrejaId && item.igrejaId && item.igrejaId !== igrejaId) {
      showAlert({
        title: "Acesso negado",
        message: "Este registro não pertence à igreja selecionada.",
      });
      return;
    }

    const criado = item.createdAt || item.reg || 0;
    if (Date.now() - Number(criado) > LIMITE_MS) {
      showAlert({
        title: "Edição bloqueada",
        message: "O prazo de 24 horas para edição encerrou.",
      });
      return;
    }

    const novoTotal = parseNumero(valorTotal);
    if (!descricao.trim()) {
      showAlert({ title: "Atenção", message: "Informe a descrição." });
      return;
    }
    if (novoTotal <= 0) {
      showAlert({
        title: "Atenção",
        message: "Informe um valor total válido.",
      });
      return;
    }
    if (!data || Number.isNaN(data.getTime())) {
      showAlert({ title: "Atenção", message: "Informe uma data válida." });
      return;
    }

    if (item?.veioDaProjecao) {
      const hoje = new Date();
      hoje.setHours(23, 59, 59, 999);
      if (data.getTime() > hoje.getTime()) {
        showAlert({
          title: "Data inválida",
          message: "A data não pode ser superior a hoje para este lançamento.",
        });
        return;
      }
    }

    const pagoAtual =
      Number(item.valorPagoTotal || item.valorRecebidoTotal || 0) || 0;

    const ehQuitadoSimples =
      (!item.parcelas || item.parcelas.length === 0) &&
      (item.status === "quitada" ||
        pagoAtual >= Number(item.valorTotal || 0) * 0.99);

    const novoValorEfetivo = ehQuitadoSimples ? novoTotal : pagoAtual;

    if (novoTotal < novoValorEfetivo) {
      showAlert({
        title: "Atenção",
        message: `O total não pode ser menor que o já pago/recebido (R$ ${formatoMoeda.format(
          novoValorEfetivo
        )}).`,
      });
      return;
    }

    setSalvando(true);
    try {
      const dataAntiga = Number(item.data || 0);
      const dataNova = data.getTime();
      const status = novoTotal <= novoValorEfetivo ? "quitada" : "aberta";

      const patch = {
        descricao: descricao.trim(),
        observacao: (observacao || "").trim(),
        valorTotal: novoTotal,
        data: dataNova,
        status,
        atualizadoEm: Date.now(),
      };

      if (item.tipoMovimento === "entrada") {
        if (
          Array.isArray(item.valoresRecebidos) &&
          item.valoresRecebidos.length > 0
        ) {
          patch.valoresRecebidos = item.valoresRecebidos.map((r, index) =>
            index === 0 ? { ...r, valor: novoTotal, data: dataNova } : r
          );
        }
        patch.valorRecebidoTotal = novoTotal;
      } else if (item.tipoMovimento === "saida") {
        if (Array.isArray(item.valoresPagos) && item.valoresPagos.length > 0) {
          patch.valoresPagos = item.valoresPagos.map((p, index) =>
            index === 0 ? { ...p, valor: novoTotal, data: dataNova } : p
          );
        }
        patch.valorPagoTotal = novoTotal;
      }

      if (Array.isArray(item.parcelas) && item.parcelas.length > 0) {
        patch.parcelas = recalcularParcelas(item.parcelas, novoTotal);
        patch.parcelas = alinharParcelasPagas(
          patch.parcelas,
          dataAntiga,
          dataNova
        );
      }

      if (
        Array.isArray(item.valoresPagos) &&
        item.valoresPagos.length > 1
      ) {
        patch.valoresPagos = alinharDatasLista(
          item.valoresPagos,
          dataAntiga,
          dataNova
        );
      }

      if (
        Array.isArray(item.valoresRecebidos) &&
        item.valoresRecebidos.length > 1
      ) {
        patch.valoresRecebidos = alinharDatasLista(
          item.valoresRecebidos,
          dataAntiga,
          dataNova
        );
      }

      await updateDoc(doc(db, "registros", item.id), patch);

      if (item.projecaoId) {
        try {
          await deleteDoc(doc(db, "gastosProjetados", item.projecaoId));
        } catch (eProj) {
          console.log("Erro ao remover gasto projetado associado:", eProj);
        }
      }

      await Promise.all([HistoricoMovimentos(), ResumoFinanceiro?.()]);
      navigation.goBack();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível salvar.",
      });
    } finally {
      setSalvando(false);
    }
  }

  function confirmarExcluir() {
    if (!item || !podeEditar) return;

    const criado = item.createdAt || item.reg || 0;
    if (Date.now() - Number(criado) > LIMITE_MS) {
      showAlert({
        title: "Exclusão bloqueada",
        message: "Só é possível excluir registros nas primeiras 24 horas.",
      });
      return;
    }

    const devolucoes = montarDevolucoesCaixinha(item);
    let extra = "";
    if (devolucoes.size > 0) {
      const totalDev = [...devolucoes.values()].reduce((a, b) => a + b, 0);
      extra = `\n\nValores pagos com caixinha (R$ ${formatoMoeda.format(
        totalDev
      )}) serão devolvidos às caixinhas.`;
    }

    showAlert({
      title: "Excluir registro",
      message: `Tem certeza? O lançamento será removido e o saldo será recalculado.${extra}`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: excluir,
        },
      ],
    });
  }

  async function excluir() {
    if (!item) return;

    setExcluindo(true);
    try {
      await devolverParaCaixinhas(item, DepositarNaCaixinha);

      if (item.reciboUrl) {
        await removerReciboDoStorage(item.reciboUrl);
      }

      try {
        const { id: _id, ...resto } = item;
        await addDoc(collection(db, "lixeira"), {
          ...resto,
          registroIdOriginal: item.id,
          dataexclusao: Date.now(),
          igrejaId: item.igrejaId || igrejaId || null,
          idUsuario: item.idUsuario || null,
        });
      } catch (eLixo) {
        console.log("Aviso lixeira:", eLixo);
      }

      await deleteDoc(doc(db, "registros", item.id));

      await Promise.all([
        HistoricoMovimentos(),
        ResumoFinanceiro?.(),
        CarregarCaixinhas?.(),
      ]);

      showAlert({
        title: "Excluído",
        message:
          "Registro removido, saldo atualizado e recibo limpo da nuvem.",
      });
      navigation.goBack();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível excluir.",
      });
    } finally {
      setExcluindo(false);
    }
  }

  if (load) return <Load />;

  const ocupado = salvando || excluindo;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: bg }]}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <TouchableOpacity
        style={[styles.field, { backgroundColor: card }]}
        onPress={() => !ocupado && setShowDate(true)}
        activeOpacity={0.8}
        disabled={ocupado}
      >
        <Text style={[styles.label, { color: muted }]}>Data</Text>
        <Text style={[styles.input, { color: text }]}>
          {formatarData(data)}
        </Text>
      </TouchableOpacity>

      {showDate && (
        <DateTimePicker
          value={data}
          mode="date"
          maximumDate={item?.veioDaProjecao ? new Date() : undefined}
          display={Platform.OS === "ios" ? "spinner" : "default"}
          onChange={onChangeData}
        />
      )}

      {Platform.OS === "ios" && showDate ? (
        <TouchableOpacity
          style={styles.dateOk}
          onPress={() => setShowDate(false)}
        >
          <Text style={[styles.dateOkText, { color: principal }]}>
            Confirmar data
          </Text>
        </TouchableOpacity>
      ) : null}

      <View style={[styles.field, { backgroundColor: card }]}>
        <Text style={[styles.label, { color: muted }]}>Descrição</Text>
        <TextInput
          style={[styles.input, { color: text }]}
          value={descricao}
          onChangeText={setDescricao}
          placeholder="Descrição"
          placeholderTextColor={placeholder}
          editable={!ocupado}
        />
      </View>

      <View style={[styles.field, { backgroundColor: card }]}>
        <Text style={[styles.label, { color: muted }]}>Valor total</Text>
        <TextInput
          style={[styles.input, { color: text }]}
          value={valorTotal}
          onChangeText={setValorTotal}
          keyboardType="decimal-pad"
          placeholder="0,00"
          placeholderTextColor={placeholder}
          editable={!ocupado}
        />
      </View>

      <View style={[styles.field, { backgroundColor: card }]}>
        <Text style={[styles.label, { color: muted }]}>Observação</Text>
        <TextInput
          style={[
            styles.input,
            { color: text, minHeight: 80, textAlignVertical: "top" },
          ]}
          value={observacao}
          onChangeText={setObservacao}
          multiline
          placeholder="Opcional"
          placeholderTextColor={placeholder}
          editable={!ocupado}
        />
      </View>

      <TouchableOpacity
        style={[
          styles.saveBtn,
          { backgroundColor: principal },
          ocupado && { opacity: 0.7 },
        ]}
        onPress={salvar}
        disabled={ocupado}
      >
        <Text style={styles.saveText}>
          {salvando ? "Salvando..." : "Salvar alterações"}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[
          styles.deleteBtn,
          {
            backgroundColor: deleteBg,
            borderColor: deleteBorder,
          },
          ocupado && { opacity: 0.7 },
        ]}
        onPress={confirmarExcluir}
        disabled={ocupado}
      >
        <Text style={[styles.deleteText, { color: deleteTextColor }]}>
          {excluindo ? "Excluindo..." : "Excluir registro"}
        </Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 14,
  },
  content: {
    paddingVertical: 14,
  },
  field: {
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
  },
  label: {
    fontSize: 11,
    fontFamily: "Roboto-Regular",
    marginBottom: 6,
  },
  input: {
    fontSize: 15,
    fontFamily: "Roboto-Regular",
    padding: 0,
  },
  dateOk: {
    alignSelf: "flex-end",
    paddingVertical: 8,
    paddingHorizontal: 4,
    marginBottom: 10,
  },
  dateOkText: {
    fontSize: 14,
    fontFamily: "Roboto-Medium",
  },
  saveBtn: {
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 10,
  },
  saveText: {
    color: "#fff",
    fontSize: 16,
    fontFamily: "Roboto-Bold",
  },
  deleteBtn: {
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 10,
    borderWidth: 1,
  },
  deleteText: {
    fontSize: 15,
    fontFamily: "Roboto-Medium",
  },
});