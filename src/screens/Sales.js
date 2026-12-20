import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  TouchableOpacity,
  TextInput,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  StyleSheet,
  Animated,
  Modal,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import Ionicons from "react-native-vector-icons/Ionicons";
import {
  useFocusEffect,
  useNavigation,
  useRoute,
  useTheme,
} from "@react-navigation/native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "../firebaseConnection";
import AppText from "../componentes/AppText";
import SwipeCard from "../componentes/SwipeCard";
import { useAppAlert } from "../context/AlertContext";
import { useAuth } from "../context/AuthContext";
import { useIgreja } from "../context/IgrejaContext";
import {
  buscarCaixaAbertoQr,
  buscarDocumentoCaixaQrPorId,
  caixaPossuiLancamentos,
  carregarConfigCaixaQr,
  encerrarCaixaParaAprovacaoQr,
  excluirLancamentoHistoricoCaixaQr,
  extrairLancamentosCamposCaixa,
  fecharVendaCaixaQr,
  formatarDataHoraRegistro,
  formatarMoedaBr,
  gerarPayloadPix,
  gerarQrConvidadoCaixa,
  lerCacheCaixaQr,
  limparCacheCaixaQr,
  listarCaixasPendentesAprovacaoQr,
  listarProdutosQr,
  montarChavesEscopoCaixa,
  removerItemDeColecao,
  resumirItensRegistro,
  salvarCacheCaixaQr,
  somarListaLancamentos,
} from "../services/sales_srv";

const ID_ITEM_AVULSO = "__valor_avulso__";
const ID_ITEM_PAGAMENTO_DEPOIS = "__pagamento_depois__";
const NOME_CAIXA_PADRAO = "Caixa Vendas";
const BOTOES_CONTEUDO = [
  { label: "Produtos", value: "produtos", icon: "cube-outline" },
  { label: "Avulso", value: "avulso", icon: "calculator-outline" },
  { label: "Histórico", value: "historico", icon: "receipt-outline" },
];
const CHAVES_SESSAO_QR = [
  "@tig_sessao_qr_v1",
  "@tig_sessao_qr",
  "@qr_sessao",
  "sessaoQr",
];

const usarHookSeguro = (hookFn) => {
  try {
    return hookFn();
  } catch {
    return null;
  }
};

function metaFormaHistorico(forma, dark, cores) {
  if (forma === "pix") {
    return {
      label: "PIX",
      icon: "qr-code-outline",
      color: cores.pixCor,
      tint: dark ? "#281D10" : "#FFFBEB",
    };
  }
  if (forma === "depois") {
    return {
      label: "Depois",
      icon: "time-outline",
      color: cores.negativo,
      tint: dark ? "#2A1515" : "#FEF2F2",
    };
  }
  return {
    label: "Espécie",
    icon: "cash-outline",
    color: cores.entrada,
    tint: dark ? "#11221c" : "#F0FDF4",
  };
}

