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
import { Calendar, Copy, FileText, LinkInterlocked, LockOpen, QrCode, Trash } from "lucide-react-native";
import QRCode from "react-native-qrcode-svg";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import MonthYearPicker from "../componentes/MonthYearPicker";
import AppText from "../componentes/AppText";
import { generateReportPdfBytes } from "../utils/reportPdf";
import { mergePdfs } from "../domain/mergePdfs";
import { monthKey, monthKeyIndex } from "../domain/monthKey";
import { calculateCashBoxesUntilDate } from "../domain/cashBoxRules";
import { evaluateChurchReportStatus } from "../domain/planRules";
import { useFinancial } from "../context/FinancialContext";
import { useChurch } from "../context/ChurchContext";
import { usePreferences } from "../context/PreferencesContext";
import {
  seedInitialBalance,
  realizedInRange,
  accumulatedUntil,
  buildPeriodHistory,
  formatReportStatusMessage,
} from "../services/reportsService";
import {
  REPORT_VIEWER_BACKEND_URL,
  openReportPdf,
  createShare,
  listShares,
  deleteShare,
} from "../services/sharedReportService";
import { MONTHS } from "../constants/months";

// Formata a chave "AAAA-MM" como "MM/AAAA" para exibição.
function formatMonthKey(key) {
  if (typeof key !== "string" || key.length !== 7) return key || "";
  return `${key.slice(5, 7)}/${key.slice(0, 4)}`;
}

function ReportHeader({ title = "Relatórios", paddingTop, text }) {
  return (
    <View style={[styles.customHeader, { paddingTop }]}>
      <AppText variant="bold" style={[styles.headerTitle, { color: text }]}>
        {title}
      </AppText>
    </View>
  );
}

