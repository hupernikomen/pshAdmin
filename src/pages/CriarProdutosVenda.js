// src/pages/ConfigurarCaixaQrPage.js
import { useCallback, useEffect, useState } from "react";
import {
  View,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
} from "react-native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useNavigation, useRoute, useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import { useAppAlert } from "../context/AlertContext";
import { useAuth } from "../context/AuthContext";
import { useIgreja } from "../context/IgrejaContext";
import {
  criarProdutoQr,
  excluirProdutoQr,
  listarProdutosQr,
} from "../services/caixaService";

function useRouteSeguro() {
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useRoute();
  } catch {
    return null;
  }
}

function useNavigationSeguro() {
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useNavigation();
  } catch {
    return null;
  }
}

function formatarMoedaBr(valor) {
  const num = Number(valor) || 0;
  return num.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function parsePrecoInput(texto) {
  const limpo = String(texto || "")
    .replace(/[^\d,.-]/g, "")
    .replace(",", ".");
  const n = parseFloat(limpo);
  return Number.isFinite(n) ? n : 0;
}

export default function CriarProdutosVenda(props = {}) {
  const { colors, dark } = useTheme();
  const route = useRouteSeguro();
  const navigation = useNavigationSeguro();
  const insets = useSafeAreaInsets();
  const { showAlert } = useAppAlert();
  const auth = useAuth();
  const { igrejaAtiva, getIgrejaId } = useIgreja();

  const params = props?.route?.params || route?.params || {};
  const sessaoInicial =
    props?.sessaoQr || params?.sessaoQr || auth?.sessaoQr || null;

  const [sessaoQr, setSessaoQr] = useState(() => sessaoInicial);
  const [produtos, setProdutos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [nomeProduto, setNomeProduto] = useState("");
  const [precoTexto, setPrecoTexto] = useState("");
  const [salvandoProduto, setSalvandoProduto] = useState(false);

  const principal = colors.principal || colors.primary;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#adb0b6ff");
  const cardBg = colors.card;
  const bg = colors.background;
  const softBg = dark ? "#2a2a2a" : "#f4f5f7";
  const campoClaro = dark ? "#2e2e2e" : "#f7f8fa";
  const placeholder = dark ? "#656565ff" : "#b7babcff";

  useEffect(() => {
    if (!navigation?.setOptions) return;
    navigation.setOptions({
      title: "Criar Produtos",
    });
  }, [navigation]);

  useEffect(() => {
    const candidata =
      props?.sessaoQr || params?.sessaoQr || auth?.sessaoQr || null;
    if (candidata?.igrejaId && candidata?.igrejaId !== sessaoQr?.igrejaId) {
      setSessaoQr(candidata);
    }
  }, [props?.sessaoQr, params?.sessaoQr, auth?.sessaoQr, sessaoQr?.igrejaId]);

  useEffect(() => {
    let ativo = true;
    async function carregarSessao() {
      if (sessaoQr?.igrejaId) return;
      try {
        const chaves = [
          "@tig_sessao_qr_v1",
          "@tig_sessao_qr",
          "@qr_sessao",
          "sessaoQr",
        ];
        for (const chave of chaves) {
          const bruto = await AsyncStorage.getItem(chave);
          if (bruto) {
            const parsed = JSON.parse(bruto);
            const dados = parsed?.sessaoQr || parsed;
            if (dados?.igrejaId && ativo) {
              setSessaoQr(dados);
              break;
            }
          }
        }
      } catch {}
    }
    carregarSessao();
    return () => {
      ativo = false;
    };
  }, [sessaoQr?.igrejaId]);

  const igrejaId =
    getIgrejaId?.() ||
    igrejaAtiva?.id ||
    sessaoQr?.igrejaId ||
    props?.igrejaId ||
    params?.igrejaId ||
    auth?.sessaoQr?.igrejaId ||
    "";

  const igrejaNome =
    igrejaAtiva?.nome ||
    sessaoQr?.igrejaNome ||
    props?.igrejaNome ||
    params?.igrejaNome ||
    auth?.sessaoQr?.igrejaNome ||
    "Igreja";

  const qrId =
    sessaoQr?.qrId ||
    sessaoQr?.id ||
    props?.qrId ||
    params?.qrId ||
    auth?.sessaoQr?.qrId ||
    "";

  const carregarProdutos = useCallback(async () => {
    if (!igrejaId) {
      setCarregando(false);
      return;
    }
    try {
      setCarregando(true);
      const listaProdutos = await listarProdutosQr(igrejaId);
      setProdutos(listaProdutos);
    } catch (e) {
      showAlert({
        title: "Erro ao carregar",
        message: e?.message || "Não foi possível carregar os produtos.",
      });
    } finally {
      setCarregando(false);
    }
  }, [igrejaId, showAlert]);

  useEffect(() => {
    carregarProdutos();
  }, [carregarProdutos]);

  async function onRefresh() {
    setRefreshing(true);
    await carregarProdutos();
    setRefreshing(false);
  }

  async function handleCriarProduto() {
    if (salvandoProduto) return;
    const precoNum = parsePrecoInput(precoTexto);
    if (!nomeProduto.trim()) {
      showAlert({
        title: "Nome obrigatório",
        message: "Digite o nome do produto para cadastrar.",
      });
      return;
    }
    if (precoNum <= 0) {
      showAlert({
        title: "Preço inválido",
        message: "Informe um valor maior que zero.",
      });
      return;
    }
    if (!igrejaId) {
      showAlert({
        title: "Igreja não identificada",
        message: "Selecione uma igreja ativa para cadastrar produtos.",
      });
      return;
    }

    try {
      setSalvandoProduto(true);
      const criado = await criarProdutoQr({
        igrejaId,
        igrejaNome,
        qrId,
        nome: nomeProduto.trim(),
        preco: precoNum,
      });
      setProdutos((prev) => [criado, ...prev]);
      setNomeProduto("");
      setPrecoTexto("");
      Keyboard.dismiss();
      showAlert({
        title: "Produto salvo",
        message: `${criado.nome} (${formatarMoedaBr(criado.preco)}) adicionado.`,
      });
    } catch (e) {
      showAlert({
        title: "Erro ao salvar",
        message: e?.message || "Não foi possível cadastrar o produto.",
      });
    } finally {
      setSalvandoProduto(false);
    }
  }

  function handleExcluirProduto(produto) {
    showAlert({
      title: "Remover produto?",
      message: `Deseja excluir "${produto.nome}"?`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: async () => {
            try {
              await excluirProdutoQr(produto.id);
              setProdutos((prev) => prev.filter((p) => p.id !== produto.id));
            } catch {
              showAlert({
                title: "Erro",
                message: "Não foi possível excluir o produto.",
              });
            }
          },
        },
      ],
    });
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: bg }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 24}
    >
      <ScrollView
        style={{ flex: 1, backgroundColor: bg }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[principal]}
            tintColor={principal}
          />
        }
        contentContainerStyle={[
          styles.configScroll,
          {
            paddingBottom: Math.max(insets.bottom, 20) + 40,
          },
        ]}
      >
        <View style={[styles.formCard, { backgroundColor: cardBg }]}>
          <AppText
            variant="bold"
            style={[styles.formTitulo, { color: colors.text }]}
          >
            Criar produto
          </AppText>
          <AppText
            variant="regular"
            style={[styles.formSub, { color: muted }]}
          >
            Adicione ou remova os itens disponíveis na venda.
          </AppText>

          <AppTextInput
            label="Nome do produto"
            value={nomeProduto}
            onChangeText={setNomeProduto}
            placeholder="Ex.: Água mineral, Lanche, Apostila..."
            placeholderTextColor={placeholder}
            containerStyle={[styles.campoClaro, { backgroundColor: campoClaro }]}
          />

          <AppTextInput
            label="Preço (R$)"
            value={precoTexto}
            onChangeText={setPrecoTexto}
            placeholder="0,00"
            placeholderTextColor={placeholder}
            keyboardType="decimal-pad"
            containerStyle={[styles.campoClaro, { backgroundColor: campoClaro }]}
          />

          <TouchableOpacity
            style={[styles.btnSecundario, { backgroundColor: softBg }]}
            onPress={handleCriarProduto}
            disabled={salvandoProduto}
            activeOpacity={0.85}
          >
            {salvandoProduto ? (
              <ActivityIndicator color={principal} />
            ) : (
              <>
                <Ionicons
                  name="add-circle-outline"
                  size={18}
                  color={principal}
                />
                <AppText
                  variant="bold"
                  style={[styles.btnSecundarioTexto, { color: colors.text }]}
                >
                  Adicionar produto
                </AppText>
              </>
            )}
          </TouchableOpacity>
        </View>

        <AppText
          variant="regular"
          style={[styles.sectionTitle, { color: muted }]}
        >
          Produtos cadastrados ({produtos.length})
        </AppText>

        {carregando && produtos.length === 0 ? (
          <View style={styles.carregandoLista}>
            <ActivityIndicator size="large" color={principal} />
          </View>
        ) : (
          produtos.map((prod) => (
            <View
              key={prod.id}
              style={[styles.itemListaCard, { backgroundColor: cardBg }]}
            >
              <View style={[styles.itemIcon, { backgroundColor: softBg }]}>
                <Ionicons name="cube-outline" size={16} color={muted} />
              </View>
              <View style={styles.itemListaInfo}>
                <AppText
                  variant="medium"
                  style={[styles.itemListaNome, { color: colors.text }]}
                  numberOfLines={1}
                >
                  {prod.nome}
                </AppText>
                <AppText
                  variant="regular"
                  style={[styles.itemListaPreco, { color: muted }]}
                >
                  {formatarMoedaBr(prod.preco)}
                </AppText>
              </View>

              <TouchableOpacity
                onPress={() => handleExcluirProduto(prod)}
                style={styles.btnExcluir}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="trash-outline" size={18} color={muted} />
              </TouchableOpacity>
            </View>
          ))
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 14 },
  configScroll: { paddingTop: 12 },
  formCard: {
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
  },
  formTitulo: { fontSize: 16 },
  formSub: { fontSize: 12.5, marginTop: 2, marginBottom: 14 },
  campoClaro: {
    marginBottom: 10,
  },
  btnSecundario: {
    height: 48,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 4,
  },
  btnSecundarioTexto: { fontSize: 14 },
  sectionTitle: {
    fontSize: 13,
    marginTop: 12,
    marginBottom: 10,
    marginLeft: 2,
  },
  carregandoLista: { paddingVertical: 20, alignItems: "center" },
  itemListaCard: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    padding: 12,
    marginBottom: 8,
  },
  itemIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  itemListaInfo: { flex: 1, marginRight: 10 },
  itemListaNome: { fontSize: 14 },
  itemListaPreco: { fontSize: 12, marginTop: 2 },
  btnExcluir: { padding: 4 },
});