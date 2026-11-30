// src/pages/ConfigurarCaixaQrPage.js
import { useCallback, useEffect, useMemo, useState } from "react";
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
  Share,
} from "react-native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useNavigation, useRoute, useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { db } from "../firebaseConnection";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import { useAppAlert } from "../context/AlertContext";
import { useAuth } from "../context/AuthContext";
import { useIgreja } from "../context/IgrejaContext";
import {
  criarQrAcesso12h,
  revogarQrAcesso,
} from "../services/qrAcessoService";
import {
  CONFIG_PIX_TESTE,
  buscarCaixaAbertoQr,
  criarProdutoQr,
  excluirProdutoQr,
  gerarIdCaixaQr,
  listarProdutosQr,
} from "../services/qrComercioService";

let QRCodeComponent = null;
try {
  // eslint-disable-next-line global-require
  const qrMod = require("react-native-qrcode-svg");
  QRCodeComponent = qrMod?.default || qrMod;
} catch {
  QRCodeComponent = null;
}

const OPCOES_DURACAO_QR = [
  { label: "12h", horas: 12 },
  { label: "24h", horas: 24 },
  { label: "48h", horas: 48 },
];

const DURACAO_PADRAO_HORAS = 12;
const CHAVE_CONFIG_CAIXA_QR = "@tig_config_caixa_qr";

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