export default function Reports({ navigation }) {
  const { financeData, cashBoxes, financesReady, currencyFormatter } =
    useFinancial();
  const { activeChurch } = useChurch();
  const { hideDonorNames } = usePreferences();

  const { showAlert } = useAppAlert();
  const { user, authReady } = useAuth();
  const { colors, dark } = useTheme();
  const insets = useSafeAreaInsets();

  const now = new Date();
  const [selectedMonths, setSelectedMonths] = useState(() => [
    monthKey(now),
  ]);
  const [calendarYear, setCalendarYear] = useState(now.getFullYear());
  const [generating, setGenerating] = useState(false);
  const [currentShare, setCurrentShare] = useState(null);
  const [shares, setShares] = useState([]);
  const [loadingList, setLoadingList] = useState(false);
  const [qrModal, setQrModal] = useState(null);

  const brand = colors.brand || colors.primary || "#65C556";
  const blockedButtonColor = "#E5A91C";
  const muted = colors.muted || (dark ? "#8e959e" : "#9aa0a6");
  const card = colors.card || (dark ? "#181a1d" : "#ffffff");
  const bg = colors.background;
  const hair = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const text = colors.text;
  const danger = "#D32F2F";

  const churchId = activeChurch?.id || null;
  const hasActiveShare = shares.length > 0;

  const reportStatus = useMemo(
    () => evaluateChurchReportStatus(activeChurch),
    [activeChurch]
  );
  const reportBlocked = !reportStatus.released;

  const statusMessage = useMemo(
    () => formatReportStatusMessage(reportStatus),
    [reportStatus]
  );

  const hideDonorsInReport = useMemo(() => {
    const churchFlag = activeChurch?.privacidade?.ocultarNomesDoadores;
    if (typeof churchFlag === "boolean") return churchFlag;
    if (typeof hideDonorNames === "boolean") return hideDonorNames;
    return true;
  }, [activeChurch?.privacidade?.ocultarNomesDoadores, hideDonorNames]);

  const buildMonthData = useCallback(
    (key) => {
      const year = Number(String(key || "").slice(0, 4));
      const month = monthKeyIndex(key);
      const interval = {
        ini: new Date(year, month, 1, 0, 0, 0, 0).getTime(),
        fim: new Date(year, month + 1, 0, 23, 59, 59, 999).getTime(),
      };
      const list = financeData || [];
      const periodHistory = buildPeriodHistory(
        list,
        interval.ini,
        interval.fim
      );
      const cashBoxesList = calculateCashBoxesUntilDate(
        cashBoxes || [],
        list,
        interval.fim
      );
      const seed = seedInitialBalance(list, activeChurch);
      const previousBalance = accumulatedUntil(list, seed, interval.ini - 1);
      const movement = realizedInRange(list, interval.ini, interval.fim);
      const currentBalance = Number(
        (previousBalance + movement.income - movement.expenses).toFixed(2)
      );
      const summary = {
        ...movement,
        previousBalance: previousBalance,
        currentBalance: currentBalance,
        balance: Number((movement.income - movement.expenses).toFixed(2)),
      };
      return {
        resumo: summary,
        historicoPeriodo: periodHistory,
        caixinhasList: cashBoxesList,
        labelPeriodo: `${MONTHS[month]} de ${year}`,
      };
    },
    [financeData, cashBoxes, activeChurch]
  );

  const loadShares = useCallback(async () => {
    if (!churchId) return;
    setLoadingList(true);
    try {
      const list = await listShares(churchId);
      setShares(list);
    } catch (e) {
      console.error("ERRO listar partilhas:", e);
    } finally {
      setLoadingList(false);
    }
  }, [churchId]);

  useFocusEffect(
    useCallback(() => {
      loadShares();
    }, [loadShares])
  );

  function onToggleMonth(year, monthIndex) {
    const key = monthKey(new Date(year, monthIndex, 1));
    if (!key) return;
    setSelectedMonths((prev) =>
      prev.includes(key)
        ? prev.filter((c) => c !== key)
        : [...prev, key].sort()
    );
  }

  const selectionSummary = useMemo(() => {
    if (selectedMonths.length === 0) return "Selecione os meses";
    if (selectedMonths.length <= 2)
      return [...selectedMonths].sort().map(formatMonthKey).join(", ");
    return `${selectedMonths.length} meses selecionados`;
  }, [selectedMonths]);

  const selectedRecordsTotal = useMemo(
    () =>
      selectedMonths.reduce(
        (acc, key) => acc + buildMonthData(key).historicoPeriodo.length,
        0
      ),
    [selectedMonths, buildMonthData]
  );

  function shareUrl(share) {
    if (!REPORT_VIEWER_BACKEND_URL) return "";
    return `${REPORT_VIEWER_BACKEND_URL}/${share.shareId}`;
  }

  function openShareQr(share) {
    const url = shareUrl(share);
    if (!url) {
      showAlert({
        title: "URL não configurada",
        message:
          "A URL de visualização ainda não foi configurada. Cole a URL pública da função verRelatorio em REPORT_VIEWER_BACKEND_URL (src/services/sharedReportService.js).",
      });
      return;
    }
    setQrModal({ url, meses: share.meses || [] });
  }

  function copyLink(url) {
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

  // Gera o PDF mesclado dos meses selecionados com o mesmo cálculo
  // usado pela partilha e pela visualização: um PDF por mês, na mesma
  // ordem, com os mesmos parâmetros. Não cria partilha nem toca no
  // Firestore/Storage — só devolve os bytes.
  async function generateSelectedMonthsPdf() {
    const sortedMonths = [...selectedMonths].sort();
    const pdfs = [];
    for (const key of sortedMonths) {
      const monthData = buildMonthData(key);
      const bytes = await generateReportPdfBytes({
        churchName: activeChurch?.nome || "Tesouraria",
        periodLabel: monthData.labelPeriodo,
        summary: monthData.resumo,
        periodHistory: monthData.historicoPeriodo,
        financeData,
        cashBoxesList: monthData.caixinhasList,
        currencyFormatter,
        treasurerName: user?.displayName || user?.email || "Tesoureiro",
        hideDonorNames: hideDonorsInReport,
      });
      pdfs.push(bytes);
    }
    const finalPdf = await mergePdfs(pdfs);
    return { finalPdf, sortedMonths };
  }

  async function generateShare() {
    if (selectedMonths.length === 0) {
      showAlert({
        title: "Selecione um mês",
        message: "Escolha ao menos um mês para gerar o relatório.",
      });
      return null;
    }

    if (shares.length > 0) {
      showAlert({
        title: "Você já tem um link ativo",
        message:
          "Só é possível ter 1 relatório compartilhado por vez. Exclua a exibição atual abaixo para criar um novo link.",
      });
      return null;
    }

    setGenerating(true);
    try {
      const { finalPdf, sortedMonths } =
        await generateSelectedMonthsPdf();
      const newShare = await createShare({
        churchId,
        createdBy: user?.uid || null,
        months: sortedMonths,
        pdfBytes: finalPdf,
      });
      const createdShare = { ...newShare, meses: sortedMonths };
      setCurrentShare(createdShare);
      await loadShares();
      return createdShare;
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
      setGenerating(false);
    }
  }

  // Visualizar: abre o PDF direto no visualizador do sistema, sem criar
  // partilha e sem consumir a vaga do 1 link — por isso não passa pela
  // guarda de `partilhas.length` e fica sempre disponível.
  async function onPreview() {
    if (selectedMonths.length === 0) {
      showAlert({
        title: "Selecione um mês",
        message: "Escolha ao menos um mês para gerar o relatório.",
      });
      return;
    }

    setGenerating(true);
    try {
      const { finalPdf } = await generateSelectedMonthsPdf();
      // O uid vai para o fallback na web: se o aparelho não tiver
      // visualizador de PDF, o arquivo sobe para um caminho fixo por
      // usuário no Storage e abre no navegador.
      await openReportPdf(finalPdf, user?.uid);
    } catch (e) {
      console.error("ERRO visualizar:", e);
      showAlert({
        title: "Não foi possível abrir o relatório",
        message:
          e?.message ||
          "O relatório não foi aberto. Tente novamente; se o problema continuar, feche e abra o aplicativo e tente de novo.",
      });
    } finally {
      setGenerating(false);
    }
  }

  async function onShareLink() {
    const newShare = await generateShare();
    if (newShare) copyLink(newShare.url);
  }

  async function onShareQr() {
    const newShare = await generateShare();
    if (newShare) setQrModal({ url: newShare.url, meses: newShare.meses || [] });
  }

  function requestDeleteShare(share) {
    const monthsText = (share.meses || [])
      .map(formatMonthKey)
      .join(", ");
    showAlert({
      title: "Excluir exibição",
      message: `O link do relatório (${monthsText || "sem meses"}) deixará de funcionar imediatamente. Quem já abriu a página não conseguirá mais ver o relatório.`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir exibição",
          style: "destructive",
          onPress: () => deleteShareConfirmed(share),
        },
      ],
    });
  }

  async function deleteShareConfirmed(share) {
    try {
      await deleteShare(share);
      if (currentShare?.shareId === share.shareId) {
        setCurrentShare(null);
      }
      if (
        qrModal &&
        share.shareId &&
        qrModal.url.endsWith(`/${share.shareId}`)
      ) {
        setQrModal(null);
      }
      await loadShares();
    } catch (e) {
      console.error("ERRO excluir partilha:", e);
      showAlert({
        title: "Não foi possível excluir",
        message:
          e?.message || "A exibição não foi excluída. Tente novamente.",
      });
    }
  }

  const topHeaderPadding = Math.max(insets.top, 10) + 8;

  if (!authReady) return <Load />;
  if (!financesReady && !(financeData || []).length) return <Load />;
  if (generating) return <Load />;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <ReportHeader
          title="Relatórios"
          paddingTop={topHeaderPadding}
          text={text}
        />

        {/* Calendário e ações */}
        <View style={[styles.block, { backgroundColor: card }]}>
          <MonthYearPicker
            multiple
            year={calendarYear}
            onChangeYear={setCalendarYear}
            selectedMonths={selectedMonths}
            onToggleMonth={onToggleMonth}
          />

          <View style={[styles.activeFilter, { borderTopColor: hair }]}>
            <Calendar size={14} color={muted} strokeWidth={1.75} />
            <AppText
              variant="regular"
              style={[styles.activeFilterText, { color: muted }]}
              numberOfLines={1}
            >
              {selectionSummary}
            </AppText>
            <AppText
              variant="medium"
              style={[styles.filterCount, { color: muted }]}
            >
              {selectedRecordsTotal} reg.
            </AppText>
          </View>

          {reportBlocked ? (
            <>
              <TouchableOpacity
                style={[
                  styles.pdfButton,
                  { backgroundColor: blockedButtonColor },
                  generating && { opacity: 0.75 },
                ]}
                onPress={() => navigation.navigate("Paywall")}
                disabled={generating}
                activeOpacity={0.85}
              >
                <LockOpen size={20} color="#fff" strokeWidth={1.75} />
                <AppText variant="bold" style={styles.pdfButtonText}>
                  Liberar Relatório
                </AppText>
              </TouchableOpacity>

              <AppText
                variant="regular"
                style={[styles.statusMessage, { color: muted }]}
              >
                {statusMessage}
              </AppText>
            </>
          ) : (
            <>
              {/* Barra agrupada: Link, QR Code e Visualizar — mesma fileira,
                  3 células iguais, ícone acima do rótulo. Link e QR Code
                  ficam apagados quando já há um link ativo (ainda clicáveis,
                  para o alerta explicar a guarda de 1 link); o Visualizar
                  não cria partilha e fica sempre normal. */}
              <View
                style={[
                  styles.actionsBar,
                  { backgroundColor: card, borderColor: hair },
                ]}
              >
                <TouchableOpacity
                  style={[
                    styles.actionCell,
                    (generating || hasActiveShare) && { opacity: 0.45 },
                  ]}
                  onPress={onShareLink}
                  disabled={generating}
                  activeOpacity={0.7}
                  accessibilityLabel="Compartilhar por link"
                >
                  <LinkInterlocked size={22} color={brand} strokeWidth={1.75} />
                  {/* <AppText
                    variant="medium"
                    style={[styles.actionLabel, { color: brand }]}
                  >
                    Link
                  </AppText> */}
                </TouchableOpacity>

                <View
                  style={[styles.actionsDivider, { backgroundColor: hair }]}
                />

                <TouchableOpacity
                  style={[
                    styles.actionCell,
                    (generating || hasActiveShare) && { opacity: 0.45 },
                  ]}
                  onPress={onShareQr}
                  disabled={generating}
                  activeOpacity={0.7}
                  accessibilityLabel="Compartilhar por QR code"
                >
                  <QrCode
                    size={22}
                    color={text}
                   strokeWidth={1.75}
                  />
                  {/* <AppText
                    variant="medium"
                    style={[styles.actionLabel, { color: text }]}
                  >
                    QR Code
                  </AppText> */}
                </TouchableOpacity>

                <View
                  style={[styles.actionsDivider, { backgroundColor: hair }]}
                />

                <TouchableOpacity
                  style={styles.actionCell}
                  onPress={onPreview}
                  disabled={generating}
                  activeOpacity={0.7}
                  accessibilityLabel="Visualizar relatório em PDF"
                >
                  <FileText size={22} color={text} strokeWidth={1.75} />
                  {/* <AppText
                    variant="medium"
                    style={[styles.actionLabel, { color: text }]}
                  >
                    Visualizar
                  </AppText> */}
                </TouchableOpacity>
              </View>

              <AppText
                variant="regular"
                style={[styles.statusMessage, { color: muted }]}
              >
                {hasActiveShare
                  ? "Já há um link ativo. Exclua-o abaixo para gerar outro."
                  : statusMessage}
              </AppText>
            </>
          )}
        </View>

        {/* Exibições ativas — linha limpa. A lista aparece para todos os
            papéis (inclusive fiscal, que também pode criar partilhas): a
            exclusão continua limitada pelas regras do Firestore — só o
            criador da igreja ou quem criou a partilha. */}
        <View style={[styles.block, { backgroundColor: card }]}>
            <View style={styles.sectionHeader}>
              <AppText
                variant="medium"
                style={[styles.sectionTitle, { color: text }]}
              >
                Exibições ativas
              </AppText>
              {hasActiveShare && (
                <View style={styles.activeRow}>
                  <View
                    style={[styles.activeDot, { backgroundColor: brand }]}
                  />
                  <AppText
                    variant="regular"
                    style={[styles.activeLabel, { color: brand }]}
                  >
                    Ativo
                  </AppText>
                </View>
              )}
            </View>

            {loadingList && shares.length === 0 ? (
              <ActivityIndicator
                color={brand}
                style={{ marginVertical: 14 }}
              />
            ) : shares.length === 0 ? (
              <AppText
                variant="regular"
                style={[styles.emptyText, { color: muted }]}
              >
                Nenhum relatório compartilhado no momento.
              </AppText>
            ) : (
              shares.map((p) => (
                <View
                  key={p.shareId}
                  style={[styles.shareRow, { borderTopColor: hair }]}
                >
                  <TouchableOpacity
                    style={styles.shareTouch}
                    onPress={() => openShareQr(p)}
                    activeOpacity={0.65}
                  >
                    <AppText
                      variant="medium"
                      style={[styles.shareMonths, { color: text }]}
                    >
                      {(p.meses || []).map(formatMonthKey).join(", ")}
                    </AppText>
                    <AppText
                      variant="regular"
                      style={[styles.shareDate, { color: muted }]}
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

                  <View style={styles.actionsRow}>
                    <TouchableOpacity
                      onPress={() => copyLink(shareUrl(p))}
                      hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                      accessibilityLabel="Copiar link"
                    >
                      <Copy size={19} color={muted} strokeWidth={1.75} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => requestDeleteShare(p)}
                      hitSlop={{ top: 10, bottom: 10, left: 8, right: 6 }}
                      accessibilityLabel="Excluir exibição"
                    >
                      <Trash size={19} color={danger} strokeWidth={1.75} />
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
        </View>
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
              style={[styles.modalTitle, { color: text }]}
            >
              QR code
            </AppText>
            <AppText
              variant="regular"
              style={[styles.qrMonths, { color: muted }]}
            >
              {(qrModal?.meses || []).map(formatMonthKey).join(", ")}
            </AppText>
            {qrModal?.url ? (
              <View style={styles.qrWrap}>
                <View style={styles.whiteQrBox}>
                  <QRCode value={qrModal.url} size={210} quietZone={6} />
                </View>
              </View>
            ) : null}
            <AppText
              variant="regular"
              style={[styles.urlText, { color: muted }]}
              numberOfLines={1}
              ellipsizeMode="middle"
            >
              {qrModal?.url || ""}
            </AppText>
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalGhostButton, { borderColor: hair }]}
                onPress={() => setQrModal(null)}
                activeOpacity={0.7}
              >
                <AppText
                  variant="medium"
                  style={[styles.modalGhostButtonText, { color: muted }]}
                >
                  Fechar
                </AppText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalConfirmButton,
                  { backgroundColor: brand },
                ]}
                onPress={() => copyLink(qrModal?.url)}
                activeOpacity={0.85}
              >
                <Copy size={18} color="#fff" strokeWidth={1.75} />
                <AppText variant="bold" style={styles.modalConfirmButtonText}>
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
  customHeader: {
    marginBottom: 16,
  },
  headerTitle: {
    fontSize: 21,
    letterSpacing: -0.3,
  },
  block: {
    borderRadius: 20,
    padding: 16,
    marginBottom: 14,
  },
  activeFilter: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  activeFilterText: {
    flex: 1,
    fontSize: 13,
  },
  filterCount: {
    fontSize: 12,
  },
  pdfButton: {
    marginTop: 16,
    height: 50,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  pdfButtonText: {
    color: "#fff",
    fontSize: 15,
  },
  // Barra agrupada de ações (Link / QR Code / Visualizar): um cartão
  // dentro do bloco, 3 células iguais, ícone acima do rótulo, divisores
  // finos entre as células. O fundo é o mesmo `card` do bloco — a borda
  // fina (cor do tema) é o que delimita o grupo.
  actionsBar: {
    marginTop: 16,
    flexDirection: "row",
    alignItems: "stretch",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    overflow: "hidden",
  },
  actionCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    gap: 6,
  },
  actionLabel: {
    fontSize: 13,
  },
  actionsDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 12,
  },
  statusMessage: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 12,
    textAlign: "center",
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontSize: 15,
  },
  activeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 999,
  },
  activeLabel: {
    fontSize: 12,
  },
  shareRow: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  shareTouch: {
    flex: 1,
    minWidth: 0,
  },
  shareMonths: {
    fontSize: 15,
  },
  shareDate: {
    fontSize: 12,
    marginTop: 2,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  emptyText: {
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
  modalTitle: {
    fontSize: 17,
    textAlign: "center",
  },
  qrMonths: {
    fontSize: 13,
    textAlign: "center",
    marginTop: 4,
  },
  qrWrap: {
    alignItems: "center",
    marginVertical: 18,
  },
  whiteQrBox: {
    backgroundColor: "#fff",
    padding: 12,
    borderRadius: 16,
  },
  urlText: {
    fontSize: 12,
    textAlign: "center",
  },
  modalButtons: {
    flexDirection: "row",
    gap: 10,
    marginTop: 18,
  },
  modalGhostButton: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  modalGhostButtonText: {
    fontSize: 14,
  },
  modalConfirmButton: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  modalConfirmButtonText: {
    color: "#fff",
    fontSize: 14,
  },
});