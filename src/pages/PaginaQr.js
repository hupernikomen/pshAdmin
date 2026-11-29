// src/pages/PaginaQr.js
import { useCallback, useEffect, useState } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "react-native-vector-icons/Ionicons";
import AppText from "../componentes/AppText";
import ManchaTopo from "../componentes/ManchaTopo";
import { useAppAlert } from "../context/AlertContext";
import {
  listarRegistrosQr,
  salvarRegistroQr,
  limparSessaoQr,
} from "../services/qrAcessoService";

export default function PaginaQr({ sessaoQr, onSairQr }) {
  const { colors, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const { showAlert } = useAppAlert();

  const principal = colors.principal || colors.primary || "#65C556";
  const muted = colors.muted || (dark ? "#9aa0a6" : "#777");
  const cardBg = colors.card || (dark ? "#1e1e1e" : "#fff");
  const inputBg = dark ? "#1a1a1a" : "#e9ebef";

  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [registros, setRegistros] = useState([]);
  const [carregandoLista, setCarregandoLista] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const carregarDados = useCallback(async () => {
    if (!sessaoQr?.igrejaId || !sessaoQr?.qrId) return;
    try {
      const lista = await listarRegistrosQr({
        igrejaId: sessaoQr.igrejaId,
        qrId: sessaoQr.qrId,
      });
      setRegistros(lista);
    } catch {
      showAlert({
        title: "Aviso",
        message: "Não foi possível carregar os registos anteriores.",
      });
    } finally {
      setCarregandoLista(false);
      setRefreshing(false);
    }
  }, [sessaoQr?.igrejaId, sessaoQr?.qrId, showAlert]);

  useEffect(() => {
    carregarDados();
  }, [carregarDados]);

  function parseValorMoeda(texto) {
    const limpo = String(texto || "")
      .replace(/[^\d,.-]/g, "")
      .replace(",", ".");
    const num = Number(limpo);
    return Number.isNaN(num) ? 0 : num;
  }

  async function handleSalvar() {
    if (!descricao.trim()) {
      showAlert({
        title: "Campo obrigatório",
        message: "Informe uma descrição para o registo.",
      });
      return;
    }

    const valorNumerico = parseValorMoeda(valor);
    if (valorNumerico <= 0) {
      showAlert({
        title: "Valor inválido",
        message: "Informe um valor maior que zero.",
      });
      return;
    }

    try {
      setSalvando(true);
      const criado = await salvarRegistroQr({
        igrejaId: sessaoQr.igrejaId,
        qrId: sessaoQr.qrId,
        descricao: descricao.trim(),
        valor: valorNumerico,
      });
      setRegistros((prev) => [criado, ...prev]);
      setDescricao("");
      setValor("");
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível guardar o registo.",
      });
    } finally {
      setSalvando(false);
    }
  }

  async function handleSair() {
    try {
      await limparSessaoQr();
      onSairQr?.();
    } catch {
      showAlert({
        title: "Erro",
        message: "Não foi possível encerrar a sessão.",
      });
    }
  }

  const expiraTexto = sessaoQr?.expiraEm
    ? new Date(sessaoQr.expiraEm).toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ManchaTopo altura={210} intensidade={0.85} />

      <View
        style={[
          styles.topo,
          { paddingTop: Math.max(insets.top, 12) + 8 },
        ]}
      >
        <View style={{ flex: 1 }}>
          <AppText variant="bold" style={[styles.titulo, { color: colors.text }]}>
            {sessaoQr?.titulo || "Registo rápido (QR)"}
          </AppText>
          <AppText variant="regular" style={[styles.sub, { color: muted }]}>
            {sessaoQr?.igrejaNome || "Igreja"} · Válido até {expiraTexto}
          </AppText>
        </View>

        <TouchableOpacity
          onPress={handleSair}
          style={[styles.sairBtn, { backgroundColor: cardBg }]}
          activeOpacity={0.8}
        >
          <Ionicons name="log-out-outline" size={18} color="#DC2626" />
          <AppText variant="medium" style={styles.sairTexto}>
            Sair
          </AppText>
        </TouchableOpacity>
      </View>

      <View style={[styles.formCard, { backgroundColor: cardBg }]}>
        <View style={[styles.inputBox, { backgroundColor: inputBg }]}>
          <TextInput
            value={descricao}
            onChangeText={setDescricao}
            placeholder="Descrição (ex.: Oferta culto noite)"
            placeholderTextColor={muted}
            style={[styles.input, { color: colors.text }]}
          />
        </View>

        <View style={[styles.inputBox, { backgroundColor: inputBg }]}>
          <TextInput
            value={valor}
            onChangeText={setValor}
            placeholder="Valor (ex.: 50,00)"
            placeholderTextColor={muted}
            keyboardType="decimal-pad"
            style={[styles.input, { color: colors.text }]}
          />
        </View>

        <TouchableOpacity
          onPress={handleSalvar}
          disabled={salvando}
          style={[
            styles.btnSalvar,
            { backgroundColor: principal },
            salvando && { opacity: 0.7 },
          ]}
          activeOpacity={0.85}
        >
          {salvando ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="add-circle-outline" size={20} color="#fff" />
              <AppText variant="bold" style={styles.btnSalvarTexto}>
                Guardar registo
              </AppText>
            </>
          )}
        </TouchableOpacity>
      </View>

      <AppText
        variant="medium"
        style={[styles.secaoLista, { color: colors.text }]}
      >
        Registos desta sessão ({registros.length})
      </AppText>

      {carregandoLista ? (
        <ActivityIndicator
          size="large"
          color={principal}
          style={{ marginTop: 24 }}
        />
      ) : (
        <FlatList
          data={registros}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: Math.max(insets.bottom, 20) + 16,
            gap: 8,
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                carregarDados();
              }}
              colors={[principal]}
              tintColor={principal}
            />
          }
          ListEmptyComponent={
            <AppText
              variant="regular"
              style={[styles.vazio, { color: muted }]}
            >
              Ainda não há registos lançados com este QR Code.
            </AppText>
          }
          renderItem={({ item }) => (
            <View style={[styles.itemCard, { backgroundColor: cardBg }]}>
              <View style={{ flex: 1 }}>
                <AppText
                  variant="medium"
                  style={[styles.itemDesc, { color: colors.text }]}
                >
                  {item.descricao}
                </AppText>
                <AppText
                  variant="regular"
                  style={[styles.itemHora, { color: muted }]}
                >
                  {item.criadoEm
                    ? new Date(item.criadoEm).toLocaleString("pt-BR", {
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : ""}
                </AppText>
              </View>
              <AppText
                variant="bold"
                style={[styles.itemValor, { color: principal }]}
              >
                R$ {Number(item.valor || 0).toFixed(2).replace(".", ",")}
              </AppText>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topo: {
    paddingHorizontal: 16,
    marginBottom: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  titulo: { fontSize: 20 },
  sub: { fontSize: 12, marginTop: 2 },
  sairBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  sairTexto: { color: "#DC2626", fontSize: 13 },
  formCard: {
    marginHorizontal: 16,
    borderRadius: 18,
    padding: 14,
    gap: 10,
    marginBottom: 16,
  },
  inputBox: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  input: {
    fontSize: 15,
    padding: 0,
  },
  btnSalvar: {
    height: 48,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 2,
  },
  btnSalvarTexto: { color: "#fff", fontSize: 15 },
  secaoLista: {
    fontSize: 14,
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  vazio: {
    textAlign: "center",
    marginTop: 20,
    fontSize: 13,
  },
  itemCard: {
    borderRadius: 14,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  itemDesc: { fontSize: 14 },
  itemHora: { fontSize: 11, marginTop: 2 },
  itemValor: { fontSize: 15 },
});