export default function Sales(props = {}) {
  const { colors, dark } = useTheme();
  const route = usarHookSeguro(useRoute);
  const navigation = usarHookSeguro(useNavigation);
  const { showAlert } = useAppAlert();
  const auth = useAuth();
  const igrejaCtx = useIgreja?.() || {};

  const listaRef = useRef(null);
  const compradorInputRef = useRef(null);
  const escopoAnteriorRef = useRef("");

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
  const [caixaPendenteBaixa, setCaixaPendenteBaixa] = useState(null);
  const [totalCaixaOculto, setTotalCaixaOculto] = useState(false);
  const [totaisExpandidos, setTotaisExpandidos] = useState(false);
  const animTotais = useRef(new Animated.Value(0)).current;

  const [formasPagamentoVisiveis, setFormasPagamentoVisiveis] = useState(false);
  const [formaSelecionada, setFormaSelecionada] = useState(null);
  const [centavosAvulso, setCentavosAvulso] = useState(0);
  const [cestaMap, setCestaMap] = useState({});
  const [pagamentoDepoisPendente, setPagamentoDepoisPendente] = useState(null);
  const [nomeComprador, setNomeComprador] = useState("");
  const [avisoCompradorDepois, setAvisoCompradorDepois] = useState(false);
  const [finalizandoVenda, setFinalizandoVenda] = useState(false);
  const [saindoConvidado, setSaindoConvidado] = useState(false);

  const [modalFecharCaixaVisivel, setModalFecharCaixaVisivel] = useState(false);
  const [encerrandoCaixa, setEncerrandoCaixa] = useState(false);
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

  const limparVendaAtual = useCallback(() => {
    setCestaMap({});
    setPagamentoDepoisPendente(null);
    setFormaSelecionada(null);
    setFormasPagamentoVisiveis(false);
    setNomeComprador("");
    setAvisoCompradorDepois(false);
  }, []);

  useEffect(() => {
    const candidata =
      props?.sessaoQr || params?.sessaoQr || auth?.sessaoQr || null;
    if (!candidata) return;
    const mudou = [
      "igrejaId",
      "qrId",
      "caixaId",
      "chavePix",
      "nomeRecebedor",
    ].some((k) => candidata[k] !== sessaoQr?.[k]);
    if (mudou) setSessaoQr(candidata);
  }, [props?.sessaoQr, params?.sessaoQr, auth?.sessaoQr, sessaoQr]);

  useEffect(() => {
    let ativo = true;
    (async () => {
      if (sessaoQr?.igrejaId) return;
      for (const chave of CHAVES_SESSAO_QR) {
        try {
          const bruto = await AsyncStorage.getItem(chave);
          if (!bruto) continue;
          const parsed = JSON.parse(bruto);
          const dados = parsed?.sessaoQr || parsed;
          if (dados?.igrejaId && ativo) {
            setSessaoQr(dados);
            break;
          }
        } catch {}
      }
    })();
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

  const caixaBloqueadoPorAprovacao = Boolean(caixaPendenteBaixa?.id);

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
        CHAVES_SESSAO_QR.map((chave) =>
          AsyncStorage.removeItem(chave).catch(() => {})
        )
      );
      setSessaoQr(null);
      setMetaAcessoQr(null);
      setQrConvidado(null);
      setCaixaAberto(null);
      setCaixaPendenteBaixa(null);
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
        igrejaCtx?.limparSessaoQr;
      if (typeof acaoLogout === "function") await acaoLogout();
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
    navigation?.navigate?.("CriarProdutosVenda", {
      sessaoQr,
      igrejaId,
      igrejaNome,
      qrId,
    });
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
        nomeCaixa: NOME_CAIXA_PADRAO,
        qrId,
      }),
    [igrejaId, idExplicitado, qrId]
  );

  const salvarCacheCaixa = useCallback(
    async (docCaixa) => {
      if (
        caixaBloqueadoPorAprovacao ||
        !caixaPossuiLancamentos(docCaixa) ||
        docCaixa?.status !== "aberto"
      ) {
        await limparCacheCaixaQr({
          chaveCache: chaveCacheCaixa,
          chaveAtiva: chaveStorageCaixa,
        });
        return;
      }
      await salvarCacheCaixaQr({
        chaveCache: chaveCacheCaixa,
        chaveAtiva: chaveStorageCaixa,
        caixa: { ...docCaixa, nomeCaixa: NOME_CAIXA_PADRAO, status: "aberto" },
      });
    },
    [caixaBloqueadoPorAprovacao, chaveCacheCaixa, chaveStorageCaixa]
  );

  const carregarCaixaDaIgreja = useCallback(async () => {
    if (!igrejaId) {
      setCaixaAberto(null);
      setCaixaPendenteBaixa(null);
      setDocCaixaQrHistorico(null);
      return null;
    }

    try {
      const pendencias = await listarCaixasPendentesAprovacaoQr(igrejaId);
      const pendenteAtual = pendencias[0] || null;
      setCaixaPendenteBaixa(pendenteAtual);
      if (pendenteAtual) {
        setCaixaAberto(null);
        setDocCaixaQrHistorico(null);
        limparVendaAtual();
        await limparCacheCaixaQr({
          chaveCache: chaveCacheCaixa,
          chaveAtiva: chaveStorageCaixa,
        });
        return null;
      }
    } catch {
      setCaixaPendenteBaixa(null);
    }

    const { idSalvo, cacheCompativel } = await lerCacheCaixaQr({
      igrejaId,
      idExplicitado,
      nomeCaixaConfigurado: NOME_CAIXA_PADRAO,
      chaveAtiva: chaveStorageCaixa,
      chaveCache: chaveCacheCaixa,
    });

    const cacheNormalizado = caixaPossuiLancamentos(cacheCompativel)
      ? { ...cacheCompativel, nomeCaixa: NOME_CAIXA_PADRAO, status: "aberto" }
      : null;
    if (cacheNormalizado) setCaixaAberto(cacheNormalizado);

    try {
      const remoto = await buscarCaixaAbertoQr({
        igrejaId,
        caixaIdPreferencial: idSalvo || idExplicitado,
      });
      if (
        remoto &&
        remoto.status === "aberto" &&
        remoto.igrejaId === igrejaId &&
        caixaPossuiLancamentos(remoto)
      ) {
        const remotoNormalizado = {
          ...remoto,
          nomeCaixa: NOME_CAIXA_PADRAO,
          status: "aberto",
        };
        setCaixaAberto(remotoNormalizado);
        await salvarCacheCaixa(remotoNormalizado);
        return remotoNormalizado;
      }
      if (cacheNormalizado) {
        setCaixaAberto(cacheNormalizado);
        return cacheNormalizado;
      }
      setCaixaAberto(null);
      setDocCaixaQrHistorico(null);
      return null;
    } catch {
      return cacheNormalizado || null;
    }
  }, [
    igrejaId,
    idExplicitado,
    chaveStorageCaixa,
    chaveCacheCaixa,
    limparVendaAtual,
    salvarCacheCaixa,
  ]);

  useFocusEffect(
    useCallback(() => {
      carregarCaixaDaIgreja();
    }, [carregarCaixaDaIgreja])
  );

  const caixaIdAtual =
    !caixaBloqueadoPorAprovacao && caixaPossuiLancamentos(caixaAberto)
      ? caixaAberto.id || ""
      : "";

  const configPixCaixa = useMemo(
    () => ({
      chavePix:
        configPadraoIgreja?.chavePix ||
        caixaAberto?.chavePix ||
        sessaoQr?.chavePix ||
        params?.chavePix ||
        metaAcessoQr?.chavePix ||
        "",
      nomeRecebedor:
        configPadraoIgreja?.nomeRecebedor ||
        caixaAberto?.nomeRecebedor ||
        sessaoQr?.nomeRecebedor ||
        params?.nomeRecebedor ||
        metaAcessoQr?.nomeRecebedor ||
        igrejaNome ||
        "",
      cidade:
        configPadraoIgreja?.cidade ||
        caixaAberto?.cidade ||
        sessaoQr?.cidade ||
        params?.cidade ||
        metaAcessoQr?.cidade ||
        "",
    }),
    [
      configPadraoIgreja,
      caixaAberto,
      sessaoQr,
      params,
      metaAcessoQr,
      igrejaNome,
    ]
  );

  const abrirModalQrConvidado = useCallback(async () => {
    if (caixaBloqueadoPorAprovacao) {
      showAlert({
        title: "Caixa aguardando aprovação",
        message:
          "O caixa anterior foi encerrado e aguarda baixa do tesoureiro ou admin antes de abrir outro.",
      });
      return;
    }
    if (!igrejaId) {
      showAlert({
        title: "Igreja não identificada",
        message: "Não foi possível identificar a igreja para gerar o QR Code.",
      });
      return;
    }

    setModalQrVisivel(true);
    if (qrConvidado?.payloadQr) return;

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
      setModalQrVisivel(false);
      showAlert({
        title: "Erro ao gerar QR Code",
        message:
          e?.message || "Não foi possível gerar o QR Code de compartilhamento.",
      });
    } finally {
      setGerandoQrConvidado(false);
    }
  }, [
    caixaBloqueadoPorAprovacao,
    igrejaId,
    igrejaNome,
    qrConvidado,
    configPixCaixa,
    caixaIdAtual,
    caixaAberto?.id,
    idExplicitado,
    auth,
    showAlert,
  ]);

  const totaisPorForma = useMemo(() => {
    if (caixaBloqueadoPorAprovacao || !caixaPossuiLancamentos(caixaAberto)) {
      return { especie: 0, pix: 0, depois: 0 };
    }
    return {
      especie: somarListaLancamentos(caixaAberto.lancamentosEspecie),
      pix: somarListaLancamentos(caixaAberto.lancamentosPix),
      depois: somarListaLancamentos(caixaAberto.lancamentosDepois),
    };
  }, [caixaBloqueadoPorAprovacao, caixaAberto]);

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

  const podeFecharCaixa =
    !caixaBloqueadoPorAprovacao &&
    caixaPossuiLancamentos(caixaAberto) &&
    totalGeralCaixa > 0;

  const confirmarFechamentoCaixa = useCallback(async () => {
    if (encerrandoCaixa || !podeFecharCaixa) return;
    try {
      setEncerrandoCaixa(true);
      const { caixaEncerrado } = await encerrarCaixaParaAprovacaoQr({
        caixaAberto,
        caixaIdAtual,
        igrejaId,
        igrejaNome,
        qrId,
        nomeCaixaPadrao: NOME_CAIXA_PADRAO,
        chaveCache: chaveCacheCaixa,
        chaveAtiva: chaveStorageCaixa,
        encerradoPorUid: auth?.user?.uid || auth?.uid || null,
        encerradoPorNome:
          auth?.user?.displayName ||
          auth?.user?.email ||
          (ehConvidadoQr ? "Convidado QR" : "Tesouraria"),
      });

      setModalFecharCaixaVisivel(false);
      setCaixaAberto(null);
      setCaixaPendenteBaixa(
        caixaEncerrado || { id: caixaIdAtual, status: "aguardando_aprovacao" }
      );
      setDocCaixaQrHistorico(null);
      setHistoricoAbertoId(null);
      limparVendaAtual();

      showAlert({
        title: "Caixa fechado",
        message:
          "O caixa foi encerrado e bloqueado até que o tesoureiro ou admin dê baixa no card do Home.",
      });
    } catch (e) {
      showAlert({
        title: "Erro ao fechar caixa",
        message: e?.message || "Não foi possível encerrar o caixa.",
      });
    } finally {
      setEncerrandoCaixa(false);
    }
  }, [
    encerrandoCaixa,
    podeFecharCaixa,
    caixaAberto,
    caixaIdAtual,
    igrejaId,
    igrejaNome,
    qrId,
    chaveCacheCaixa,
    chaveStorageCaixa,
    auth,
    ehConvidadoQr,
    limparVendaAtual,
    showAlert,
  ]);

  const modoHistoricoAtivo = tipoConteudo === "historico";
  const modoPagamentoAtivo =
    !modoHistoricoAtivo && !caixaBloqueadoPorAprovacao && formasPagamentoVisiveis;
  const modoAvulsoAtivo =
    tipoConteudo === "avulso" && !modoPagamentoAtivo && !caixaBloqueadoPorAprovacao;
  const modoProdutosAtivo =
    tipoConteudo === "produtos" &&
    !modoPagamentoAtivo &&
    !caixaBloqueadoPorAprovacao;

  useEffect(() => {
    navigation?.setOptions?.({
      title: NOME_CAIXA_PADRAO,
      headerLeft: ehConvidadoQr
        ? () => (
            <TouchableOpacity
              onPress={deslogarConvidado}
              disabled={saindoConvidado}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.75}
              style={[styles.headerBackBtn, { borderWidth: 0 }]}
            >
              <Ionicons name="arrow-back" size={22} color={text} />
            </TouchableOpacity>
          )
        : undefined,
      headerRight: () => (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            marginRight: 4,
          }}
        >
          {modoProdutosAtivo && (
            <TouchableOpacity
              onPress={irParaConfigurarCaixa}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.75}
              style={[styles.headerIconBtn, { borderWidth: 0 }]}
            >
              <Ionicons name="add" size={24} color={text} />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={abrirModalQrConvidado}
            disabled={caixaBloqueadoPorAprovacao}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            activeOpacity={0.75}
            style={[
              styles.headerIconBtn,
              {
                borderWidth: 0,
                opacity: caixaBloqueadoPorAprovacao ? 0.35 : 1,
              },
            ]}
          >
            <Ionicons name="qr-code-outline" size={21} color={text} />
          </TouchableOpacity>
        </View>
      ),
    });
  }, [
    navigation,
    ehConvidadoQr,
    deslogarConvidado,
    saindoConvidado,
    modoProdutosAtivo,
    irParaConfigurarCaixa,
    abrirModalQrConvidado,
    caixaBloqueadoPorAprovacao,
    text,
  ]);

  const carregarHistoricoCaixaQr = useCallback(
    async (idOverride = "") => {
      const idAlvo = String(idOverride || caixaIdAtual || "").trim();
      if (caixaBloqueadoPorAprovacao || !idAlvo) {
        setDocCaixaQrHistorico(null);
        return;
      }
      try {
        setCarregandoHistorico(true);
        const docRef = await buscarDocumentoCaixaQrPorId(idAlvo);
        setDocCaixaQrHistorico(
          docRef || (caixaPossuiLancamentos(caixaAberto) ? caixaAberto : null)
        );
      } finally {
        setCarregandoHistorico(false);
      }
    },
    [caixaBloqueadoPorAprovacao, caixaIdAtual, caixaAberto]
  );

  useEffect(() => {
    if (!igrejaId) return;
    const baseEscopo = `${igrejaId}_${qrId || "PADRAO"}`;
    if (
      escopoAnteriorRef.current &&
      escopoAnteriorRef.current !== baseEscopo
    ) {
      limparVendaAtual();
      setDocCaixaQrHistorico(null);
      setHistoricoAbertoId(null);
    }
    escopoAnteriorRef.current = baseEscopo;
    carregarCaixaDaIgreja();
  }, [igrejaId, qrId, chaveEscopoCaixa, carregarCaixaDaIgreja, limparVendaAtual]);

  useEffect(() => {
    if (caixaBloqueadoPorAprovacao) {
      limparVendaAtual();
      setDocCaixaQrHistorico(null);
      setHistoricoAbertoId(null);
    }
  }, [caixaBloqueadoPorAprovacao, limparVendaAtual]);

  useEffect(() => {
    if (tipoConteudo === "historico") carregarHistoricoCaixaQr();
    else setHistoricoAbertoId(null);
  }, [tipoConteudo, carregarHistoricoCaixaQr]);

  const buscarProdutos = useCallback(async () => {
    if (!igrejaId) {
      setCarregandoProdutos(false);
      return;
    }
    try {
      setCarregandoProdutos(true);
      setProdutos(await listarProdutosQr(igrejaId));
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
    await Promise.all([carregarConfigPadraoIgreja(), buscarProdutos()]);
    const caixaAtualizado = await carregarCaixaDaIgreja();
    if (tipoConteudo === "historico") {
      await carregarHistoricoCaixaQr(caixaAtualizado?.id || caixaIdAtual);
    }
    setRefreshing(false);
  }

  const excluirLancamentoHistorico = useCallback(
    async (item) => {
      if (!item || excluindoId || caixaBloqueadoPorAprovacao) return;
      const fonteAtual = caixaPossuiLancamentos(docCaixaQrHistorico)
        ? docCaixaQrHistorico
        : caixaPossuiLancamentos(caixaAberto)
        ? caixaAberto
        : null;

      try {
        setExcluindoId(item.__idHistorico);
        setHistoricoAbertoId(null);
        if (
          pagamentoDepoisPendente?.__idHistorico === item.__idHistorico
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
            caixaIdAtual: fonteAtual?.id || caixaIdAtual,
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
        await carregarCaixaDaIgreja();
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
      caixaBloqueadoPorAprovacao,
      docCaixaQrHistorico,
      caixaAberto,
      caixaIdAtual,
      pagamentoDepoisPendente,
      chaveCacheCaixa,
      chaveStorageCaixa,
      carregarHistoricoCaixaQr,
      carregarCaixaDaIgreja,
      showAlert,
    ]
  );

  const pedirConfirmacaoExcluirHistorico = useCallback(
    (item) => {
      if (!item || excluindoId || caixaBloqueadoPorAprovacao) return;
      const { label } = metaFormaHistorico(item.__forma, dark, {
        pixCor,
        negativo,
        entrada,
      });
      showAlert({
        title: "Excluir do histórico",
        message: `Deseja excluir este lançamento de ${label} (${formatarMoedaBr(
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
    [
      excluindoId,
      caixaBloqueadoPorAprovacao,
      dark,
      pixCor,
      negativo,
      entrada,
      showAlert,
      excluirLancamentoHistorico,
    ]
  );

  const handleSelecionarPagarDepois = useCallback(
    (item) => {
      if (
        !item ||
        item.__forma !== "depois" ||
        finalizandoVenda ||
        caixaBloqueadoPorAprovacao
      ) {
        return;
      }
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
      setFormasPagamentoVisiveis(true);
      setTipoConteudo("produtos");
      listaRef.current?.scrollToOffset?.({ offset: 0, animated: true });
    },
    [finalizandoVenda, caixaBloqueadoPorAprovacao]
  );

  const registrosHistorico = useMemo(() => {
    if (caixaBloqueadoPorAprovacao) return [];
    const fonte = caixaPossuiLancamentos(docCaixaQrHistorico)
      ? docCaixaQrHistorico
      : caixaPossuiLancamentos(caixaAberto)
      ? caixaAberto
      : null;
    return extrairLancamentosCamposCaixa(fonte);
  }, [caixaBloqueadoPorAprovacao, docCaixaQrHistorico, caixaAberto]);

  const itensCesta = useMemo(() => Object.values(cestaMap), [cestaMap]);

  const totalCesta = useMemo(
    () =>
      Number(
        itensCesta
          .reduce(
            (acc, entry) =>
              acc +
              (Number(entry.produto?.preco) || 0) *
                (Number(entry.quantidade) || 0),
            0
          )
          .toFixed(2)
      ),
    [itensCesta]
  );

  const qtdItensCesta = useMemo(
    () =>
      itensCesta.reduce(
        (acc, entry) => acc + (Number(entry.quantidade) || 0),
        0
      ),
    [itensCesta]
  );

  const temValorNoCarrinho =
    !caixaBloqueadoPorAprovacao && totalCesta > 0 && itensCesta.length > 0;
  const podeUsarDepois =
    !pagamentoDepoisPendente &&
    temValorNoCarrinho &&
    Boolean(nomeComprador.trim());

  useEffect(() => {
    if (!temValorNoCarrinho) {
      setFormaSelecionada(null);
      setFormasPagamentoVisiveis(false);
      setAvisoCompradorDepois(false);
    }
  }, [temValorNoCarrinho]);

  const exibindoParcial = !caixaBloqueadoPorAprovacao && totalCesta > 0;

  const valorDestaqueTopo = useMemo(() => {
    if (caixaBloqueadoPorAprovacao) {
      return formatarMoedaBr(caixaPendenteBaixa?.totalGeral || 0);
    }
    if (exibindoParcial) return formatarMoedaBr(totalCesta);
    if (totalCaixaOculto) return "            ";
    return formatarMoedaBr(totalGeralCaixa);
  }, [
    caixaBloqueadoPorAprovacao,
    caixaPendenteBaixa?.totalGeral,
    exibindoParcial,
    totalCesta,
    totalCaixaOculto,
    totalGeralCaixa,
  ]);

  const ocultarDestaqueTopo =
    !caixaBloqueadoPorAprovacao && !exibindoParcial && totalCaixaOculto;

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

  const adicionarNaCesta = useCallback(
    (produto) => {
      if (!produto?.id || caixaBloqueadoPorAprovacao) return;
      setCestaMap((prev) => {
        const base = { ...prev };
        delete base[ID_ITEM_PAGAMENTO_DEPOIS];
        return {
          ...base,
          [produto.id]: {
            produto,
            quantidade: (base[produto.id]?.quantidade || 0) + 1,
          },
        };
      });
      setPagamentoDepoisPendente(null);
    },
    [caixaBloqueadoPorAprovacao]
  );

  const valorAvulsoAtual = useMemo(
    () => Number((centavosAvulso / 100).toFixed(2)),
    [centavosAvulso]
  );

  const handleDigitoCalculadora = useCallback(
    (digito) => {
      if (caixaBloqueadoPorAprovacao) return;
      setCentavosAvulso((prev) => {
        const prox = prev * 10 + digito;
        if (prox > 99999999) return prev;
        return prox;
      });
    },
    [caixaBloqueadoPorAprovacao]
  );

  const handleApagarCalculadora = useCallback(() => {
    if (caixaBloqueadoPorAprovacao) return;
    setCentavosAvulso((prev) => Math.floor(prev / 10));
  }, [caixaBloqueadoPorAprovacao]);

  const handleLimparCalculadora = useCallback(() => {
    if (caixaBloqueadoPorAprovacao) return;
    setCentavosAvulso(0);
  }, [caixaBloqueadoPorAprovacao]);

  const handleAdicionarValorAvulso = useCallback(() => {
    if (caixaBloqueadoPorAprovacao) return;
    const valorNum = Number((centavosAvulso / 100).toFixed(2));
    if (!Number.isFinite(valorNum) || valorNum <= 0) {
      showAlert({
        title: "Valor inválido",
        message: "Digite um valor maior que zero para inserir na venda.",
      });
      return;
    }
    adicionarNaCesta({
      id: `${ID_ITEM_AVULSO}_${valorNum.toFixed(2)}`,
      nome: `Avulso (${formatarMoedaBr(valorNum)})`,
      preco: valorNum,
      avulso: true,
    });
    setCentavosAvulso(0);
    Keyboard.dismiss();
  }, [caixaBloqueadoPorAprovacao, centavosAvulso, adicionarNaCesta, showAlert]);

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
      return { ...prev, [produtoId]: { ...atual, quantidade: proxQtd } };
    });
  }, []);

  const confirmarFechamentoVenda = useCallback(
    async (formaPagamento, nomeCompradorOverride) => {
      if (finalizandoVenda || caixaBloqueadoPorAprovacao) return;
      const compradorTrim = String(
        nomeCompradorOverride !== undefined
          ? nomeCompradorOverride
          : nomeComprador
      ).trim();

      if (formaPagamento === "depois") {
        if (pagamentoDepoisPendente) return;
        if (!compradorTrim) {
          setAvisoCompradorDepois(true);
          showAlert({
            title: "Nome obrigatório",
            message: "Preencha o nome do comprador antes de fechar em Depois.",
          });
          setTimeout(() => compradorInputRef.current?.focus(), 120);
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
            nomeCaixaExibicao: NOME_CAIXA_PADRAO,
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
          const novoTotalEspecie = somarListaLancamentos(
            caixaAtualizado?.lancamentosEspecie ?? []
          );
          const novoTotalPix = somarListaLancamentos(
            caixaAtualizado?.lancamentosPix ?? []
          );
          const novoTotalDepois = somarListaLancamentos(novaListaDepois);
          const payloadRemocaoDepois = {
            lancamentosDepois: novaListaDepois,
            totalEspecie: novoTotalEspecie,
            totalPix: novoTotalPix,
            totalDepois: novoTotalDepois,
            totalGeral: Number(
              (novoTotalEspecie + novoTotalPix + novoTotalDepois).toFixed(2)
            ),
            atualizadoEm: Date.now(),
          };
          await updateDoc(
            doc(db, "caixasQr", caixaAtualizado.id),
            payloadRemocaoDepois
          );
          caixaFinal = { ...caixaAtualizado, ...payloadRemocaoDepois };
        }

        if (caixaFinal?.id && caixaFinal?.status === "aberto") {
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
        showAlert({ title: "Registro", message: mensagemConfirmacao });
      } catch (e) {
        await carregarCaixaDaIgreja();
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
      caixaBloqueadoPorAprovacao,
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
      salvarCacheCaixa,
      limparVendaAtual,
      carregarCaixaDaIgreja,
    ]
  );

  const handleConfirmarSelecionado = useCallback(() => {
    if (!formaSelecionada) return;
    if (caixaBloqueadoPorAprovacao) {
      showAlert({
        title: "Caixa aguardando aprovação",
        message:
          "Este caixa já foi fechado e aguarda baixa do tesoureiro ou admin no Home.",
      });
      return;
    }
    if (!temValorNoCarrinho) {
      showAlert({
        title: "Cesta vazia",
        message: "Selecione ao menos um produto ou informe um valor avulso.",
      });
      return;
    }
    if (formaSelecionada === "depois") {
      if (pagamentoDepoisPendente) return;
      const compradorTrim = nomeComprador.trim();
      if (!compradorTrim) {
        setAvisoCompradorDepois(true);
        setTimeout(() => compradorInputRef.current?.focus(), 120);
        return;
      }
      setAvisoCompradorDepois(false);
      confirmarFechamentoVenda("depois", compradorTrim);
      return;
    }
    confirmarFechamentoVenda(formaSelecionada);
  }, [
    formaSelecionada,
    caixaBloqueadoPorAprovacao,
    temValorNoCarrinho,
    pagamentoDepoisPendente,
    nomeComprador,
    confirmarFechamentoVenda,
    showAlert,
  ]);

  const handleAlternarFormasPagamento = useCallback(() => {
    if (caixaBloqueadoPorAprovacao || !temValorNoCarrinho) return;
    setFormasPagamentoVisiveis((prev) => {
      const proximo = !prev;
      if (!proximo) {
        setFormaSelecionada(null);
        setAvisoCompradorDepois(false);
      }
      return proximo;
    });
  }, [caixaBloqueadoPorAprovacao, temValorNoCarrinho]);

  const dadosLista = modoProdutosAtivo
    ? produtos
    : modoHistoricoAtivo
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
    !caixaBloqueadoPorAprovacao &&
    temValorNoCarrinho &&
    Boolean(formaSelecionada) &&
    (formaSelecionada !== "depois" || podeUsarDepois);

  const cabecalhoRolavel = useMemo(
    () => (
      <View
        style={[styles.cabecalhoStack, { width: "100%", overflow: "hidden" }]}
      >
        {caixaBloqueadoPorAprovacao && (
          <View
            style={[
              styles.avisoBloqueioCard,
              {
                backgroundColor: dark ? "#2A1515" : "#FEF2F2",
                borderColor: negativo,
              },
            ]}
          >
            <Ionicons name="receipt-outline" size={18} color={negativo} />
            <View style={styles.avisoBloqueioTextoCol}>
              <AppText
                variant="bold"
                style={[styles.avisoBloqueioTitulo, { color: negativo }]}
              >
                Caixa fechado · Aguardando baixa
              </AppText>
              <AppText
                variant="regular"
                style={[styles.avisoBloqueioDesc, { color: text }]}
              >
                Não é possível continuar este caixa até que o tesoureiro ou
                admin confirme ou rejeite o card no Home.
              </AppText>
            </View>
          </View>
        )}

        <View
          style={{
            flexDirection: "row",
            alignItems: "stretch",
            width: "100%",
            gap: 6,
          }}
        >
          {BOTOES_CONTEUDO.map((btn) => {
            const ativo = !modoPagamentoAtivo && tipoConteudo === btn.value;
            return (
              <TouchableOpacity
                key={btn.value}
                onPress={() => {
                  setFormasPagamentoVisiveis(false);
                  setFormaSelecionada(null);
                  setAvisoCompradorDepois(false);
                  setTipoConteudo(btn.value);
                }}
                activeOpacity={0.8}
                style={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: 44,
                  borderRadius: 12,
                  borderWidth: 0,
                  paddingHorizontal: 4,
                  paddingVertical: 7,
                  backgroundColor: ativo ? principal : cardBg,
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 2,
                }}
              >
                <Ionicons
                  name={btn.icon}
                  size={16}
                  color={ativo ? textoSobreCor : text}
                />
                <AppText
                  variant={ativo ? "bold" : "medium"}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={{
                    fontSize: 11,
                    color: ativo ? textoSobreCor : text,
                  }}
                >
                  {btn.label}
                </AppText>
              </TouchableOpacity>
            );
          })}

          <TouchableOpacity
            onPress={() => {
              if (!podeFecharCaixa || encerrandoCaixa || finalizandoVenda) return;
              Keyboard.dismiss();
              setModalFecharCaixaVisivel(true);
            }}
            disabled={!podeFecharCaixa || encerrandoCaixa || finalizandoVenda}
            activeOpacity={0.8}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: 44,
              borderRadius: 12,
              borderWidth: 0,
              paddingHorizontal: 4,
              paddingVertical: 7,
              backgroundColor: cardBg,
              alignItems: "center",
              justifyContent: "center",
              gap: 2,
              opacity: podeFecharCaixa ? 1 : 0.4,
            }}
          >
            <Ionicons
              name="receipt-outline"
              size={16}
              color={podeFecharCaixa ? negativo : muted}
            />
            <AppText
              variant="medium"
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={{
                fontSize: 11,
                color: podeFecharCaixa ? negativo : muted,
              }}
            >
              Fechar
            </AppText>
          </TouchableOpacity>
        </View>

        {!modoHistoricoAtivo && (
          <>
            <View
              style={[
                styles.cardUnicoCaixa,
                {
                  backgroundColor: cardBg,
                  width: "100%",
                  overflow: "hidden",
                },
              ]}
            >
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  if (!exibindoParcial) setTotaisExpandidos((prev) => !prev);
                }}
                style={[
                  styles.subtotaisTopoFaixa,
                  {
                    borderBottomWidth: modoPagamentoAtivo ? 1 : 0,
                    borderBottomColor: borderSubtle,
                  },
                ]}
              >
                {!totaisExpandidos || exibindoParcial ? (
                  <Animated.View
                    style={[
                      styles.totalGeralCentralWrap,
                      { opacity: totalOpacity, transform: [{ scale: totalScale }] },
                    ]}
                  >
                    <AppText
                      variant="regular"
                      style={[styles.subtotalLabel, { color: muted }]}
                    >
                      {caixaBloqueadoPorAprovacao
                        ? "Encerrado · Aguardando aprovação"
                        : exibindoParcial
                        ? qtdItensCesta > 1
                          ? `Parcial · ${qtdItensCesta} itens`
                          : "Parcial"
                        : "Total do Caixa"}
                    </AppText>

                    <View style={styles.totalValorFaixaCentral}>
                      <View style={styles.totalCentroFixo}>
                        <AppText
                          variant="bold"
                          numberOfLines={1}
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
                      </View>

                      {!exibindoParcial && (
                        <View style={styles.iconesDireitaAbsolutos}>
                          <TouchableOpacity
                            onPress={(e) => {
                              e?.stopPropagation?.();
                              setTotalCaixaOculto((prev) => !prev);
                            }}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            activeOpacity={0.75}
                            style={[styles.olhoTotalBtn, { borderWidth: 0 }]}
                          >
                            <Ionicons
                              name={
                                totalCaixaOculto
                                  ? "eye-off-outline"
                                  : "eye-outline"
                              }
                              size={18}
                              color={muted}
                            />
                          </TouchableOpacity>
                        </View>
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
                    {[
                      ["Espécie", totaisPorForma.especie],
                      ["Depois", totaisPorForma.depois],
                      ["PIX", totaisPorForma.pix],
                    ].map(([rotulo, val]) => (
                      <View key={rotulo} style={styles.subtotalCol}>
                        <AppText
                          variant="regular"
                          style={[styles.subtotalLabel, { color: muted }]}
                        >
                          {rotulo}
                        </AppText>
                        <AppText
                          variant="medium"
                          style={[styles.subtotalValor, { color: text }]}
                        >
                          {formatarMoedaBr(val)}
                        </AppText>
                      </View>
                    ))}
                  </Animated.View>
                )}
              </TouchableOpacity>

              {modoPagamentoAtivo && (
                <View
                  style={{
                    width: "100%",
                    alignSelf: "stretch",
                    overflow: "hidden",
                  }}
                >
                  <View
                    style={[
                      styles.corpoLinhaUnica,
                      { width: "100%", overflow: "hidden" },
                    ]}
                  >
                    <View
                      style={[
                        styles.colunaCaixaEsquerda,
                        { minWidth: 0, flexShrink: 1 },
                      ]}
                    >
                      {[
                        { key: "pix", label: "Pix", divisor: true },
                        { key: "especie", label: "Espécie", divisor: true },
                        { key: "depois", label: "Pagar Depois", divisor: false },
                      ].map((btn) => {
                        const bloqueadoPorDepois =
                          btn.key === "depois" && !!pagamentoDepoisPendente;
                        const desabilitado =
                          finalizandoVenda ||
                          !temValorNoCarrinho ||
                          bloqueadoPorDepois;
                        return (
                          <TouchableOpacity
                            key={btn.key}
                            style={[
                              styles.btnSelecaoPagamento,
                              btn.divisor && styles.btnSelecaoDivisor,
                              {
                                borderWidth: 0,
                                borderBottomWidth: btn.divisor ? 1 : 0,
                                borderBottomColor: borderSubtle,
                                opacity: desabilitado ? 0.4 : 1,
                              },
                            ]}
                            onPress={() => {
                              if (desabilitado) return;
                              setFormaSelecionada(btn.key);
                              if (btn.key !== "depois")
                                setAvisoCompradorDepois(false);
                            }}
                            disabled={desabilitado}
                            activeOpacity={0.8}
                          >
                            <AppText
                              variant={
                                formaSelecionada === btn.key ? "bold" : "medium"
                              }
                              numberOfLines={1}
                              style={[
                                styles.btnPagamentoTopoTexto,
                                { color: text },
                              ]}
                            >
                              {btn.label}
                            </AppText>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <View
                      style={[
                        styles.qrUnicoCol,
                        {
                          minWidth: 0,
                          flexShrink: 1,
                          overflow: "hidden",
                          borderLeftColor: borderSubtle,
                          backgroundColor: cardBg,
                        },
                      ]}
                    >
                      {!formaSelecionada ? (
                        <AppText
                          variant="medium"
                          style={[
                            styles.avisoAmostragemTexto,
                            { color: muted },
                          ]}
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
                            <View style={{ alignItems: "center" }}>
                              <Ionicons
                                name="qr-code-outline"
                                size={52}
                                color={text}
                              />
                              {!configPixCaixa.chavePix ? (
                                <AppText
                                  variant="medium"
                                  style={[
                                    styles.avisoAmostragemTexto,
                                    { color: muted },
                                  ]}
                                >
                                  Configure a chave Pix da igreja em
                                  Configurações antes de gerar o QR.
                                </AppText>
                              ) : null}
                            </View>
                          )}
                        </View>
                      ) : formaSelecionada === "depois" &&
                        !pagamentoDepoisPendente ? (
                        <View
                          style={[
                            styles.compradorCampoLinha,
                            {
                              width: "100%",
                              minWidth: 0,
                              backgroundColor: btnDepoisInativoBg,
                              borderWidth: 0,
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
                            placeholder="Comprador"
                            placeholderTextColor={placeholder}
                            returnKeyType="done"
                            onSubmitEditing={() => Keyboard.dismiss()}
                            style={[
                              styles.inputCompradorTopo,
                              { color: text, minWidth: 0, flex: 1 },
                            ]}
                          />
                          {!!nomeComprador && (
                            <TouchableOpacity
                              onPress={() => {
                                setNomeComprador("");
                                setAvisoCompradorDepois(false);
                              }}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              activeOpacity={0.75}
                              style={{ borderWidth: 0 }}
                            >
                              <Ionicons
                                name="close-circle"
                                size={16}
                                color={muted}
                              />
                            </TouchableOpacity>
                          )}
                        </View>
                      ) : (
                        <AppText
                          variant="regular"
                          style={[
                            styles.avisoAmostragemTexto,
                            { color: muted },
                          ]}
                        >
                          Pronto para confirmar em espécie.
                        </AppText>
                      )}
                    </View>
                  </View>

                  <View
                    style={{
                      width: "100%",
                      alignSelf: "stretch",
                      paddingHorizontal: 12,
                      paddingBottom: 12,
                      paddingTop: 4,
                    }}
                  >
                    <TouchableOpacity
                      style={[
                        styles.btnConfirmarAbaixoCaixa,
                        {
                          width: "auto",
                          alignSelf: "stretch",
                          flexShrink: 1,
                          minWidth: 0,
                          marginHorizontal: 0,
                          borderWidth: 0,
                          backgroundColor: principal,
                          opacity: confirmarHabilitado ? 1 : 0.45,
                        },
                      ]}
                      onPress={handleConfirmarSelecionado}
                      disabled={
                        finalizandoVenda ||
                        encerrandoCaixa ||
                        !confirmarHabilitado ||
                        (formaSelecionada === "depois" &&
                          !!pagamentoDepoisPendente)
                      }
                      activeOpacity={0.85}
                    >
                      {finalizandoVenda ? (
                        <ActivityIndicator size="small" color={textoSobreCor} />
                      ) : (
                        <AppText
                          variant="bold"
                          numberOfLines={1}
                          style={[
                            styles.btnConfirmarPixTopoTexto,
                            { color: textoSobreCor },
                          ]}
                        >
                          Confirmar
                        </AppText>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>

            {modoAvulsoAtivo && (
              <View
                style={[
                  styles.avulsoCard,
                  {
                    width: "100%",
                    backgroundColor: cardBg,
                    borderWidth: 0,
                    padding: 12,
                    gap: 10,
                  },
                ]}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    width: "100%",
                    backgroundColor: softBg,
                    borderRadius: 12,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    gap: 8,
                  }}
                >
                  <AppText
                    variant="regular"
                    numberOfLines={1}
                    style={{ fontSize: 13, color: muted }}
                  >
                    Valor avulso
                  </AppText>
                  <AppText
                    variant="bold"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                    style={{ fontSize: 20, color: text, flexShrink: 1 }}
                  >
                    {formatarMoedaBr(valorAvulsoAtual)}
                  </AppText>
                </View>

                <View style={{ width: "100%", gap: 8 }}>
                  {[
                    [1, 2, 3],
                    [4, 5, 6],
                    [7, 8, 9],
                  ].map((linha) => (
                    <View
                      key={linha.join("-")}
                      style={{ flexDirection: "row", width: "100%", gap: 8 }}
                    >
                      {linha.map((digito) => (
                        <TouchableOpacity
                          key={digito}
                          disabled={caixaBloqueadoPorAprovacao}
                          onPress={() => handleDigitoCalculadora(digito)}
                          activeOpacity={0.75}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            height: 46,
                            borderRadius: 10,
                            borderWidth: 0,
                            backgroundColor: softBg,
                            alignItems: "center",
                            justifyContent: "center",
                            opacity: caixaBloqueadoPorAprovacao ? 0.45 : 1,
                          }}
                        >
                          <AppText
                            variant="bold"
                            style={{ fontSize: 18, color: text }}
                          >
                            {String(digito)}
                          </AppText>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ))}

                  <View
                    style={{ flexDirection: "row", width: "100%", gap: 8 }}
                  >
                    <TouchableOpacity
                      disabled={caixaBloqueadoPorAprovacao}
                      onPress={handleLimparCalculadora}
                      activeOpacity={0.75}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        height: 46,
                        borderRadius: 10,
                        borderWidth: 0,
                        backgroundColor: softBg,
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: caixaBloqueadoPorAprovacao ? 0.45 : 1,
                      }}
                    >
                      <AppText
                        variant="bold"
                        style={{ fontSize: 15, color: negativo }}
                      >
                        C
                      </AppText>
                    </TouchableOpacity>

                    <TouchableOpacity
                      disabled={caixaBloqueadoPorAprovacao}
                      onPress={() => handleDigitoCalculadora(0)}
                      activeOpacity={0.75}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        height: 46,
                        borderRadius: 10,
                        borderWidth: 0,
                        backgroundColor: softBg,
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: caixaBloqueadoPorAprovacao ? 0.45 : 1,
                      }}
                    >
                      <AppText
                        variant="bold"
                        style={{ fontSize: 18, color: text }}
                      >
                        0
                      </AppText>
                    </TouchableOpacity>

                    <TouchableOpacity
                      disabled={caixaBloqueadoPorAprovacao}
                      onPress={handleApagarCalculadora}
                      activeOpacity={0.75}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        height: 46,
                        borderRadius: 10,
                        borderWidth: 0,
                        backgroundColor: softBg,
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: caixaBloqueadoPorAprovacao ? 0.45 : 1,
                      }}
                    >
                      <Ionicons
                        name="backspace-outline"
                        size={20}
                        color={text}
                      />
                    </TouchableOpacity>
                  </View>
                </View>

                <TouchableOpacity
                  style={[
                    styles.btnAdicionarAvulso,
                    {
                      width: "100%",
                      borderWidth: 0,
                      backgroundColor: principal,
                      height: 46,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                      opacity:
                        caixaBloqueadoPorAprovacao || valorAvulsoAtual <= 0
                          ? 0.45
                          : 1,
                    },
                  ]}
                  disabled={
                    caixaBloqueadoPorAprovacao || valorAvulsoAtual <= 0
                  }
                  onPress={handleAdicionarValorAvulso}
                  activeOpacity={0.85}
                >
                  <Ionicons name="add" size={20} color={textoSobreCor} />
                  <AppText
                    variant="bold"
                    numberOfLines={1}
                    style={[styles.btnAvulsoTexto, { color: textoSobreCor }]}
                  >
                    Inserir na venda
                  </AppText>
                </TouchableOpacity>
              </View>
            )}

            {temValorNoCarrinho && (
              <TouchableOpacity
                style={[
                  styles.btnConfirmarAbaixoCaixa,
                  {
                    width: "auto",
                    alignSelf: "stretch",
                    flexShrink: 1,
                    minWidth: 0,
                    marginHorizontal: 0,
                    borderWidth: 0,
                    backgroundColor: modoPagamentoAtivo ? softBg : principal,
                  },
                ]}
                onPress={handleAlternarFormasPagamento}
                disabled={finalizandoVenda || encerrandoCaixa}
                activeOpacity={0.85}
              >
                <AppText
                  variant="bold"
                  numberOfLines={1}
                  style={[
                    styles.btnConfirmarPixTopoTexto,
                    { color: modoPagamentoAtivo ? principal : textoSobreCor },
                  ]}
                >
                  {modoPagamentoAtivo ? "Voltar aos itens" : "Pagar Agora"}
                </AppText>
              </TouchableOpacity>
            )}
          </>
        )}
      </View>
    ),
    [
      caixaBloqueadoPorAprovacao,
      dark,
      negativo,
      text,
      modoPagamentoAtivo,
      tipoConteudo,
      principal,
      cardBg,
      textoSobreCor,
      podeFecharCaixa,
      encerrandoCaixa,
      finalizandoVenda,
      muted,
      modoHistoricoAtivo,
      borderSubtle,
      exibindoParcial,
      totaisExpandidos,
      totalOpacity,
      totalScale,
      qtdItensCesta,
      valorDestaqueTopo,
      ocultarDestaqueTopo,
      ocultoBg,
      totalCaixaOculto,
      subtotaisOpacity,
      subtotaisTranslateY,
      totaisPorForma,
      temValorNoCarrinho,
      pagamentoDepoisPendente,
      formaSelecionada,
      payloadPixTempoReal,
      btnDepoisInativoBg,
      avisoCompradorDepois,
      nomeComprador,
      placeholder,
      confirmarHabilitado,
      handleConfirmarSelecionado,
      modoAvulsoAtivo,
      softBg,
      valorAvulsoAtual,
      handleDigitoCalculadora,
      handleLimparCalculadora,
      handleApagarCalculadora,
      handleAdicionarValorAvulso,
      handleAlternarFormasPagamento,
    ]
  );

  const estaCarregandoLista =
    (modoProdutosAtivo && carregandoProdutos && produtos.length === 0) ||
    (modoHistoricoAtivo &&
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
              modoHistoricoAtivo
                ? item.__idHistorico || `hist_${index}`
                : item.id
            }
            ListHeaderComponent={cabecalhoRolavel}
            contentContainerStyle={[styles.listaContent, { paddingBottom: 24 }]}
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
              modoProdutosAtivo ? (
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
                    Toque em + no topo para cadastrar produtos ou alterne para
                    Avulso.
                  </AppText>
                </View>
              ) : modoHistoricoAtivo ? (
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
                    {caixaBloqueadoPorAprovacao
                      ? "Caixa encerrado e pendente de baixa"
                      : "Nenhum registro no histórico"}
                  </AppText>
                  <AppText
                    variant="regular"
                    style={[styles.emptySub, { color: muted }]}
                  >
                    {caixaBloqueadoPorAprovacao
                      ? "O lançamento do histórico deste caixa já foi enviado para confirmação no Home."
                      : "As contas fechadas por Espécie, PIX ou Depois aparecerão aqui."}
                  </AppText>
                </View>
              ) : null
            }
            renderItem={({ item, index }) => {
              if (modoHistoricoAtivo) {
                const ehUltimoRegistrado = index === 0;
                const ehDepois = item.__forma === "depois";
                const meta = metaFormaHistorico(item.__forma, dark, {
                  pixCor,
                  negativo,
                  entrada,
                });
                const comprador = String(
                  item?.nomeComprador || item?.comprador || ""
                ).trim();
                const subParts = [
                  comprador || null,
                  formatarDataHoraRegistro(item) || null,
                  resumirItensRegistro(item, item.__forma) || null,
                ].filter(Boolean);
                const estaExcluindo = excluindoId === item.__idHistorico;
                const jaSelecionadoParaPagar =
                  pagamentoDepoisPendente?.__idHistorico === item.__idHistorico;

                return (
                  <View style={styles.historicoItemLinha}>
                    <View style={styles.historicoSwipeFlex}>
                      <SwipeCard
                        icon={meta.icon}
                        iconColor={meta.color}
                        tint={meta.tint}
                        title={meta.label}
                        subtitle={subParts.join(" · ")}
                        value={
                          estaExcluindo
                            ? "Excluindo..."
                            : formatarMoedaBr(item.__valor)
                        }
                        open={
                          !caixaBloqueadoPorAprovacao &&
                          ehUltimoRegistrado &&
                          historicoAbertoId === item.__idHistorico
                        }
                        onOpenChange={(isOpen) =>
                          setHistoricoAbertoId(
                            !caixaBloqueadoPorAprovacao &&
                              isOpen &&
                              ehUltimoRegistrado
                              ? item.__idHistorico
                              : null
                          )
                        }
                        actions={
                          !caixaBloqueadoPorAprovacao && ehUltimoRegistrado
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

                    {ehDepois && !caixaBloqueadoPorAprovacao && (
                      <TouchableOpacity
                        onPress={() => handleSelecionarPagarDepois(item)}
                        disabled={finalizandoVenda || estaExcluindo}
                        activeOpacity={0.85}
                        style={[
                          styles.btnPagarDepoisHistorico,
                          {
                            borderWidth: 0,
                            backgroundColor: jaSelecionadoParaPagar
                              ? softBg
                              : principal,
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
                  disabled={caixaBloqueadoPorAprovacao}
                  activeOpacity={0.8}
                  style={[
                    styles.produtoCardRow,
                    {
                      backgroundColor: cardBg,
                      opacity: caixaBloqueadoPorAprovacao ? 0.55 : 1,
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
                          { backgroundColor: softBg, borderWidth: 0 },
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
        visible={modalFecharCaixaVisivel}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!encerrandoCaixa) setModalFecharCaixaVisivel(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalConfirmarFecharCard,
              { backgroundColor: cardBg, borderColor: borderSubtle },
            ]}
          >
            <View style={styles.modalConfirmarTopo}>
              <View
                style={[
                  styles.modalConfirmarIconeBadge,
                  { backgroundColor: dark ? "#2A1515" : "#FEF2F2" },
                ]}
              >
                <Ionicons name="receipt-outline" size={20} color={negativo} />
              </View>
              <View style={styles.modalConfirmarTituloCol}>
                <AppText
                  variant="bold"
                  style={[styles.modalConfirmarTitulo, { color: text }]}
                >
                  Confirmar fechamento do caixa
                </AppText>
                <AppText
                  variant="regular"
                  style={[styles.modalConfirmarSub, { color: muted }]}
                >
                  Isso encerra a conta e bloqueia novos lançamentos neste caixa
                  até a baixa no Home.
                </AppText>
              </View>
            </View>

            <View
              style={[
                styles.modalResumoCaixaBox,
                { backgroundColor: softBg, borderColor: borderSubtle },
              ]}
            >
              <View style={styles.modalResumoLinha}>
                <AppText
                  variant="regular"
                  style={[styles.modalResumoLabel, { color: muted }]}
                >
                  Total do caixa
                </AppText>
                <AppText
                  variant="bold"
                  style={[styles.modalResumoTotalValor, { color: text }]}
                >
                  {formatarMoedaBr(totalGeralCaixa)}
                </AppText>
              </View>
              {[
                ["PIX", totaisPorForma.pix],
                ["Espécie", totaisPorForma.especie],
                ["Depois", totaisPorForma.depois],
              ].map(([rotulo, val]) => (
                <View key={rotulo} style={styles.modalResumoLinha}>
                  <AppText
                    variant="regular"
                    style={[styles.modalResumoLabel, { color: muted }]}
                  >
                    {rotulo}
                  </AppText>
                  <AppText
                    variant="medium"
                    style={[styles.modalResumoValor, { color: text }]}
                  >
                    {formatarMoedaBr(val)}
                  </AppText>
                </View>
              ))}
            </View>

            <View style={styles.modalConfirmarAcoesRow}>
              <TouchableOpacity
                onPress={() => setModalFecharCaixaVisivel(false)}
                disabled={encerrandoCaixa}
                activeOpacity={0.8}
                style={[
                  styles.modalBtnCancelarFechar,
                  { backgroundColor: softBg, borderWidth: 0 },
                ]}
              >
                <AppText
                  variant="medium"
                  style={[styles.modalBtnCancelarTexto, { color: text }]}
                >
                  Cancelar
                </AppText>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={confirmarFechamentoCaixa}
                disabled={encerrandoCaixa}
                activeOpacity={0.85}
                style={[
                  styles.modalBtnConfirmarFechar,
                  { backgroundColor: principal, borderWidth: 0 },
                ]}
              >
                {encerrandoCaixa ? (
                  <ActivityIndicator size="small" color={textoSobreCor} />
                ) : (
                  <AppText
                    variant="bold"
                    style={[
                      styles.modalBtnConfirmarTexto,
                      { color: textoSobreCor },
                    ]}
                  >
                    Fechar caixa
                  </AppText>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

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
                {NOME_CAIXA_PADRAO}
              </AppText>
              <TouchableOpacity
                onPress={() => setModalQrVisivel(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                activeOpacity={0.75}
                style={{ borderWidth: 0 }}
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
  headerRightGroup: { flexDirection: "row", alignItems: "center", gap: 14 },
  headerIconBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  cabecalhoStack: { gap: 7, marginBottom: 2 },
  avisoBloqueioCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  avisoBloqueioTextoCol: { flex: 1, gap: 2 },
  avisoBloqueioTitulo: { fontSize: 13.5 },
  avisoBloqueioDesc: { fontSize: 12, lineHeight: 17 },
  cardUnicoCaixa: { borderRadius: 18, overflow: "hidden" },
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
  totalValorFaixaCentral: {
    width: "100%",
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 3,
    minHeight: 30,
  },
  totalCentroFixo: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 56,
  },
  iconesDireitaAbsolutos: {
    position: "absolute",
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 6,
  },
  totalGeralValor: {
    fontSize: 24,
    lineHeight: 28,
    textAlign: "center",
    borderRadius: 8,
    overflow: "hidden",
  },
  olhoTotalBtn: { padding: 2, alignItems: "center", justifyContent: "center" },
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
  btnSelecaoDivisor: { borderBottomWidth: StyleSheet.hairlineWidth },
  btnPagamentoTopoTexto: { fontSize: 13.5 },
  compradorCampoLinha: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    gap: 7,
    minHeight: 40,
    paddingHorizontal: 10,
  },
  inputCompradorTopo: { flex: 1, fontSize: 13.5, paddingVertical: 4 },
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
  btnConfirmarPixTopoTexto: { fontSize: 13.5 },
  subtotalCol: { alignItems: "center" },
  subtotalLabel: { fontSize: 12 },
  subtotalValor: {
    fontSize: 14,
    lineHeight: 22,
    marginTop: 3,
    paddingHorizontal: 6,
    borderRadius: 6,
    overflow: "hidden",
  },
  rodapeProdutosWrap: { marginTop: 6, alignItems: "flex-end" },
  btnCadastrarRodapeProdutos: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  btnCadastrarRodapeTexto: { fontSize: 12 },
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
  seletorModoTexto: { fontSize: 13 },
  avulsoCard: { borderRadius: 18, padding: 14, gap: 10 },
  avulsoAppInput: { marginBottom: 0 },
  btnAdicionarAvulso: {
    height: 48,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  btnAvulsoTexto: { fontSize: 14 },
  centroCarregando: { flex: 1, justifyContent: "center", alignItems: "center" },
  listaContent: { paddingHorizontal: 14, paddingTop: 10, gap: 7 },
  historicoItemLinha: { flexDirection: "row", alignItems: "center", gap: 8 },
  historicoSwipeFlex: { flex: 1, minWidth: 0 },
  btnPagarDepoisHistorico: {
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  btnPagarDepoisTexto: { fontSize: 13 },
  produtoCardRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    paddingHorizontal: 21,
    paddingVertical: 14,
    gap: 10,
  },
  produtoInfoCol: { flex: 1, minWidth: 0 },
  produtoTitulo: { fontSize: 14.5 },
  produtoSubtitulo: { fontSize: 12, marginTop: 2 },
  acoesQtdRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  badgeQtd: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 9 },
  badgeQtdTexto: { fontSize: 11.5 },
  btnRetirarInline: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyBox: { marginTop: 56, alignItems: "center", paddingHorizontal: 24 },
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
  modalConfirmarFecharCard: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 20,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 14,
  },
  modalConfirmarTopo: { flexDirection: "row", alignItems: "flex-start", gap: 11 },
  modalConfirmarIconeBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  modalConfirmarTituloCol: { flex: 1, gap: 3 },
  modalConfirmarTitulo: { fontSize: 15.5 },
  modalConfirmarSub: { fontSize: 12.5, lineHeight: 17 },
  modalResumoCaixaBox: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  modalResumoLinha: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalResumoLabel: { fontSize: 12.5 },
  modalResumoTotalValor: { fontSize: 15 },
  modalResumoValor: { fontSize: 13 },
  modalConfirmarAcoesRow: { flexDirection: "row", gap: 8 },
  modalBtnCancelarFechar: {
    flex: 1,
    height: 44,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBtnCancelarTexto: { fontSize: 13.5 },
  modalBtnConfirmarFechar: {
    flex: 1.2,
    height: 44,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBtnConfirmarTexto: { fontSize: 13.5 },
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
  modalQrTitulo: { fontSize: 14.5, flex: 1 },
  modalQrSub: { width: "100%", fontSize: 12, marginTop: 3, marginBottom: 10 },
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