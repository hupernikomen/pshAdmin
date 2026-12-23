// src/pages/Historico.js
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  FlatList,
  RefreshControl,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Animated,
  PanResponder,
  ActivityIndicator,
} from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "react-native-vector-icons/Ionicons";
import RNFS from "react-native-fs";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import ValorOculto from "../componentes/ValorOculto";
import AppText from "../componentes/AppText";

import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";
import { usePreferencias } from "../context/PreferenciasContext";

import {
  normalizarUri,
  caminhoSemPrefixo,
  textoOrigem,
  montarLinhasHistorico,
} from "../services/transactions_srv";
import { MESES_CURTO, obterNomeMes } from "../constants/meses";

// CORREÇÕES 6 e 12 — regras de edição num único lugar (registroEdit.js):
// prazo de tempo (48h, do appConfig) e últimos N registros editáveis
// (3, do appConfig). Nada de constante local nem função duplicada aqui.
import {
  podeEditarRegistro,
  ehMovimentoCaixinha,
  extrairTimestampRegistro,
  obterIdsUltimosEditaveis,
  getQuantidadeUltimosEditaveis,
} from "../utils/registroEdit";

const LOTE_HISTORICO = 15;
const ATRASO_CARGA_MS = 3000;
const ZOOM_MIN = 1;
const ZOOM_MAX = 4;
const ZOOM_PASSO = 0.75;

function limitarZoom(valor) {
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Number(valor.toFixed(2))));
}

function limitarDeslocamento(valor, limite) {
  if (limite <= 0) return 0;
  return Math.max(-limite, Math.min(limite, valor));
}

function formatarCondicaoPagamento(item, temParcelaDetalhada = false) {
  if (item?.tipoMovimento === "entrada") {
    return item?.tipo || null;
  }

  const bruto = String(
    item?.condicaoPagamento || item?.tipo || item?.raw?.condicaoPagamento || item?.raw?.tipo || ""
  ).trim();

  if (bruto === "Parcelado" || bruto === "Parcelada" || Number(item?.quantidadeParcelas) > 1) {
    return temParcelaDetalhada ? null : "Parcelado";
  }

  if (bruto === "À vista" || bruto === "Avulsa" || bruto === "Fixa" || bruto) {
    return "À vista";
  }

  return null;
}

function formatarNaturezaDespesa(item) {
  if (item?.tipoMovimento !== "saida") return null;

  const cat =
    item?.categoriaBem ||
    item?.raw?.categoriaBem ||
    (item?.despesaFixa || item?.raw?.despesaFixa || item?.tipo === "Fixa" || item?.raw?.tipo === "Fixa"
      ? "fixa"
      : null);

  if (cat === "consumo") return "Consumo";
  if (cat === "duravel") return "Durável";
  if (cat === "fixa") return "Fixa";
  return null;
}

function formatarFormaRecebimento(item) {
  if (item?.tipoMovimento !== "entrada") return null;
  const forma = String(item?.formaRecebimento || item?.raw?.formaRecebimento || "").trim();
  return forma || null;
}

function obterNomeResponsavelRegistro(item, contextoUsuario = {}) {
  const { user, uid, ocultarNomesApp, ocultarNomesLeitores, isLeitor } =
    contextoUsuario;

  if (
    item?.ocultarDizimista ||
    ocultarNomesApp ||
    (isLeitor && ocultarNomesLeitores)
  ) {
    return null;
  }

  const candidatosNome = [
    item?.nomeUsuario,
    item?.usuarioNome,
    item?.criadoPorNome,
    item?.responsavelNome,
    item?.autorNome,
    item?.nomeAutor,
    item?.nomeCriador,
    item?.raw?.nomeUsuario,
    item?.raw?.usuarioNome,
    item?.raw?.criadoPorNome,
    item?.raw?.responsavelNome,
    item?.raw?.autorNome,
    item?.raw?.nomeAutor,
    item?.raw?.nomeCriador,
  ];

  for (const candidato of candidatosNome) {
    if (typeof candidato === "string" && candidato.trim().length > 0) {
      return candidato.trim();
    }
  }

  const autorId =
    item?.idUsuario ||
    item?.usuarioId ||
    item?.criadoPor ||
    item?.uid ||
    item?.raw?.idUsuario ||
    item?.raw?.usuarioId ||
    item?.raw?.criadoPor ||
    item?.raw?.uid;

  if (uid && autorId && autorId === uid && user?.displayName?.trim()) {
    return user.displayName.trim();
  }

  return null;
}

