// src/pages/Historico.js
import { useMemo, useState } from "react";
import {
  View,
  FlatList,
  RefreshControl,
  Text,
  StyleSheet,
  Image,
  Modal,
  TouchableOpacity,
  Pressable,
  ScrollView,
} from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import Ionicons from "react-native-vector-icons/Ionicons";
import RNFS from "react-native-fs";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import SwipeCard from "../componentes/SwipeCard";
import ValorOculto from "../componentes/ValorOculto";
import { podeEditarRegistro } from "../utils/registroEdit";
import { verificarStatusAssinatura } from "../utils/assinatura";
import { PLAN_CONFIG } from "../constants/appConfig";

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
  { n: 15, label: "Últimos 15", premium: false },
  { n: 30, label: "Últimos 30", premium: true },
  { n: 90, label: "Últimos 90", premium: true },
];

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

  const lockConfig = PLAN_CONFIG.PREMIUM_LOCK || {};
  const lockColor = dark ? lockConfig.colorDark : lockConfig.colorLight;

  const statusAssinatura = verificarStatusAssinatura(igrejaAtiva);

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
            <Text style={[styles.emptyTitle, { color: text }]}>
              Nenhum registro
            </Text>
            <Text style={[styles.emptyText, { color: muted }]}>
              {!uid
                ? "Faça login para ver seus registros."
                : "Quando houver movimentações, elas aparecem aqui."}
            </Text>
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
                const isBloqueado =
                  itemFiltro.premium && !statusAssinatura.isPremium;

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
                      isBloqueado &&
                        !ativo && { borderColor: lockColor + "60" },
                    ]}
                    onPress={() => {
                      if (isBloqueado) {
                        navigation.navigate("Paywall");
                        return;
                      }
                      setLimite(itemFiltro.n);
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={styles.chipContent}>
                      {isBloqueado && (
                        <Ionicons
                          name={lockConfig.icon || "star"}
                          size={lockConfig.size || 12}
                          color={ativo ? "#fff" : lockColor}
                        />
                      )}
                      <Text
                        style={[
                          styles.filtroChipText,
                          { color: text },
                          ativo && { color: "#fff", fontFamily: "Roboto-Bold" },
                          isBloqueado &&
                            !ativo && { fontFamily: "Roboto-Medium" },
                        ]}
                      >
                        {itemFiltro.label}
                      </Text>
                    </View>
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
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setFotoSelecionada(null)}
        >
          <View style={styles.modalContent}>
            {!!fotoSelecionada && (
              <Image
                source={{ uri: fotoSelecionada }}
                style={styles.modalImage}
                resizeMode="contain"
              />
            )}
            <TouchableOpacity
              style={[styles.closeBtn, { backgroundColor: principal }]}
              onPress={() => setFotoSelecionada(null)}
            >
              <Text style={styles.closeBtnText}>Fechar</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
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
  chipContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  filtroChipText: {
    fontSize: 12,
    fontFamily: "Roboto-Medium",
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
    fontFamily: "Roboto-Medium",
  },
  emptyText: {
    marginTop: 6,
    fontSize: 13,
    fontFamily: "Roboto-Regular",
    textAlign: "center",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.9)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalContent: {
    width: "100%",
    alignItems: "center",
    paddingHorizontal: 10,
  },
  modalImage: {
    width: "100%",
    height: "80%",
    borderRadius: 12,
  },
  closeBtn: {
    marginTop: 16,
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 10,
  },
  closeBtnText: {
    color: "#fff",
    fontSize: 14,
    fontFamily: "Roboto-Bold",
  },
});