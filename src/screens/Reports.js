import { useCallback, useMemo, useState } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  Pressable,
  Modal,
  StyleSheet,
  ActivityIndicator,
} from "react-native";

import { useTheme, useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "react-native-vector-icons/Ionicons";
import QRCode from "react-native-qrcode-svg";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import SeletorMesAno from "../componentes/SeletorMesAno";
import AppText from "../componentes/AppText";
import { gerarRelatorioPDFBytes } from "../utils/relatorioPdf";
import { mesclarPdfs } from "../domain/mesclarPdfs";
import { chaveMes, indiceMesChave } from "../domain/chaveMes";
import { calcularCaixinhasAteData } from "../domain/caixinhasRegras";
import { avaliarStatusRelatorioIgreja } from "../domain/planoRegras";
import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";
import { usePreferencias } from "../context/PreferenciasContext";
import {
  seedSaldoInicial,
  realizadoNoIntervalo,
  acumuladoAte,
  montarHistoricoPeriodo,
  formatarMensagemStatusRelatorio,
} from "../services/reports_srv";
import {
  BACKEND_VISUALIZACAO_URL,
  criarPartilha,
  listarPartilhas,
  excluirPartilha,
} from "../services/relatorioCompartilhadoService";
import { MESES } from "../constants/meses";

// Formata a chave "AAAA-MM" como "MM/AAAA" para exibição.
function formatarChaveMes(chave) {
  if (typeof chave !== "string" || chave.length !== 7) return chave || "";
  return `${chave.slice(5, 7)}/${chave.slice(0, 4)}`;
}

function CabecalhoRelatorio({ titulo = "Relatórios", paddingTop, text }) {
  return (
    <View style={[styles.topoCustom, { paddingTop }]}>
      <AppText variant="bold" style={[styles.topoTitulo, { color: text }]}>
        {titulo}
      </AppText>
    </View>
  );
}

export default function Reports({ navigation }) {
  const { dadosFinancas, caixinhas, financasProntas, formatoMoeda } =
    useFinanceiro();
  const { igrejaAtiva, podeEditarFinanceiro } = useIgreja();
  const { ocultarNomesDoadores } = usePreferencias();

  const { showAlert } = useAppAlert();
  const { user, authPronto } = useAuth();
  const { colors, dark } = useTheme();
  const insets = useSafeAreaInsets();

  const agora = new Date();
  const [mesesSelecionados, setMesesSelecionados] = useState(() => [
    chaveMes(agora),
  ]);
  const [anoCalendario, setAnoCalendario] = useState(agora.getFullYear());
  const [gerando, setGerando] = useState(false);
  const [partilhaAtual, setPartilhaAtual] = useState(null);
  const [partilhas, setPartilhas] = useState([]);
  const [carregandoLista, setCarregandoLista] = useState(false);
  const [qrModal, setQrModal] = useState(null);

  const principal = colors.principal || colors.primary || "#65C556";
  const bloqueadoCorBotao = "#E5A91C";
  const muted = colors.muted || (dark ? "#8e959e" : "#9aa0a6");
  const card = colors.card || (dark ? "#181a1d" : "#ffffff");
  const bg = colors.background;
  const hair = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const text = colors.text;
  const danger = "#D32F2F";

  const podeCompartilhar = podeEditarFinanceiro();
  const igrejaId = igrejaAtiva?.id || null;
  const temPartilhaAtiva = partilhas.length > 0;

  const statusRelatorio = useMemo(
    () => avaliarStatusRelatorioIgreja(igrejaAtiva),
    [igrejaAtiva]
  );
  const relatorioBloqueado = !statusRelatorio.liberado;

  const mensagemStatus = useMemo(
    () => formatarMensagemStatusRelatorio(statusRelatorio),
    [statusRelatorio]
  );

  const ocultarDizimistasNoRelatorio = useMemo(() => {
    const flagIgreja = igrejaAtiva?.privacidade?.ocultarNomesDoadores;
    if (typeof flagIgreja === "boolean") return flagIgreja;
    if (typeof ocultarNomesDoadores === "boolean") return ocultarNomesDoadores;
    return true;
  }, [igrejaAtiva?.privacidade?.ocultarNomesDoadores, ocultarNomesDoadores]);

  const montarDadosDoMes = useCallback(
    (chave) => {
      const ano = Number(String(chave || "").slice(0, 4));
      const mes = indiceMesChave(chave);
      const intervalo = {
        ini: new Date(ano, mes, 1, 0, 0, 0, 0).getTime(),
        fim: new Date(ano, mes + 1, 0, 23, 59, 59, 999).getTime(),
      };
      const lista = dadosFinancas || [];
      const historicoPeriodo = montarHistoricoPeriodo(
        lista,
        intervalo.ini,
        intervalo.fim
      );
      const caixinhasList = calcularCaixinhasAteData(
        caixinhas || [],
        lista,
        intervalo.fim
      );
      const seed = seedSaldoInicial(lista, igrejaAtiva);
      const saldoAnterior = acumuladoAte(lista, seed, intervalo.ini - 1);
      const mov = realizadoNoIntervalo(lista, intervalo.ini, intervalo.fim);
      const saldoAtual = Number(
        (saldoAnterior + mov.entradas - mov.saidas).toFixed(2)
      );
      const resumo = {
        ...mov,
        saldoAnterior,
        saldoAtual,
        saldo: Number((mov.entradas - mov.saidas).toFixed(2)),
      };
      return {
        resumo,
        historicoPeriodo,
        caixinhasList,
        labelPeriodo: `${MESES[mes]} de ${ano}`,
      };
    },
    [dadosFinancas, caixinhas, igrejaAtiva]
  );

  const carregarPartilhas = useCallback(async () => {
    if (!igrejaId) return;
    setCarregandoLista(true);
    try {
      const lista = await listarPartilhas(igrejaId);
      setPartilhas(lista);
    } catch (e) {
      console.error("ERRO listar partilhas:", e);
    } finally {
      setCarregandoLista(false);
    }
  }, [igrejaId]);

  useFocusEffect(
    useCallback(() => {
      carregarPartilhas();
    }, [carregarPartilhas])
  );

  function onToggleMes(ano, indiceMes) {
    const chave = chaveMes(new Date(ano, indiceMes, 1));
    if (!chave) return;
    setMesesSelecionados((prev) =>
      prev.includes(chave)
        ? prev.filter((c) => c !== chave)
        : [...prev, chave].sort()
    );
  }

  const resumoSelecao = useMemo(() => {
    if (mesesSelecionados.length === 0) return "Selecione os meses";
    if (mesesSelecionados.length <= 2)
      return [...mesesSelecionados].sort().map(formatarChaveMes).join(", ");
    return `${mesesSelecionados.length} meses selecionados`;
  }, [mesesSelecionados]);

  const totalRegistrosSelecionados = useMemo(
    () =>
      mesesSelecionados.reduce(
        (acc, chave) => acc + montarDadosDoMes(chave).historicoPeriodo.length,
        0
      ),
    [mesesSelecionados, montarDadosDoMes]
  );

  function urlDaPartilha(partilha) {
    if (!BACKEND_VISUALIZACAO_URL) return "";
    return `${BACKEND_VISUALIZACAO_URL}/${partilha.shareId}`;
  }

  function abrirQrPartilha(partilha) {
    const url = urlDaPartilha(partilha);
    if (!url) {
      showAlert({
        title: "URL não configurada",
        message:
          "A URL de visualização ainda não foi configurada. Cole a URL pública da função verRelatorio em BACKEND_VISUALIZACAO_URL (src/services/relatorioCompartilhadoService.js).",
      });
      return;
    }
    setQrModal({ url, meses: partilha.meses || [] });
  }

  function copiarLink(url) {
    if (!url) return;
    try {
      const Clipboard =
        require("react-native").Clipboard ||
        require("@react-native-clipboard/clipboard").default;
      Clipboard.setString(url);
      showAlert({
        title: "Link copiado",
        message: "O link do relatório foi copiado.",
        buttons: [{ text: "OK" }],
      });
    } catch (e) {
      console.log("Erro ao copiar link:", e);
    }
  }

  async function gerarPartilha() {
    if (mesesSelecionados.length === 0) {
      showAlert({
        title: "Selecione um mês",
        message: "Escolha ao menos um mês para gerar o relatório.",
      });
      return null;
    }

    if (partilhas.length > 0) {
      showAlert({
        title: "Você já tem um link ativo",
        message:
          "Só é possível ter 1 relatório compartilhado por vez. Exclua a exibição atual abaixo para criar um novo link.",
      });
      return null;
    }

    setGerando(true);
    try {
      const mesesOrdenados = [...mesesSelecionados].sort();
      const pdfs = [];
      for (const chave of mesesOrdenados) {
        const dadosMes = montarDadosDoMes(chave);
        const bytes = await gerarRelatorioPDFBytes({
          nomeIgreja: igrejaAtiva?.nome || "Tesouraria",
          labelPeriodo: dadosMes.labelPeriodo,
          resumo: dadosMes.resumo,
          historicoPeriodo: dadosMes.historicoPeriodo,
          dadosFinancas,
          caixinhasList: dadosMes.caixinhasList,
          formatoMoeda,
          nomeTesoureiro: user?.displayName || user?.email || "Tesoureiro",
          ocultarNomesDoadores: ocultarDizimistasNoRelatorio,
        });
        pdfs.push(bytes);
      }

      const pdfFinal = await mesclarPdfs(pdfs);
      const nova = await criarPartilha({
        igrejaId,
        criadoPor: user?.uid || null,
        meses: mesesOrdenados,
        pdfBytes: pdfFinal,
      });
      const partilhaCriada = { ...nova, meses: mesesOrdenados };
      setPartilhaAtual(partilhaCriada);
      await carregarPartilhas();
      return partilhaCriada;
    } catch (e) {
      console.error("ERRO partilha:", e);
      showAlert({
        title: "Não foi possível gerar o link",
        message:
          e?.message ||
          "O link não foi gerado. Tente novamente; se o problema continuar, feche e abra o aplicativo e tente de novo.",
      });
      return null;
    } finally {
      setGerando(false);
    }
  }

  async function onCompartilharLink() {
    const nova = await gerarPartilha();
    if (nova) copiarLink(nova.url);
  }

  async function onCompartilharQr() {
    const nova = await gerarPartilha();
    if (nova) setQrModal({ url: nova.url, meses: nova.meses || [] });
  }

  function pedirExcluirPartilha(partilha) {
    const mesesTexto = (partilha.meses || [])
      .map(formatarChaveMes)
      .join(", ");
    showAlert({
      title: "Excluir exibição",
      message: `O link do relatório (${mesesTexto || "sem meses"}) deixará de funcionar imediatamente. Quem já abriu a página não conseguirá mais ver o relatório.`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir exibição",
          style: "destructive",
          onPress: () => excluirConfirmado(partilha),
        },
      ],
    });
  }

  async function excluirConfirmado(partilha) {
    try {
      await excluirPartilha(partilha);
      if (partilhaAtual?.shareId === partilha.shareId) {
        setPartilhaAtual(null);
      }
      if (
        qrModal &&
        partilha.shareId &&
        qrModal.url.endsWith(`/${partilha.shareId}`)
      ) {
        setQrModal(null);
      }
      await carregarPartilhas();
    } catch (e) {
      console.error("ERRO excluir partilha:", e);
      showAlert({
        title: "Não foi possível excluir",
        message:
          e?.message || "A exibição não foi excluída. Tente novamente.",
      });
    }
  }

  const topPaddingHeader = Math.max(insets.top, 10) + 8;

  if (!authPronto) return <Load />;
  if (!financasProntas && !(dadosFinancas || []).length) return <Load />;
  if (gerando) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <CabecalhoRelatorio
          titulo="Relatórios"
          paddingTop={topPaddingHeader}
          text={text}
        />

        {/* Calendário e ações */}
        <View style={[styles.block, { backgroundColor: card }]}>
          <SeletorMesAno
            multiplo
            ano={anoCalendario}
            onChangeAno={setAnoCalendario}
            mesesSelecionados={mesesSelecionados}
            onToggleMes={onToggleMes}
          />

          <View style={[styles.filtroAtivo, { borderTopColor: hair }]}>
            <Ionicons name="calendar-outline" size={14} color={muted} />
            <AppText
              variant="regular"
              style={[styles.filtroAtivoText, { color: muted }]}
              numberOfLines={1}
            >
              {resumoSelecao}
            </AppText>
            <AppText
              variant="medium"
              style={[styles.filtroQtd, { color: muted }]}
            >
              {totalRegistrosSelecionados} reg.
            </AppText>
          </View>

          {!podeCompartilhar ? (
            <AppText
              variant="regular"
              style={[styles.avisoTexto, { color: muted }]}
            >
              Somente o administrador e o tesoureiro da igreja podem
              compartilhar relatórios.
            </AppText>
          ) : relatorioBloqueado ? (
            <>
              <TouchableOpacity
                style={[
                  styles.pdfBtn,
                  { backgroundColor: bloqueadoCorBotao },
                  gerando && { opacity: 0.75 },
                ]}
                onPress={() => navigation.navigate("Paywall")}
                disabled={gerando}
                activeOpacity={0.85}
              >
                <Ionicons name="lock-open-outline" size={20} color="#fff" />
                <AppText variant="bold" style={styles.pdfBtnText}>
                  Liberar Relatório
                </AppText>
              </TouchableOpacity>

              <AppText
                variant="regular"
                style={[styles.mensagemStatus, { color: muted }]}
              >
                {mensagemStatus}
              </AppText>
            </>
          ) : (
            <>
              <View style={styles.botoesRow}>
                <TouchableOpacity
                  style={[
                    styles.compartilharBtn,
                    { backgroundColor: principal },
                    (gerando || temPartilhaAtiva) && { opacity: 0.45 },
                  ]}
                  onPress={onCompartilharLink}
                  disabled={gerando}
                  activeOpacity={0.85}
                >
                  <Ionicons name="link-outline" size={19} color="#fff" />
                  <AppText variant="medium" style={styles.compartilharBtnPrimText}>
                    Link
                  </AppText>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.compartilharBtn,
                    styles.compartilharBtnSec,
                    { borderColor: hair },
                    (gerando || temPartilhaAtiva) && { opacity: 0.45 },
                  ]}
                  onPress={onCompartilharQr}
                  disabled={gerando}
                  activeOpacity={0.85}
                >
                  <Ionicons name="qr-code-outline" size={19} color={text} />
                  <AppText
                    variant="medium"
                    style={[styles.compartilharBtnText, { color: text }]}
                  >
                    QR Code
                  </AppText>
                </TouchableOpacity>
              </View>

              <AppText
                variant="regular"
                style={[styles.mensagemStatus, { color: muted }]}
              >
                {temPartilhaAtiva
                  ? "Já há um link ativo. Exclua-o abaixo para gerar outro."
                  : mensagemStatus}
              </AppText>
            </>
          )}
        </View>

        {/* Exibições ativas — linha limpa */}
        {podeCompartilhar && (
          <View style={[styles.block, { backgroundColor: card }]}>
            <View style={styles.secaoHeader}>
              <AppText
                variant="medium"
                style={[styles.secaoTitulo, { color: text }]}
              >
                Exibições ativas
              </AppText>
              {temPartilhaAtiva && (
                <View style={styles.ativoRow}>
                  <View
                    style={[styles.ativoDot, { backgroundColor: principal }]}
                  />
                  <AppText
                    variant="regular"
                    style={[styles.ativoLabel, { color: principal }]}
                  >
                    Ativo
                  </AppText>
                </View>
              )}
            </View>

            {carregandoLista && partilhas.length === 0 ? (
              <ActivityIndicator
                color={principal}
                style={{ marginVertical: 14 }}
              />
            ) : partilhas.length === 0 ? (
              <AppText
                variant="regular"
                style={[styles.vazioTexto, { color: muted }]}
              >
                Nenhum relatório compartilhado no momento.
              </AppText>
            ) : (
              partilhas.map((p) => (
                <View
                  key={p.shareId}
                  style={[styles.partilhaLinha, { borderTopColor: hair }]}
                >
                  <TouchableOpacity
                    style={styles.partilhaToque}
                    onPress={() => abrirQrPartilha(p)}
                    activeOpacity={0.65}
                  >
                    <AppText
                      variant="medium"
                      style={[styles.partilhaMeses, { color: text }]}
                    >
                      {(p.meses || []).map(formatarChaveMes).join(", ")}
                    </AppText>
                    <AppText
                      variant="regular"
                      style={[styles.partilhaData, { color: muted }]}
                    >
                      {p.criadoEm
                        ? new Date(p.criadoEm).toLocaleString("pt-BR", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "agora mesmo"}
                    </AppText>
                  </TouchableOpacity>

                  <View style={styles.acoesLinha}>
                    <TouchableOpacity
                      onPress={() => copiarLink(urlDaPartilha(p))}
                      hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                      accessibilityLabel="Copiar link"
                    >
                      <Ionicons name="copy-outline" size={19} color={muted} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => pedirExcluirPartilha(p)}
                      hitSlop={{ top: 10, bottom: 10, left: 8, right: 6 }}
                      accessibilityLabel="Excluir exibição"
                    >
                      <Ionicons name="trash-outline" size={19} color={danger} />
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>

      {/* Modal QR code */}
      <Modal
        visible={qrModal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setQrModal(null)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setQrModal(null)}
        >
          <Pressable
            style={[styles.modalCard, { backgroundColor: card }]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.modalTitulo, { color: text }]}
            >
              QR code
            </AppText>
            <AppText
              variant="regular"
              style={[styles.qrMeses, { color: muted }]}
            >
              {(qrModal?.meses || []).map(formatarChaveMes).join(", ")}
            </AppText>
            {qrModal?.url ? (
              <View style={styles.qrWrap}>
                <View style={styles.qrBoxBranco}>
                  <QRCode value={qrModal.url} size={210} quietZone={6} />
                </View>
              </View>
            ) : null}
            <AppText
              variant="regular"
              style={[styles.urlTexto, { color: muted }]}
              numberOfLines={1}
              ellipsizeMode="middle"
            >
              {qrModal?.url || ""}
            </AppText>
            <View style={styles.modalBotoes}>
              <TouchableOpacity
                style={[styles.modalBtnFantasma, { borderColor: hair }]}
                onPress={() => setQrModal(null)}
                activeOpacity={0.7}
              >
                <AppText
                  variant="medium"
                  style={[styles.modalBtnFantasmaTexto, { color: muted }]}
                >
                  Fechar
                </AppText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalBtnConfirmar,
                  { backgroundColor: principal },
                ]}
                onPress={() => copiarLink(qrModal?.url)}
                activeOpacity={0.85}
              >
                <Ionicons name="copy-outline" size={18} color="#fff" />
                <AppText variant="bold" style={styles.modalBtnConfirmarTexto}>
                  Copiar link
                </AppText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    paddingBottom: 100,
    paddingHorizontal: 16,
  },
  topoCustom: {
    marginBottom: 16,
  },
  topoTitulo: {
    fontSize: 21,
    letterSpacing: -0.3,
  },
  block: {
    borderRadius: 20,
    padding: 16,
    marginBottom: 14,
  },
  filtroAtivo: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  filtroAtivoText: {
    flex: 1,
    fontSize: 13,
  },
  filtroQtd: {
    fontSize: 12,
  },
  pdfBtn: {
    marginTop: 16,
    height: 50,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  pdfBtnText: {
    color: "#fff",
    fontSize: 15,
  },
  botoesRow: {
    marginTop: 16,
    flexDirection: "row",
    gap: 10,
  },
  compartilharBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  compartilharBtnSec: {
    borderWidth: 1,
    backgroundColor: "transparent",
  },
  compartilharBtnPrimText: {
    color: "#fff",
    fontSize: 14,
  },
  compartilharBtnText: {
    fontSize: 14,
  },
  mensagemStatus: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 12,
    textAlign: "center",
  },
  avisoTexto: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 14,
    textAlign: "center",
  },
  secaoHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  secaoTitulo: {
    fontSize: 15,
  },
  ativoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  ativoDot: {
    width: 6,
    height: 6,
    borderRadius: 999,
  },
  ativoLabel: {
    fontSize: 12,
  },
  partilhaLinha: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  partilhaToque: {
    flex: 1,
    minWidth: 0,
  },
  partilhaMeses: {
    fontSize: 15,
  },
  partilhaData: {
    fontSize: 12,
    marginTop: 2,
  },
  acoesLinha: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  vazioTexto: {
    fontSize: 13,
    marginTop: 10,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  modalCard: {
    width: "100%",
    maxWidth: 380,
    borderRadius: 22,
    padding: 20,
  },
  modalTitulo: {
    fontSize: 17,
    textAlign: "center",
  },
  qrMeses: {
    fontSize: 13,
    textAlign: "center",
    marginTop: 4,
  },
  qrWrap: {
    alignItems: "center",
    marginVertical: 18,
  },
  qrBoxBranco: {
    backgroundColor: "#fff",
    padding: 12,
    borderRadius: 16,
  },
  urlTexto: {
    fontSize: 12,
    textAlign: "center",
  },
  modalBotoes: {
    flexDirection: "row",
    gap: 10,
    marginTop: 18,
  },
  modalBtnFantasma: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBtnFantasmaTexto: {
    fontSize: 14,
  },
  modalBtnConfirmar: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  modalBtnConfirmarTexto: {
    color: "#fff",
    fontSize: 14,
  },
});