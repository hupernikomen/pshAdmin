// src/pages/PaginaQr.js
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  TextInput,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Modal,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useNavigation, useRoute, useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebaseConnection";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import { useAppAlert } from "../context/AlertContext";
import { useAuth } from "../context/AuthContext";
import { useIgreja } from "../context/IgrejaContext";
import {
  buscarCaixaAbertoQr,
  CONFIG_PIX_TESTE,
  gerarIdCaixaQr,
  gerarPayloadPix,
  listarProdutosQr,
  obterOuCriarCaixaAberto,
  registrarVendaNoCaixaQr,
} from "../services/qrComercioService";

const CHAVE_CAIXA_ATIVA = "@tig_caixa_ativa";
const CHAVE_CAIXA_CACHE = "@tig_caixa_aberto_cache";
const CHAVE_CONFIG_CAIXA_QR = "@tig_config_caixa_qr";
const ID_ITEM_AVULSO = "__valor_avulso__";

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

function normalizarSlugCaixa(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .toUpperCase();
}

export default function PaginaQr(props = {}) {
  const { colors, dark } = useTheme();
  const route = useRouteSeguro();
  const navigation = useNavigationSeguro();
  const insets = useSafeAreaInsets();
  const { showAlert } = useAppAlert();
  const auth = useAuth();
  const igrejaCtx = useIgreja?.() || {};

  const listaRef = useRef(null);
  const compradorInputRef = useRef(null);
  const avulsoInputRef = useRef(null);

  const params = props?.route?.params || route?.params || {};
  const sessaoInicial =
    props?.sessaoQr || params?.sessaoQr || auth?.sessaoQr || params || null;

  const [sessaoQr, setSessaoQr] = useState(() => sessaoInicial);
  const [metaAcessoQr, setMetaAcessoQr] = useState(null);
  const [configPadraoIgreja, setConfigPadraoIgreja] = useState(null);

  const [tipoConteudo, setTipoConteudo] = useState("avulso");
  const [produtos, setProdutos] = useState([]);
  const [carregandoProdutos, setCarregandoProdutos] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [caixaAberto, setCaixaAberto] = useState(null);
  const [valoresOcultos, setValoresOcultos] = useState(false);
  const [valorAvulsoTexto, setValorAvulsoTexto] = useState("");
  const [cestaMap, setCestaMap] = useState({});
  const [modoPagamento, setModoPagamento] = useState(null);
  const [modalCarrinhoVisivel, setModalCarrinhoVisivel] = useState(false);
  const [nomeComprador, setNomeComprador] = useState("");
  const [payloadPixAtual, setPayloadPixAtual] = useState("");
  const [finalizandoVenda, setFinalizandoVenda] = useState(false);
  const [alturaTeclado, setAlturaTeclado] = useState(0);

  const principal = colors.principal || colors.primary;
  const entrada = colors.entrada || principal;
  const negativo = colors.negativo || colors.notification;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const cardBg = colors.card;
  const softBg = colors.suave || (dark ? "#2a2c30" : "#f4f5f7");
  const borderSubtle = colors.border || (dark ? "#34373c" : "#e6e8ec");
  const ocultoBg = colors.oculto || softBg;
  const campoBg = dark ? "#2e3035" : "#f7f8fa";
  const textoSobreCor = dark ? colors.background : "#ffffff";

  function alternarOcultarValores() {
    setValoresOcultos((prev) => !prev);
  }

  const exibirValor = useCallback(
    (valor) => {
      if (valoresOcultos) return "             ";
      return formatarMoedaBr(valor);
    },
    [valoresOcultos]
  );

  const rolarListaParaTopo = useCallback(() => {
    requestAnimationFrame(() => {
      listaRef.current?.scrollToOffset({ offset: 0, animated: true });
    });
  }, []);

  useEffect(() => {
    const eventoMostrar =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const eventoEsconder =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const subShow = Keyboard.addListener(eventoMostrar, (event) => {
      const altura = event?.endCoordinates?.height || 0;
      setAlturaTeclado(altura);
      if (modoPagamento === "depois") {
        rolarListaParaTopo();
      }
    });

    const subHide = Keyboard.addListener(eventoEsconder, () => {
      setAlturaTeclado(0);
    });

    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, [modoPagamento, rolarListaParaTopo]);

  useEffect(() => {
    const candidata =
      props?.sessaoQr || params?.sessaoQr || auth?.sessaoQr || null;
    if (
      candidata &&
      (candidata.igrejaId !== sessaoQr?.igrejaId ||
        candidata.qrId !== sessaoQr?.qrId ||
        candidata.caixaId !== sessaoQr?.caixaId ||
        candidata.nomeCaixa !== sessaoQr?.nomeCaixa ||
        candidata.chavePix !== sessaoQr?.chavePix ||
        candidata.nomeRecebedor !== sessaoQr?.nomeRecebedor)
    ) {
      setSessaoQr(candidata);
    }
  }, [
    props?.sessaoQr,
    params?.sessaoQr,
    auth?.sessaoQr,
    sessaoQr?.igrejaId,
    sessaoQr?.qrId,
    sessaoQr?.caixaId,
    sessaoQr?.nomeCaixa,
    sessaoQr?.chavePix,
    sessaoQr?.nomeRecebedor,
  ]);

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
    igrejaCtx?.getIgrejaId?.() ||
    igrejaCtx?.igrejaAtiva?.id ||
    sessaoQr?.igrejaId ||
    props?.igrejaId ||
    params?.igrejaId ||
    auth?.sessaoQr?.igrejaId ||
    "";
  const igrejaNome =
    igrejaCtx?.igrejaAtiva?.nome ||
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

  const carregarConfigPadraoIgreja = useCallback(async () => {
    if (!igrejaId) {
      setConfigPadraoIgreja(null);
      return null;
    }

    let combinada = null;
    try {
      const brutoLocal = await AsyncStorage.getItem(
        `${CHAVE_CONFIG_CAIXA_QR}_${igrejaId}`
      );
      if (brutoLocal) {
        combinada = JSON.parse(brutoLocal);
        setConfigPadraoIgreja(combinada);
      }
    } catch {}

    try {
      const snap = await getDoc(doc(db, "configuracoesCaixaQr", igrejaId));
      if (snap.exists()) {
        combinada = {
          ...(combinada || {}),
          ...(snap.data() || {}),
        };
        setConfigPadraoIgreja(combinada);
        try {
          await AsyncStorage.setItem(
            `${CHAVE_CONFIG_CAIXA_QR}_${igrejaId}`,
            JSON.stringify(combinada)
          );
        } catch {}
      }
    } catch {}

    return combinada;
  }, [igrejaId]);

  useEffect(() => {
    let ativo = true;
    async function executarConfig() {
      const cfg = await carregarConfigPadraoIgreja();
      if (ativo && cfg) {
        setConfigPadraoIgreja(cfg);
      }
    }
    executarConfig();
    return () => {
      ativo = false;
    };
  }, [carregarConfigPadraoIgreja]);

  useEffect(() => {
    let ativo = true;
    async function carregarMetaQr() {
      if (!qrId) {
        if (ativo) setMetaAcessoQr(null);
        return;
      }
      try {
        const snap = await getDoc(doc(db, "acessosQr", qrId));
        if (ativo) {
          setMetaAcessoQr(snap.exists() ? snap.data() || null : null);
        }
      } catch {
        if (ativo) setMetaAcessoQr(null);
      }
    }
    carregarMetaQr();
    return () => {
      ativo = false;
    };
  }, [qrId]);

  const nomeCaixaConfigurado = useMemo(() => {
    const direto =
      caixaAberto?.nomeCaixa ||
      configPadraoIgreja?.nomeCaixa ||
      sessaoQr?.nomeCaixa ||
      params?.nomeCaixa ||
      metaAcessoQr?.nomeCaixa ||
      "";
    if (String(direto).trim()) {
      return String(direto).trim();
    }
    const tituloAcesso = String(
      metaAcessoQr?.titulo || sessaoQr?.titulo || ""
    ).trim();
    if (
      tituloAcesso &&
      tituloAcesso.toLowerCase() !== "acesso restrito" &&
      tituloAcesso.toLowerCase() !== "acesso temporário"
    ) {
      return tituloAcesso;
    }
    return "";
  }, [
    caixaAberto?.nomeCaixa,
    configPadraoIgreja?.nomeCaixa,
    sessaoQr?.nomeCaixa,
    sessaoQr?.titulo,
    params?.nomeCaixa,
    metaAcessoQr?.nomeCaixa,
    metaAcessoQr?.titulo,
  ]);

  const chaveEscopoCaixa = useMemo(() => {
    if (!igrejaId) return "";
    const idExplicitado =
      sessaoQr?.caixaId ||
      params?.caixaId ||
      metaAcessoQr?.caixaId ||
      configPadraoIgreja?.caixaIdPadrao ||
      "";
    if (String(idExplicitado).trim()) {
      return `ID_${normalizarSlugCaixa(idExplicitado)}`;
    }
    if (nomeCaixaConfigurado) {
      return `NOME_${normalizarSlugCaixa(nomeCaixaConfigurado)}`;
    }
    if (qrId) {
      return `QR_${normalizarSlugCaixa(qrId)}`;
    }
    return "PADRAO";
  }, [
    igrejaId,
    sessaoQr?.caixaId,
    params?.caixaId,
    metaAcessoQr?.caixaId,
    configPadraoIgreja?.caixaIdPadrao,
    nomeCaixaConfigurado,
    qrId,
  ]);

  const chaveStorageCaixa = useMemo(() => {
    if (!igrejaId || !chaveEscopoCaixa) return "";
    return `${CHAVE_CAIXA_ATIVA}_${igrejaId}_${chaveEscopoCaixa}`;
  }, [igrejaId, chaveEscopoCaixa]);

  const chaveCacheCaixa = useMemo(() => {
    if (!igrejaId || !chaveEscopoCaixa) return "";
    return `${CHAVE_CAIXA_CACHE}_${igrejaId}_${chaveEscopoCaixa}`;
  }, [igrejaId, chaveEscopoCaixa]);

  const salvarCacheCaixa = useCallback(
    async (docCaixa) => {
      if (!chaveCacheCaixa || !docCaixa?.id) return;
      try {
        await AsyncStorage.setItem(chaveCacheCaixa, JSON.stringify(docCaixa));
        if (chaveStorageCaixa) {
          await AsyncStorage.setItem(chaveStorageCaixa, docCaixa.id);
        }
      } catch {}
    },
    [chaveCacheCaixa, chaveStorageCaixa]
  );

  const carregarCaixaDaIgreja = useCallback(async () => {
    if (!igrejaId) {
      setCaixaAberto(null);
      return;
    }

    const idExplicitado = String(
      sessaoQr?.caixaId ||
        params?.caixaId ||
        metaAcessoQr?.caixaId ||
        configPadraoIgreja?.caixaIdPadrao ||
        ""
    ).trim();

    let idSalvo = idExplicitado;
    let cacheCompativel = null;

    try {
      if (!idSalvo && chaveStorageCaixa) {
        idSalvo = (await AsyncStorage.getItem(chaveStorageCaixa)) || "";
      }
      if (chaveCacheCaixa) {
        const bruto = await AsyncStorage.getItem(chaveCacheCaixa);
        if (bruto) {
          const cached = JSON.parse(bruto);
          const mesmoId = !idExplicitado || cached?.id === idExplicitado;
          const mesmoNome =
            !nomeCaixaConfigurado ||
            !cached?.nomeCaixa ||
            normalizarSlugCaixa(cached.nomeCaixa) ===
              normalizarSlugCaixa(nomeCaixaConfigurado);

          if (
            cached?.igrejaId === igrejaId &&
            cached?.status === "aberto" &&
            mesmoId &&
            mesmoNome
          ) {
            cacheCompativel = cached;
            if (!idSalvo && cached?.id) {
              idSalvo = cached.id;
            }
          }
        }
      }
    } catch {}

    setCaixaAberto((prev) => {
      if (cacheCompativel) {
        const prevTotal = Number(prev?.totalGeral || 0);
        const cacheTotal = Number(cacheCompativel?.totalGeral || 0);
        if (
          prev &&
          prev.status === "aberto" &&
          prev.id === cacheCompativel.id &&
          prevTotal > cacheTotal
        ) {
          return prev;
        }
        return cacheCompativel;
      }
      if (prev && prev.status === "aberto" && prev.igrejaId === igrejaId) {
        return prev;
      }
      return null;
    });

    try {
      const remoto = await buscarCaixaAbertoQr({
        igrejaId,
        caixaIdPreferencial: idSalvo,
      });

      const remotoCompativel =
        remoto &&
        remoto.status === "aberto" &&
        (!idExplicitado || remoto.id === idExplicitado) &&
        (!nomeCaixaConfigurado ||
          !remoto.nomeCaixa ||
          normalizarSlugCaixa(remoto.nomeCaixa) ===
            normalizarSlugCaixa(nomeCaixaConfigurado));

      if (remotoCompativel) {
        setCaixaAberto((prev) => {
          const prevTotal = Number(prev?.totalGeral || 0);
          const remotoTotal = Number(remoto?.totalGeral || 0);
          if (
            prev &&
            prev.status === "aberto" &&
            prev.id === remoto.id &&
            prevTotal > remotoTotal
          ) {
            return prev;
          }
          return remoto;
        });
        await salvarCacheCaixa(remoto);
      } else {
        setCaixaAberto((prev) =>
          prev && prev.status === "aberto" && prev.igrejaId === igrejaId
            ? prev
            : null
        );
      }
    } catch {}
  }, [
    igrejaId,
    sessaoQr?.caixaId,
    params?.caixaId,
    metaAcessoQr?.caixaId,
    configPadraoIgreja?.caixaIdPadrao,
    chaveStorageCaixa,
    chaveCacheCaixa,
    nomeCaixaConfigurado,
    salvarCacheCaixa,
  ]);

  useEffect(() => {
    setCestaMap({});
    setModoPagamento(null);
    setModalCarrinhoVisivel(false);
    setNomeComprador("");
    setPayloadPixAtual("");
    carregarCaixaDaIgreja();
  }, [chaveEscopoCaixa, carregarCaixaDaIgreja]);

  const buscarProdutos = useCallback(async () => {
    if (!igrejaId) {
      setCarregandoProdutos(false);
      return;
    }
    try {
      setCarregandoProdutos(true);
      const lista = await listarProdutosQr(igrejaId);
      setProdutos(lista);
    } catch (e) {
      showAlert({
        title: "Erro ao carregar produtos",
        message: e?.message || "Não foi possível buscar os produtos da igreja.",
      });
    } finally {
      setCarregandoProdutos(false);
    }
  }, [igrejaId, showAlert]);

  useEffect(() => {
    buscarProdutos();
  }, [buscarProdutos]);

  async function onRefresh() {
    setRefreshing(true);
    await Promise.all([
      carregarConfigPadraoIgreja(),
      buscarProdutos(),
      carregarCaixaDaIgreja(),
    ]);
    setRefreshing(false);
  }

  const itensCesta = useMemo(() => Object.values(cestaMap), [cestaMap]);

  const totalCesta = useMemo(() => {
    const soma = itensCesta.reduce((acc, entry) => {
      const preco = Number(entry.produto?.preco) || 0;
      const qtd = Number(entry.quantidade) || 0;
      return acc + preco * qtd;
    }, 0);
    return Number(soma.toFixed(2));
  }, [itensCesta]);

  const totalItensCesta = useMemo(
    () => itensCesta.reduce((acc, entry) => acc + (entry.quantidade || 0), 0),
    [itensCesta]
  );

  const temValorNoCarrinho = totalCesta > 0 && itensCesta.length > 0;

  useEffect(() => {
    if (!temValorNoCarrinho && modalCarrinhoVisivel) {
      setModalCarrinhoVisivel(false);
      setModoPagamento(null);
      setPayloadPixAtual("");
    }
  }, [temValorNoCarrinho, modalCarrinhoVisivel]);

  const caixaIdAtual = caixaAberto?.id || configPadraoIgreja?.caixaIdPadrao || "";
  const nomeCaixaExibicao = nomeCaixaConfigurado || "Caixa";

  const totalCaixaAberto = useMemo(() => {
    if (!caixaAberto || caixaAberto.status !== "aberto") return 0;
    return Number((Number(caixaAberto.totalGeral) || 0).toFixed(2));
  }, [caixaAberto]);

  const totaisPorForma = useMemo(() => {
    if (!caixaAberto || caixaAberto.status !== "aberto") {
      return { especie: 0, pix: 0, depois: 0 };
    }
    return {
      especie: Number((Number(caixaAberto.totalEspecie) || 0).toFixed(2)),
      pix: Number((Number(caixaAberto.totalPix) || 0).toFixed(2)),
      depois: Number((Number(caixaAberto.totalDepois) || 0).toFixed(2)),
    };
  }, [caixaAberto]);

  const configPixCaixa = useMemo(() => {
    return {
      ...CONFIG_PIX_TESTE,
      chavePix:
        caixaAberto?.chavePix ||
        configPadraoIgreja?.chavePix ||
        sessaoQr?.chavePix ||
        params?.chavePix ||
        metaAcessoQr?.chavePix ||
        CONFIG_PIX_TESTE.chavePix,
      nomeRecebedor:
        caixaAberto?.nomeRecebedor ||
        configPadraoIgreja?.nomeRecebedor ||
        sessaoQr?.nomeRecebedor ||
        params?.nomeRecebedor ||
        metaAcessoQr?.nomeRecebedor ||
        igrejaNome ||
        CONFIG_PIX_TESTE.nomeRecebedor,
    };
  }, [
    caixaAberto?.chavePix,
    caixaAberto?.nomeRecebedor,
    configPadraoIgreja?.chavePix,
    configPadraoIgreja?.nomeRecebedor,
    sessaoQr?.chavePix,
    sessaoQr?.nomeRecebedor,
    params?.chavePix,
    params?.nomeRecebedor,
    metaAcessoQr?.chavePix,
    metaAcessoQr?.nomeRecebedor,
    igrejaNome,
  ]);

  function montarCodigoPix() {
    const txid = `QR${Date.now().toString().slice(-8)}`;
    return gerarPayloadPix({
      valor: totalCesta,
      chavePix: configPixCaixa.chavePix,
      nomeRecebedor: configPixCaixa.nomeRecebedor,
      txid,
      configPix: configPixCaixa,
    });
  }

  function adicionarNaCesta(produto) {
    if (!produto?.id) return;
    setCestaMap((prev) => {
      const atual = prev[produto.id];
      const proxQtd = (atual?.quantidade || 0) + 1;
      return {
        ...prev,
        [produto.id]: {
          produto,
          quantidade: proxQtd,
        },
      };
    });
  }

  function handleAdicionarValorAvulso() {
    const valorNum = Number(parsePrecoInput(valorAvulsoTexto).toFixed(2));
    if (!Number.isFinite(valorNum) || valorNum <= 0) {
      showAlert({
        title: "Valor inválido",
        message: "Digite um valor maior que zero para adicionar na cesta.",
      });
      return;
    }

    const chaveAvulsa = `${ID_ITEM_AVULSO}_${valorNum.toFixed(2)}`;
    const itemAvulso = {
      id: chaveAvulsa,
      nome: `Avulso (${formatarMoedaBr(valorNum)})`,
      preco: valorNum,
      avulso: true,
    };

    adicionarNaCesta(itemAvulso);
    setValorAvulsoTexto("");
    Keyboard.dismiss();
  }

  function alterarQuantidade(produtoId, delta) {
    setCestaMap((prev) => {
      const atual = prev[produtoId];
      if (!atual) return prev;
      const proxQtd = atual.quantidade + delta;
      if (proxQtd <= 0) {
        const copia = { ...prev };
        delete copia[produtoId];
        return copia;
      }
      return {
        ...prev,
        [produtoId]: {
          ...atual,
          quantidade: proxQtd,
        },
      };
    });
  }

  function limparCesta() {
    Keyboard.dismiss();
    setCestaMap({});
    setModoPagamento(null);
    setModalCarrinhoVisivel(false);
    setNomeComprador("");
    setPayloadPixAtual("");
  }

  function fecharModalCarrinho() {
    Keyboard.dismiss();
    setModalCarrinhoVisivel(false);
    setModoPagamento(null);
    setPayloadPixAtual("");
  }

  function validarCestaPreenchida() {
    if (!temValorNoCarrinho) {
      showAlert({
        title: "Cesta vazia",
        message: "Selecione ao menos um produto ou informe um valor avulso.",
      });
      return false;
    }
    return true;
  }

  function handleSelecionarEspecie() {
    if (!validarCestaPreenchida()) return;
    Keyboard.dismiss();
    setModoPagamento("especie");
    setModalCarrinhoVisivel(true);
  }

  function handleSelecionarQrPix() {
    if (!validarCestaPreenchida()) return;
    Keyboard.dismiss();

    try {
      const codigoPix = montarCodigoPix();
      setPayloadPixAtual(codigoPix);
      setModoPagamento("pix");
      setModalCarrinhoVisivel(true);
    } catch (e) {
      showAlert({
        title: "Erro no Pix",
        message: e?.message || "Não foi possível montar o QR Code Pix.",
      });
    }
  }

  function handleSelecionarDepois() {
    if (!validarCestaPreenchida()) return;
    setModoPagamento("depois");
    setModalCarrinhoVisivel(true);
    setTimeout(() => {
      compradorInputRef.current?.focus();
    }, 140);
  }

  async function confirmarFechamentoVenda(formaPagamento) {
    if (finalizandoVenda) return;

    const compradorTrim = nomeComprador.trim();
    if (formaPagamento === "depois" && !compradorTrim) {
      showAlert({
        title: "Nome obrigatório",
        message:
          "Digite o nome de quem vai pagar depois para fechar o registro.",
      });
      return;
    }

    try {
      setFinalizandoVenda(true);
      Keyboard.dismiss();

      const itensNormalizados = itensCesta.map((entry) => ({
        ...entry,
        produto: entry.produto?.avulso
          ? {
              ...entry.produto,
              id: "avulso",
              nome: "Valor avulso",
            }
          : entry.produto,
      }));

      const idExplicitado = String(
        sessaoQr?.caixaId ||
          params?.caixaId ||
          metaAcessoQr?.caixaId ||
          configPadraoIgreja?.caixaIdPadrao ||
          ""
      ).trim();

      const caixaGarantido =
        caixaAberto && caixaAberto.status === "aberto"
          ? caixaAberto
          : await obterOuCriarCaixaAberto({
              igrejaId,
              igrejaNome,
              qrId,
              caixaIdPreferencial:
                idExplicitado || caixaIdAtual || gerarIdCaixaQr(igrejaId),
            });

      const resultado = await registrarVendaNoCaixaQr({
        igrejaId,
        igrejaNome,
        qrId,
        caixaId: caixaGarantido?.id || "",
        itensCesta: itensNormalizados,
        total: totalCesta,
        formaPagamento,
        nomeComprador: formaPagamento === "depois" ? compradorTrim : "",
      });

      const baseAnterior = caixaAberto || caixaGarantido || {};
      const totalAnterior = Number(baseAnterior.totalGeral || 0);
      const caixaRetornado = resultado?.caixa;
      const totalRetornado = Number(caixaRetornado?.totalGeral || 0);

      const caixaAtualizado =
        caixaRetornado && totalRetornado > totalAnterior
          ? { ...caixaRetornado, status: "aberto" }
          : {
              ...baseAnterior,
              ...(caixaRetornado || {}),
              id: caixaRetornado?.id || caixaGarantido?.id || baseAnterior.id,
              status: "aberto",
              totalEspecie: Number(
                (
                  Number(baseAnterior.totalEspecie || 0) +
                  (formaPagamento === "especie" ? totalCesta : 0)
                ).toFixed(2)
              ),
              totalPix: Number(
                (
                  Number(baseAnterior.totalPix || 0) +
                  (formaPagamento === "pix" ? totalCesta : 0)
                ).toFixed(2)
              ),
              totalDepois: Number(
                (
                  Number(baseAnterior.totalDepois || 0) +
                  (formaPagamento === "depois" ? totalCesta : 0)
                ).toFixed(2)
              ),
              totalGeral: Number((totalAnterior + totalCesta).toFixed(2)),
            };

      if (caixaAtualizado?.id) {
        setCaixaAberto(caixaAtualizado);
        await salvarCacheCaixa(caixaAtualizado);
      }

      setCestaMap({});
      setModoPagamento(null);
      setModalCarrinhoVisivel(false);
      setNomeComprador("");
      setPayloadPixAtual("");

      showAlert({
        title: "Conta fechada",
        message: `Registro de ${formatarMoedaBr(totalCesta)} (${
          formaPagamento === "pix"
            ? "PIX"
            : formaPagamento === "depois"
            ? `Pagar Depois · ${compradorTrim}`
            : "Espécie"
        }) adicionado ao ${nomeCaixaExibicao}.`,
      });
    } catch (e) {
      showAlert({
        title: "Erro ao fechar conta",
        message: e?.message || "Não foi possível gravar o registro.",
      });
    } finally {
      setFinalizandoVenda(false);
    }
  }

  const corModoAtivo =
    modoPagamento === "especie"
      ? entrada
      : modoPagamento === "pix"
      ? principal
      : modoPagamento === "depois"
      ? negativo
      : principal;

  const deslocamentoTeclado =
    modalCarrinhoVisivel && modoPagamento === "depois" && alturaTeclado > 0
      ? Math.max(alturaTeclado - (insets.bottom || 0), 0)
      : 0;

  const dadosLista = tipoConteudo === "produtos" ? produtos : [];

  const cabecalhoRolavel = useMemo(
    () => (
      <View style={styles.cabecalhoStack}>
        <View style={[styles.resumoCestaBox, { backgroundColor: cardBg }]}>
          <View style={styles.resumoCestaTopo}>
            <View style={styles.resumoCestaInfo}>
              <AppText
                variant="regular"
                style={[styles.cestaIdLabel, { color: muted }]}
                numberOfLines={1}
              >
                {nomeCaixaConfigurado || "Caixa"}
              </AppText>
              <AppText
                variant="bold"
                style={[
                  styles.totalRegistrosValor,
                  {
                    color: colors.text,
                    backgroundColor: valoresOcultos
                      ? ocultoBg
                      : "transparent",
                  },
                ]}
              >
                {exibirValor(totalCaixaAberto)}
              </AppText>
            </View>

            <TouchableOpacity
              onPress={alternarOcultarValores}
              style={[styles.btnIconeCaixa, { backgroundColor: softBg }]}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.75}
            >
              <Ionicons
                name={valoresOcultos ? "eye-off-outline" : "eye-outline"}
                size={18}
                color={colors.text}
              />
            </TouchableOpacity>
          </View>

          <View style={[styles.subtotaisRow, { borderTopColor: borderSubtle }]}>
            <View style={styles.subtotalCol}>
              <AppText
                variant="regular"
                style={[styles.subtotalLabel, { color: muted }]}
              >
                Espécie
              </AppText>
              <AppText
                variant="medium"
                style={[
                  styles.subtotalValor,
                  {
                    color: colors.text,
                    backgroundColor: valoresOcultos
                      ? ocultoBg
                      : "transparent",
                  },
                ]}
              >
                {exibirValor(totaisPorForma.especie)}
              </AppText>
            </View>

            <View style={styles.subtotalCol}>
              <AppText
                variant="regular"
                style={[styles.subtotalLabel, { color: muted }]}
              >
                PIX
              </AppText>
              <AppText
                variant="medium"
                style={[
                  styles.subtotalValor,
                  {
                    color: colors.text,
                    backgroundColor: valoresOcultos
                      ? ocultoBg
                      : "transparent",
                  },
                ]}
              >
                {exibirValor(totaisPorForma.pix)}
              </AppText>
            </View>

            <View style={styles.subtotalCol}>
              <AppText
                variant="regular"
                style={[styles.subtotalLabel, { color: muted }]}
              >
                Depois
              </AppText>
              <AppText
                variant="medium"
                style={[
                  styles.subtotalValor,
                  {
                    color: colors.text,
                    backgroundColor: valoresOcultos
                      ? ocultoBg
                      : "transparent",
                  },
                ]}
              >
                {exibirValor(totaisPorForma.depois)}
              </AppText>
            </View>
          </View>
        </View>

        <View style={[styles.seletorModoBox, { backgroundColor: cardBg }]}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setTipoConteudo("avulso")}
            style={[
              styles.seletorModoBtn,
              tipoConteudo === "avulso" && { backgroundColor: principal },
            ]}
          >
            <Ionicons
              name="pricetag-outline"
              size={15}
              color={tipoConteudo === "avulso" ? textoSobreCor : muted}
            />
            <AppText
              variant="medium"
              style={[
                styles.seletorModoTexto,
                { color: tipoConteudo === "avulso" ? textoSobreCor : muted },
              ]}
            >
              Avulso
            </AppText>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setTipoConteudo("produtos")}
            style={[
              styles.seletorModoBtn,
              tipoConteudo === "produtos" && { backgroundColor: principal },
            ]}
          >
            <Ionicons
              name="cube-outline"
              size={15}
              color={tipoConteudo === "produtos" ? textoSobreCor : muted}
            />
            <AppText
              variant="medium"
              style={[
                styles.seletorModoTexto,
                { color: tipoConteudo === "produtos" ? textoSobreCor : muted },
              ]}
            >
              Produtos
            </AppText>
          </TouchableOpacity>
        </View>

        {tipoConteudo === "avulso" && (
          <View style={[styles.avulsoCard, { backgroundColor: cardBg }]}>
            <AppTextInput
              ref={avulsoInputRef}
              label="Valor avulso (R$)"
              value={valorAvulsoTexto}
              onChangeText={setValorAvulsoTexto}
              placeholder="0,00"
              placeholderTextColor={muted}
              keyboardType="decimal-pad"
              returnKeyType="done"
              onSubmitEditing={handleAdicionarValorAvulso}
              containerStyle={[
                styles.avulsoAppInput,
                { backgroundColor: campoBg },
              ]}
            />

            <TouchableOpacity
              style={[styles.btnAdicionarAvulso, { backgroundColor: principal }]}
              onPress={handleAdicionarValorAvulso}
              activeOpacity={0.85}
            >
              <Ionicons name="add" size={17} color={textoSobreCor} />
              <AppText
                variant="bold"
                style={[styles.btnAvulsoTexto, { color: textoSobreCor }]}
              >
                Adicionar à cesta
              </AppText>
            </TouchableOpacity>
          </View>
        )}
      </View>
    ),
    [
      cardBg,
      softBg,
      principal,
      nomeCaixaConfigurado,
      muted,
      colors.text,
      valoresOcultos,
      ocultoBg,
      exibirValor,
      totalCaixaAberto,
      borderSubtle,
      totaisPorForma.especie,
      totaisPorForma.pix,
      totaisPorForma.depois,
      tipoConteudo,
      textoSobreCor,
      valorAvulsoTexto,
      campoBg,
    ]
  );

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.cestaContainer}>
        {tipoConteudo === "produtos" &&
        carregandoProdutos &&
        produtos.length === 0 ? (
          <View style={styles.centroCarregando}>
            <ActivityIndicator size="large" color={principal} />
          </View>
        ) : (
          <FlatList
            ref={listaRef}
            data={dadosLista}
            keyExtractor={(item) => item.id}
            ListHeaderComponent={cabecalhoRolavel}
            contentContainerStyle={[
              styles.listaContent,
              { paddingBottom: 20 },
            ]}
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
            ListEmptyComponent={
              tipoConteudo === "produtos" ? (
                <View style={[styles.emptyCard, { backgroundColor: cardBg }]}>
                  <View
                    style={[styles.emptyIconBadge, { backgroundColor: softBg }]}
                  >
                    <Ionicons name="cube-outline" size={24} color={principal} />
                  </View>
                  <AppText
                    variant="bold"
                    style={[styles.emptyTitulo, { color: colors.text }]}
                  >
                    Nenhum produto cadastrado
                  </AppText>
                  <AppText
                    variant="regular"
                    style={[styles.emptySub, { color: muted }]}
                  >
                    Cadastre itens em Configurar Vendas ou alterne para Avulso.
                  </AppText>
                </View>
              ) : null
            }
            renderItem={({ item }) => {
              const qtdNaCesta = cestaMap[item.id]?.quantidade || 0;
              const selecionado = qtdNaCesta > 0;

              return (
                <TouchableOpacity
                  style={[
                    styles.produtoCardLinha,
                    { backgroundColor: cardBg },
                  ]}
                  onPress={() => adicionarNaCesta(item)}
                  activeOpacity={0.8}
                >
                  <View
                    style={[
                      styles.produtoIconCircle,
                      { backgroundColor: softBg },
                    ]}
                  >
                    <Ionicons
                      name="cube-outline"
                      size={17}
                      color={selecionado ? principal : colors.text}
                    />
                  </View>

                  <View style={styles.produtoInfoLinha}>
                    <AppText
                      variant="medium"
                      style={[styles.produtoNomeLinha, { color: colors.text }]}
                      numberOfLines={1}
                    >
                      {item.nome}
                    </AppText>

                    <AppText
                      variant="bold"
                      style={[
                        styles.produtoPrecoLinha,
                        { color: selecionado ? principal : muted },
                      ]}
                      numberOfLines={1}
                    >
                      {formatarMoedaBr(item.preco)}
                    </AppText>
                  </View>

                  {selecionado ? (
                    <View style={styles.controleQtdCard}>
                      <TouchableOpacity
                        onPress={() => alterarQuantidade(item.id, -1)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 6 }}
                        style={[
                          styles.btnMenosCard,
                          { backgroundColor: softBg },
                        ]}
                        activeOpacity={0.75}
                      >
                        <Ionicons
                          name="remove"
                          size={14}
                          color={colors.text}
                        />
                      </TouchableOpacity>

                      <View
                        style={[
                          styles.badgeQtd,
                          { backgroundColor: principal },
                        ]}
                      >
                        <AppText
                          variant="bold"
                          style={[
                            styles.badgeQtdTexto,
                            { color: textoSobreCor },
                          ]}
                        >
                          {qtdNaCesta}x
                        </AppText>
                      </View>
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.produtoAddIcon,
                        { backgroundColor: softBg },
                      ]}
                    >
                      <Ionicons name="add" size={16} color={muted} />
                    </View>
                  )}
                </TouchableOpacity>
              );
            }}
          />
        )}

        <View
          style={[
            styles.painelCestaBase,
            {
              backgroundColor: cardBg,
              paddingBottom: 8,
            },
          ]}
        >
          <View style={styles.linhaTotal}>
            <View>
              <AppText
                variant="regular"
                style={[styles.labelTotal, { color: muted }]}
              >
                Total da compra
              </AppText>
              <AppText
                variant="bold"
                style={[styles.valorTotal, { color: colors.text }]}
              >
                {formatarMoedaBr(totalCesta)}
              </AppText>
            </View>

            <View style={styles.resumoDireita}>
              {itensCesta.length > 0 && (
                <TouchableOpacity
                  onPress={limparCesta}
                  style={[styles.btnLimparCesta, { backgroundColor: softBg }]}
                  activeOpacity={0.75}
                >
                  <Ionicons name="trash-outline" size={13} color={muted} />
                  <AppText
                    variant="medium"
                    style={[styles.textoLimpar, { color: muted }]}
                  >
                    Limpar
                  </AppText>
                </TouchableOpacity>
              )}

              <View style={[styles.qtdBadge, { backgroundColor: softBg }]}>
                <Ionicons
                  name="bag-handle-outline"
                  size={14}
                  color={principal}
                />
                <AppText
                  variant="medium"
                  style={[styles.qtdResumo, { color: colors.text }]}
                >
                  {totalItensCesta} {totalItensCesta === 1 ? "item" : "itens"}
                </AppText>
              </View>
            </View>
          </View>

          <View style={styles.acoesPagamentoRow}>
            <TouchableOpacity
              style={[
                styles.btnPagamento,
                {
                  backgroundColor: softBg,
                  borderColor: borderSubtle,
                },
              ]}
              onPress={handleSelecionarEspecie}
              disabled={finalizandoVenda}
              activeOpacity={0.8}
            >
              <Ionicons name="cash-outline" size={18} color={colors.text} />
              <AppText
                variant="medium"
                style={[styles.btnPagamentoTexto, { color: colors.text }]}
              >
                Espécie
              </AppText>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.btnPagamento,
                {
                  backgroundColor: softBg,
                  borderColor: borderSubtle,
                },
              ]}
              onPress={handleSelecionarQrPix}
              disabled={finalizandoVenda}
              activeOpacity={0.85}
            >
              <Ionicons name="qr-code-outline" size={18} color={colors.text} />
              <AppText
                variant="medium"
                style={[styles.btnPagamentoTexto, { color: colors.text }]}
              >
                PIX
              </AppText>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.btnPagamento,
                {
                  backgroundColor: softBg,
                  borderColor: borderSubtle,
                },
              ]}
              onPress={handleSelecionarDepois}
              disabled={finalizandoVenda}
              activeOpacity={0.8}
            >
              <Ionicons name="time-outline" size={18} color={colors.text} />
              <AppText
                variant="medium"
                style={[styles.btnPagamentoTexto, { color: colors.text }]}
              >
                Depois
              </AppText>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <Modal
        visible={modalCarrinhoVisivel && temValorNoCarrinho}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={fecharModalCarrinho}
      >
        <View style={styles.modalBackdropEscuro}>
          <TouchableWithoutFeedback onPress={fecharModalCarrinho}>
            <View style={styles.modalBackdropToque} />
          </TouchableWithoutFeedback>

          <View
            style={[
              styles.painelCestaModal,
              {
                backgroundColor: cardBg,
                marginBottom: deslocamentoTeclado,
                paddingBottom: Math.max(insets.bottom, 12) + 10,
              },
            ]}
          >
            <View
              style={[styles.modalHandle, { backgroundColor: borderSubtle }]}
            />

            <View style={styles.modalHeaderRow}>
              <TouchableOpacity
                onPress={fecharModalCarrinho}
                style={[styles.btnFecharModal, { backgroundColor: softBg }]}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                activeOpacity={0.75}
              >
                <Ionicons name="close" size={17} color={colors.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalResumoCard}>
              <View>
                <AppText
                  variant="regular"
                  style={[styles.labelTotal, { color: muted }]}
                >
                  Total da compra
                </AppText>
                <AppText
                  variant="bold"
                  style={[styles.valorTotal, { color: colors.text }]}
                >
                  {formatarMoedaBr(totalCesta)}
                </AppText>
              </View>

              <View style={styles.resumoDireita}>
                {itensCesta.length > 0 && (
                  <TouchableOpacity
                    onPress={limparCesta}
                    style={[styles.btnLimparCesta, { backgroundColor: softBg }]}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="trash-outline" size={13} color={muted} />
                    <AppText
                      variant="medium"
                      style={[styles.textoLimpar, { color: muted }]}
                    >
                      Limpar
                    </AppText>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {modoPagamento === "especie" && (
              <TouchableOpacity
                style={[
                  styles.btnConfirmarAcao,
                  { backgroundColor: entrada },
                ]}
                onPress={() => confirmarFechamentoVenda("especie")}
                disabled={finalizandoVenda}
                activeOpacity={0.85}
              >
                {finalizandoVenda ? (
                  <ActivityIndicator color={textoSobreCor} />
                ) : (
                  <View style={styles.btnConfirmarConteudo}>
                    <Ionicons
                      name="checkmark-circle-outline"
                      size={18}
                      color={textoSobreCor}
                    />
                    <AppText
                      variant="bold"
                      style={[
                        styles.btnConfirmarTexto,
                        { color: textoSobreCor },
                      ]}
                    >
                      Confirmar espécie
                    </AppText>
                  </View>
                )}
              </TouchableOpacity>
            )}

            {modoPagamento === "pix" && (
              <View style={styles.blocoPixDestaque}>
                <View
                  style={[
                    styles.qrBoxModal,
                    { backgroundColor: "#ffffff", borderColor: borderSubtle },
                  ]}
                >
                  {!!payloadPixAtual && (
                    <QRCode value={payloadPixAtual} size={248} />
                  )}
                </View>

                <View
                  style={[
                    styles.orientacaoPixBox,
                    { backgroundColor: campoBg, borderColor: borderSubtle },
                  ]}
                >
                  <Ionicons
                    name="phone-portrait-outline"
                    size={18}
                    color={principal}
                  />
                  <AppText
                    variant="medium"
                    style={[styles.orientacaoPixTexto, { color: colors.text }]}
                  >
                    Peça para o cliente abrir o app do banco e escanear o QR Code.
                  </AppText>
                </View>

                <TouchableOpacity
                  style={[
                    styles.btnConfirmarAcao,
                    { backgroundColor: principal },
                  ]}
                  onPress={() => confirmarFechamentoVenda("pix")}
                  disabled={finalizandoVenda}
                  activeOpacity={0.85}
                >
                  {finalizandoVenda ? (
                    <ActivityIndicator color={textoSobreCor} />
                  ) : (
                    <View style={styles.btnConfirmarConteudo}>
                      <Ionicons
                        name="checkmark-circle-outline"
                        size={18}
                        color={textoSobreCor}
                      />
                      <AppText
                        variant="bold"
                        style={[
                          styles.btnConfirmarTexto,
                          { color: textoSobreCor },
                        ]}
                      >
                        Confirmar transferência
                      </AppText>
                    </View>
                  )}
                </TouchableOpacity>
              </View>
            )}

            {modoPagamento === "depois" && (
              <View style={styles.blocoDepoisDestaque}>
                <View
                  style={[
                    styles.compradorCampoBox,
                    { backgroundColor: campoBg, borderColor: borderSubtle },
                  ]}
                >
                  <Ionicons name="person-outline" size={18} color={negativo} />
                  <TextInput
                    ref={compradorInputRef}
                    value={nomeComprador}
                    onChangeText={setNomeComprador}
                    onFocus={rolarListaParaTopo}
                    placeholder="Nome de quem vai pagar depois"
                    placeholderTextColor={muted}
                    returnKeyType="done"
                    onSubmitEditing={() => Keyboard.dismiss()}
                    style={[styles.inputComprador, { color: colors.text }]}
                  />
                  {!!nomeComprador && (
                    <TouchableOpacity
                      onPress={() => setNomeComprador("")}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      activeOpacity={0.75}
                    >
                      <Ionicons name="close-circle" size={18} color={muted} />
                    </TouchableOpacity>
                  )}
                </View>

                <TouchableOpacity
                  style={[
                    styles.btnConfirmarAcao,
                    { backgroundColor: corModoAtivo },
                  ]}
                  onPress={() => confirmarFechamentoVenda("depois")}
                  disabled={finalizandoVenda}
                  activeOpacity={0.85}
                >
                  {finalizandoVenda ? (
                    <ActivityIndicator color={textoSobreCor} />
                  ) : (
                    <View style={styles.btnConfirmarConteudo}>
                      <Ionicons
                        name="checkmark-circle-outline"
                        size={18}
                        color={textoSobreCor}
                      />
                      <AppText
                        variant="bold"
                        style={[
                          styles.btnConfirmarTexto,
                          { color: textoSobreCor },
                        ]}
                      >
                        Confirmar pagar depois
                      </AppText>
                    </View>
                  )}
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.acoesPagamentoRow}>
              <TouchableOpacity
                style={[
                  styles.btnPagamento,
                  {
                    backgroundColor:
                      modoPagamento === "especie" ? entrada : softBg,
                    borderColor:
                      modoPagamento === "especie" ? entrada : borderSubtle,
                  },
                ]}
                onPress={handleSelecionarEspecie}
                disabled={finalizandoVenda}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="cash-outline"
                  size={18}
                  color={modoPagamento === "especie" ? textoSobreCor : colors.text}
                />
                <AppText
                  variant="medium"
                  style={[
                    styles.btnPagamentoTexto,
                    {
                      color:
                        modoPagamento === "especie" ? textoSobreCor : colors.text,
                    },
                  ]}
                >
                  Espécie
                </AppText>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.btnPagamento,
                  {
                    backgroundColor:
                      modoPagamento === "pix" ? principal : softBg,
                    borderColor:
                      modoPagamento === "pix" ? principal : borderSubtle,
                  },
                ]}
                onPress={handleSelecionarQrPix}
                disabled={finalizandoVenda}
                activeOpacity={0.85}
              >
                <Ionicons
                  name="qr-code-outline"
                  size={18}
                  color={modoPagamento === "pix" ? textoSobreCor : colors.text}
                />
                <AppText
                  variant="medium"
                  style={[
                    styles.btnPagamentoTexto,
                    {
                      color:
                        modoPagamento === "pix" ? textoSobreCor : colors.text,
                    },
                  ]}
                >
                  PIX
                </AppText>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.btnPagamento,
                  {
                    backgroundColor:
                      modoPagamento === "depois" ? negativo : softBg,
                    borderColor:
                      modoPagamento === "depois" ? negativo : borderSubtle,
                  },
                ]}
                onPress={handleSelecionarDepois}
                disabled={finalizandoVenda}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="time-outline"
                  size={18}
                  color={modoPagamento === "depois" ? textoSobreCor : colors.text}
                />
                <AppText
                  variant="medium"
                  style={[
                    styles.btnPagamentoTexto,
                    {
                      color:
                        modoPagamento === "depois" ? textoSobreCor : colors.text,
                    },
                  ]}
                >
                  Depois
                </AppText>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  cestaContainer: { flex: 1 },
  cabecalhoStack: {
    gap: 10,
    marginBottom: 10,
  },
  modalBackdropEscuro: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.65)",
    justifyContent: "flex-end",
  },
  modalBackdropToque: {
    flex: 1,
  },
  resumoCestaBox: {
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  resumoCestaTopo: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  resumoCestaInfo: {
    flex: 1,
    minWidth: 0,
  },
  cestaIdLabel: {
    fontSize: 11.5,
  },
  totalRegistrosValor: {
    fontSize: 19,
    letterSpacing: -0.3,
    paddingHorizontal: 4,
    borderRadius: 6,
    overflow: "hidden",
    alignSelf: "flex-start",
    marginTop: 1,
  },
  btnIconeCaixa: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  subtotaisRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 10,
    paddingTop: 9,
    gap: 8,
  },
  subtotalCol: {
    alignItems: "center",
  },
  subtotalLabel: {
    fontSize: 11,
  },
  subtotalValor: {
    fontSize: 12.5,
    marginTop: 2,
    paddingHorizontal: 4,
    borderRadius: 5,
    overflow: "hidden",
  },
  seletorModoBox: {
    flexDirection: "row",
    borderRadius: 14,
    padding: 4,
    gap: 6,
  },
  seletorModoBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  seletorModoTexto: {
    fontSize: 13,
  },
  avulsoCard: {
    borderRadius: 16,
    padding: 12,
    gap: 10,
  },
  avulsoAppInput: {
    marginBottom: 0,
  },
  btnAdicionarAvulso: {
    height: 42,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  btnAvulsoTexto: {
    fontSize: 13.5,
  },
  centroCarregando: { flex: 1, justifyContent: "center", alignItems: "center" },
  listaContent: { paddingHorizontal: 14, paddingTop: 10, gap: 8 },
  produtoCardLinha: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 10,
  },
  produtoIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  produtoInfoLinha: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  produtoNomeLinha: {
    fontSize: 14,
    lineHeight: 18,
  },
  produtoPrecoLinha: {
    fontSize: 13,
    letterSpacing: -0.2,
  },
  controleQtdCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  btnMenosCard: {
    width: 26,
    height: 26,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  produtoAddIcon: {
    width: 26,
    height: 26,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeQtd: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  badgeQtdTexto: { fontSize: 11.5 },
  emptyCard: {
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
    gap: 6,
    marginTop: 4,
  },
  emptyIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  emptyTitulo: { fontSize: 15 },
  emptySub: { fontSize: 12.5, textAlign: "center", lineHeight: 17 },
  painelCestaBase: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 8,
  },
  painelCestaModal: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 14,
    paddingTop: 8,
    gap: 10,
  },
  modalHandle: {
    width: 36,
    height: 4,
    borderRadius: 999,
    alignSelf: "center",
    marginBottom: 2,
  },
  modalHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
  },
  btnFecharModal: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  modalResumoCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 14,
    gap: 8,
  },
  resumoDireita: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  btnLimparCesta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    justifyContent: "center",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  textoLimpar: { fontSize: 12 },
  blocoPixDestaque: {
    width: "100%",
    gap: 12,
    alignItems: "center",
  },
  qrBoxModal: {
    padding: 16,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  orientacaoPixBox: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  orientacaoPixTexto: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  blocoDepoisDestaque: {
    width: "100%",
    gap: 10,
  },
  compradorCampoBox: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 46,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
  },
  inputComprador: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 10,
  },
  btnConfirmarAcao: {
    width: "100%",
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  btnConfirmarConteudo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  btnConfirmarTexto: {
    fontSize: 13.5,
  },
  linhaTotal: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 2,
  },
  labelTotal: { fontSize: 11.5 },
  valorTotal: { fontSize: 20, letterSpacing: -0.3, marginTop: 1 },
  qtdBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  qtdResumo: { fontSize: 12 },
  acoesPagamentoRow: {
    flexDirection: "row",
    gap: 8,
  },
  btnPagamento: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  btnPagamentoTexto: {
    fontSize: 12.5,
  },
});