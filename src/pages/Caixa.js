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
import { arrayRemove, doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { db } from "../firebaseConnection";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import SwipeCard from "../componentes/SwipeCard";
import { useAppAlert } from "../context/AlertContext";
import { useAuth } from "../context/AuthContext";
import { useIgreja } from "../context/IgrejaContext";
import { criarQrAcesso12h } from "../services/qrAcessoService";
import {
  buscarCaixaAbertoQr,
  carregarConfigCaixaQr,
  CONFIG_PIX_TESTE,
  fecharVendaCaixaQr,
  formatarMoedaBr,
  gerarIdCaixaQr,
  gerarPayloadPix,
  lerCacheCaixaQr,
  listarProdutosQr,
  montarChavesEscopoCaixa,
  normalizarSlugCaixa,
  parsePrecoInput,
  salvarCacheCaixaQr,
} from "../services/caixaService";

const ID_ITEM_AVULSO = "__valor_avulso__";
const ID_ITEM_PAGAMENTO_DEPOIS = "__pagamento_depois__";
const NOME_CAIXA_PADRAO = "Caixa Vendas";
const DURACAO_QR_CONVIDADO_HORAS = 24;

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

function extrairTimestampRegistro(reg) {
  const raw =
    reg?.criadoEm ||
    reg?.createdAt ||
    reg?.dataHora ||
    reg?.data ||
    reg?.timestamp ||
    null;
  if (!raw) return 0;
  if (typeof raw === "number") return raw;
  if (typeof raw?.toMillis === "function") return raw.toMillis();
  if (typeof raw?.seconds === "number") return raw.seconds * 1000;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatarDataHoraRegistro(reg) {
  const ts = extrairTimestampRegistro(reg);
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function normalizarColecaoLancamento(colecao) {
  if (!colecao) return [];
  if (Array.isArray(colecao)) {
    return colecao.filter((item) => item && typeof item === "object");
  }
  if (typeof colecao === "object") {
    return Object.entries(colecao)
      .map(([id, item]) =>
        item && typeof item === "object" ? { id, ...item } : null
      )
      .filter(Boolean);
  }
  return [];
}

function extrairValorRegistro(reg) {
  const candidato =
    reg?.total ?? reg?.valor ?? reg?.valorTotal ?? reg?.quantia ?? reg?.preco;
  if (typeof candidato === "number") return candidato;
  if (typeof candidato === "string") {
    return Number(parsePrecoInput(candidato).toFixed(2));
  }
  return 0;
}

function somarListaLancamentos(colecao) {
  const lista = normalizarColecaoLancamento(colecao);
  const soma = lista.reduce(
    (acc, item) => acc + (extrairValorRegistro(item) || 0),
    0
  );
  return Number(Math.max(0, soma).toFixed(2));
}

function caixaPossuiLancamentos(docCaixa) {
  if (
    !docCaixa ||
    typeof docCaixa !== "object" ||
    docCaixa.status !== "aberto"
  ) {
    return false;
  }
  const especieItens = normalizarColecaoLancamento(docCaixa?.lancamentosEspecie);
  const pixItens = normalizarColecaoLancamento(docCaixa?.lancamentosPix);
  const depoisItens = normalizarColecaoLancamento(docCaixa?.lancamentosDepois);

  if (
    especieItens.length === 0 &&
    pixItens.length === 0 &&
    depoisItens.length === 0
  ) {
    return false;
  }

  const somaTotal =
    somarListaLancamentos(especieItens) +
    somarListaLancamentos(pixItens) +
    somarListaLancamentos(depoisItens);

  return somaTotal > 0;
}

function resumirItensRegistro(reg, forma) {
  if (Array.isArray(reg?.itens) && reg.itens.length > 0) {
    return reg.itens
      .map((entry) => {
        const nome = entry?.produto?.nome || entry?.nome || "Item";
        const qtd = Number(entry?.quantidade || entry?.qtd || 1);
        return qtd > 1 ? `${qtd}x ${nome}` : nome;
      })
      .join(", ");
  }
  if (reg?.descricao) return String(reg.descricao);
  if (reg?.observacao) return String(reg.observacao);
  if (reg?.nome) return String(reg.nome);
  if (forma === "pix") return "Recebimento via PIX";
  if (forma === "depois") return "Conta marcada para Depois";
  return "Recebimento em espécie";
}

function extrairLancamentosCamposCaixa(docCaixa) {
  if (!caixaPossuiLancamentos(docCaixa)) {
    return [];
  }
  const origens = [
    { campo: "lancamentosEspecie", forma: "especie" },
    { campo: "lancamentosPix", forma: "pix" },
    { campo: "lancamentosDepois", forma: "depois" },
  ];

  const combinados = [];
  for (const { campo, forma } of origens) {
    const lista = normalizarColecaoLancamento(docCaixa?.[campo]);
    lista.forEach((item, idx) => {
      combinados.push({
        ...item,
        __rawItem: item,
        __campoOrigem: campo,
        __indiceOrigem: idx,
        __forma: forma,
        __valor: extrairValorRegistro(item),
        __ts: extrairTimestampRegistro(item),
        __idHistorico: String(
          item?.id || item?.vendaId || item?.codigo || `${campo}_${idx}`
        ),
      });
    });
  }

  return combinados.sort((a, b) => b.__ts - a.__ts);
}

function removerItemDeColecao(colecao, itemAlvo) {
  const listaAtual = normalizarColecaoLancamento(colecao);
  let novaLista = [];
  let itemRemovido = itemAlvo?.__rawItem || null;

  if (Array.isArray(colecao)) {
    const idxAlvo =
      itemAlvo?.__indiceOrigem != null &&
      itemAlvo.__indiceOrigem >= 0 &&
      itemAlvo.__indiceOrigem < colecao.length
        ? itemAlvo.__indiceOrigem
        : colecao.findIndex(
            (entry) =>
              entry === itemAlvo?.__rawItem ||
              (entry?.id &&
                itemAlvo?.id &&
                String(entry.id) === String(itemAlvo.id))
          );

    if (idxAlvo >= 0) {
      itemRemovido = colecao[idxAlvo];
      novaLista = colecao.filter((_, i) => i !== idxAlvo);
    } else {
      novaLista = colecao.filter(
        (entry) =>
          !(
            entry?.id &&
            itemAlvo?.id &&
            String(entry.id) === String(itemAlvo.id)
          )
      );
    }
  } else if (colecao && typeof colecao === "object") {
    const mapaAtual = { ...colecao };
    const chaveObjeto = Object.keys(mapaAtual).find(
      (k) =>
        k === String(itemAlvo?.id || "") ||
        mapaAtual[k] === itemAlvo?.__rawItem ||
        (mapaAtual[k]?.id &&
          itemAlvo?.id &&
          String(mapaAtual[k].id) === String(itemAlvo.id))
    );
    if (chaveObjeto) {
      itemRemovido = mapaAtual[chaveObjeto];
      delete mapaAtual[chaveObjeto];
    }
    novaLista = mapaAtual;
  } else {
    novaLista = listaAtual.filter(
      (entry) =>
        !(
          entry?.id &&
          itemAlvo?.id &&
          String(entry.id) === String(itemAlvo.id)
        )
    );
  }

  return { novaLista, itemRemovido };
}

async function limparCacheCaixaQr({ chaveCache, chaveAtiva }) {
  try {
    if (chaveCache) await AsyncStorage.removeItem(chaveCache);
    if (chaveAtiva) await AsyncStorage.removeItem(chaveAtiva);
  } catch {}
}

async function buscarDocumentoCaixaQrPorId(caixaId) {
  const idLimpo = String(caixaId || "").trim();
  if (!idLimpo || !db) return null;

  try {
    const snap = await getDoc(doc(db, "caixasQr", idLimpo));
    if (!snap?.exists?.()) return null;
    const dados = snap.data() || {};
    if (!caixaPossuiLancamentos(dados)) return null;
    return {
      id: snap.id,
      ...dados,
    };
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

  const [formaSelecionada, setFormaSelecionada] = useState("especie");
  const [valorAvulsoTexto, setValorAvulsoTexto] = useState("");
  const [cestaMap, setCestaMap] = useState({});
  const [pagamentoDepoisPendente, setPagamentoDepoisPendente] = useState(null);
  const [nomeComprador, setNomeComprador] = useState("");
  const [avisoCompradorDepois, setAvisoCompradorDepois] = useState(false);
  const [finalizandoVenda, setFinalizandoVenda] = useState(false);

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
    } catch {
      // navigation.navigate("ConfigurarCaixaQrPage", payloadRota);
    }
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

  const configPixCaixa = useMemo(() => {
    return {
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
    };
  }, [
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
  ]);

  const abrirModalQrConvidado = useCallback(async () => {
    if (!igrejaId) {
      showAlert({
        title: "Igreja não identificada",
        message: "Não foi possível identificar a igreja para gerar o QR Code.",
      });
      return;
    }

    setModalQrVisivel(true);
    if (qrConvidado?.payloadQr && (qrConvidado?.expiraEm || 0) > Date.now()) {
      return;
    }

    try {
      setGerandoQrConvidado(true);
      const chaveLimpa = String(
        configPixCaixa?.chavePix || CONFIG_PIX_TESTE.chavePix
      ).trim();
      const recebedorLimpo = String(
        configPixCaixa?.nomeRecebedor ||
          CONFIG_PIX_TESTE.nomeRecebedor ||
          igrejaNome ||
          ""
      ).trim();

      const agora = Date.now();
      const expiraEmCalculado =
        agora + DURACAO_QR_CONVIDADO_HORAS * 60 * 60 * 1000;
      const caixaIdAlvo =
        caixaIdAtual ||
        caixaAberto?.id ||
        idExplicitado ||
        `${gerarIdCaixaQr(igrejaId)}_${Math.random().toString(36).slice(2, 6)}`;

      const passeQr = await criarQrAcesso12h({
        igrejaId,
        igrejaNome,
        criadoPorUid: auth?.user?.uid || auth?.uid || null,
        criadoPorNome:
          auth?.user?.displayName || auth?.user?.email || "Tesouraria",
        rota: "PaginaQr",
        titulo: NOME_CAIXA_PADRAO,
        duracaoHoras: DURACAO_QR_CONVIDADO_HORAS,
        expiraEm: expiraEmCalculado,
      });

      const expiraFinal = passeQr?.expiraEm || expiraEmCalculado;

      await updateDoc(doc(db, "acessosQr", passeQr.qrId), {
        caixaId: caixaIdAlvo,
        nomeCaixa: NOME_CAIXA_PADRAO,
        chavePix: chaveLimpa,
        nomeRecebedor: recebedorLimpo || CONFIG_PIX_TESTE.nomeRecebedor,
        duracaoHoras: DURACAO_QR_CONVIDADO_HORAS,
        expiraEm: expiraFinal,
      });

      await setDoc(
        doc(db, "caixasQr", caixaIdAlvo),
        {
          igrejaId,
          igrejaNome,
          nomeCaixa: NOME_CAIXA_PADRAO,
          chavePix: chaveLimpa,
          nomeRecebedor: recebedorLimpo || CONFIG_PIX_TESTE.nomeRecebedor,
          qrId: passeQr.qrId,
          qrDuracaoHoras: DURACAO_QR_CONVIDADO_HORAS,
          qrExpiraEm: expiraFinal,
          status: "aberto",
          atualizadoEm: agora,
        },
        { merge: true }
      );

      setQrConvidado({
        qrId: passeQr.qrId,
        payloadQr: passeQr.payloadQr,
        expiraEm: expiraFinal,
        duracaoHoras: DURACAO_QR_CONVIDADO_HORAS,
        caixaId: caixaIdAlvo,
        nomeCaixa: NOME_CAIXA_PADRAO,
      });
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
  }, [navigation, nomeCaixaExibicao, abrirModalQrConvidado, text]);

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
    setCestaMap({});
    setPagamentoDepoisPendente(null);
    setNomeComprador("");
    setAvisoCompradorDepois(false);
    setDocCaixaQrHistorico(null);
    setHistoricoAbertoId(null);
    carregarCaixaDaIgreja();
  }, [chaveEscopoCaixa, carregarCaixaDaIgreja]);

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

      const idAlvoCaixa = fonteAtual?.id || caixaIdAtual;
      if (!idAlvoCaixa || !db) return;

      const campoOrigem = item.__campoOrigem;
      const { novaLista, itemRemovido } = removerItemDeColecao(
        fonteAtual?.[campoOrigem],
        item
      );

      const listaEspecieFinal =
        campoOrigem === "lancamentosEspecie"
          ? novaLista
          : fonteAtual?.lancamentosEspecie ?? [];
      const listaPixFinal =
        campoOrigem === "lancamentosPix"
          ? novaLista
          : fonteAtual?.lancamentosPix ?? [];
      const listaDepoisFinal =
        campoOrigem === "lancamentosDepois"
          ? novaLista
          : fonteAtual?.lancamentosDepois ?? [];

      const novoTotalEspecie = somarListaLancamentos(listaEspecieFinal);
      const novoTotalPix = somarListaLancamentos(listaPixFinal);
      const novoTotalDepois = somarListaLancamentos(listaDepoisFinal);
      const novoTotalGeral = Number(
        (novoTotalEspecie + novoTotalPix + novoTotalDepois).toFixed(2)
      );
      const semLancamentosRestantes =
        normalizarColecaoLancamento(listaEspecieFinal).length === 0 &&
        normalizarColecaoLancamento(listaPixFinal).length === 0 &&
        normalizarColecaoLancamento(listaDepoisFinal).length === 0;
      const caixaVazioOuInexistente =
        semLancamentosRestantes || novoTotalGeral <= 0;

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

        const agora = Date.now();
        const payloadUpdate = {
          [campoOrigem]: novaLista,
          nomeCaixa: NOME_CAIXA_PADRAO,
          totalEspecie: novoTotalEspecie,
          totalPix: novoTotalPix,
          totalDepois: novoTotalDepois,
          totalGeral: novoTotalGeral,
          atualizadoEm: agora,
          ...(caixaVazioOuInexistente
            ? {
                status: "fechado",
                fechadoEm: agora,
              }
            : {}),
        };

        await updateDoc(doc(db, "caixasQr", idAlvoCaixa), payloadUpdate);

        if (
          Array.isArray(fonteAtual?.[campoOrigem]) &&
          itemRemovido &&
          novaLista.length === fonteAtual[campoOrigem].length
        ) {
          await updateDoc(doc(db, "caixasQr", idAlvoCaixa), {
            [campoOrigem]: arrayRemove(itemRemovido),
          });
        }

        if (caixaVazioOuInexistente) {
          setCaixaAberto(null);
          setDocCaixaQrHistorico(null);
          await limparCacheCaixaQr({
            chaveCache: chaveCacheCaixa,
            chaveAtiva: chaveStorageCaixa,
          });
        } else {
          const docAtualizado = fonteAtual
            ? {
                ...fonteAtual,
                ...payloadUpdate,
              }
            : null;

          if (docAtualizado) {
            setCaixaAberto(docAtualizado);
            setDocCaixaQrHistorico(docAtualizado);
            await salvarCacheCaixa(docAtualizado);
          } else {
            await carregarHistoricoCaixaQr();
          }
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
      salvarCacheCaixa,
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
      if (formaSelecionada === "depois") {
        setFormaSelecionada("especie");
      }

      listaRef.current?.scrollToOffset?.({ offset: 0, animated: true });
    },
    [finalizandoVenda, formaSelecionada]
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

        setCestaMap({});
        setPagamentoDepoisPendente(null);
        setNomeComprador("");
        setAvisoCompradorDepois(false);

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
    ]
  );

  const handleConfirmarSelecionado = useCallback(() => {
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
    validarCestaPreenchida,
    formaSelecionada,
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
                  {!exibindoParcial && (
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
                    style={[
                      styles.subtotalValor,
                      { color: text },
                    ]}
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
                    style={[
                      styles.subtotalValor,
                      { color: text },
                    ]}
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
                    style={[
                      styles.subtotalValor,
                      { color: text },
                    ]}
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
                  { borderBottomColor: borderSubtle },
                ]}
                onPress={() => {
                  setFormaSelecionada("especie");
                  setAvisoCompradorDepois(false);
                }}
                disabled={finalizandoVenda}
                activeOpacity={0.8}
              >
                <Ionicons name="cash-outline" size={20} color={entrada} />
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
                  styles.btnSelecaoDivisor,
                  { borderBottomColor: borderSubtle },
                ]}
                onPress={() => {
                  setFormaSelecionada("pix");
                  setAvisoCompradorDepois(false);
                }}
                disabled={finalizandoVenda}
                activeOpacity={0.8}
              >
                <Ionicons name="qr-code-outline" size={20} color={pixCor} />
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
                  !!pagamentoDepoisPendente && { opacity: 0.4 },
                ]}
                onPress={() => {
                  if (pagamentoDepoisPendente) return;
                  setFormaSelecionada("depois");
                }}
                disabled={finalizandoVenda || !!pagamentoDepoisPendente}
                activeOpacity={0.8}
              >
                <Ionicons name="time-outline" size={20} color={negativo} />
                <AppText
                  variant={formaSelecionada === "depois" ? "bold" : "medium"}
                  style={[styles.btnPagamentoTopoTexto, { color: text }]}
                >
                  Pague Depois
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
              {formaSelecionada === "pix" && (
                <View style={styles.qrMoldura}>
                  {!!payloadPixTempoReal ? (
                    <QRCode value={payloadPixTempoReal} size={92} quietZone={3} />
                  ) : (
                    <Ionicons name="qr-code-outline" size={48} color={text} />
                  )}
                </View>
              )}

              {formaSelecionada === "depois" && !pagamentoDepoisPendente && (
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
              )}

              <TouchableOpacity
                style={[
                  styles.btnConfirmarPixTopo,
                  {
                    backgroundColor: principal,
                    opacity:
                      temValorNoCarrinho &&
                      (formaSelecionada !== "depois" || podeUsarDepois)
                        ? 1
                        : 0.45,
                  },
                ]}
                onPress={handleConfirmarSelecionado}
                disabled={
                  finalizandoVenda ||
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
            </View>
          </View>
        </View>

        <View style={styles.criarProdutoLinkRow}>
          <TouchableOpacity
            onPress={irParaConfigurarCaixa}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            activeOpacity={0.75}
          >
            <AppText
              variant="medium"
              style={[styles.criarProdutoLinkTexto, { color: principal }]}
            >
              Cadastrar produto
            </AppText>
          </TouchableOpacity>
        </View>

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
      totalCaixaOculto,
      subtotaisOpacity,
      subtotaisTranslateY,
      totaisPorForma.especie,
      totaisPorForma.depois,
      totaisPorForma.pix,
      finalizandoVenda,
      entrada,
      formaSelecionada,
      pixCor,
      negativo,
      pagamentoDepoisPendente,
      payloadPixTempoReal,
      btnDepoisInativoBg,
      avisoCompradorDepois,
      nomeComprador,
      placeholder,
      principal,
      temValorNoCarrinho,
      podeUsarDepois,
      handleConfirmarSelecionado,
      textoSobreCor,
      irParaConfigurarCaixa,
      tipoConteudo,
      valorAvulsoTexto,
      campoBg,
    ]
  );

  const estaCarregandoLista =
    (tipoConteudo === "produtos" &&
      carregandoProdutos &&
      produtos.length === 0) ||
    (tipoConteudo === "historico" &&
      carregandoHistorico &&
      registrosHistorico.length === 0);

  const expiraQrConvidadoTexto = qrConvidado?.expiraEm
    ? new Date(qrConvidado.expiraEm).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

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
                  forma === "pix"
                    ? "PIX"
                    : ehDepois
                    ? "Depois"
                    : "Espécie";
                const corForma =
                  forma === "pix"
                    ? pixCor
                    : ehDepois
                    ? negativo
                    : entrada;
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

            {!!expiraQrConvidadoTexto && (
              <AppText
                variant="medium"
                style={[styles.modalQrValidade, { color: muted }]}
              >
                Válido até {expiraQrConvidadoTexto}
              </AppText>
            )}
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  cestaContainer: { flex: 1 },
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
    flex: 1,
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
    minHeight: 38,
    paddingHorizontal: 8,
  },
  inputCompradorTopo: {
    flex: 1,
    fontSize: 13.5,
    paddingVertical: 2,
  },
  qrUnicoCol: {
    width: 162,
    height: "100%",
    borderLeftWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  qrMoldura: {
    flex: 1,
    minHeight: 0,
    backgroundColor: "#ffffff",
    padding: 5,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  btnConfirmarPixTopo: {
    width: "100%",
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  btnConfirmarPixTopoTexto: {
    fontSize: 12.5,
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
  criarProdutoLinkRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    paddingHorizontal: 4,
    marginTop: 12,
    marginBottom: 4,
  },
  criarProdutoLinkTexto: {
    fontSize: 12.5,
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
  produtoIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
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
    marginBottom: 8,
  },
  modalQrValidade: {
    fontSize: 11.5,
  },
});