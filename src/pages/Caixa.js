// src/pages/PaginaQr.js
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Animated,
  Modal,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useNavigation, useRoute, useTheme } from "@react-navigation/native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "../firebaseConnection";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import SwipeCard from "../componentes/SwipeCard";
import { useAppAlert } from "../context/AlertContext";
import { useAuth } from "../context/AuthContext";
import { useIgreja } from "../context/IgrejaContext";
import {
  buscarCaixaAbertoQr,
  buscarDocumentoCaixaQrPorId,
  caixaPossuiLancamentos,
  carregarConfigCaixaQr,
  CONFIG_PIX_TESTE,
  excluirLancamentoHistoricoCaixaQr,
  extrairLancamentosCamposCaixa,
  fecharVendaCaixaQr,
  formatarDataHoraRegistro,
  formatarMoedaBr,
  gerarPayloadPix,
  gerarQrConvidadoCaixa,
  lerCacheCaixaQr,
  limparCacheCaixaQr,
  listarProdutosQr,
  montarChavesEscopoCaixa,
  normalizarSlugCaixa,
  parsePrecoInput,
  removerItemDeColecao,
  resumirItensRegistro,
  salvarCacheCaixaQr,
  somarListaLancamentos,
} from "../services/caixaService";

const ID_ITEM_AVULSO = "__valor_avulso__";
const ID_ITEM_PAGAMENTO_DEPOIS = "__pagamento_depois__";
const NOME_CAIXA_PADRAO = "Caixa Vendas";
const CHAVES_SESSAO_QR = [
  "@tig_sessao_qr_v1",
  "@tig_sessao_qr",
  "@qr_sessao",
  "sessaoQr",
];

function useRouteSeguro() {
  try {
    return useRoute();
  } catch {
    return null;
  }
}

function useNavigationSeguro() {
  try {
    return useNavigation();
  } catch {
    return null;
  }
}

