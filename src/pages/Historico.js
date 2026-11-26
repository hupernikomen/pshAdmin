// src/pages/Historico.js
import { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  FlatList,
  RefreshControl,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Animated,
  PanResponder,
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
import { podeEditarRegistro } from "../utils/registroEdit";

// 👈 Importando os hooks especializados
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

function formatarCategoriaBem(item) {
  const cat = item?.categoriaBem;
  if (cat === "consumo") return "Consumo";
  if (cat === "duravel") return "Durável";
  return null;
}

function ReciboViewerModal({ uri, principal, insets, onFechar }) {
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
  // 👈 Consumindo do FinanceiroContext
  const {
    dadosFinancas,
    load,
    financasProntas,
    HistoricoMovimentos,
    formatoMoeda,
  } = useFinanceiro();

  // 👈 Consumindo do IgrejaContext
  const { igrejaAtiva, podeEditarFinanceiro } = useIgreja();

  // 👈 Fallback de PreferenciasContext caso igrejaAtiva.privacidade ainda não tenha o campo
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
  const { uid, authPronto } = useAuth();
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const [fotoSelecionada, setFotoSelecionada] = useState(null);
  const [limite, setLimite] = useState(15);
  const [abertoId, setAbertoId] = useState(null);

  const principal = colors.principal || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;
  const border = colors.border;

  const onRefresh = async () => {
    if (!uid) return;
    setRefreshing(true);
    await HistoricoMovimentos();
    setRefreshing(false);
  };

  const podeEditarPapel = podeEditarFinanceiro?.() !== false;
  const isLeitor = igrejaAtiva?.papel === "leitura";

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

  const linhas = useMemo(
    () =>
      montarLinhasHistorico(
        dadosFinancas,
        podeEditarPapel,
        ocultarNomesApp,
        ocultarNomesLeitores,
        isLeitor
      ),
    [
      dadosFinancas,
      podeEditarPapel,
      ocultarNomesApp,
      ocultarNomesLeitores,
      isLeitor,
    ]
  );

  const linhasLimitadas = useMemo(
    () => linhas.slice(0, limite),
    [linhas, limite]
  );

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
        ListHeaderComponent={
          <View style={styles.filtroContainer}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filtroRow}
            >
              {LIMITES.map((itemFiltro) => {
                const ativo = limite === itemFiltro.n;

                return (
                  <TouchableOpacity
                    key={itemFiltro.n}
                    style={[
                      styles.filtroChip,
                      { backgroundColor: card, borderColor: border },
                      ativo && {
                        backgroundColor: principal,
                        borderColor: principal,
                      },
                    ]}
                    onPress={() => setLimite(itemFiltro.n)}
                    activeOpacity={0.8}
                  >
                    <AppText
                      variant={ativo ? "bold" : "medium"}
                      style={[
                        styles.filtroChipText,
                        { color: text },
                        ativo && { color: "#fff" },
                      ]}
                    >
                      {itemFiltro.label}
                    </AppText>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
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
        renderItem={({ item }) => {
          const isEntrada = item.tipoMovimento === "entrada";

          const textoParcela =
            item.parcelaNumero != null &&
              item.parcelaTotal != null &&
              item.parcelaTotal > 1
              ? `Parcela ${item.parcelaNumero}/${item.parcelaTotal}`
              : null;

          const valor =
            item.valorRecebidoTotal ||
            item.valorPagoTotal ||
            item.valorTotal ||
            0;

          const temRecibo = !!item.reciboUrl;
          const origem = textoOrigem(item);
          const categoriaLabel = formatarCategoriaBem(item);
          const editavel = podeEditarPapel && podeEditarRegistro(item);

          const dataStr = item.data
            ? new Date(item.data).toLocaleDateString("pt-BR")
            : "-";

          const mostrarObs = !item.ocultarDizimista && !!item.observacao;

          const obsLimpa = mostrarObs
            ? String(item.observacao).trim().replace(/\n/g, " ")
            : null;

          const partesSub = [
            dataStr,
            item.tipo,
            categoriaLabel,
            textoParcela,
            origem ? `Pago: ${origem}` : null,
            obsLimpa ? `${obsLimpa}` : null,
          ].filter(Boolean);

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

          const tintEntrada = dark ? "#1B3D2F" : "#E8F5E9";
          const tintSaida = dark ? "#3D1B1B" : "#FFEBEE";
          const iconEntrada = dark ? "#81C784" : "#2E7D32";
          const iconSaida = dark ? "#E57373" : "#C62828";

          const TituloItem = item.ocultarDizimista ? (
            <ValorOculto
              size="small"
              style={{ alignSelf: "flex-start", marginVertical: 4 }}
            />
          ) : (
            item.descricao || "Sem descrição"
          );

          return (
            <SwipeCard
              hasRecibo={temRecibo}
              canEdit={editavel}
              icon={isEntrada ? "arrow-down-outline" : "arrow-up-outline"}
              iconColor={isEntrada ? iconEntrada : iconSaida}
              tint={isEntrada ? tintEntrada : tintSaida}
              title={TituloItem}
              subtitle={partesSub.join(" · ")}
              value={`${isEntrada ? "+" : "-"} ${formatoMoeda.format(valor)}`}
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
        visible={!!fotoSelecionada}
        transparent
        animationType="fade"
        onRequestClose={() => setFotoSelecionada(null)}
      >
        <View style={styles.modalOverlay}>
          {!!fotoSelecionada && (
            <ReciboViewerModal
              uri={fotoSelecionada}
              principal={principal}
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
  filtroContainer: {
    paddingBottom: 10,
  },
  filtroRow: {
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
  },
  filtroChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
  },
  filtroChipText: {
    fontSize: 12,
  },
  listContent: {
    paddingTop: 4,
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