function obterDirecaoCaixinha(item) {
  const raw = String(
    item?.acaoCaixinha || item?.direcao || item?.acao || ""
  )
    .trim()
    .toLowerCase();
  if (raw === "retirar" || raw === "retirada" || raw === "saque") {
    return "retirar";
  }
  if (
    raw === "guardar" ||
    raw === "deposito" ||
    raw === "depósito" ||
    raw === "reservar"
  ) {
    return "guardar";
  }
  return null;
}

function limparTituloCaixinha(item) {
  const nomeCaixinha =
    item?.nomeCaixinha || item?.caixinhaNome || item?.caixinha || null;

  if (!item?.descricao) {
    return nomeCaixinha || "Movimento de caixinha";
  }

  const limpo = String(item.descricao)
    .replace(/^(retirada|guardado)\s*[·\-–—:]\s*/i, "")
    .trim();

  if (
    !limpo ||
    /^retirada\s+(da|de)\s+caixinha$/i.test(limpo) ||
    /^guardado\s+(na|em)\s+caixinha$/i.test(limpo)
  ) {
    return nomeCaixinha || "Movimento de caixinha";
  }

  return limpo;
}

function formatarSubtituloHistorico(item, formatoMoeda, contextoUsuario = {}) {
  const dataStr = item.data
    ? new Date(item.data).toLocaleDateString("pt-BR")
    : "-";

  const nomeResponsavel = obterNomeResponsavelRegistro(item, contextoUsuario);
  const textoResponsavel = nomeResponsavel ? `${nomeResponsavel}` : null;

  if (ehMovimentoCaixinha(item)) {
    const nomeCaixinha =
      item.nomeCaixinha || item.caixinhaNome || item.caixinha || null;

    const obsLimpa =
      !item.ocultarDizimista && item.observacao
        ? String(item.observacao).trim().replace(/\n/g, " ")
        : null;

    return [
      dataStr,
      nomeCaixinha ? `Caixinha: ${nomeCaixinha}` : null,
      "Sem impacto no saldo",
      textoResponsavel,
      obsLimpa,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  const textoParcela =
    item.parcelaNumero != null &&
    item.parcelaTotal != null &&
    item.parcelaTotal > 1
      ? `Parcela ${item.parcelaNumero}/${item.parcelaTotal}`
      : null;

  const condicaoLabel = formatarCondicaoPagamento(item, Boolean(textoParcela));
  const naturezaLabel = formatarNaturezaDespesa(item);
  const formaRecebimentoLabel = formatarFormaRecebimento(item);
  const origem = textoOrigem(item);

  const temSaldoRegistrado =
    !item.ocultarDizimista &&
    typeof item.saldoAposRegistro === "number" &&
    Number.isFinite(item.saldoAposRegistro);

  const textoSaldoMomento = temSaldoRegistrado
    ? `Saldo: R$ ${formatoMoeda.format(item.saldoAposRegistro)}`
    : null;

  const mostrarObs = !item.ocultarDizimista && !!item.observacao;
  const obsLimpa = mostrarObs
    ? String(item.observacao).trim().replace(/\n/g, " ")
    : null;

  return [
    dataStr,
    condicaoLabel,
    naturezaLabel,
    textoParcela,
    formaRecebimentoLabel ? `Via ${formaRecebimentoLabel}` : null,
    origem ? `Pago: ${origem}` : null,
    textoSaldoMomento,
    textoResponsavel,
    obsLimpa,
  ]
    .filter(Boolean)
    .join(" · ");
}

// Novo formato — subtítulo curto: só a forma de pagamento.
// Reutiliza os mesmos rótulos de formatarSubtituloHistorico, sem mudar
// nenhuma regra: entrada mostra a forma de recebimento ("Espécie" /
// "Pix"); saída não tem forma de pagamento no registro, então mostra a
// condição ("À vista" / "Parcelado") ou a natureza ("Fixa" / "Durável" /
// "Consumo"); caixinha mostra o nome da caixinha. A data some do
// subtítulo porque o agrupamento por dia passa a mostrá-la no cabeçalho
// do dia. formatarSubtituloHistorico segue no arquivo, sem uso, para o
// caso de o formato longo voltar a ser necessário.
function formatarSubtituloCurtoHistorico(item) {
  if (ehMovimentoCaixinha(item)) {
    return (
      item.nomeCaixinha || item.caixinhaNome || item.caixinha ||
      "Movimento de caixinha"
    );
  }

  if (item?.tipoMovimento === "entrada") {
    return formatarFormaRecebimento(item);
  }

  return (
    formatarCondicaoPagamento(item) || formatarNaturezaDespesa(item) || null
  );
}

// Novo formato — agrupamento por dia. A chave usa a data local do mesmo
// timestamp que ordena a lista (extrairTimestampRegistro).
function chaveDiaRegistro(item) {
  const data = new Date(extrairTimestampRegistro(item));
  return `${data.getFullYear()}-${data.getMonth()}-${data.getDate()}`;
}

function rotuloDiaRegistro(item) {
  const data = new Date(extrairTimestampRegistro(item));
  const hoje = new Date();
  const ontem = new Date();
  ontem.setDate(hoje.getDate() - 1);

  const mesmoDia = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (mesmoDia(data, hoje)) return "Hoje";
  if (mesmoDia(data, ontem)) return "Ontem";
  return `${data.getDate()} ${(
    MESES_CURTO[data.getMonth()] || ""
  ).toLowerCase()}`;
}

function CabecalhoHistorico({
  titulo = "Histórico",
  subtitulo,
  paddingTop,
  colors,
}) {
  return (
    <View style={[styles.topoCustom, { paddingTop }]}>
      <View style={styles.topoCentro}>
        <AppText
          variant="bold"
          style={[styles.topoTitulo, { color: colors.text }]}
          numberOfLines={1}
        >
          {titulo}
        </AppText>
        {!!subtitulo && (
          <AppText
            variant="regular"
            style={[styles.topoSubtitulo, { color: colors.muted }]}
            numberOfLines={1}
          >
            {subtitulo}
          </AppText>
        )}
      </View>
    </View>
  );
}

function ReciboViewerModal({ uri, insets, onFechar }) {
  const [zoom, setZoom] = useState(1);
  const [areaTamanho, setAreaTamanho] = useState({ width: 320, height: 420 });

  const scaleAnim = useRef(new Animated.Value(1)).current;
  const translateXAnim = useRef(new Animated.Value(0)).current;
  const translateYAnim = useRef(new Animated.Value(0)).current;

  const estadoRef = useRef({
    zoom: 1,
    x: 0,
    y: 0,
    width: 320,
    height: 420,
    ultimoToque: 0,
  });

  useEffect(() => {
    estadoRef.current.zoom = 1;
    estadoRef.current.x = 0;
    estadoRef.current.y = 0;
    estadoRef.current.ultimoToque = 0;
    setZoom(1);
    scaleAnim.setValue(1);
    translateXAnim.setValue(0);
    translateYAnim.setValue(0);
  }, [uri, scaleAnim, translateXAnim, translateYAnim]);

  function calcularLimites(escalaAtual, larguraArea, alturaArea) {
    const excessoX = Math.max(0, (larguraArea * (escalaAtual - 1)) / 2);
    const excessoY = Math.max(0, (alturaArea * (escalaAtual - 1)) / 2);
    return { excessoX, excessoY };
  }

  function aplicarZoom(proximoValor) {
    const validado = limitarZoom(proximoValor);
    const { excessoX, excessoY } = calcularLimites(
      validado,
      estadoRef.current.width,
      estadoRef.current.height
    );

    const novoX =
      validado === 1
        ? 0
        : limitarDeslocamento(estadoRef.current.x, excessoX);
    const novoY =
      validado === 1
        ? 0
        : limitarDeslocamento(estadoRef.current.y, excessoY);

    estadoRef.current.zoom = validado;
    estadoRef.current.x = novoX;
    estadoRef.current.y = novoY;
    setZoom(validado);

    Animated.parallel([
      Animated.timing(scaleAnim, {
        toValue: validado,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(translateXAnim, {
        toValue: novoX,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(translateYAnim, {
        toValue: novoY,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();
  }

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, gestureState) =>
          estadoRef.current.zoom > 1.01 &&
          (Math.abs(gestureState.dx) > 3 || Math.abs(gestureState.dy) > 3),
        onPanResponderMove: (_, gestureState) => {
          if (estadoRef.current.zoom <= 1.01) return;
          const { excessoX, excessoY } = calcularLimites(
            estadoRef.current.zoom,
            estadoRef.current.width,
            estadoRef.current.height
          );
          const proxX = limitarDeslocamento(
            estadoRef.current.x + gestureState.dx,
            excessoX
          );
          const proxY = limitarDeslocamento(
            estadoRef.current.y + gestureState.dy,
            excessoY
          );
          translateXAnim.setValue(proxX);
          translateYAnim.setValue(proxY);
        },
        onPanResponderRelease: (_, gestureState) => {
          const movimentoCurto =
            Math.abs(gestureState.dx) < 7 && Math.abs(gestureState.dy) < 7;

          if (estadoRef.current.zoom > 1.01) {
            const { excessoX, excessoY } = calcularLimites(
              estadoRef.current.zoom,
              estadoRef.current.width,
              estadoRef.current.height
            );
            estadoRef.current.x = limitarDeslocamento(
              estadoRef.current.x + gestureState.dx,
              excessoX
            );
            estadoRef.current.y = limitarDeslocamento(
              estadoRef.current.y + gestureState.dy,
              excessoY
            );
          }

          if (movimentoCurto) {
            const agora = Date.now();
            if (agora - estadoRef.current.ultimoToque < 300) {
              aplicarZoom(estadoRef.current.zoom > 1.05 ? 1 : 2.25);
              estadoRef.current.ultimoToque = 0;
            } else {
              estadoRef.current.ultimoToque = agora;
            }
          }
        },
      }),
    [scaleAnim, translateXAnim, translateYAnim]
  );

  function handleLayoutCartao(event) {
    const { width, height } = event.nativeEvent.layout || {};
    if (!width || !height) return;
    estadoRef.current.width = width;
    estadoRef.current.height = height;
    setAreaTamanho((prev) =>
      prev.width === width && prev.height === height ? prev : { width, height }
    );
  }

  return (
    <View
      style={[
        styles.modalContent,
        {
          paddingTop: Math.max(insets?.top || 0, 16) + 8,
          paddingBottom: Math.max(insets?.bottom || 0, 16) + 14,
        },
      ]}
    >
      <View style={styles.modalHeader}>
        <View style={styles.modalBadge}>
          <Ionicons name="receipt-outline" size={16} color="#fff" />
          <AppText variant="medium" style={styles.modalTitulo}>
            Comprovante / Recibo
          </AppText>
        </View>

        <TouchableOpacity
          style={styles.btnTopoFechar}
          onPress={onFechar}
          activeOpacity={0.8}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="close" size={22} color="#fff" />
        </TouchableOpacity>
      </View>

      <View
        style={styles.cartaoImagem}
        onLayout={handleLayoutCartao}
        {...panResponder.panHandlers}
      >
        <Animated.Image
          source={{ uri }}
          style={[
            styles.modalImage,
            {
              width: areaTamanho.width,
              height: areaTamanho.height,
              transform: [
                { translateX: translateXAnim },
                { translateY: translateYAnim },
                { scale: scaleAnim },
              ],
            },
          ]}
          resizeMode="contain"
        />
      </View>

      <View style={styles.rodapeAcoes}>
        <View style={styles.controlesZoom}>
          <TouchableOpacity
            style={styles.btnZoom}
            onPress={() => aplicarZoom(zoom - ZOOM_PASSO)}
            activeOpacity={0.8}
          >
            <Ionicons name="remove-outline" size={20} color="#fff" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.btnZoomReset}
            onPress={() => aplicarZoom(1)}
            activeOpacity={0.8}
          >
            <AppText variant="bold" style={styles.zoomLabel}>
              {`${zoom.toFixed(1)}x`}
            </AppText>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.btnZoom}
            onPress={() => aplicarZoom(zoom + ZOOM_PASSO)}
            activeOpacity={0.8}
          >
            <Ionicons name="add-outline" size={20} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

export default function Historico() {
  const {
    dadosFinancas,
    load,
    financasProntas,
    HistoricoMovimentos,
    formatoMoeda,
  } = useFinanceiro();

  const { igrejaAtiva, podeEditarFinanceiro } = useIgreja();

  const {
    ocultarNomesApp: prefOcultarNomesApp,
    ocultarNomesLeitores: prefOcultarNomesLeitores,
  } = usePreferencias();

  const privacidadeIgreja = igrejaAtiva?.privacidade;
  const ocultarNomesApp =
    typeof privacidadeIgreja?.ocultarNomesApp === "boolean"
      ? privacidadeIgreja.ocultarNomesApp
      : !!prefOcultarNomesApp;
  const ocultarNomesLeitores =
    typeof privacidadeIgreja?.ocultarNomesLeitores === "boolean"
      ? privacidadeIgreja.ocultarNomesLeitores
      : !!prefOcultarNomesLeitores;

  const { showAlert } = useAppAlert();
  const { uid, authPronto, user } = useAuth();
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const [fotoSelecionada, setFotoSelecionada] = useState(null);
  const [quantidadeVisivel, setQuantidadeVisivel] = useState(LOTE_HISTORICO);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [abertoId, setAbertoId] = useState(null);
  const timerCargaRef = useRef(null);

  const limparTimerCarga = useCallback(() => {
    if (timerCargaRef.current) {
      clearTimeout(timerCargaRef.current);
      timerCargaRef.current = null;
    }
  }, []);

  useEffect(() => () => limparTimerCarga(), [limparTimerCarga]);

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const bg = colors.background;

  const onRefresh = async () => {
    if (!uid) return;
    limparTimerCarga();
    setCarregandoMais(false);
    setRefreshing(true);
    await HistoricoMovimentos();
    setQuantidadeVisivel(LOTE_HISTORICO);
    setRefreshing(false);
  };

  const podeEditarPapel = podeEditarFinanceiro?.() !== false;
  const isLeitor = igrejaAtiva?.papel === "leitura";

  const contextoUsuario = useMemo(
    () => ({
      user,
      uid,
      ocultarNomesApp,
      ocultarNomesLeitores,
      isLeitor,
    }),
    [user, uid, ocultarNomesApp, ocultarNomesLeitores, isLeitor]
  );

  async function abrirRecibo(reciboUrl) {
    if (!reciboUrl) return;

    if (reciboUrl.startsWith("http://") || reciboUrl.startsWith("https://")) {
      setFotoSelecionada(reciboUrl);
      return;
    }

    const uri = normalizarUri(reciboUrl);
    const path = caminhoSemPrefixo(uri);
    try {
      const existe = await RNFS.exists(path);
      if (!existe) {
        showAlert({
          title: "Recibo não encontrado",
          message: "O arquivo da foto não está mais neste aparelho.",
        });
        return;
      }
      setFotoSelecionada(uri);
    } catch (e) {
      setFotoSelecionada(uri);
    }
  }

  const linhas = useMemo(() => {
    const base = montarLinhasHistorico(
      dadosFinancas,
      ocultarNomesApp,
      ocultarNomesLeitores,
      isLeitor
    );
    return [...base].sort(
      (a, b) => extrairTimestampRegistro(b) - extrairTimestampRegistro(a)
    );
  }, [dadosFinancas, ocultarNomesApp, ocultarNomesLeitores, isLeitor]);

  useEffect(() => {
    limparTimerCarga();
    setCarregandoMais(false);
    setQuantidadeVisivel(LOTE_HISTORICO);
  }, [linhas.length, limparTimerCarga]);

  const linhasVisiveis = useMemo(
    () => linhas.slice(0, quantidadeVisivel),
    [linhas, quantidadeVisivel]
  );

  // Novo formato — totais do mês mais recente, somados sobre a lista
  // `linhas` já carregada (nenhuma nova leitura de dados). Caixinha não
  // entra no total (sem impacto no saldo) e o valor de cada linha segue
  // a mesma regra do renderItem. Só o mês do registro mais recente é
  // exibido; meses anteriores aparecem ao rolar, sem total no cabeçalho.
  const resumoMes = useMemo(() => {
    if (linhas.length === 0) return null;
    const primeiraData = new Date(extrairTimestampRegistro(linhas[0]));
    const mes = primeiraData.getMonth();
    const ano = primeiraData.getFullYear();
    let entradas = 0;
    let saidas = 0;
    for (const item of linhas) {
      const data = new Date(extrairTimestampRegistro(item));
      if (data.getMonth() !== mes || data.getFullYear() !== ano) continue;
      if (ehMovimentoCaixinha(item)) continue;
      const valor =
        Number(
          item.valorRecebidoTotal ||
            item.valorPagoTotal ||
            item.valorTotal ||
            item.valor ||
            0
        ) || 0;
      if (item.tipoMovimento === "entrada") entradas += valor;
      else if (item.tipoMovimento === "saida") saidas += valor;
    }
    return { mes, ano, entradas, saidas };
  }, [linhas]);

  const subtituloMes = resumoMes
    ? `${obterNomeMes(resumoMes.mes)} · + R$ ${formatoMoeda.format(
        resumoMes.entradas
      )} − R$ ${formatoMoeda.format(resumoMes.saidas)}`
    : null;

  const carregarMaisItens = useCallback(() => {
    if (carregandoMais || quantidadeVisivel >= linhas.length) return;
    setCarregandoMais(true);
    limparTimerCarga();
    timerCargaRef.current = setTimeout(() => {
      timerCargaRef.current = null;
      setQuantidadeVisivel((atual) =>
        Math.min(linhas.length, atual + LOTE_HISTORICO)
      );
      setCarregandoMais(false);
    }, ATRASO_CARGA_MS);
  }, [carregandoMais, quantidadeVisivel, linhas.length, limparTimerCarga]);

  // Ids dos últimos N registros editáveis (correção 6), calculados
  // sobre a lista COMPLETA ordenada (`linhas`), não só sobre a página
  // visível — os 3 registros não-caixinha mais recentes. A quantidade
  // vem do appConfig (PLAN_CONFIG.ULTIMOS_REGISTROS_EDITAVEIS).
  const idsUltimosEditaveis = useMemo(() => {
    return obterIdsUltimosEditaveis(linhas, getQuantidadeUltimosEditaveis());
  }, [linhas]);

  const topPaddingHeader = Math.max(insets.top, 10) + 8;

  if (!authPronto) return <Load />;
  if (!financasProntas && !refreshing) return <Load />;
  if (load && !refreshing) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={linhasVisiveis}
        keyExtractor={(item) => item.rowId}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        onEndReached={carregarMaisItens}
        onEndReachedThreshold={0.35}
        ListHeaderComponent={
          <CabecalhoHistorico
            titulo="Histórico"
            subtitulo={subtituloMes}
            paddingTop={topPaddingHeader}
            colors={colors}
          />
        }
        ListFooterComponent={
          carregandoMais ? (
            <View style={styles.footerLoad}>
              <ActivityIndicator size="small" color={principal} />
              <AppText
                variant="regular"
                style={[styles.footerLoadText, { color: muted }]}
              >
                Carregando mais...
              </AppText>
            </View>
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <View style={[styles.emptyIcon, { backgroundColor: card }]}>
              <Ionicons name="receipt-outline" size={28} color={muted} />
            </View>
            <AppText
              variant="medium"
              style={[styles.emptyTitle, { color: text }]}
            >
              Nenhum registro
            </AppText>
            <AppText
              variant="regular"
              style={[styles.emptyText, { color: muted }]}
            >
              {!uid
                ? "Faça login para ver seus registros."
                : "Quando houver movimentações, elas aparecem aqui."}
            </AppText>
          </View>
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[principal]}
            tintColor={principal}
          />
        }
        renderItem={({ item, index }) => {
          const isCaixinha = ehMovimentoCaixinha(item);
          const direcaoCaixinha = isCaixinha ? obterDirecaoCaixinha(item) : null;
          const isEntrada = !isCaixinha && item.tipoMovimento === "entrada";
          const valor =
            item.valorRecebidoTotal ||
            item.valorPagoTotal ||
            item.valorTotal ||
            item.valor ||
            0;
          const temRecibo = !isCaixinha && !!item.reciboUrl;
          // Correção 6: editável só se estiver entre os últimos N
          // registros (ids calculados sobre a lista completa) e dentro
          // do prazo de 48h (podeEditarRegistro, única trava de tempo).
          const editavel =
            idsUltimosEditaveis.has(item.id ?? item.rowId) &&
            !isCaixinha &&
            podeEditarPapel &&
            podeEditarRegistro(item);
          const subtitulo = formatarSubtituloCurtoHistorico(item);

          // Novo formato — cabeçalho do dia ("Hoje", "Ontem" ou
          // "12 dez") quando o dia muda em relação ao item anterior
          // visível. A ordem e a paginação não mudam: a comparação usa
          // `linhasVisiveis`, então o agrupamento continua certo quando
          // um novo lote é carregado.
          const mostrarCabecalhoDia =
            index === 0 ||
            chaveDiaRegistro(item) !==
              chaveDiaRegistro(linhasVisiveis[index - 1]);

          const actions = [];

          if (temRecibo) {
            actions.push({
              key: "recibo",
              icon: "image-outline",
              label: "Recibo",
              backgroundColor: "#6b7280",
              onPress: () => abrirRecibo(item.reciboUrl),
            });
          }

          if (editavel) {
            actions.push({
              key: "edit",
              icon: "create-outline",
              label: "Editar",
              backgroundColor: "#1976D2",
              onPress: () =>
                navigation.navigate("EditarRegistro", { id: item.id }),
            });
          }

          const tintEntrada = dark ? "#11221c" : "#F0FDF4";
          const tintSaida = dark ? "#2A1515" : "#FEF2F2";
          const tintCaixinha = dark ? "#131F33" : "#EFF6FF";
          const iconEntrada = "#10B981";
          const iconSaida = "#EF4444";
          const iconCaixinha = "#3B82F6";

          const iconeCard = isCaixinha
            ? "swap-vertical"
            : isEntrada
            ? "arrow-down-outline"
            : "arrow-up-outline";
          const corIcone = isCaixinha
            ? iconCaixinha
            : isEntrada
            ? iconEntrada
            : iconSaida;
          const tintCard = isCaixinha
            ? tintCaixinha
            : isEntrada
            ? tintEntrada
            : tintSaida;

          const sinalCaixinha =
            direcaoCaixinha === "retirar"
              ? "- "
              : direcaoCaixinha === "guardar"
              ? "+ "
              : "";

          const textoValor = isCaixinha
            ? `${sinalCaixinha}${formatoMoeda.format(valor)}`
            : `${isEntrada ? "+" : "-"} ${formatoMoeda.format(valor)}`;

          const TituloItem = item.ocultarDizimista ? (
            <ValorOculto
              size="small"
              style={{ alignSelf: "flex-start", marginVertical: 4 }}
            />
          ) : isCaixinha ? (
            limparTituloCaixinha(item)
          ) : (
            item.descricao || "Sem descrição"
          );

          return (
            <View>
              {mostrarCabecalhoDia && (
                <AppText
                  variant="bold"
                  style={[
                    styles.cabecalhoDia,
                    { color: muted, marginTop: index === 0 ? 6 : 18 },
                  ]}
                >
                  {rotuloDiaRegistro(item)}
                </AppText>
              )}
              <SwipeCard
                variant="row"
                hasRecibo={temRecibo}
                canEdit={editavel}
                icon={iconeCard}
                iconColor={corIcone}
                tint={tintCard}
                title={TituloItem}
                subtitle={subtitulo}
                value={textoValor}
                actions={actions}
                open={abertoId === item.rowId}
                onOpenChange={(isOpen) =>
                  setAbertoId(isOpen ? item.rowId : null)
                }
              />
            </View>
          );
        }}
      />

      <Modal
        visible={!!fotoSelecionada}
        transparent
        animationType="fade"
        onRequestClose={() => setFotoSelecionada(null)}
      >
        <View style={styles.modalOverlay}>
          {!!fotoSelecionada && (
            <ReciboViewerModal
              uri={fotoSelecionada}
              insets={insets}
              onFechar={() => setFotoSelecionada(null)}
            />
          )}
        </View>
      </Modal>
    </View>
  );
}


const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 14,
  },
  topoCustom: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  topoCentro: {
    flex: 1,
    minWidth: 0,
  },
  topoTitulo: {
    fontSize: 19,
    letterSpacing: -0.2,
  },
  topoSubtitulo: {
    marginTop: 2,
    fontSize: 12.5,
  },
  cabecalhoDia: {
    fontSize: 12,
    letterSpacing: 0.3,
    marginBottom: 2,
    paddingHorizontal: 4,
  },
  listContent: {
    paddingTop: 0,
    paddingBottom: 100,
    gap: 0,
  },
  footerLoad: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 16,
  },
  footerLoadText: {
    fontSize: 12.5,
  },
  emptyContainer: {
    marginTop: 80,
    alignItems: "center",
    paddingHorizontal: 24,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    marginTop: 14,
    fontSize: 16,
  },
  emptyText: {
    marginTop: 6,
    fontSize: 13,
    textAlign: "center",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(10, 12, 16, 0.94)",
  },
  modalContent: {
    flex: 1,
    justifyContent: "space-between",
    paddingHorizontal: 16,
    gap: 12,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 4,
  },
  modalBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255,255,255,0.1)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  modalTitulo: {
    color: "#fff",
    fontSize: 13,
  },
  btnTopoFechar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  cartaoImagem: {
    flex: 1,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.04)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    justifyContent: "center",
    alignItems: "center",
    overflow: "hidden",
  },
  modalImage: {
    borderRadius: 12,
  },
  rodapeAcoes: {
    alignItems: "center",
    gap: 10,
  },
  controlesZoom: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  btnZoom: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  btnZoomReset: {
    minWidth: 50,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  zoomLabel: {
    color: "#fff",
    fontSize: 13,
  },
});