export default function Caixa(props = {}) {
  const { colors, dark } = useTheme();
  const route = useRouteSeguro();
  const navigation = useNavigationSeguro();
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

  const [tipoConteudo, setTipoConteudo] = useState("produtos");
  const [produtos, setProdutos] = useState([]);
  const [carregandoProdutos, setCarregandoProdutos] = useState(true);
  const [docCaixaQrHistorico, setDocCaixaQrHistorico] = useState(null);
  const [carregandoHistorico, setCarregandoHistorico] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [historicoAbertoId, setHistoricoAbertoId] = useState(null);
  const [excluindoId, setExcluindoId] = useState(null);

  const [caixaAberto, setCaixaAberto] = useState(null);
  const [totalCaixaOculto, setTotalCaixaOculto] = useState(false);
  const [totaisExpandidos, setTotaisExpandidos] = useState(false);
  const animTotais = useRef(new Animated.Value(0)).current;

  const [formaSelecionada, setFormaSelecionada] = useState(null);
  const [valorAvulsoTexto, setValorAvulsoTexto] = useState("");
  const [cestaMap, setCestaMap] = useState({});
  const [pagamentoDepoisPendente, setPagamentoDepoisPendente] = useState(null);
  const [nomeComprador, setNomeComprador] = useState("");
  const [avisoCompradorDepois, setAvisoCompradorDepois] = useState(false);
  const [finalizandoVenda, setFinalizandoVenda] = useState(false);
  const [saindoConvidado, setSaindoConvidado] = useState(false);

  const [modalQrVisivel, setModalQrVisivel] = useState(false);
  const [gerandoQrConvidado, setGerandoQrConvidado] = useState(false);
  const [qrConvidado, setQrConvidado] = useState(null);

  const principal = colors.principal || colors.primary || "#65C556";
  const entrada = "#10B981";
  const negativo = "#EF4444";
  const pixCor = "#F59E0B";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const cardBg = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const bg = colors.background;
  const softBg = colors.suave || (dark ? "#2a2c30" : "#f4f5f7");
  const borderSubtle = colors.border || (dark ? "#3a3a3a" : "#ececec");
  const ocultoBg = colors.oculto || softBg;
  const placeholder = dark ? "#656565ff" : "#b7babcff";
  const campoBg = dark ? "#24272c" : "#fcfdfd";
  const btnDepoisInativoBg = dark ? "#2b2e35" : "#f5f7f8";
  const textoSobreCor = "#ffffff";

  useEffect(() => {
    Animated.spring(animTotais, {
      toValue: totaisExpandidos ? 1 : 0,
      friction: 8,
      tension: 110,
      useNativeDriver: false,
    }).start();
  }, [totaisExpandidos, animTotais]);

  const alternarTotaisExpandidos = useCallback(() => {
    setTotaisExpandidos((prev) => !prev);
  }, []);

  const limparVendaAtual = useCallback(() => {
    setCestaMap({});
    setPagamentoDepoisPendente(null);
    setFormaSelecionada(null);
    setNomeComprador("");
    setAvisoCompradorDepois(false);
  }, []);

  const nomeCaixaConfigurado = NOME_CAIXA_PADRAO;
  const nomeCaixaExibicao = NOME_CAIXA_PADRAO;

  useEffect(() => {
    const candidata =
      props?.sessaoQr || params?.sessaoQr || auth?.sessaoQr || null;
    if (
      candidata &&
      (candidata.igrejaId !== sessaoQr?.igrejaId ||
        candidata.qrId !== sessaoQr?.qrId ||
        candidata.caixaId !== sessaoQr?.caixaId ||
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
    sessaoQr?.chavePix,
    sessaoQr?.nomeRecebedor,
  ]);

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

  const ehConvidadoQr = useMemo(() => {
    const temUsuarioPadrao = Boolean(auth?.user?.uid || auth?.user?.id);
    const temAcessoQr = Boolean(
      qrId ||
        sessaoQr?.qrId ||
        metaAcessoQr?.qrId ||
        params?.modoConvidado ||
        props?.modoConvidado
    );
    return !temUsuarioPadrao && temAcessoQr;
  }, [
    auth?.user?.uid,
    auth?.user?.id,
    qrId,
    sessaoQr?.qrId,
    metaAcessoQr?.qrId,
    params?.modoConvidado,
    props?.modoConvidado,
  ]);

  const deslogarConvidado = useCallback(async () => {
    if (saindoConvidado) return;
    try {
      setSaindoConvidado(true);
      await Promise.all(
        CHAVES_SESSAO_QR.map(async (chave) => {
          try {
            await AsyncStorage.removeItem(chave);
          } catch {}
        })
      );

      setSessaoQr(null);
      setMetaAcessoQr(null);
      setQrConvidado(null);
      setCaixaAberto(null);
      setDocCaixaQrHistorico(null);
      limparVendaAtual();

      const acaoLogout =
        auth?.sairQr ||
        auth?.encerrarSessaoQr ||
        auth?.logoutQr ||
        auth?.limparSessaoQr ||
        auth?.sair ||
        auth?.signOut ||
        auth?.logout ||
        igrejaCtx?.sairQr ||
        igrejaCtx?.limparSessaoQr ||
        null;

      if (typeof acaoLogout === "function") {
        await acaoLogout();
      }
    } catch (e) {
      showAlert({
        title: "Erro ao sair",
        message: e?.message || "Não foi possível encerrar a sessão convidado.",
      });
    } finally {
      setSaindoConvidado(false);
    }
  }, [saindoConvidado, limparVendaAtual, auth, igrejaCtx, showAlert]);

  const irParaConfigurarCaixa = useCallback(() => {
    if (!navigation?.navigate) return;
    const payloadRota = {
      sessaoQr,
      igrejaId,
      igrejaNome,
      qrId,
    };
    try {
      navigation.navigate("CriarProdutosVenda", payloadRota);
    } catch {}
  }, [navigation, sessaoQr, igrejaId, igrejaNome, qrId]);

  const idExplicitado = String(
    sessaoQr?.caixaId ||
      params?.caixaId ||
      metaAcessoQr?.caixaId ||
      configPadraoIgreja?.caixaIdPadrao ||
      ""
  ).trim();

  const carregarConfigPadraoIgreja = useCallback(async () => {
    if (!igrejaId) {
      setConfigPadraoIgreja(null);
      setMetaAcessoQr(null);
      return null;
    }

    const { configPadrao, metaAcesso } = await carregarConfigCaixaQr(
      igrejaId,
      qrId
    );
    if (configPadrao) setConfigPadraoIgreja(configPadrao);
    setMetaAcessoQr(metaAcesso);
    return configPadrao;
  }, [igrejaId, qrId]);

  useEffect(() => {
    carregarConfigPadraoIgreja();
  }, [carregarConfigPadraoIgreja]);

  const {
    escopo: chaveEscopoCaixa,
    chaveAtiva: chaveStorageCaixa,
    chaveCache: chaveCacheCaixa,
  } = useMemo(
    () =>
      montarChavesEscopoCaixa({
        igrejaId,
        caixaId: idExplicitado,
        nomeCaixa: nomeCaixaConfigurado,
        qrId,
      }),
    [igrejaId, idExplicitado, nomeCaixaConfigurado, qrId]
  );

  const salvarCacheCaixa = useCallback(
    async (docCaixa) => {
      if (!caixaPossuiLancamentos(docCaixa)) {
        await limparCacheCaixaQr({
          chaveCache: chaveCacheCaixa,
          chaveAtiva: chaveStorageCaixa,
        });
        return;
      }
      await salvarCacheCaixaQr({
        chaveCache: chaveCacheCaixa,
        chaveAtiva: chaveStorageCaixa,
        caixa: { ...docCaixa, nomeCaixa: NOME_CAIXA_PADRAO },
      });
    },
    [chaveCacheCaixa, chaveStorageCaixa]
  );

  const carregarCaixaDaIgreja = useCallback(async () => {
    if (!igrejaId) {
      setCaixaAberto(null);
      setDocCaixaQrHistorico(null);
      return;
    }

    const { idSalvo, cacheCompativel } = await lerCacheCaixaQr({
      igrejaId,
      idExplicitado,
      nomeCaixaConfigurado,
      chaveAtiva: chaveStorageCaixa,
      chaveCache: chaveCacheCaixa,
    });

    if (caixaPossuiLancamentos(cacheCompativel)) {
      setCaixaAberto({ ...cacheCompativel, nomeCaixa: NOME_CAIXA_PADRAO });
    } else {
      setCaixaAberto(null);
    }

    try {
      const remoto = await buscarCaixaAbertoQr({
        igrejaId,
        caixaIdPreferencial: idSalvo,
      });

      const remotoCompativel =
        caixaPossuiLancamentos(remoto) &&
        remoto.igrejaId === igrejaId &&
        (!idExplicitado || remoto.id === idExplicitado) &&
        (!remoto.nomeCaixa ||
          normalizarSlugCaixa(remoto.nomeCaixa) ===
            normalizarSlugCaixa(nomeCaixaConfigurado));

      if (remotoCompativel) {
        const remotoNormalizado = { ...remoto, nomeCaixa: NOME_CAIXA_PADRAO };
        setCaixaAberto(remotoNormalizado);
        await salvarCacheCaixa(remotoNormalizado);
      } else {
        setCaixaAberto(null);
        setDocCaixaQrHistorico(null);
        await limparCacheCaixaQr({
          chaveCache: chaveCacheCaixa,
          chaveAtiva: chaveStorageCaixa,
        });
      }
    } catch {
      setCaixaAberto(null);
      setDocCaixaQrHistorico(null);
    }
  }, [
    igrejaId,
    idExplicitado,
    chaveStorageCaixa,
    chaveCacheCaixa,
    nomeCaixaConfigurado,
    salvarCacheCaixa,
  ]);

  const caixaIdAtual = caixaPossuiLancamentos(caixaAberto)
    ? caixaAberto.id || idExplicitado || ""
    : "";

  const configPixCaixa = useMemo(
    () => ({
      ...CONFIG_PIX_TESTE,
      chavePix:
        configPadraoIgreja?.chavePix ||
        caixaAberto?.chavePix ||
        sessaoQr?.chavePix ||
        params?.chavePix ||
        metaAcessoQr?.chavePix ||
        CONFIG_PIX_TESTE.chavePix,
      nomeRecebedor:
        configPadraoIgreja?.nomeRecebedor ||
        caixaAberto?.nomeRecebedor ||
        sessaoQr?.nomeRecebedor ||
        params?.nomeRecebedor ||
        metaAcessoQr?.nomeRecebedor ||
        igrejaNome ||
        CONFIG_PIX_TESTE.nomeRecebedor,
    }),
    [
      configPadraoIgreja?.chavePix,
      configPadraoIgreja?.nomeRecebedor,
      caixaAberto?.chavePix,
      caixaAberto?.nomeRecebedor,
      sessaoQr?.chavePix,
      sessaoQr?.nomeRecebedor,
      params?.chavePix,
      params?.nomeRecebedor,
      metaAcessoQr?.chavePix,
      metaAcessoQr?.nomeRecebedor,
      igrejaNome,
    ]
  );

  const abrirModalQrConvidado = useCallback(async () => {
    if (!igrejaId) {
      showAlert({
        title: "Igreja não identificada",
        message: "Não foi possível identificar a igreja para gerar o QR Code.",
      });
      return;
    }

    setModalQrVisivel(true);
    if (qrConvidado?.payloadQr) {
      return;
    }

    try {
      setGerandoQrConvidado(true);
      const dadosQr = await gerarQrConvidadoCaixa({
        igrejaId,
        igrejaNome,
        nomeCaixa: NOME_CAIXA_PADRAO,
        configPix: configPixCaixa,
        caixaIdAtual,
        caixaAbertoId: caixaAberto?.id || "",
        idExplicitado,
        criadoPorUid: auth?.user?.uid || auth?.uid || null,
        criadoPorNome:
          auth?.user?.displayName || auth?.user?.email || "Tesouraria",
      });
      setQrConvidado(dadosQr);
    } catch (e) {
      showAlert({
        title: "Erro ao gerar QR Code",
        message:
          e?.message || "Não foi possível gerar o QR Code de compartilhamento.",
      });
    } finally {
      setGerandoQrConvidado(false);
    }
  }, [
    igrejaId,
    igrejaNome,
    qrConvidado,
    configPixCaixa,
    caixaIdAtual,
    caixaAberto?.id,
    idExplicitado,
    auth?.user?.uid,
    auth?.user?.displayName,
    auth?.user?.email,
    auth?.uid,
    showAlert,
  ]);

  useEffect(() => {
    if (!navigation?.setOptions) return;
    navigation.setOptions({
      title: nomeCaixaExibicao,
      headerLeft: ehConvidadoQr
        ? () => (
            <TouchableOpacity
              onPress={deslogarConvidado}
              disabled={saindoConvidado}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.75}
              style={styles.headerBackBtn}
            >
              <Ionicons name="arrow-back" size={22} color={text} />
            </TouchableOpacity>
          )
        : undefined,
      headerRight: () => (
        <TouchableOpacity
          onPress={abrirModalQrConvidado}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          activeOpacity={0.75}
          style={styles.headerQrBtn}
        >
          <Ionicons name="qr-code-outline" size={21} color={text} />
        </TouchableOpacity>
      ),
    });
  }, [
    navigation,
    nomeCaixaExibicao,
    ehConvidadoQr,
    deslogarConvidado,
    saindoConvidado,
    abrirModalQrConvidado,
    text,
  ]);

  const carregarHistoricoCaixaQr = useCallback(async () => {
    if (!caixaIdAtual) {
      setDocCaixaQrHistorico(null);
      return;
    }
    try {
      setCarregandoHistorico(true);
      const docRef = await buscarDocumentoCaixaQrPorId(caixaIdAtual);
      setDocCaixaQrHistorico(docRef);
    } finally {
      setCarregandoHistorico(false);
    }
  }, [caixaIdAtual]);

  useEffect(() => {
    limparVendaAtual();
    setDocCaixaQrHistorico(null);
    setHistoricoAbertoId(null);
    carregarCaixaDaIgreja();
  }, [chaveEscopoCaixa, carregarCaixaDaIgreja, limparVendaAtual]);

  useEffect(() => {
    if (tipoConteudo === "historico") {
      carregarHistoricoCaixaQr();
    } else {
      setHistoricoAbertoId(null);
    }
  }, [tipoConteudo, carregarHistoricoCaixaQr]);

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
    setHistoricoAbertoId(null);
    await Promise.all([
      carregarConfigPadraoIgreja(),
      buscarProdutos(),
      carregarCaixaDaIgreja(),
      carregarHistoricoCaixaQr(),
    ]);
    setRefreshing(false);
  }

  const excluirLancamentoHistorico = useCallback(
    async (item) => {
      if (!item || excluindoId) return;

      const fonteAtual = caixaPossuiLancamentos(docCaixaQrHistorico)
        ? docCaixaQrHistorico
        : caixaPossuiLancamentos(caixaAberto)
        ? caixaAberto
        : null;

      try {
        setExcluindoId(item.__idHistorico);
        setHistoricoAbertoId(null);

        if (
          pagamentoDepoisPendente &&
          pagamentoDepoisPendente.__idHistorico === item.__idHistorico
        ) {
          setPagamentoDepoisPendente(null);
          setCestaMap((prev) => {
            const copia = { ...prev };
            delete copia[ID_ITEM_PAGAMENTO_DEPOIS];
            return copia;
          });
        }

        const { caixaVazio, docAtualizado } =
          await excluirLancamentoHistoricoCaixaQr({
            item,
            fonteAtual,
            caixaIdAtual,
            nomeCaixaPadrao: NOME_CAIXA_PADRAO,
            chaveCache: chaveCacheCaixa,
            chaveAtiva: chaveStorageCaixa,
          });

        if (caixaVazio) {
          setCaixaAberto(null);
          setDocCaixaQrHistorico(null);
        } else if (docAtualizado) {
          setCaixaAberto(docAtualizado);
          setDocCaixaQrHistorico(docAtualizado);
        } else {
          await carregarHistoricoCaixaQr();
        }
      } catch (e) {
        showAlert({
          title: "Erro ao excluir",
          message:
            e?.message || "Não foi possível excluir o item do histórico.",
        });
      } finally {
        setExcluindoId(null);
      }
    },
    [
      excluindoId,
      docCaixaQrHistorico,
      caixaAberto,
      caixaIdAtual,
      pagamentoDepoisPendente,
      chaveCacheCaixa,
      chaveStorageCaixa,
      carregarHistoricoCaixaQr,
      showAlert,
    ]
  );

  const pedirConfirmacaoExcluirHistorico = useCallback(
    (item) => {
      if (!item || excluindoId) return;
      const labelForma =
        item.__forma === "pix"
          ? "PIX"
          : item.__forma === "depois"
          ? "Depois"
          : "Espécie";

      showAlert({
        title: "Excluir do histórico",
        message: `Deseja excluir este lançamento de ${labelForma} (${formatarMoedaBr(
          item.__valor
        )})?`,
        buttons: [
          { text: "Cancelar", style: "cancel" },
          {
            text: "Excluir",
            style: "destructive",
            onPress: () => excluirLancamentoHistorico(item),
          },
        ],
      });
    },
    [excluindoId, showAlert, excluirLancamentoHistorico]
  );

  const handleSelecionarPagarDepois = useCallback(
    (item) => {
      if (!item || item.__forma !== "depois" || finalizandoVenda) return;
      const valorItem = Number((item.__valor || 0).toFixed(2));
      if (!Number.isFinite(valorItem) || valorItem <= 0) return;

      const comprador = String(
        item?.nomeComprador || item?.comprador || ""
      ).trim();

      setHistoricoAbertoId(null);
      setPagamentoDepoisPendente(item);
      setCestaMap({
        [ID_ITEM_PAGAMENTO_DEPOIS]: {
          produto: {
            id: ID_ITEM_PAGAMENTO_DEPOIS,
            nome: comprador ? `Depois (${comprador})` : "Pagamento Depois",
            preco: valorItem,
            pagamentoDepois: true,
          },
          quantidade: 1,
        },
      });
      setNomeComprador("");
      setAvisoCompradorDepois(false);
      setFormaSelecionada(null);

      listaRef.current?.scrollToOffset?.({ offset: 0, animated: true });
    },
    [finalizandoVenda]
  );

  const registrosHistorico = useMemo(() => {
    const fonte = caixaPossuiLancamentos(docCaixaQrHistorico)
      ? docCaixaQrHistorico
      : caixaPossuiLancamentos(caixaAberto)
      ? caixaAberto
      : null;
    return extrairLancamentosCamposCaixa(fonte);
  }, [docCaixaQrHistorico, caixaAberto]);

  const itensCesta = useMemo(() => Object.values(cestaMap), [cestaMap]);

  const totalCesta = useMemo(() => {
    const soma = itensCesta.reduce((acc, entry) => {
      const preco = Number(entry.produto?.preco) || 0;
      const qtd = Number(entry.quantidade) || 0;
      return acc + preco * qtd;
    }, 0);
    return Number(soma.toFixed(2));
  }, [itensCesta]);

  const temValorNoCarrinho = totalCesta > 0 && itensCesta.length > 0;
  const temCompradorPreenchido = Boolean(nomeComprador.trim());
  const podeUsarDepois =
    !pagamentoDepoisPendente && temValorNoCarrinho && temCompradorPreenchido;

  useEffect(() => {
    if (!temValorNoCarrinho) {
      setFormaSelecionada(null);
      setAvisoCompradorDepois(false);
    }
  }, [temValorNoCarrinho]);

  const totaisPorForma = useMemo(() => {
    if (!caixaPossuiLancamentos(caixaAberto)) {
      return { especie: 0, pix: 0, depois: 0 };
    }
    return {
      especie: somarListaLancamentos(caixaAberto.lancamentosEspecie),
      pix: somarListaLancamentos(caixaAberto.lancamentosPix),
      depois: somarListaLancamentos(caixaAberto.lancamentosDepois),
    };
  }, [caixaAberto]);

  const totalGeralCaixa = useMemo(
    () =>
      Number(
        (
          totaisPorForma.especie +
          totaisPorForma.pix +
          totaisPorForma.depois
        ).toFixed(2)
      ),
    [totaisPorForma]
  );

  const exibindoParcial = totalCesta > 0;

  const valorDestaqueTopo = useMemo(() => {
    if (exibindoParcial) {
      return formatarMoedaBr(totalCesta);
    }
    if (totalCaixaOculto) {
      return "            ";
    }
    return formatarMoedaBr(totalGeralCaixa);
  }, [exibindoParcial, totalCesta, totalCaixaOculto, totalGeralCaixa]);

  const ocultarDestaqueTopo = !exibindoParcial && totalCaixaOculto;

  const payloadPixTempoReal = useMemo(() => {
    try {
      const centavos = Math.round(totalCesta * 100);
      const txid = `QR${String(centavos).padStart(6, "0").slice(-8)}`;
      return gerarPayloadPix({
        valor: totalCesta,
        chavePix: configPixCaixa.chavePix,
        nomeRecebedor: configPixCaixa.nomeRecebedor,
        cidade: configPixCaixa.cidade,
        txid,
        configPix: configPixCaixa,
      });
    } catch {
      return "";
    }
  }, [totalCesta, configPixCaixa]);

  const adicionarNaCesta = useCallback((produto) => {
    if (!produto?.id) return;
    setCestaMap((prev) => {
      const base = { ...prev };
      delete base[ID_ITEM_PAGAMENTO_DEPOIS];
      const atual = base[produto.id];
      const proxQtd = (atual?.quantidade || 0) + 1;
      return {
        ...base,
        [produto.id]: {
          produto,
          quantidade: proxQtd,
        },
      };
    });
    setPagamentoDepoisPendente(null);
  }, []);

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

  const alterarQuantidade = useCallback((produtoId, delta) => {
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
  }, []);

  const validarCestaPreenchida = useCallback(() => {
    if (!temValorNoCarrinho) {
      showAlert({
        title: "Cesta vazia",
        message: "Selecione ao menos um produto ou informe um valor avulso.",
      });
      return false;
    }
    return true;
  }, [temValorNoCarrinho, showAlert]);

  const confirmarFechamentoVenda = useCallback(
    async (formaPagamento, nomeCompradorOverride) => {
      if (finalizandoVenda) return;

      const compradorTrim = String(
        nomeCompradorOverride !== undefined
          ? nomeCompradorOverride
          : nomeComprador
      ).trim();

      if (formaPagamento === "depois") {
        if (pagamentoDepoisPendente) {
          return;
        }
        if (!compradorTrim) {
          setAvisoCompradorDepois(true);
          showAlert({
            title: "Nome obrigatório",
            message:
              "Preencha o nome do comprador antes de fechar em Depois.",
          });
          setTimeout(() => {
            compradorInputRef.current?.focus();
          }, 120);
          return;
        }
      }

      try {
        setFinalizandoVenda(true);
        Keyboard.dismiss();

        const compradorParaRegistro =
          pagamentoDepoisPendente && !compradorTrim
            ? String(
                pagamentoDepoisPendente?.nomeComprador ||
                  pagamentoDepoisPendente?.comprador ||
                  ""
              ).trim()
            : compradorTrim;

        const { caixaAtualizado, mensagemConfirmacao } =
          await fecharVendaCaixaQr({
            igrejaId,
            igrejaNome,
            qrId,
            caixaAberto,
            idExplicitado,
            caixaIdAtual,
            itensCesta,
            total: totalCesta,
            formaPagamento,
            nomeComprador: compradorParaRegistro,
            nomeCaixaExibicao,
          });

        let caixaFinal = caixaAtualizado;

        if (
          pagamentoDepoisPendente &&
          formaPagamento !== "depois" &&
          caixaAtualizado?.id &&
          db
        ) {
          const { novaLista: novaListaDepois } = removerItemDeColecao(
            caixaAtualizado?.lancamentosDepois,
            pagamentoDepoisPendente
          );

          const listaEspecieAtual = caixaAtualizado?.lancamentosEspecie ?? [];
          const listaPixAtual = caixaAtualizado?.lancamentosPix ?? [];

          const novoTotalEspecie = somarListaLancamentos(listaEspecieAtual);
          const novoTotalPix = somarListaLancamentos(listaPixAtual);
          const novoTotalDepois = somarListaLancamentos(novaListaDepois);
          const novoTotalGeral = Number(
            (novoTotalEspecie + novoTotalPix + novoTotalDepois).toFixed(2)
          );
          const agora = Date.now();

          const payloadRemocaoDepois = {
            lancamentosDepois: novaListaDepois,
            totalEspecie: novoTotalEspecie,
            totalPix: novoTotalPix,
            totalDepois: novoTotalDepois,
            totalGeral: novoTotalGeral,
            atualizadoEm: agora,
          };

          await updateDoc(
            doc(db, "caixasQr", caixaAtualizado.id),
            payloadRemocaoDepois
          );

          caixaFinal = {
            ...caixaAtualizado,
            ...payloadRemocaoDepois,
          };
        }

        if (caixaFinal?.id) {
          const caixaAtivoAtualizado = {
            ...caixaFinal,
            nomeCaixa: NOME_CAIXA_PADRAO,
            status: "aberto",
            fechadoEm: null,
          };
          setCaixaAberto(caixaAtivoAtualizado);
          setDocCaixaQrHistorico(caixaAtivoAtualizado);
          await salvarCacheCaixa(caixaAtivoAtualizado);
        }

        limparVendaAtual();

        showAlert({
          title: "Conta fechada",
          message: mensagemConfirmacao,
        });
      } catch (e) {
        showAlert({
          title: "Erro ao fechar conta",
          message: e?.message || "Não foi possível gravar o registro.",
        });
      } finally {
        setFinalizandoVenda(false);
      }
    },
    [
      finalizandoVenda,
      nomeComprador,
      pagamentoDepoisPendente,
      showAlert,
      igrejaId,
      igrejaNome,
      qrId,
      caixaAberto,
      idExplicitado,
      caixaIdAtual,
      itensCesta,
      totalCesta,
      nomeCaixaExibicao,
      salvarCacheCaixa,
      limparVendaAtual,
    ]
  );

  const handleConfirmarSelecionado = useCallback(() => {
    if (!formaSelecionada) return;
    if (!validarCestaPreenchida()) return;
    if (formaSelecionada === "depois") {
      if (pagamentoDepoisPendente) return;
      const compradorTrim = nomeComprador.trim();
      if (!compradorTrim) {
        setAvisoCompradorDepois(true);
        setTimeout(() => {
          compradorInputRef.current?.focus();
        }, 120);
        return;
      }
      setAvisoCompradorDepois(false);
      confirmarFechamentoVenda("depois", compradorTrim);
      return;
    }
    confirmarFechamentoVenda(formaSelecionada);
  }, [
    formaSelecionada,
    validarCestaPreenchida,
    pagamentoDepoisPendente,
    nomeComprador,
    confirmarFechamentoVenda,
  ]);

  const dadosLista =
    tipoConteudo === "produtos"
      ? produtos
      : tipoConteudo === "historico"
      ? registrosHistorico
      : [];

  const totalOpacity = animTotais.interpolate({
    inputRange: [0, 0.35],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  const totalScale = animTotais.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.9],
  });

  const subtotaisOpacity = animTotais.interpolate({
    inputRange: [0.45, 1],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });

  const subtotaisTranslateY = animTotais.interpolate({
    inputRange: [0, 1],
    outputRange: [6, 0],
  });

  const confirmarHabilitado =
    temValorNoCarrinho &&
    Boolean(formaSelecionada) &&
    (formaSelecionada !== "depois" || podeUsarDepois);

  const cabecalhoRolavel = useMemo(
    () => (
      <View style={styles.cabecalhoStack}>
        <View style={[styles.cardUnicoCaixa, { backgroundColor: cardBg }]}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={alternarTotaisExpandidos}
            style={[
              styles.subtotaisTopoFaixa,
              { borderBottomColor: borderSubtle },
            ]}
          >
            {!totaisExpandidos ? (
              <Animated.View
                style={[
                  styles.totalGeralCentralWrap,
                  {
                    opacity: totalOpacity,
                    transform: [{ scale: totalScale }],
                  },
                ]}
              >
                <AppText
                  variant="regular"
                  style={[styles.subtotalLabel, { color: muted }]}
                >
                  {exibindoParcial ? "Parcial" : "Total do Caixa"}
                </AppText>
                <View style={styles.totalValorOlhoRow}>
                  <AppText
                    variant="bold"
                    style={[
                      styles.totalGeralValor,
                      {
                        color: text,
                        backgroundColor: ocultarDestaqueTopo
                          ? ocultoBg
                          : "transparent",
                      },
                    ]}
                  >
                    {valorDestaqueTopo}
                  </AppText>
                  {exibindoParcial ? (
                    <TouchableOpacity
                      onPress={(e) => {
                        e?.stopPropagation?.();
                        limparVendaAtual();
                      }}
                      disabled={finalizandoVenda}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      activeOpacity={0.75}
                      style={styles.olhoTotalBtn}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={18}
                        color={negativo}
                      />
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      onPress={(e) => {
                        e?.stopPropagation?.();
                        setTotalCaixaOculto((prev) => !prev);
                      }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      activeOpacity={0.75}
                      style={styles.olhoTotalBtn}
                    >
                      <Ionicons
                        name={
                          totalCaixaOculto ? "eye-off-outline" : "eye-outline"
                        }
                        size={18}
                        color={muted}
                      />
                    </TouchableOpacity>
                  )}
                </View>
              </Animated.View>
            ) : (
              <Animated.View
                style={[
                  styles.subtotaisExpandidosRow,
                  {
                    opacity: subtotaisOpacity,
                    transform: [{ translateY: subtotaisTranslateY }],
                  },
                ]}
              >
                <View style={styles.subtotalCol}>
                  <AppText
                    variant="regular"
                    style={[styles.subtotalLabel, { color: muted }]}
                  >
                    Espécie
                  </AppText>
                  <AppText
                    variant="medium"
                    style={[styles.subtotalValor, { color: text }]}
                  >
                    {formatarMoedaBr(totaisPorForma.especie)}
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
                    style={[styles.subtotalValor, { color: text }]}
                  >
                    {formatarMoedaBr(totaisPorForma.depois)}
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
                    style={[styles.subtotalValor, { color: text }]}
                  >
                    {formatarMoedaBr(totaisPorForma.pix)}
                  </AppText>
                </View>
              </Animated.View>
            )}
          </TouchableOpacity>

          <View style={styles.corpoLinhaUnica}>
            <View style={styles.colunaCaixaEsquerda}>
              <TouchableOpacity
                style={[
                  styles.btnSelecaoPagamento,
                  styles.btnSelecaoDivisor,
                  {
                    borderBottomColor: borderSubtle,
                    opacity: temValorNoCarrinho ? 1 : 0.4,
                  },
                ]}
                onPress={() => {
                  if (!temValorNoCarrinho) return;
                  setFormaSelecionada("pix");
                  setAvisoCompradorDepois(false);
                }}
                disabled={finalizandoVenda || !temValorNoCarrinho}
                activeOpacity={0.8}
              >
                <AppText
                  variant={formaSelecionada === "pix" ? "bold" : "medium"}
                  style={[styles.btnPagamentoTopoTexto, { color: text }]}
                >
                  Pix
                </AppText>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.btnSelecaoPagamento,
                  styles.btnSelecaoDivisor,
                  {
                    borderBottomColor: borderSubtle,
                    opacity: temValorNoCarrinho ? 1 : 0.4,
                  },
                ]}
                onPress={() => {
                  if (!temValorNoCarrinho) return;
                  setFormaSelecionada("especie");
                  setAvisoCompradorDepois(false);
                }}
                disabled={finalizandoVenda || !temValorNoCarrinho}
                activeOpacity={0.8}
              >
                <AppText
                  variant={formaSelecionada === "especie" ? "bold" : "medium"}
                  style={[styles.btnPagamentoTopoTexto, { color: text }]}
                >
                  Espécie
                </AppText>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.btnSelecaoPagamento,
                  {
                    opacity:
                      !temValorNoCarrinho || !!pagamentoDepoisPendente
                        ? 0.4
                        : 1,
                  },
                ]}
                onPress={() => {
                  if (!temValorNoCarrinho || pagamentoDepoisPendente) return;
                  setFormaSelecionada("depois");
                }}
                disabled={
                  finalizandoVenda ||
                  !temValorNoCarrinho ||
                  !!pagamentoDepoisPendente
                }
                activeOpacity={0.8}
              >
                <AppText
                  variant={formaSelecionada === "depois" ? "bold" : "medium"}
                  style={[styles.btnPagamentoTopoTexto, { color: text }]}
                >
                  Pagar Depois
                </AppText>
              </TouchableOpacity>
            </View>

            <View
              style={[
                styles.qrUnicoCol,
                {
                  borderLeftColor: borderSubtle,
                  backgroundColor: cardBg,
                },
              ]}
            >
              {!temValorNoCarrinho ? (
                <AppText
                  variant="regular"
                  style={[styles.avisoAmostragemTexto, { color: muted }]}
                >
                  Inclua um valor parcial para liberar as formas de pagamento.
                </AppText>
              ) : !formaSelecionada ? (
                <AppText
                  variant="medium"
                  style={[styles.avisoAmostragemTexto, { color: muted }]}
                >
                  Selecione forma de pagamento ao lado
                </AppText>
              ) : formaSelecionada === "pix" ? (
                <View style={styles.qrMoldura}>
                  {payloadPixTempoReal ? (
                    <QRCode
                      value={payloadPixTempoReal}
                      size={112}
                      quietZone={3}
                    />
                  ) : (
                    <Ionicons name="qr-code-outline" size={52} color={text} />
                  )}
                </View>
              ) : formaSelecionada === "depois" && !pagamentoDepoisPendente ? (
                <View
                  style={[
                    styles.compradorCampoLinha,
                    {
                      backgroundColor: btnDepoisInativoBg,
                      borderColor: avisoCompradorDepois
                        ? negativo
                        : borderSubtle,
                      borderWidth: avisoCompradorDepois ? 1 : 0,
                    },
                  ]}
                >
                  <TextInput
                    ref={compradorInputRef}
                    value={nomeComprador}
                    onChangeText={(texto) => {
                      setNomeComprador(texto);
                      if (avisoCompradorDepois && texto.trim()) {
                        setAvisoCompradorDepois(false);
                      }
                    }}
                    placeholder="Nome do Comprador"
                    placeholderTextColor={placeholder}
                    returnKeyType="done"
                    onSubmitEditing={() => Keyboard.dismiss()}
                    style={[styles.inputCompradorTopo, { color: text }]}
                  />
                  {!!nomeComprador && (
                    <TouchableOpacity
                      onPress={() => {
                        setNomeComprador("");
                        setAvisoCompradorDepois(false);
                      }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      activeOpacity={0.75}
                    >
                      <Ionicons name="close-circle" size={16} color={muted} />
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <AppText
                  variant="regular"
                  style={[styles.avisoAmostragemTexto, { color: muted }]}
                >
                  Pronto para confirmar em espécie.
                </AppText>
              )}
            </View>
          </View>
        </View>

        <TouchableOpacity
          style={[
            styles.btnConfirmarAbaixoCaixa,
            {
              backgroundColor: principal,
              opacity: confirmarHabilitado ? 1 : 0.45,
            },
          ]}
          onPress={handleConfirmarSelecionado}
          disabled={
            finalizandoVenda ||
            !confirmarHabilitado ||
            (formaSelecionada === "depois" && !!pagamentoDepoisPendente)
          }
          activeOpacity={0.85}
        >
          {finalizandoVenda ? (
            <ActivityIndicator size="small" color={textoSobreCor} />
          ) : (
            <AppText
              variant="bold"
              style={[
                styles.btnConfirmarPixTopoTexto,
                { color: textoSobreCor },
              ]}
            >
              Confirmar
            </AppText>
          )}
        </TouchableOpacity>

        <View style={[styles.seletorModoBox, { backgroundColor: cardBg }]}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setTipoConteudo("produtos")}
            style={[
              styles.seletorModoBtn,
              tipoConteudo === "produtos" && { backgroundColor: principal },
            ]}
          >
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

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setTipoConteudo("avulso")}
            style={[
              styles.seletorModoBtn,
              tipoConteudo === "avulso" && { backgroundColor: principal },
            ]}
          >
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
            onPress={() => setTipoConteudo("historico")}
            style={[
              styles.seletorModoBtn,
              tipoConteudo === "historico" && { backgroundColor: principal },
            ]}
          >
            <AppText
              variant="medium"
              style={[
                styles.seletorModoTexto,
                { color: tipoConteudo === "historico" ? textoSobreCor : muted },
              ]}
            >
              Histórico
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
              placeholderTextColor={placeholder}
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
              <Ionicons name="add" size={18} color={textoSobreCor} />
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
      borderSubtle,
      alternarTotaisExpandidos,
      totaisExpandidos,
      totalOpacity,
      totalScale,
      muted,
      exibindoParcial,
      text,
      ocultarDestaqueTopo,
      ocultoBg,
      valorDestaqueTopo,
      limparVendaAtual,
      finalizandoVenda,
      negativo,
      totalCaixaOculto,
      subtotaisOpacity,
      subtotaisTranslateY,
      totaisPorForma.especie,
      totaisPorForma.depois,
      totaisPorForma.pix,
      temValorNoCarrinho,
      formaSelecionada,
      pagamentoDepoisPendente,
      payloadPixTempoReal,
      btnDepoisInativoBg,
      avisoCompradorDepois,
      nomeComprador,
      placeholder,
      principal,
      confirmarHabilitado,
      handleConfirmarSelecionado,
      textoSobreCor,
      tipoConteudo,
      valorAvulsoTexto,
      campoBg,
    ]
  );

  const rodapeListaProdutos = useMemo(() => {
    if (tipoConteudo !== "produtos") return null;
    return (
      <View style={styles.rodapeProdutosWrap}>
        <TouchableOpacity
          onPress={irParaConfigurarCaixa}
          activeOpacity={0.8}
          style={[
            styles.btnCadastrarRodapeProdutos,
            { backgroundColor: cardBg, borderColor: borderSubtle },
          ]}
        >
          <AppText
            variant="medium"
            style={[styles.btnCadastrarRodapeTexto, { color: principal }]}
          >
            Cadastrar + Produtos
          </AppText>
        </TouchableOpacity>
      </View>
    );
  }, [tipoConteudo, irParaConfigurarCaixa, cardBg, borderSubtle, principal]);

  const estaCarregandoLista =
    (tipoConteudo === "produtos" &&
      carregandoProdutos &&
      produtos.length === 0) ||
    (tipoConteudo === "historico" &&
      carregandoHistorico &&
      registrosHistorico.length === 0);

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: bg }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.cestaContainer}>
        {estaCarregandoLista ? (
          <View style={styles.centroCarregando}>
            <ActivityIndicator size="large" color={principal} />
          </View>
        ) : (
          <FlatList
            ref={listaRef}
            data={dadosLista}
            keyExtractor={(item, index) =>
              tipoConteudo === "historico"
                ? item.__idHistorico || `hist_${index}`
                : item.id
            }
            ListHeaderComponent={cabecalhoRolavel}
            ListFooterComponent={rodapeListaProdutos}
            contentContainerStyle={[
              styles.listaContent,
              { paddingBottom: 24 },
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
                <View style={styles.emptyBox}>
                  <View
                    style={[styles.emptyIconBadge, { backgroundColor: cardBg }]}
                  >
                    <Ionicons name="cube-outline" size={28} color={muted} />
                  </View>
                  <AppText
                    variant="medium"
                    style={[styles.emptyTitulo, { color: text }]}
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
              ) : tipoConteudo === "historico" ? (
                <View style={styles.emptyBox}>
                  <View
                    style={[styles.emptyIconBadge, { backgroundColor: cardBg }]}
                  >
                    <Ionicons name="receipt-outline" size={28} color={muted} />
                  </View>
                  <AppText
                    variant="medium"
                    style={[styles.emptyTitulo, { color: text }]}
                  >
                    Nenhum registro no histórico
                  </AppText>
                  <AppText
                    variant="regular"
                    style={[styles.emptySub, { color: muted }]}
                  >
                    As contas fechadas por Espécie, PIX ou Depois aparecerão aqui.
                  </AppText>
                </View>
              ) : null
            }
            renderItem={({ item, index }) => {
              if (tipoConteudo === "historico") {
                const ehUltimoRegistrado = index === 0;
                const forma = item.__forma;
                const ehDepois = forma === "depois";
                const labelForma =
                  forma === "pix" ? "PIX" : ehDepois ? "Depois" : "Espécie";
                const corForma =
                  forma === "pix" ? pixCor : ehDepois ? negativo : entrada;
                const tintForma =
                  forma === "pix"
                    ? dark
                      ? "#281D10"
                      : "#FFFBEB"
                    : ehDepois
                    ? dark
                      ? "#2A1515"
                      : "#FEF2F2"
                    : dark
                    ? "#11221c"
                    : "#F0FDF4";
                const iconeForma =
                  forma === "pix"
                    ? "qr-code-outline"
                    : ehDepois
                    ? "time-outline"
                    : "cash-outline";
                const comprador = String(
                  item?.nomeComprador || item?.comprador || ""
                ).trim();
                const dataHora = formatarDataHoraRegistro(item);
                const detalheItens = resumirItensRegistro(item, forma);
                const subParts = [
                  comprador || null,
                  dataHora || null,
                  detalheItens || null,
                ].filter(Boolean);

                const estaExcluindo = excluindoId === item.__idHistorico;
                const jaSelecionadoParaPagar =
                  pagamentoDepoisPendente?.__idHistorico === item.__idHistorico;

                return (
                  <View style={styles.historicoItemLinha}>
                    <View style={styles.historicoSwipeFlex}>
                      <SwipeCard
                        icon={iconeForma}
                        iconColor={corForma}
                        tint={tintForma}
                        title={labelForma}
                        subtitle={subParts.join(" · ")}
                        value={
                          estaExcluindo
                            ? "Excluindo..."
                            : formatarMoedaBr(item.__valor)
                        }
                        open={
                          ehUltimoRegistrado &&
                          historicoAbertoId === item.__idHistorico
                        }
                        onOpenChange={(isOpen) =>
                          setHistoricoAbertoId(
                            isOpen && ehUltimoRegistrado
                              ? item.__idHistorico
                              : null
                          )
                        }
                        actions={
                          ehUltimoRegistrado
                            ? [
                                {
                                  key: "excluir",
                                  icon: "trash-outline",
                                  label: "Excluir",
                                  backgroundColor: negativo,
                                  onPress: () =>
                                    pedirConfirmacaoExcluirHistorico(item),
                                },
                              ]
                            : []
                        }
                      />
                    </View>

                    {ehDepois && (
                      <TouchableOpacity
                        onPress={() => handleSelecionarPagarDepois(item)}
                        disabled={finalizandoVenda || estaExcluindo}
                        activeOpacity={0.85}
                        style={[
                          styles.btnPagarDepoisHistorico,
                          {
                            backgroundColor: jaSelecionadoParaPagar
                              ? softBg
                              : principal,
                            borderColor: jaSelecionadoParaPagar
                              ? principal
                              : principal,
                            borderWidth: jaSelecionadoParaPagar ? 1 : 0,
                          },
                        ]}
                      >
                        <AppText
                          variant="bold"
                          style={[
                            styles.btnPagarDepoisTexto,
                            {
                              color: jaSelecionadoParaPagar
                                ? principal
                                : textoSobreCor,
                            },
                          ]}
                        >
                          {jaSelecionadoParaPagar ? "Selecionado" : "Pagar"}
                        </AppText>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              }

              const qtdNaCesta = cestaMap[item.id]?.quantidade || 0;
              const selecionado = qtdNaCesta > 0;

              return (
                <TouchableOpacity
                  onPress={() => adicionarNaCesta(item)}
                  activeOpacity={0.8}
                  style={[
                    styles.produtoCardRow,
                    {
                      backgroundColor: cardBg,
                    },
                  ]}
                >
                  <View style={styles.produtoInfoCol}>
                    <AppText
                      variant="medium"
                      style={[styles.produtoTitulo, { color: text }]}
                      numberOfLines={1}
                    >
                      {item.nome}
                    </AppText>
                    <AppText
                      variant="regular"
                      style={[styles.produtoSubtitulo, { color: muted }]}
                      numberOfLines={1}
                    >
                      {selecionado
                        ? `${formatarMoedaBr(item.preco)} · ${qtdNaCesta}x na cesta`
                        : formatarMoedaBr(item.preco)}
                    </AppText>
                  </View>

                  {selecionado && (
                    <View style={styles.acoesQtdRow}>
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
                          {`${qtdNaCesta}x`}
                        </AppText>
                      </View>

                      <TouchableOpacity
                        onPress={() => alterarQuantidade(item.id, -1)}
                        style={[
                          styles.btnRetirarInline,
                          { backgroundColor: softBg },
                        ]}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        activeOpacity={0.75}
                      >
                        <Ionicons
                          name="remove-outline"
                          size={16}
                          color={negativo}
                        />
                      </TouchableOpacity>
                    </View>
                  )}
                </TouchableOpacity>
              );
            }}
          />
        )}
      </View>

      <Modal
        visible={modalQrVisivel}
        transparent
        animationType="fade"
        onRequestClose={() => setModalQrVisivel(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalQrCard,
              { backgroundColor: cardBg, borderColor: borderSubtle },
            ]}
          >
            <View style={styles.modalQrTopo}>
              <AppText
                variant="bold"
                style={[styles.modalQrTitulo, { color: text }]}
                numberOfLines={1}
              >
                {nomeCaixaExibicao}
              </AppText>
              <TouchableOpacity
                onPress={() => setModalQrVisivel(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                activeOpacity={0.75}
              >
                <Ionicons name="close" size={20} color={muted} />
              </TouchableOpacity>
            </View>

            <AppText
              variant="regular"
              style={[styles.modalQrSub, { color: muted }]}
            >
              Escaneie em "Entrar com QR Code".
            </AppText>

            <View style={styles.modalQrBox}>
              {gerandoQrConvidado ? (
                <ActivityIndicator size="small" color={principal} />
              ) : qrConvidado?.payloadQr ? (
                <QRCode value={qrConvidado.payloadQr} size={136} quietZone={3} />
              ) : (
                <Ionicons name="qr-code-outline" size={52} color="#111827" />
              )}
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
  headerBackBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  headerQrBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  cabecalhoStack: {
    gap: 7,
    marginBottom: 2,
  },
  cardUnicoCaixa: {
    borderRadius: 18,
    overflow: "hidden",
  },
  subtotaisTopoFaixa: {
    position: "relative",
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 86,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  totalGeralCentralWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  totalValorOlhoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 3,
    gap: 8,
  },
  totalGeralValor: {
    fontSize: 24,
    lineHeight: 28,
    borderRadius: 8,
    overflow: "hidden",
  },
  olhoTotalBtn: {
    padding: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  subtotaisExpandidosRow: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
  },
  corpoLinhaUnica: {
    height: 186,
    flexDirection: "row",
    alignItems: "stretch",
  },
  colunaCaixaEsquerda: {
    flex: 0.8,
    minWidth: 0,
    height: "100%",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  btnSelecaoPagamento: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingHorizontal: 10,
  },
  btnSelecaoDivisor: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  btnPagamentoTopoTexto: {
    fontSize: 13.5,
  },
  compradorCampoLinha: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    gap: 7,
    minHeight: 40,
    paddingHorizontal: 10,
  },
  inputCompradorTopo: {
    flex: 1,
    fontSize: 13.5,
    paddingVertical: 4,
  },
  qrUnicoCol: {
    width: 162,
    height: "100%",
    borderLeftWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  avisoAmostragemTexto: {
    fontSize: 12.5,
    lineHeight: 17,
    textAlign: "center",
    paddingHorizontal: 4,
  },
  qrMoldura: {
    backgroundColor: "#ffffff",
    padding: 6,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  btnConfirmarAbaixoCaixa: {
    width: "100%",
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  btnConfirmarPixTopoTexto: {
    fontSize: 13.5,
  },
  subtotalCol: {
    alignItems: "center",
  },
  subtotalLabel: {
    fontSize: 12,
  },
  subtotalValor: {
    fontSize: 14,
    lineHeight: 22,
    marginTop: 3,
    paddingHorizontal: 6,
    borderRadius: 6,
    overflow: "hidden",
  },
  rodapeProdutosWrap: {
    marginTop: 6,
    alignItems: "flex-end",
  },
  btnCadastrarRodapeProdutos: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  btnCadastrarRodapeTexto: {
    fontSize: 12,
  },
  seletorModoBox: {
    flexDirection: "row",
    borderRadius: 16,
    padding: 7,
    marginTop: 0,
    gap: 4,
  },
  seletorModoBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  seletorModoTexto: {
    fontSize: 13,
  },
  avulsoCard: {
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  avulsoAppInput: {
    marginBottom: 0,
  },
  btnAdicionarAvulso: {
    height: 48,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  btnAvulsoTexto: {
    fontSize: 14,
  },
  centroCarregando: { flex: 1, justifyContent: "center", alignItems: "center" },
  listaContent: { paddingHorizontal: 14, paddingTop: 10, gap: 7 },
  historicoItemLinha: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  historicoSwipeFlex: {
    flex: 1,
    minWidth: 0,
  },
  btnPagarDepoisHistorico: {
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  btnPagarDepoisTexto: {
    fontSize: 13,
  },
  produtoCardRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    paddingHorizontal: 21,
    paddingVertical: 14,
    gap: 10,
  },
  produtoInfoCol: {
    flex: 1,
    minWidth: 0,
  },
  produtoTitulo: {
    fontSize: 14.5,
  },
  produtoSubtitulo: {
    fontSize: 12,
    marginTop: 2,
  },
  acoesQtdRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  badgeQtd: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 9,
  },
  badgeQtdTexto: {
    fontSize: 11.5,
  },
  btnRetirarInline: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyBox: {
    marginTop: 56,
    alignItems: "center",
    paddingHorizontal: 24,
  },
  emptyIconBadge: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitulo: { marginTop: 14, fontSize: 16 },
  emptySub: { marginTop: 6, fontSize: 13, textAlign: "center", lineHeight: 18 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  modalQrCard: {
    width: "100%",
    maxWidth: 300,
    borderRadius: 18,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
  },
  modalQrTopo: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  modalQrTitulo: {
    fontSize: 14.5,
    flex: 1,
  },
  modalQrSub: {
    width: "100%",
    fontSize: 12,
    marginTop: 3,
    marginBottom: 10,
  },
  modalQrBox: {
    width: 156,
    height: 156,
    backgroundColor: "#ffffff",
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
});