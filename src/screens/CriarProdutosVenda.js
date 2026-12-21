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
import AsyncStorage from "@react-native-async-storage/async-storage";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import SwipeCard from "../componentes/SwipeCard";
import { useAppAlert } from "../context/AlertContext";
import { useAuth } from "../context/AuthContext";
import { useIgreja } from "../context/IgrejaContext";
import {
  criarProdutoQr,
  excluirProdutoQr,
  listarProdutosQr,
  parsePrecoInput,
} from "../services/sales_srv";

const CHAVES_SESSAO_QR = [
  "@tig_sessao_qr_v1",
  "@tig_sessao_qr",
  "@qr_sessao",
  "sessaoQr",
];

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

// CORREÇÃO 24 — o `parsePrecoInput` local foi removido: a tela agora usa
// o `parsePrecoInput` de `src/services/sales_srv.js`, que desde a
// correção 14 delega ao parser único `parseNumero`
// (`src/utils/financeiro.js`). O local fazia só `replace(",", ".")` sem
// tratar o milhar, então "1.234,56" virava 1.234 e "1.234" virava 1.234
// em vez de 1234; também não arredondava ("1234.567" passava inteiro).
// Os call sites (`handleCriarProduto`, `formularioPronto`) não mudam.

export default function CriarProdutosVenda(props = {}) {
  const { colors, dark } = useTheme();
  const route = useRouteSeguro();
  const navigation = useNavigationSeguro();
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
  const [cardAbertoId, setCardAbertoId] = useState(null);

  const [nomeProduto, setNomeProduto] = useState("");
  const [precoTexto, setPrecoTexto] = useState("");
  const [salvandoProduto, setSalvandoProduto] = useState(false);

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const cardBg = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const bg = colors.background;
  const softBg = colors.suave || (dark ? "#2a2c30" : "#f4f5f7");
  const campoBg = dark ? "#24272c" : "#fcfdfd";
  const borderSubtle = colors.border || (dark ? "#3a3a3a" : "#ececec");
  const placeholder = dark ? "#656565ff" : "#b7babcff";
  const perigo = "#EF4444";
  const textoSobreCor = "#ffffff";

  useEffect(() => {
    navigation?.setOptions?.({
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
        for (const chave of CHAVES_SESSAO_QR) {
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
    setCardAbertoId(null);
    await carregarProdutos();
    setRefreshing(false);
  }

  async function handleCriarProduto() {
    if (salvandoProduto) return;
    const precoNum = Number(parsePrecoInput(precoTexto).toFixed(2));
    if (!nomeProduto.trim()) {
      showAlert({
        title: "Nome obrigatório",
        message: "Digite o nome do produto para cadastrar.",
      });
      return;
    }
    if (!Number.isFinite(precoNum) || precoNum <= 0) {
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
    setCardAbertoId(null);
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

  const formularioPronto =
    Boolean(nomeProduto.trim()) && parsePrecoInput(precoTexto) > 0;

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: bg }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        style={{ flex: 1, backgroundColor: bg }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[principal]}
            tintColor={principal}
          />
        }
        contentContainerStyle={styles.configScroll}
      >
        <View
          style={[
            styles.formCard,
            { backgroundColor: cardBg, borderColor: borderSubtle },
          ]}
        >
          <AppText variant="bold" style={[styles.formTitulo, { color: text }]}>
            Novo produto
          </AppText>
          <AppText variant="regular" style={[styles.formSub, { color: muted }]}>
            Cadastre os itens que ficam disponíveis na venda rápida.
          </AppText>

          <AppTextInput
            label="Nome do produto"
            value={nomeProduto}
            onChangeText={setNomeProduto}
            placeholder="Ex.: Água mineral, Lanche, Apostila..."
            placeholderTextColor={placeholder}
            returnKeyType="next"
            containerStyle={[styles.campoInput, { backgroundColor: campoBg }]}
          />

          <AppTextInput
            label="Preço (R$)"
            value={precoTexto}
            onChangeText={setPrecoTexto}
            placeholder="0,00"
            placeholderTextColor={placeholder}
            keyboardType="decimal-pad"
            returnKeyType="done"
            onSubmitEditing={handleCriarProduto}
            containerStyle={[styles.campoInput, { backgroundColor: campoBg }]}
          />

          <TouchableOpacity
            style={[
              styles.btnPrincipal,
              {
                backgroundColor: principal,
                opacity: salvandoProduto ? 0.8 : formularioPronto ? 1 : 0.55,
              },
            ]}
            onPress={handleCriarProduto}
            disabled={salvandoProduto}
            activeOpacity={0.85}
          >
            {salvandoProduto ? (
              <ActivityIndicator size="small" color={textoSobreCor} />
            ) : (
              <>
                <Ionicons name="add" size={18} color={textoSobreCor} />
                <AppText
                  variant="bold"
                  style={[styles.btnPrincipalTexto, { color: textoSobreCor }]}
                >
                  Adicionar produto
                </AppText>
              </>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.sectionHeader}>
          <AppText variant="medium" style={[styles.sectionTitle, { color: muted }]}>
            Produtos cadastrados ({produtos.length})
          </AppText>
        </View>

        {carregando && produtos.length === 0 ? (
          <View style={styles.carregandoLista}>
            <ActivityIndicator size="large" color={principal} />
          </View>
        ) : produtos.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: cardBg, borderColor: borderSubtle },
            ]}
          >
            <View style={[styles.emptyIconBadge, { backgroundColor: softBg }]}>
              <Ionicons name="cube-outline" size={24} color={muted} />
            </View>
            <AppText variant="medium" style={[styles.emptyTitulo, { color: text }]}>
              Nenhum produto cadastrado
            </AppText>
            <AppText variant="regular" style={[styles.emptySub, { color: muted }]}>
              Use o formulário acima para adicionar itens à venda.
            </AppText>
          </View>
        ) : (
          <View style={styles.listaProdutosWrap}>
            {produtos.map((prod) => (
              <SwipeCard
                key={prod.id}
                icon="cube-outline"
                iconColor={principal}
                tint={dark ? "#11221c" : "#F0FDF4"}
                title={prod.nome}
                subtitle="Disponível na venda"
                value={formatarMoedaBr(prod.preco)}
                open={cardAbertoId === prod.id}
                onOpenChange={(isOpen) =>
                  setCardAbertoId(isOpen ? prod.id : null)
                }
                actions={[
                  {
                    key: "excluir",
                    icon: "trash-outline",
                    label: "Excluir",
                    backgroundColor: perigo,
                    onPress: () => handleExcluirProduto(prod),
                  },
                ]}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 14,
  },
  configScroll: {
    paddingTop: 12,
    paddingBottom: 32,
  },
  formCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
  },
  formTitulo: {
    fontSize: 16,
  },
  formSub: {
    fontSize: 12.5,
    marginTop: 2,
    marginBottom: 14,
  },
  campoInput: {
    marginBottom: 10,
  },
  btnPrincipal: {
    height: 46,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 4,
  },
  btnPrincipalTexto: {
    fontSize: 14,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 16,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 13,
  },
  carregandoLista: {
    paddingVertical: 28,
    alignItems: "center",
  },
  emptyCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: "center",
  },
  emptyIconBadge: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  emptyTitulo: {
    fontSize: 14.5,
  },
  emptySub: {
    fontSize: 12.5,
    textAlign: "center",
    marginTop: 4,
  },
  listaProdutosWrap: {
    gap: 8,
  },
});