function normalizarNomeCaixa(texto) {
  return String(texto || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

function formatarDuracaoLegivel(horas) {
  const h = Number(horas) || DURACAO_PADRAO_HORAS;
  if (h === 1) return "1 hora";
  if (Number.isInteger(h)) return `${h} horas`;
  return `${h.toFixed(1).replace(".", ",")} horas`;
}

export default function ConfigurarCaixaQrPage(props = {}) {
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
  const [caixaAtivo, setCaixaAtivo] = useState(null);
  const [nomeCaixa, setNomeCaixa] = useState("");
  const [chavePix, setChavePix] = useState(CONFIG_PIX_TESTE.chavePix);
  const [nomeRecebedor, setNomeRecebedor] = useState(
    CONFIG_PIX_TESTE.nomeRecebedor
  );

  const [duracaoHorasSelecionada, setDuracaoHorasSelecionada] = useState(
    DURACAO_PADRAO_HORAS
  );

  const [produtos, setProdutos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [nomeProduto, setNomeProduto] = useState("");
  const [precoTexto, setPrecoTexto] = useState("");
  const [salvandoProduto, setSalvandoProduto] = useState(false);
  const [salvandoConfig, setSalvandoConfig] = useState(false);
  const [qrGerado, setQrGerado] = useState(null);

  const principal = colors.principal || colors.primary;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#adb0b6ff");
  const cardBg = colors.card;
  const bg = colors.background;
  const softBg = dark ? "#2a2a2a" : "#f4f5f7";
  const campoClaro = dark ? "#2e2e2e" : "#f7f8fa";
  const placeholder = dark ? "#656565ff" : "#b7babcff";

  const duracaoEfetivaHoras = useMemo(
    () => duracaoHorasSelecionada,
    [duracaoHorasSelecionada]
  );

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
    qrGerado?.qrId ||
    sessaoQr?.qrId ||
    sessaoQr?.id ||
    props?.qrId ||
    params?.qrId ||
    auth?.sessaoQr?.qrId ||
    "";

  const persistirConfiguracaoPadrao = useCallback(
    async ({
      igrejaIdAlvo,
      nomeLimpo,
      chaveLimpa,
      recebedorLimpo,
      caixaIdAlvo,
    }) => {
      if (!igrejaIdAlvo) return;
      const payloadPadrao = {
        igrejaId: igrejaIdAlvo,
        nomeCaixa: nomeLimpo,
        chavePix: chaveLimpa,
        nomeRecebedor: recebedorLimpo || CONFIG_PIX_TESTE.nomeRecebedor,
        caixaIdPadrao: caixaIdAlvo || "",
        atualizadoEm: Date.now(),
      };

      try {
        await AsyncStorage.setItem(
          `${CHAVE_CONFIG_CAIXA_QR}_${igrejaIdAlvo}`,
          JSON.stringify(payloadPadrao)
        );
      } catch {}

      try {
        await setDoc(
          doc(db, "configuracoesCaixaQr", igrejaIdAlvo),
          payloadPadrao,
          { merge: true }
        );
      } catch {}
    },
    []
  );

  const carregarDadosTela = useCallback(async () => {
    if (!igrejaId) {
      setCarregando(false);
      return;
    }
    try {
      setCarregando(true);
      let configPadrao = null;

      try {
        const brutoLocal = await AsyncStorage.getItem(
          `${CHAVE_CONFIG_CAIXA_QR}_${igrejaId}`
        );
        if (brutoLocal) {
          configPadrao = JSON.parse(brutoLocal);
        }
      } catch {}

      try {
        const snapConfig = await getDoc(
          doc(db, "configuracoesCaixaQr", igrejaId)
        );
        if (snapConfig.exists()) {
          configPadrao = {
            ...(configPadrao || {}),
            ...(snapConfig.data() || {}),
          };
        }
      } catch {}

      const [listaProdutos, caixaAberto] = await Promise.all([
        listarProdutosQr(igrejaId),
        buscarCaixaAbertoQr({
          igrejaId,
          caixaIdPreferencial:
            caixaAtivo?.id || configPadrao?.caixaIdPadrao || "",
        }),
      ]);

      setProdutos(listaProdutos);

      if (caixaAberto) {
        setCaixaAtivo(caixaAberto);
        const nomeAtual = String(
          caixaAberto.nomeCaixa || configPadrao?.nomeCaixa || ""
        ).trim();
        setNomeCaixa((prev) => prev || nomeAtual || "Caixa Principal");
        setChavePix(
          (prev) =>
            caixaAberto.chavePix ||
            configPadrao?.chavePix ||
            prev ||
            CONFIG_PIX_TESTE.chavePix
        );
        setNomeRecebedor(
          (prev) =>
            caixaAberto.nomeRecebedor ||
            configPadrao?.nomeRecebedor ||
            prev ||
            igrejaNome ||
            CONFIG_PIX_TESTE.nomeRecebedor
        );
        const horasSalvas = Number(caixaAberto.qrDuracaoHoras);
        if (Number.isFinite(horasSalvas) && horasSalvas > 0) {
          const batePreset = OPCOES_DURACAO_QR.some(
            (op) => op.horas === horasSalvas
          );
          setDuracaoHorasSelecionada(
            batePreset ? horasSalvas : DURACAO_PADRAO_HORAS
          );
        }
      } else {
        setNomeCaixa(
          (prev) => prev || configPadrao?.nomeCaixa || "Caixa Principal"
        );
        setChavePix(
          (prev) => configPadrao?.chavePix || prev || CONFIG_PIX_TESTE.chavePix
        );
        setNomeRecebedor(
          (prev) =>
            configPadrao?.nomeRecebedor ||
            prev ||
            igrejaNome ||
            CONFIG_PIX_TESTE.nomeRecebedor
        );
      }
    } catch (e) {
      showAlert({
        title: "Erro ao carregar",
        message: e?.message || "Não foi possível carregar os dados do caixa.",
      });
    } finally {
      setCarregando(false);
    }
  }, [igrejaId, igrejaNome, caixaAtivo?.id, showAlert]);

  useEffect(() => {
    carregarDadosTela();
  }, [carregarDadosTela]);

  async function onRefresh() {
    setRefreshing(true);
    await carregarDadosTela();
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

  async function handleCriarCaixaEGerarQr() {
    if (salvandoConfig) return;

    const nomeLimpo = String(nomeCaixa || "").trim();
    const chaveLimpa = String(chavePix || "").trim();
    const recebedorLimpo = String(nomeRecebedor || igrejaNome || "").trim();

    if (!igrejaId) {
      showAlert({
        title: "Igreja não identificada",
        message: "Não foi possível identificar a igreja para liberar o caixa.",
      });
      return;
    }
    if (!nomeLimpo) {
      showAlert({
        title: "Nome do caixa obrigatório",
        message: "Informe o nome do caixa que será liberado.",
      });
      return;
    }
    if (!chaveLimpa) {
      showAlert({
        title: "Chave Pix obrigatória",
        message: "Informe a chave Pix que será usada nas vendas do caixa.",
      });
      return;
    }
    if (
      !duracaoEfetivaHoras ||
      duracaoEfetivaHoras <= 0 ||
      duracaoEfetivaHoras > 168
    ) {
      showAlert({
        title: "Tempo de liberação inválido",
        message: "Informe uma duração entre 0,5 e 168 horas (7 dias).",
      });
      return;
    }

    try {
      setSalvandoConfig(true);
      Keyboard.dismiss();

      const mesmoCaixa =
        Boolean(caixaAtivo?.id) &&
        normalizarNomeCaixa(caixaAtivo?.nomeCaixa) ===
          normalizarNomeCaixa(nomeLimpo);

      const agora = Date.now();
      const expiraEmCalculado =
        agora + Math.round(duracaoEfetivaHoras * 60 * 60 * 1000);

      const caixaIdAlvo = mesmoCaixa
        ? caixaAtivo.id
        : `${gerarIdCaixaQr(igrejaId)}_${Math.random().toString(36).slice(2, 6)}`;

      const passeQr = await criarQrAcesso12h({
        igrejaId,
        igrejaNome,
        criadoPorUid: auth?.user?.uid || auth?.uid || null,
        criadoPorNome:
          auth?.user?.displayName || auth?.user?.email || "Tesouraria",
        rota: "PaginaQr",
        titulo: nomeLimpo,
        duracaoHoras: duracaoEfetivaHoras,
        expiraEm: expiraEmCalculado,
      });

      const expiraFinal = passeQr?.expiraEm || expiraEmCalculado;

      await updateDoc(doc(db, "acessosQr", passeQr.qrId), {
        caixaId: caixaIdAlvo,
        nomeCaixa: nomeLimpo,
        chavePix: chaveLimpa,
        nomeRecebedor: recebedorLimpo || CONFIG_PIX_TESTE.nomeRecebedor,
        duracaoHoras: duracaoEfetivaHoras,
        expiraEm: expiraFinal,
      });

      if (mesmoCaixa) {
        const updatePayload = {
          nomeCaixa: nomeLimpo,
          chavePix: chaveLimpa,
          nomeRecebedor: recebedorLimpo || CONFIG_PIX_TESTE.nomeRecebedor,
          qrId: passeQr.qrId,
          qrDuracaoHoras: duracaoEfetivaHoras,
          qrExpiraEm: expiraFinal,
          atualizadoEm: agora,
        };
        await updateDoc(doc(db, "caixasQr", caixaIdAlvo), updatePayload);
        setCaixaAtivo((prev) => ({ ...prev, ...updatePayload }));
      } else {
        const novoDocZerado = {
          igrejaId,
          igrejaNome,
          nomeCaixa: nomeLimpo,
          chavePix: chaveLimpa,
          nomeRecebedor: recebedorLimpo || CONFIG_PIX_TESTE.nomeRecebedor,
          qrId: passeQr.qrId,
          qrDuracaoHoras: duracaoEfetivaHoras,
          qrExpiraEm: expiraFinal,
          status: "aberto",
          abertoEm: agora,
          fechadoEm: null,
          atualizadoEm: agora,
          lancamentosEspecie: [],
          lancamentosPix: [],
          lancamentosDepois: [],
          totalEspecie: 0,
          totalPix: 0,
          totalDepois: 0,
          totalGeral: 0,
        };
        await setDoc(doc(db, "caixasQr", caixaIdAlvo), novoDocZerado);
        setCaixaAtivo({ id: caixaIdAlvo, ...novoDocZerado });
      }

      await persistirConfiguracaoPadrao({
        igrejaIdAlvo: igrejaId,
        nomeLimpo,
        chaveLimpa,
        recebedorLimpo,
        caixaIdAlvo,
      });

      setQrGerado({
        qrId: passeQr.qrId,
        payloadQr: passeQr.payloadQr,
        expiraEm: expiraFinal,
        duracaoHoras: duracaoEfetivaHoras,
        caixaId: caixaIdAlvo,
        nomeCaixa: nomeLimpo,
      });

      showAlert({
        title: mesmoCaixa ? "Caixa atualizado" : "Novo caixa liberado",
        message: mesmoCaixa
          ? `O caixa "${nomeLimpo}" foi atualizado. QR Code válido por ${formatarDuracaoLegivel(
              duracaoEfetivaHoras
            )}.`
          : `Novo caixa "${nomeLimpo}" criado zerado. QR Code válido por ${formatarDuracaoLegivel(
              duracaoEfetivaHoras
            )}.`,
      });
    } catch (e) {
      showAlert({
        title: "Erro ao gerar QR Code",
        message: e?.message || "Não foi possível salvar a configuração do caixa.",
      });
    } finally {
      setSalvandoConfig(false);
    }
  }

  async function handleRevogarQrAtual() {
    if (!qrGerado?.qrId || salvandoConfig) return;
    try {
      setSalvandoConfig(true);
      await revogarQrAcesso(qrGerado.qrId);
      setQrGerado(null);
      showAlert({
        title: "QR Code desativado",
        message: "Este QR Code de acesso foi revogado.",
      });
    } catch {
      showAlert({
        title: "Erro",
        message: "Não foi possível desativar o QR Code.",
      });
    } finally {
      setSalvandoConfig(false);
    }
  }

  async function handleCompartilharAcesso() {
    if (!qrGerado) return;
    const validadeFormatada = qrGerado.expiraEm
      ? new Date(qrGerado.expiraEm).toLocaleString("pt-BR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        })
      : formatarDuracaoLegivel(qrGerado.duracaoHoras);

    try {
      await Share.share({
        message: `Acesso ao caixa "${qrGerado.nomeCaixa}" (${igrejaNome})\nAbra o app em "Entrar com QR Code" e escaneie o código.\nValidade: ${validadeFormatada}\nChave Pix: ${chavePix.trim()}`,
      });
    } catch {
      // Compartilhamento cancelado
    }
  }

  const expiraTexto = qrGerado?.expiraEm
    ? new Date(qrGerado.expiraEm).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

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
            paddingBottom: Math.max(insets.bottom, 20) + 120,
          },
        ]}
      >
        <View style={[styles.formCard, { backgroundColor: cardBg }]}>
          <AppTextInput
            label="Nome do caixa"
            value={nomeCaixa}
            onChangeText={setNomeCaixa}
            placeholder="Ex.: Cantina do Culto, Cantina Jovens..."
            placeholderTextColor={placeholder}
            containerStyle={[styles.campoClaro, { backgroundColor: campoClaro }]}
          />

          <AppTextInput
            label="Chave Pix"
            value={chavePix}
            onChangeText={setChavePix}
            placeholder="E-mail, CPF/CNPJ, telefone ou chave aleatória"
            placeholderTextColor={placeholder}
            autoCapitalize="none"
            containerStyle={[styles.campoClaro, { backgroundColor: campoClaro }]}
          />

          <AppTextInput
            label="Recebedor Pix"
            value={nomeRecebedor}
            onChangeText={setNomeRecebedor}
            placeholder="Nome do recebedor"
            placeholderTextColor={placeholder}
            containerStyle={[styles.campoClaro, { backgroundColor: campoClaro }]}
          />

          <AppText
            variant="regular"
            style={[styles.fieldLabel, { color: muted }]}
          >
            Tempo de liberação do QR Code
          </AppText>
          <View style={styles.segment}>
            {OPCOES_DURACAO_QR.map((op) => {
              const selecionada = duracaoHorasSelecionada === op.horas;
              return (
                <TouchableOpacity
                  key={op.horas}
                  activeOpacity={0.8}
                  onPress={() => setDuracaoHorasSelecionada(op.horas)}
                  style={[
                    styles.segmentBtn,
                    selecionada && { backgroundColor: principal },
                  ]}
                >
                  <AppText
                    variant="medium"
                    style={[
                      styles.segmentText,
                      { color: muted },
                      selecionada && { color: "#fff" },
                    ]}
                  >
                    {op.label}
                  </AppText>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={[styles.formCard, { backgroundColor: cardBg }]}>
          <AppText
            variant="bold"
            style={[styles.formTitulo, { color: colors.text }]}
          >
            Produtos do caixa
          </AppText>
          <AppText
            variant="regular"
            style={[styles.formSub, { color: muted }]}
          >
            Itens disponíveis para venda quando o operador abrir a tela de
            registro.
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

        <TouchableOpacity
          style={[styles.btnSalvarPrincipal, { backgroundColor: principal }]}
          onPress={handleCriarCaixaEGerarQr}
          disabled={salvandoConfig}
          activeOpacity={0.85}
        >
          {salvandoConfig ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="qr-code-outline" size={19} color="#fff" />
              <AppText variant="bold" style={styles.btnSalvarTexto}>
                Liberar caixa e gerar QR Code
              </AppText>
            </>
          )}
        </TouchableOpacity>

        {qrGerado?.payloadQr && (
          <View style={[styles.qrCard, { backgroundColor: cardBg }]}>
            <AppText
              variant="bold"
              style={[styles.formTitulo, { color: colors.text }]}
            >
              QR Code de acesso · {qrGerado.nomeCaixa}
            </AppText>
            <AppText
              variant="regular"
              style={[styles.formSub, { color: muted }]}
            >
              Escaneie em "Entrar com QR Code" para abrir este caixa.
            </AppText>

            <View style={[styles.qrBox, { backgroundColor: "#ffffff" }]}>
              {QRCodeComponent ? (
                <QRCodeComponent value={qrGerado.payloadQr} size={188} />
              ) : (
                <View style={styles.qrFallback}>
                  <Ionicons name="qr-code" size={64} color="#111827" />
                  <AppText variant="bold" style={styles.qrFallbackCode}>
                    {qrGerado.qrId}
                  </AppText>
                </View>
              )}
            </View>

            {!!expiraTexto && (
              <AppText
                variant="medium"
                style={[styles.codigoLegenda, { color: muted }]}
              >
                Válido até {expiraTexto}
              </AppText>
            )}

            <View style={styles.qrAcoesLinha}>
              <TouchableOpacity
                style={[styles.btnCompartilhar, { backgroundColor: softBg }]}
                onPress={handleCompartilharAcesso}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="share-social-outline"
                  size={17}
                  color={colors.text}
                />
                <AppText
                  variant="medium"
                  style={[styles.btnSecundarioTexto, { color: colors.text }]}
                >
                  Compartilhar
                </AppText>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.btnCompartilhar, { backgroundColor: softBg }]}
                onPress={handleRevogarQrAtual}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="close-circle-outline"
                  size={17}
                  color="#DC2626"
                />
                <AppText
                  variant="medium"
                  style={[styles.btnSecundarioTexto, { color: "#DC2626" }]}
                >
                  Desativar QR
                </AppText>
              </TouchableOpacity>
            </View>
          </View>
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
  fieldLabel: { fontSize: 11, marginBottom: 4 },
  campoClaro: {
    marginBottom: 10,
  },
  segment: {
    flexDirection: "row",
    borderRadius: 16,
    padding: 4,
    marginTop: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: "center",
  },
  segmentText: { fontSize: 13 },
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
  btnSalvarPrincipal: {
    height: 52,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 10,
    marginBottom: 16,
  },
  btnSalvarTexto: { color: "#fff", fontSize: 16 },
  qrCard: {
    borderRadius: 16,
    padding: 18,
    alignItems: "center",
    marginBottom: 12,
  },
  qrBox: {
    padding: 14,
    borderRadius: 16,
    marginTop: 4,
    marginBottom: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  qrFallback: {
    width: 170,
    height: 170,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  qrFallbackCode: {
    color: "#111827",
    fontSize: 13,
  },
  codigoLegenda: {
    fontSize: 12.5,
    marginBottom: 12,
  },
  qrAcoesLinha: {
    flexDirection: "row",
    gap: 10,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  btnCompartilhar: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
});