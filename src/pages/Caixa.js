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
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useNavigation, useRoute, useTheme } from "@react-navigation/native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { arrayRemove, doc, getDoc, updateDoc } from "firebase/firestore";
import { db } from "../firebaseConnection";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import SwipeCard from "../componentes/SwipeCard";
import { useAppAlert } from "../context/AlertContext";
import { useAuth } from "../context/AuthContext";
import { useIgreja } from "../context/IgrejaContext";
import {
  buscarCaixaAbertoQr,
  carregarConfigCaixaQr,
  CONFIG_PIX_TESTE,
  fecharVendaCaixaQr,
  formatarMoedaBr,
  gerarPayloadPix,
  lerCacheCaixaQr,
  listarProdutosQr,
  montarChavesEscopoCaixa,
  normalizarSlugCaixa,
  parsePrecoInput,
  salvarCacheCaixaQr,
} from "../services/caixaService";

const ID_ITEM_AVULSO = "__valor_avulso__";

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
  const [valoresOcultos, setValoresOcultos] = useState(false);
  const [totaisExpandidos, setTotaisExpandidos] = useState(false);
  const animTotais = useRef(new Animated.Value(0)).current;

  const [valorAvulsoTexto, setValorAvulsoTexto] = useState("");
  const [cestaMap, setCestaMap] = useState({});
  const [nomeComprador, setNomeComprador] = useState("");
  const [avisoCompradorDepois, setAvisoCompradorDepois] = useState(false);
  const [finalizandoVenda, setFinalizandoVenda] = useState(false);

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
  const campoBg = dark ? "#282a2f" : "#f7f8fa";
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

  const nomeCaixaExibicao = nomeCaixaConfigurado || "Caixa";

  const alternarOcultarValores = useCallback(() => {
    setValoresOcultos((prev) => !prev);
  }, []);

  useEffect(() => {
    if (!navigation?.setOptions) return;
    navigation.setOptions({
      title: nomeCaixaExibicao,
      headerRight: () => (
        <TouchableOpacity
          onPress={alternarOcultarValores}
          style={[styles.btnIconeHeader, { backgroundColor: cardBg }]}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          activeOpacity={0.75}
        >
          <Ionicons
            name={valoresOcultos ? "eye-off-outline" : "eye-outline"}
            size={18}
            color={text}
          />
        </TouchableOpacity>
      ),
    });
  }, [
    navigation,
    nomeCaixaExibicao,
    alternarOcultarValores,
    cardBg,
    valoresOcultos,
    text,
  ]);

  const exibirValor = useCallback(
    (valor) => {
      if (valoresOcultos) return "             ";
      return formatarMoedaBr(valor);
    },
    [valoresOcultos]
  );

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
        caixa: docCaixa,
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
      setCaixaAberto(cacheCompativel);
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
        (!nomeCaixaConfigurado ||
          !remoto.nomeCaixa ||
          normalizarSlugCaixa(remoto.nomeCaixa) ===
            normalizarSlugCaixa(nomeCaixaConfigurado));

      if (remotoCompativel) {
        setCaixaAberto(remoto);
        await salvarCacheCaixa(remoto);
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
      const listaAtual = normalizarColecaoLancamento(fonteAtual?.[campoOrigem]);

      let novaLista = [];
      let itemRemovido = item.__rawItem || null;

      if (Array.isArray(fonteAtual?.[campoOrigem])) {
        const idxAlvo =
          item.__indiceOrigem != null &&
          item.__indiceOrigem >= 0 &&
          item.__indiceOrigem < fonteAtual[campoOrigem].length
            ? item.__indiceOrigem
            : fonteAtual[campoOrigem].findIndex(
                (entry) =>
                  entry === item.__rawItem ||
                  (entry?.id && item?.id && String(entry.id) === String(item.id))
              );

        if (idxAlvo >= 0) {
          itemRemovido = fonteAtual[campoOrigem][idxAlvo];
          novaLista = fonteAtual[campoOrigem].filter((_, i) => i !== idxAlvo);
        } else {
          novaLista = fonteAtual[campoOrigem].filter(
            (entry) =>
              !(
                entry?.id &&
                item?.id &&
                String(entry.id) === String(item.id)
              )
          );
        }
      } else if (
        fonteAtual?.[campoOrigem] &&
        typeof fonteAtual[campoOrigem] === "object"
      ) {
        const mapaAtual = { ...fonteAtual[campoOrigem] };
        const chaveObjeto = Object.keys(mapaAtual).find(
          (k) =>
            k === String(item?.id || "") ||
            mapaAtual[k] === item.__rawItem ||
            (mapaAtual[k]?.id &&
              item?.id &&
              String(mapaAtual[k].id) === String(item.id))
        );
        if (chaveObjeto) {
          itemRemovido = mapaAtual[chaveObjeto];
          delete mapaAtual[chaveObjeto];
        }
        novaLista = mapaAtual;
      } else {
        novaLista = listaAtual.filter(
          (entry) =>
            !(entry?.id && item?.id && String(entry.id) === String(item.id))
        );
      }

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

        const agora = Date.now();
        const payloadUpdate = {
          [campoOrigem]: novaLista,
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
  const podeUsarDepois = temValorNoCarrinho && temCompradorPreenchido;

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

      if (formaPagamento === "depois" && !compradorTrim) {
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

      try {
        setFinalizandoVenda(true);
        Keyboard.dismiss();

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
            nomeComprador: compradorTrim,
            nomeCaixaExibicao,
          });

        if (caixaAtualizado?.id) {
          const caixaAtivoAtualizado = {
            ...caixaAtualizado,
            status: "aberto",
            fechadoEm: null,
          };
          setCaixaAberto(caixaAtivoAtualizado);
          setDocCaixaQrHistorico(caixaAtivoAtualizado);
          await salvarCacheCaixa(caixaAtivoAtualizado);
        }

        setCestaMap({});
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

  const handleSelecionarEspecie = useCallback(() => {
    if (!validarCestaPreenchida()) return;
    confirmarFechamentoVenda("especie");
  }, [validarCestaPreenchida, confirmarFechamentoVenda]);

  const handleSelecionarDepois = useCallback(() => {
    if (!validarCestaPreenchida()) return;
    const compradorTrim = nomeComprador.trim();
    if (!compradorTrim) {
      setAvisoCompradorDepois(true);
      return;
    }
    setAvisoCompradorDepois(false);
    confirmarFechamentoVenda("depois", compradorTrim);
  }, [validarCestaPreenchida, nomeComprador, confirmarFechamentoVenda]);

  const handleConfirmarPixTopo = useCallback(() => {
    if (!validarCestaPreenchida()) return;
    confirmarFechamentoVenda("pix");
  }, [confirmarFechamentoVenda, validarCestaPreenchida]);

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
                  Caixa
                </AppText>
                <AppText
                  variant="bold"
                  style={[
                    styles.totalGeralValor,
                    {
                      color: text,
                      backgroundColor: valoresOcultos ? ocultoBg : "transparent",
                    },
                  ]}
                >
                  {exibirValor(totalGeralCaixa)}
                </AppText>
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
                      {
                        color: text,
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
                    Depois
                  </AppText>
                  <AppText
                    variant="medium"
                    style={[
                      styles.subtotalValor,
                      {
                        color: text,
                        backgroundColor: valoresOcultos
                          ? ocultoBg
                          : "transparent",
                      },
                    ]}
                  >
                    {exibirValor(totaisPorForma.depois)}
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
                        color: text,
                        backgroundColor: valoresOcultos
                          ? ocultoBg
                          : "transparent",
                      },
                    ]}
                  >
                    {exibirValor(totaisPorForma.pix)}
                  </AppText>
                </View>
              </Animated.View>
            )}

            {!navigation?.setOptions && (
              <TouchableOpacity
                onPress={alternarOcultarValores}
                style={[styles.btnIconeFallback, { backgroundColor: softBg }]}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                activeOpacity={0.75}
              >
                <Ionicons
                  name={valoresOcultos ? "eye-off-outline" : "eye-outline"}
                  size={16}
                  color={text}
                />
              </TouchableOpacity>
            )}
          </TouchableOpacity>

          <View style={styles.corpoLinhaUnica}>
            <View style={styles.colunaCaixaEsquerda}>
              <View
                style={[
                  styles.acoesUnicoRow,
                  { borderBottomColor: borderSubtle },
                ]}
              >
                <TouchableOpacity
                  style={[
                    styles.btnPagamentoUnico,
                    {
                      borderRightColor: borderSubtle,
                      opacity: temValorNoCarrinho ? 1 : 0.55,
                    },
                  ]}
                  onPress={handleSelecionarEspecie}
                  disabled={finalizandoVenda}
                  activeOpacity={0.8}
                >
                  <Ionicons name="cash-outline" size={17} color={entrada} />
                  <AppText
                    variant="medium"
                    style={[
                      styles.btnPagamentoTopoTexto,
                      { color: text },
                    ]}
                  >
                    Espécie
                  </AppText>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.btnPagamentoUnico,
                    {
                      opacity: podeUsarDepois ? 1 : 0.45,
                    },
                  ]}
                  onPress={handleSelecionarDepois}
                  disabled={finalizandoVenda || !podeUsarDepois}
                  activeOpacity={0.8}
                >
                  <Ionicons name="time-outline" size={17} color={negativo} />
                  <AppText
                    variant="medium"
                    style={[
                      styles.btnPagamentoTopoTexto,
                      { color: text },
                    ]}
                  >
                    Depois
                  </AppText>
                </TouchableOpacity>
              </View>

              <View style={styles.compradorBlocoUnico}>
                <View
                  style={[
                    styles.compradorUnicoBox,
                    {
                      backgroundColor: campoBg,
                      borderColor: avisoCompradorDepois ? negativo : "transparent",
                      borderWidth: avisoCompradorDepois ? 1 : 0,
                    },
                  ]}
                >
                  <Ionicons name="person-outline" size={17} color={muted} />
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
                      <Ionicons name="close-circle" size={17} color={muted} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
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
              <View style={styles.qrMoldura}>
                {!!payloadPixTempoReal ? (
                  <QRCode value={payloadPixTempoReal} size={78} quietZone={3} />
                ) : (
                  <Ionicons name="qr-code-outline" size={38} color={text} />
                )}
              </View>
              <AppText
                variant="bold"
                style={[styles.qrTopoLegenda, { color: text }]}
              >
                {totalCesta > 0 ? formatarMoedaBr(totalCesta) : "PIX"}
              </AppText>
              <TouchableOpacity
                style={[
                  styles.btnConfirmarPixTopo,
                  {
                    backgroundColor: principal,
                    opacity: temValorNoCarrinho ? 1 : 0.45,
                  },
                ]}
                onPress={handleConfirmarPixTopo}
                disabled={finalizandoVenda}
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
                    Recebido
                  </AppText>
                )}
              </TouchableOpacity>
            </View>
          </View>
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
            onPress={() => setTipoConteudo("historico")}
            style={[
              styles.seletorModoBtn,
              tipoConteudo === "historico" && { backgroundColor: principal },
            ]}
          >
            <Ionicons
              name="receipt-outline"
              size={15}
              color={tipoConteudo === "historico" ? textoSobreCor : muted}
            />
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
      text,
      valoresOcultos,
      ocultoBg,
      exibirValor,
      totalGeralCaixa,
      subtotaisOpacity,
      subtotaisTranslateY,
      totaisPorForma.especie,
      totaisPorForma.depois,
      totaisPorForma.pix,
      navigation,
      alternarOcultarValores,
      softBg,
      temValorNoCarrinho,
      handleSelecionarEspecie,
      finalizandoVenda,
      entrada,
      podeUsarDepois,
      handleSelecionarDepois,
      negativo,
      nomeComprador,
      avisoCompradorDepois,
      placeholder,
      campoBg,
      payloadPixTempoReal,
      totalCesta,
      principal,
      handleConfirmarPixTopo,
      textoSobreCor,
      tipoConteudo,
      valorAvulsoTexto,
    ]
  );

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
            renderItem={({ item }) => {
              if (tipoConteudo === "historico") {
                const forma = item.__forma;
                const labelForma =
                  forma === "pix"
                    ? "PIX"
                    : forma === "depois"
                    ? "Depois"
                    : "Espécie";
                const corForma =
                  forma === "pix"
                    ? pixCor
                    : forma === "depois"
                    ? negativo
                    : entrada;
                const tintForma =
                  forma === "pix"
                    ? dark
                      ? "#281D10"
                      : "#FFFBEB"
                    : forma === "depois"
                    ? dark
                      ? "#2A1515"
                      : "#FEF2F2"
                    : dark
                    ? "#11221c"
                    : "#F0FDF4";
                const iconeForma =
                  forma === "pix"
                    ? "qr-code-outline"
                    : forma === "depois"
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

                return (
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
                    open={historicoAbertoId === item.__idHistorico}
                    onOpenChange={(isOpen) =>
                      setHistoricoAbertoId(isOpen ? item.__idHistorico : null)
                    }
                    actions={[
                      {
                        key: "excluir",
                        icon: "trash-outline",
                        label: "Excluir",
                        backgroundColor: negativo,
                        onPress: () => pedirConfirmacaoExcluirHistorico(item),
                      },
                    ]}
                  />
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
                      borderColor: selecionado ? principal : "transparent",
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.produtoIconBadge,
                      {
                        backgroundColor: selecionado
                          ? dark
                            ? "#11221c"
                            : "#F0FDF4"
                          : softBg,
                      },
                    ]}
                  >
                    <Ionicons
                      name="cube-outline"
                      size={18}
                      color={selecionado ? principal : text}
                    />
                  </View>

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
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  cestaContainer: { flex: 1 },
  btnIconeHeader: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 6,
  },
  btnIconeFallback: {
    width: 32,
    height: 32,
    borderRadius: 11,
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
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 66,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  totalGeralCentralWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  totalGeralValor: {
    fontSize: 17,
    marginTop: 2,
    paddingHorizontal: 6,
    borderRadius: 6,
    overflow: "hidden",
  },
  subtotaisExpandidosRow: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
  },
  corpoLinhaUnica: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  colunaCaixaEsquerda: {
    flex: 1,
    minWidth: 0,
  },
  acoesUnicoRow: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  btnPagamentoUnico: {
    flex: 1,
    height: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  btnPagamentoTopoTexto: {
    fontSize: 13.5,
  },
  compradorBlocoUnico: {
    padding: 10,
  },
  compradorUnicoBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    borderRadius: 14,
    paddingHorizontal: 12,
  },
  inputCompradorTopo: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 6,
  },
  qrUnicoCol: {
    width: 118,
    borderLeftWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "space-between",
    gap: 4,
  },
  qrMoldura: {
    backgroundColor: "#ffffff",
    padding: 3,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  qrTopoLegenda: {
    fontSize: 11,
  },
  btnConfirmarPixTopo: {
    width: "100%",
    height: 28,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  btnConfirmarPixTopoTexto: {
    fontSize: 11.5,
  },
  subtotalCol: {
    alignItems: "center",
  },
  subtotalLabel: {
    fontSize: 12.5,
  },
  subtotalValor: {
    fontSize: 15,
    marginTop: 2,
    paddingHorizontal: 4,
    borderRadius: 5,
    overflow: "hidden",
  },
  seletorModoBox: {
    flexDirection: "row",
    borderRadius: 16,
    padding: 4,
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
  produtoCardRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: 1,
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
});