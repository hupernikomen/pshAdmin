// src/pages/Historico.js
import { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  FlatList,
  RefreshControl,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Animated,
  PanResponder,
  Pressable,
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
} from "../services/historicoService";

const LIMITES = [
  { n: 15, label: "Últimos 15" },
  { n: 30, label: "Últimos 30" },
  { n: 90, label: "Últimos 90" },
];

const PRAZO_MAXIMO_EDICAO_HORAS = 72;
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

function converterParaMillis(raw) {
  if (!raw) return 0;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (typeof raw?.toMillis === "function") return raw.toMillis();
  if (typeof raw?.seconds === "number") return raw.seconds * 1000;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function extrairTimestampRegistro(item) {
  const candidatosRegistro = [
    item?.criadoEm,
    item?.createdAt,
    item?.registradoEm,
    item?.dataRegistro,
    item?.timestamp,
    item?.dataHora,
    item?.raw?.criadoEm,
    item?.raw?.createdAt,
    item?.raw?.registradoEm,
    item?.raw?.dataRegistro,
    item?.raw?.timestamp,
    item?.raw?.dataHora,
  ];

  for (const raw of candidatosRegistro) {
    const ms = converterParaMillis(raw);
    if (ms > 0) return ms;
  }

  return converterParaMillis(item?.data);
}

function dentroDoPrazoDeEdicao(item, horasMaximas = PRAZO_MAXIMO_EDICAO_HORAS) {
  const tsCriacao = extrairTimestampRegistro(item);
  if (!tsCriacao) return false;
  const decorridoHoras = (Date.now() - tsCriacao) / (1000 * 60 * 60);
  return decorridoHoras >= 0 && decorridoHoras < horasMaximas;
}

function formatarCategoriaBem(item) {
  const cat = item?.categoriaBem;
  if (cat === "consumo") return "Consumo";
  if (cat === "duravel") return "Durável";
  return null;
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

function ehMovimentoCaixinha(item) {
  return (
    item?.tipoMovimento === "caixinha" ||
    item?.tipoMovimento === "informativo" ||
    item?.tipoRegistro === "caixinha" ||
    !!item?.isCaixinha
  );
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

  const origem = textoOrigem(item);
  const categoriaLabel = formatarCategoriaBem(item);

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
    item.tipo,
    categoriaLabel,
    textoParcela,
    origem ? `Pago: ${origem}` : null,
    textoSaldoMomento,
    textoResponsavel,
    obsLimpa,
  ]
    .filter(Boolean)
    .join(" · ");
}

function CabecalhoHistorico({
  titulo = "Histórico",
  limite,
  onAbrirLimite,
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
      </View>

      <TouchableOpacity
        onPress={onAbrirLimite}
        style={[styles.topoSeletorLimite, { backgroundColor: colors.card }]}
        activeOpacity={0.75}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Ionicons name="funnel-outline" size={13} color={colors.text} />
        <AppText
          variant="bold"
          style={[styles.topoLimiteTexto, { color: colors.text }]}
        >
          {`${limite}`}
        </AppText>
        <Ionicons name="chevron-down" size={13} color={colors.text} />
      </TouchableOpacity>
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
  const [limite, setLimite] = useState(15);
  const [menuLimiteAberto, setMenuLimiteAberto] = useState(false);
  const [abertoId, setAbertoId] = useState(null);

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const bg = colors.background;
  const borderSubtle = colors.suave || (dark ? "#2b2b2b" : "#e8ecef");

  const onRefresh = async () => {
    if (!uid) return;
    setRefreshing(true);
    await HistoricoMovimentos();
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

  const linhasLimitadas = useMemo(
    () => linhas.slice(0, limite),
    [linhas, limite]
  );

  const indiceUltimoEditavel = useMemo(() => {
    return linhasLimitadas.findIndex((linha) => !ehMovimentoCaixinha(linha));
  }, [linhasLimitadas]);

  const topPaddingHeader = Math.max(insets.top, 10) + 8;

  if (!authPronto) return <Load />;
  if (!financasProntas && !refreshing) return <Load />;
  if (load && !refreshing) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={linhasLimitadas}
        keyExtractor={(item) => item.rowId}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <CabecalhoHistorico
            titulo="Histórico"
            limite={limite}
            onAbrirLimite={() => setMenuLimiteAberto(true)}
            paddingTop={topPaddingHeader}
            colors={colors}
          />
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
          const ehUltimoEditavel = index === indiceUltimoEditavel;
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
          const editavel =
            ehUltimoEditavel &&
            !isCaixinha &&
            podeEditarPapel &&
            dentroDoPrazoDeEdicao(item, PRAZO_MAXIMO_EDICAO_HORAS);
          const subtitulo = formatarSubtituloHistorico(
            item,
            formatoMoeda,
            contextoUsuario
          );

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
            <SwipeCard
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
          );
        }}
      />

      <Modal
        visible={menuLimiteAberto}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuLimiteAberto(false)}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => setMenuLimiteAberto(false)}
        >
          <View
            style={[
              styles.menuLimiteBox,
              {
                backgroundColor: card,
                borderColor: borderSubtle,
                top: topPaddingHeader + 46,
              },
            ]}
          >
            <AppText
              variant="medium"
              style={[styles.menuLimiteTitulo, { color: muted }]}
            >
              Quantidade exibida
            </AppText>

            {LIMITES.map((itemFiltro, idx) => {
              const selecionada = limite === itemFiltro.n;
              return (
                <View key={itemFiltro.n}>
                  {idx > 0 && (
                    <View
                      style={[
                        styles.menuDivider,
                        { backgroundColor: borderSubtle },
                      ]}
                    />
                  )}
                  <TouchableOpacity
                    style={[
                      styles.menuLimiteItem,
                      selecionada && {
                        backgroundColor: dark ? "#142618" : "#F0FDF4",
                      },
                    ]}
                    onPress={() => {
                      setLimite(itemFiltro.n);
                      setMenuLimiteAberto(false);
                    }}
                    activeOpacity={0.75}
                  >
                    <AppText
                      variant={selecionada ? "bold" : "medium"}
                      style={[
                        styles.menuLimiteTexto,
                        { color: selecionada ? principal : text },
                      ]}
                    >
                      {itemFiltro.label}
                    </AppText>
                    {selecionada && (
                      <Ionicons
                        name="checkmark"
                        size={18}
                        color={principal}
                      />
                    )}
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        </Pressable>
      </Modal>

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
  topoSeletorLimite: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 11,
  },
  topoLimiteTexto: {
    fontSize: 12.5,
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.35)",
  },
  menuLimiteBox: {
    position: "absolute",
    right: 14,
    width: 175,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 6,
    elevation: 8,
  },
  menuLimiteTitulo: {
    fontSize: 11.5,
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 4,
  },
  menuLimiteItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginHorizontal: 4,
    borderRadius: 11,
  },
  menuLimiteTexto: {
    fontSize: 14,
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 10,
  },
  listContent: {
    paddingTop: 0,
    paddingBottom: 100,
    gap: 7,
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
  closeBtn: {
    width: "100%",
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  closeBtnText: {
    color: "#fff",
    fontSize: 15,
  },
});