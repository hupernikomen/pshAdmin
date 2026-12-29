import { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  Pressable,
  Modal,
  StyleSheet,
  ActivityIndicator,
  TextInput,
} from "react-native";

import { useTheme, useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Calendar,
  Check,
  Copy,
  FileText,
  Send,
  Trash,
  X,
} from "lucide-react-native";
import QRCode from "react-native-qrcode-svg";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import MonthYearPicker from "../componentes/MonthYearPicker";
import ReportActions from "../componentes/ReportActions";
import AppText from "../componentes/AppText";
import { generateReportPdfBytes } from "../utils/reportPdf";
import { mergePdfs } from "../domain/mergePdfs";
import { monthKey, monthKeyIndex } from "../domain/monthKey";
import { calculateCashBoxesUntilDate } from "../domain/cashBoxRules";
import { useFinancial } from "../context/FinancialContext";
import { useChurch } from "../context/ChurchContext";
import { usePreferences } from "../context/PreferencesContext";
import {
  seedInitialBalance,
  realizedInRange,
  accumulatedUntil,
  buildPeriodHistory,
} from "../services/reportsService";
import {
  REPORT_VIEWER_BACKEND_URL,
  openReportPdf,
  createShare,
  listShares,
  deleteShare,
} from "../services/sharedReportService";
import {
  abrirPdfAprovacao,
  cancelarPedido,
  formatarMesesAprovacao,
  ouvirAprovacoes,
  pedirAprovacao,
  responderAprovacao,
  STATUS_APROVACAO,
} from "../services/aprovacaoRelatorioService";
import { fetchChurchMembers } from "../services/membersService";
import { MONTHS } from "../constants/months";

// Formata a chave "AAAA-MM" como "MM/AAAA" para exibição.
function formatMonthKey(key) {
  if (typeof key !== "string" || key.length !== 7) return key || "";
  return `${key.slice(5, 7)}/${key.slice(0, 4)}`;
}

// Formata um timestamp em ms como "DD/MM/AAAA HH:MM" (mesmo formato
// usado na lista de exibições ativas).
function formatDateTime(ms) {
  if (!ms) return "agora mesmo";
  return new Date(ms).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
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

export default function Reports() {
  const { financeData, cashBoxes, financesReady, currencyFormatter } =
    useFinancial();
  const { activeChurch, canEditFinances } = useChurch();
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
  // Aprovação pelo Conselho Fiscal: pedidos da igreja ativa (tempo
  // real), se a igreja tem fiscal, e o pedido que o fiscal está
  // reprovando (modal do motivo).
  const [approvals, setApprovals] = useState([]);
  const [hasFiscal, setHasFiscal] = useState(false);
  const [rejecting, setRejecting] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  const brand = colors.brand || colors.primary || "#65C556";
  const muted = colors.muted || (dark ? "#8e959e" : "#9aa0a6");
  const card = colors.card || (dark ? "#181a1d" : "#ffffff");
  const bg = colors.background;
  const hair = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const text = colors.text;
  const danger = "#D32F2F";
  // Cores do ciclo de aprovação (as mesmas do calendário): verde =
  // aprovado, âmbar = pedido pendente.
  const approvedGreen = colors.income || "#16A34A";
  const pendingAmber = "#D97706";

  const churchId = activeChurch?.id || null;
  const hasActiveShare = shares.length > 0;

  // Papel de quem está olhando a tela. O fiscal só vê e responde os
  // pedidos; quem pede a aprovação é o tesoureiro ou o admin (o
  // mesmo `canEditFinances` que libera a edição financeira).
  const isFiscal = activeChurch?.papel === "fiscal";
  const canRequestApproval = canEditFinances
    ? canEditFinances()
    : activeChurch?.papel === "admin" ||
      activeChurch?.papel === "tesoureiro";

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

  // A igreja tem Conselheiro Fiscal cadastrado? Sem fiscal, ninguém
  // pode aprovar — o pedido avisa disso antes de enviar.
  const loadFiscalPresence = useCallback(async () => {
    if (!churchId) {
      setHasFiscal(false);
      return;
    }
    try {
      const members = await fetchChurchMembers(churchId);
      setHasFiscal(members.some((m) => m?.papel === "fiscal"));
    } catch (e) {
      console.log("Erro ao verificar fiscal da igreja:", e);
      setHasFiscal(false);
    }
  }, [churchId]);

  useFocusEffect(
    useCallback(() => {
      loadShares();
      loadFiscalPresence();
    }, [loadShares, loadFiscalPresence])
  );

  // Escuta os pedidos de aprovação da igreja ativa em tempo real: o
  // tesoureiro vê o parecer assim que o fiscal responde, e o fiscal
  // vê o pedido novo assim que ele chega — sem fechar e abrir a tela.
  useEffect(() => {
    if (!churchId) {
      setApprovals([]);
      return undefined;
    }
    return ouvirAprovacoes(churchId, setApprovals);
  }, [churchId]);

  // Meses com relatório aprovado (para o tick ✓ no calendário).
  const approvedMonths = useMemo(() => {
    const set = new Set();
    (approvals || []).forEach((a) => {
      if (a.status === STATUS_APROVACAO.APROVADO) {
        (a.meses || []).forEach((m) => set.add(m));
      }
    });
    return set;
  }, [approvals]);

  // Meses com pedido de aprovação pendente (para o chip âmbar no
  // calendário).
  const pendingMonths = useMemo(() => {
    const set = new Set();
    (approvals || []).forEach((a) => {
      if (a.status === STATUS_APROVACAO.PENDENTE) {
        (a.meses || []).forEach((m) => set.add(m));
      }
    });
    return set;
  }, [approvals]);

  // A seleção contém algum mês já aprovado ou com pedido pendente?
  // O pedido de aprovação tem que ser só de meses novos: um mês
  // aprovado não volta para análise, e um mês pendente já aguarda
  // parecer — pedir de novo criaria um segundo pedido para o mesmo mês.
  const hasApprovedSelected = useMemo(
    () => selectedMonths.some((m) => approvedMonths.has(m)),
    [selectedMonths, approvedMonths]
  );
  const hasPendingSelected = useMemo(
    () => selectedMonths.some((m) => pendingMonths.has(m)),
    [selectedMonths, pendingMonths]
  );

  const allSelectedApproved = useMemo(() => {
    if (selectedMonths.length === 0) return false;
    return selectedMonths.every((m) => approvedMonths.has(m));
  }, [selectedMonths, approvedMonths]);

  const pendingApprovals = useMemo(
    () =>
      (approvals || []).filter(
        (a) => a.status === STATUS_APROVACAO.PENDENTE
      ),
    [approvals]
  );

  // O que o card "Aprovações" mostra: só o que ainda precisa de
  // ação — pendentes (aguardando parecer) e reprovados (para corrigir
  // e reenviar). Os aprovados não aparecem aqui: o relatório já foi
  // aprovado e o PDF fica guardado; depois eles ganham um lugar
  // próprio. O fiscal só vê os pendentes.
  const visibleApprovals = isFiscal
    ? pendingApprovals
    : (approvals || []).filter(
        (a) => a.status !== STATUS_APROVACAO.APROVADO
      );

  // Botão "Pedir aprovação": habilitado só com meses selecionados e
  // sem nenhum mês já aprovado ou pendente na seleção. Textos curtos
  // para caberem no botão sem vazar.
  const requestButtonLabel = allSelectedApproved
    ? "Meses já aprovados ✓"
    : hasApprovedSelected
      ? "Alguns meses já aprovados"
      : hasPendingSelected
        ? "Aguardando parecer"
        : "Pedir aprovação do Conselho Fiscal";
  const requestButtonDisabled =
    generating ||
    selectedMonths.length === 0 ||
    allSelectedApproved ||
    hasApprovedSelected ||
    hasPendingSelected;

  // Botão pequeno de ação dentro de uma linha de aprovação
  // (Visualizar, Aprovar, Não aprovar, Cancelar pedido, Corrigir e
  // reenviar): um só componente para os quatro estados da linha não
  // divergirem. `primary` é o botão cheio (marca); sem ele, é o
  // fantasma (borda fina); `danger` pinta o texto de vermelho.
  function ApprovalButton({
    icon,
    label,
    onPress,
    primary,
    danger: isDanger,
    accessibilityLabel,
  }) {
    return (
      <TouchableOpacity
        style={[
          styles.approvalButton,
          primary
            ? { backgroundColor: brand, borderColor: brand }
            : { borderColor: hair },
        ]}
        onPress={onPress}
        activeOpacity={primary ? 0.85 : 0.7}
        accessibilityLabel={accessibilityLabel}
      >
        {icon}
        <AppText
          variant={primary ? "bold" : "medium"}
          style={[
            styles.approvalButtonText,
            { color: primary ? "#fff" : isDanger ? danger : text },
          ]}
        >
          {label}
        </AppText>
      </TouchableOpacity>
    );
  }

  function onToggleMonth(year, monthIndex) {
    const key = monthKey(new Date(year, monthIndex, 1));
    if (!key) return;
    setSelectedMonths((prev) => {
      // Sair da seleção continua permitido; entrar, não: um mês já
      // aprovado não volta para análise.
      if (prev.includes(key)) return prev.filter((c) => c !== key);
      if (approvedMonths.has(key)) return prev;
      return [...prev, key].sort();
    });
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

  // Gera o PDF mesclado dos meses informados (ou dos selecionados,
  // quando nenhum é passado) com o mesmo cálculo usado pela partilha
  // e pela visualização: um PDF por mês, na mesma ordem, com os
  // mesmos parâmetros. Não cria partilha nem toca no Firestore/
  // Storage — só devolve os bytes. O reenvio depois de uma
  // reprovação passa os meses do pedido antigo, para o PDF novo
  // refletir os dados corrigidos.
  async function generateSelectedMonthsPdf(months = selectedMonths) {
    const sortedMonths = [...months].sort();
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

  // --- Aprovação pelo Conselho Fiscal ---

  // Envia o pedido de fato: gera o PDF dos meses selecionados e pede
  // a aprovação ao servidor (que grava o pedido pendente e avisa os
  // fiscais por push).
  async function sendApprovalRequest() {
    setGenerating(true);
    try {
      const { finalPdf, sortedMonths } =
        await generateSelectedMonthsPdf();
      await pedirAprovacao({
        churchId,
        months: sortedMonths,
        pdfBytes: finalPdf,
        criadoPorNome: user?.displayName || user?.email || "Tesoureiro",
      });
      showAlert({
        title: "Pedido enviado",
        message:
          "O Conselho Fiscal foi avisado e vai dar o parecer sobre o relatório.",
        buttons: [{ text: "OK" }],
      });
    } catch (e) {
      console.error("ERRO pedir aprovação:", e);
      showAlert({
        title: "Não foi possível pedir a aprovação",
        message:
          e?.message ||
          "O pedido não foi enviado. Tente novamente; se o problema continuar, feche e abra o aplicativo e tente de novo.",
      });
    } finally {
      setGenerating(false);
    }
  }

  function onRequestApproval() {
    if (selectedMonths.length === 0) {
      showAlert({
        title: "Selecione um mês",
        message: "Escolha ao menos um mês para pedir a aprovação.",
      });
      return;
    }
    if (allSelectedApproved) {
      showAlert({
        title: "Meses já aprovados",
        message:
          "Todos os meses selecionados já foram aprovados pelo Conselho Fiscal.",
      });
      return;
    }
    if (hasApprovedSelected) {
      showAlert({
        title: "Meses já aprovados",
        message:
          "Alguns meses selecionados já foram aprovados. Escolha outros meses para pedir a aprovação.",
      });
      return;
    }
    if (hasPendingSelected) {
      showAlert({
        title: "Pedido já enviado",
        message:
          "Alguns meses selecionados já têm um pedido pendente. Aguarde o parecer do Conselho Fiscal.",
      });
      return;
    }
    // Sem fiscal cadastrado, ninguém pode aprovar: avisa e deixa o
    // tesoureiro decidir — um fiscal pode ser cadastrado depois e o
    // pedido pendente passa a valer.
    if (!hasFiscal) {
      showAlert({
        title: "Sem Conselheiro Fiscal",
        message:
          "Esta igreja não tem Conselheiro Fiscal cadastrado — ninguém poderá aprovar. Cadastre um fiscal em Membros ou envie mesmo assim.",
        buttons: [
          { text: "Cancelar", style: "cancel" },
          {
            text: "Enviar mesmo assim",
            onPress: () => sendApprovalRequest(),
          },
        ],
      });
      return;
    }
    sendApprovalRequest();
  }

  // Visualizar do fiscal: abre o PDF GUARDADO do pedido (o documento
  // congelado no momento do pedido) — nunca regenera a partir dos
  // dados atuais. Vive dentro da linha do pedido, com os meses e
  // quem pediu, para não se confundir com o Visualizar normal.
  async function onViewApprovalPdf(aprovacao) {
    setGenerating(true);
    try {
      await abrirPdfAprovacao(aprovacao, user?.uid);
    } catch (e) {
      console.error("ERRO visualizar PDF aprovado:", e);
      showAlert({
        title: "Não foi possível abrir o relatório",
        message:
          e?.message ||
          "O PDF guardado não foi aberto. Tente novamente; se o problema continuar, feche e abra o aplicativo e tente de novo.",
      });
    } finally {
      setGenerating(false);
    }
  }

  function requestApprove(aprovacao) {
    const monthsText = formatarMesesAprovacao(aprovacao?.meses || []);
    showAlert({
      title: "Aprovar relatório",
      message: `Aprovar o relatório de ${monthsText || "meses selecionados"}? O tesoureiro vai ser avisado.`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Aprovar",
          onPress: () => approveConfirmed(aprovacao),
        },
      ],
    });
  }

  async function approveConfirmed(aprovacao) {
    setGenerating(true);
    try {
      await responderAprovacao({
        aprovacaoId: aprovacao.aprovacaoId,
        decisao: STATUS_APROVACAO.APROVADO,
      });
      showAlert({
        title: "Relatório aprovado",
        message: "O tesoureiro foi avisado da aprovação.",
        buttons: [{ text: "OK" }],
      });
    } catch (e) {
      console.error("ERRO aprovar relatório:", e);
      showAlert({
        title: "Não foi possível aprovar",
        message:
          e?.message ||
          "O parecer não foi registrado. Tente novamente.",
      });
    } finally {
      setGenerating(false);
    }
  }

  // "Não aprovar" abre o modal do motivo (o tesoureiro precisa saber
  // o que corrigir). O envio em si é `rejectConfirmed`.
  async function rejectConfirmed() {
    if (!rejecting) return;
    const motivo = String(rejectReason || "").trim();
    if (!motivo) {
      showAlert({
        title: "Informe o motivo",
        message:
          "O tesoureiro precisa saber o que corrigir no relatório.",
      });
      return;
    }
    const alvo = rejecting;
    setRejecting(null);
    setRejectReason("");
    setGenerating(true);
    try {
      await responderAprovacao({
        aprovacaoId: alvo.aprovacaoId,
        decisao: STATUS_APROVACAO.REPROVADO,
        motivo,
      });
      showAlert({
        title: "Parecer enviado",
        message:
          "O tesoureiro foi avisado do motivo para corrigir o relatório.",
        buttons: [{ text: "OK" }],
      });
    } catch (e) {
      console.error("ERRO não aprovar relatório:", e);
      showAlert({
        title: "Não foi possível enviar o parecer",
        message:
          e?.message ||
          "O parecer não foi registrado. Tente novamente.",
      });
    } finally {
      setGenerating(false);
    }
  }

  // Reenvio depois de uma reprovação: pedido NOVO, para os mesmos
  // meses, com PDF NOVO (gerado dos dados atuais, já corrigidos).
  // O pedido reprovado fica no histórico, com o motivo.
  async function onResendApproval(aprovacao) {
    const months = [...(aprovacao?.meses || [])].sort();
    if (months.length === 0) return;
    setSelectedMonths(months);
    setGenerating(true);
    try {
      const { finalPdf } = await generateSelectedMonthsPdf(months);
      await pedirAprovacao({
        churchId,
        months,
        pdfBytes: finalPdf,
        criadoPorNome: user?.displayName || user?.email || "Tesoureiro",
      });
      showAlert({
        title: "Pedido enviado novamente",
        message: "O Conselho Fiscal foi avisado do novo pedido.",
        buttons: [{ text: "OK" }],
      });
    } catch (e) {
      console.error("ERRO reenviar aprovação:", e);
      showAlert({
        title: "Não foi possível reenviar",
        message:
          e?.message ||
          "O pedido não foi enviado. Tente novamente; se o problema continuar, feche e abra o aplicativo e tente de novo.",
      });
    } finally {
      setGenerating(false);
    }
  }

  function requestCancelApproval(aprovacao) {
    const monthsText = formatarMesesAprovacao(aprovacao?.meses || []);
    showAlert({
      title: "Cancelar pedido",
      message: `O pedido de aprovação de ${monthsText || "meses selecionados"} será cancelado. O fiscal não vai mais vê-lo.`,
      buttons: [
        { text: "Voltar", style: "cancel" },
        {
          text: "Cancelar pedido",
          style: "destructive",
          onPress: () => cancelApprovalConfirmed(aprovacao),
        },
      ],
    });
  }

  async function cancelApprovalConfirmed(aprovacao) {
    try {
      await cancelarPedido(aprovacao);
    } catch (e) {
      console.error("ERRO cancelar pedido:", e);
      showAlert({
        title: "Não foi possível cancelar",
        message:
          e?.message || "O pedido não foi cancelado. Tente novamente.",
      });
    }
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
            approvedMonths={[...approvedMonths]}
            pendingMonths={[...pendingMonths]}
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

          <AppText
            variant="regular"
            style={[styles.multiMonthHint, { color: muted }]}
          >
            Você pode selecionar mais de um mês para o relatório.
          </AppText>
        </View>

        {/* Ações do relatório em card próprio, abaixo do calendário.
            Link / QR Code / Visualizar ficam exatamente como estavam
            (só ícones); abaixo deles, separado por divisor, o botão
            de pedir a aprovação — só para tesoureiro e admin. O
            fiscal não vê este botão: o lugar dele é o card
            "Aprovações", abaixo. */}
        <View style={[styles.block, { backgroundColor: card }]}>
          <ReportActions
            generating={generating}
            hasActiveShare={hasActiveShare}
            statusMessage={
              hasActiveShare
                ? "Já há um link ativo. Exclua-o abaixo para gerar outro."
                : ""
            }
            onShareLink={onShareLink}
            onShareQr={onShareQr}
            onPreview={onPreview}
          />

          {canRequestApproval && (
            <>
              <View
                style={[styles.requestDivider, { backgroundColor: hair }]}
              />
              <TouchableOpacity
                style={[
                  styles.requestButton,
                  { backgroundColor: brand },
                  requestButtonDisabled && { opacity: 0.45 },
                ]}
                onPress={onRequestApproval}
                disabled={requestButtonDisabled}
                activeOpacity={0.85}
                accessibilityLabel="Pedir aprovação do Conselho Fiscal"
              >
                <Send size={18} color="#fff" strokeWidth={1.75} />
                <AppText
                  variant="bold"
                  style={styles.requestButtonText}
                  numberOfLines={1}
                >
                  {requestButtonLabel}
                </AppText>
              </TouchableOpacity>
            </>
          )}
        </View>

        {/* Aprovações — o parecer do Conselho Fiscal. O fiscal vê só
            os pedidos pendentes (com Visualizar / Aprovar / Não
            aprovar); tesoureiro e admin veem todos, com o status de
            cada um. O card some quando não há nada para aquele papel. */}
        {visibleApprovals.length > 0 && (
          <View style={[styles.block, { backgroundColor: card }]}>
            <View style={styles.sectionHeader}>
              <AppText
                variant="medium"
                style={[styles.sectionTitle, { color: text }]}
              >
                Aprovações
              </AppText>
              {isFiscal && pendingApprovals.length > 0 && (
                <AppText
                  variant="regular"
                  style={[styles.activeLabel, { color: brand }]}
                >
                  {pendingApprovals.length} pendente
                  {pendingApprovals.length > 1 ? "s" : ""}
                </AppText>
              )}
            </View>

            {visibleApprovals.map((a) => {
              const isPending =
                a.status === STATUS_APROVACAO.PENDENTE;
              const isRejected =
                a.status === STATUS_APROVACAO.REPROVADO;
              const isApproved =
                a.status === STATUS_APROVACAO.APROVADO;
              // Pílula de status + uma só linha de meta por pedido
              // (quem pediu/respondeu e quando). O texto longo do
              // parecer saiu da linha — era ele que tumultuava o card.
              const statusColor = isApproved
                ? approvedGreen
                : isRejected
                  ? danger
                  : pendingAmber;
              const statusLabel = isApproved
                ? "Aprovado"
                : isRejected
                  ? "Não aprovado"
                  : "Pendente";
              const approvalMetaLine = isApproved
                ? `Aprovado por ${a.aprovadoPorNome || "o Conselheiro Fiscal"} · ${formatDateTime(a.aprovadoEm)}`
                : isRejected
                  ? `Não aprovado por ${a.reprovadoPorNome || "o Conselheiro Fiscal"} · ${formatDateTime(a.reprovadoEm)}`
                  : `Pedido por ${a.criadoPorNome || "Tesoureiro"} · ${formatDateTime(a.criadoEm)}`;
              return (
                <View
                  key={a.aprovacaoId}
                  style={[styles.approvalRow, { borderTopColor: hair }]}
                >
                  <View style={styles.approvalHeader}>
                    <AppText
                      variant="medium"
                      style={[
                        styles.approvalMonths,
                        { color: text, flexShrink: 1 },
                      ]}
                      numberOfLines={1}
                    >
                      {formatarMesesAprovacao(a.meses)}
                    </AppText>
                    <View
                      style={[
                        styles.statusPill,
                        { backgroundColor: statusColor + "1A" },
                      ]}
                    >
                      <AppText
                        variant="medium"
                        style={[
                          styles.statusPillText,
                          { color: statusColor },
                        ]}
                      >
                        {statusLabel}
                      </AppText>
                    </View>
                  </View>
                  <AppText
                    variant="regular"
                    style={[styles.approvalMeta, { color: muted }]}
                  >
                    {approvalMetaLine}
                  </AppText>
                  {isRejected && (
                    <AppText
                      variant="regular"
                      style={[styles.approvalMeta, { color: danger }]}
                    >
                      Motivo: {a.motivoReprovacao}
                    </AppText>
                  )}

                  {/* Fiscal, pedido pendente: Visualizar / Aprovar /
                      Não aprovar — só estes três botões. */}
                  {isPending && isFiscal && (
                    <View style={styles.approvalButtons}>
                      <ApprovalButton
                        icon={
                          <FileText
                            size={16}
                            color={text}
                            strokeWidth={1.75}
                          />
                        }
                        label="Visualizar"
                        onPress={() => onViewApprovalPdf(a)}
                        accessibilityLabel="Visualizar relatório guardado"
                      />
                      <ApprovalButton
                        icon={
                          <Check size={16} color="#fff" strokeWidth={2} />
                        }
                        label="Aprovar"
                        primary
                        onPress={() => requestApprove(a)}
                        accessibilityLabel="Aprovar relatório"
                      />
                      <ApprovalButton
                        icon={
                          <X size={16} color={danger} strokeWidth={1.75} />
                        }
                        label="Não aprovar"
                        danger
                        onPress={() => {
                          setRejecting(a);
                          setRejectReason("");
                        }}
                        accessibilityLabel="Não aprovar relatório"
                      />
                    </View>
                  )}

                  {/* Tesoureiro/admin, pedido pendente: o PDF
                      guardado + cancelar o pedido. */}
                  {isPending && !isFiscal && (
                    <View style={styles.approvalButtons}>
                        <ApprovalButton
                          icon={
                            <FileText
                              size={16}
                              color={text}
                              strokeWidth={1.75}
                            />
                          }
                          label="Visualizar"
                          onPress={() => onViewApprovalPdf(a)}
                          accessibilityLabel="Visualizar relatório guardado"
                        />
                        <ApprovalButton
                          icon={
                            <Trash
                              size={16}
                              color={danger}
                              strokeWidth={1.75}
                            />
                          }
                          label="Cancelar pedido"
                          danger
                          onPress={() => requestCancelApproval(a)}
                          accessibilityLabel="Cancelar pedido de aprovação"
                        />
                    </View>
                  )}

                  {/* Pedido reprovado: corrigir e reenviar (pedido
                      novo, com PDF novo). O motivo está na linha
                      acima, em vermelho. */}
                  {isRejected && (
                    <View style={styles.approvalButtons}>
                        <ApprovalButton
                          icon={
                            <FileText
                              size={16}
                              color={text}
                              strokeWidth={1.75}
                            />
                          }
                          label="Visualizar"
                          onPress={() => onViewApprovalPdf(a)}
                          accessibilityLabel="Visualizar relatório guardado"
                        />
                        <ApprovalButton
                          icon={
                            <Send
                              size={16}
                              color="#fff"
                              strokeWidth={1.75}
                            />
                          }
                          label="Corrigir e reenviar"
                          primary
                          onPress={() => onResendApproval(a)}
                          accessibilityLabel="Corrigir e reenviar pedido"
                        />
                    </View>
                  )}

                  {/* Pedido aprovado: o PDF guardado (o documento
                      aprovado). */}
                  {isApproved && (
                    <View style={styles.approvalButtons}>
                        <ApprovalButton
                          icon={
                            <FileText
                              size={16}
                              color={text}
                              strokeWidth={1.75}
                            />
                          }
                          label="Visualizar"
                          onPress={() => onViewApprovalPdf(a)}
                          accessibilityLabel="Visualizar relatório aprovado"
                        />
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}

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

      {/* Modal "Não aprovar": o motivo da reprovação — é o que o
          tesoureiro vai ver para corrigir o relatório. */}
      <Modal
        visible={rejecting !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setRejecting(null)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setRejecting(null)}
        >
          <Pressable
            style={[styles.modalCard, { backgroundColor: card }]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.modalTitle, { color: text }]}
            >
              Não aprovar relatório
            </AppText>
            <AppText
              variant="regular"
              style={[styles.rejectMonths, { color: muted }]}
            >
              {formatarMesesAprovacao(rejecting?.meses || [])}
            </AppText>
            <AppText
              variant="regular"
              style={[styles.rejectHint, { color: muted }]}
            >
              Informe o motivo para o tesoureiro corrigir o relatório:
            </AppText>
            <TextInput
              style={[styles.rejectInput, { color: text, borderColor: hair }]}
              placeholder="Ex.: falta o lançamento da oferta de domingo"
              placeholderTextColor={muted}
              value={rejectReason}
              onChangeText={setRejectReason}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalGhostButton, { borderColor: hair }]}
                onPress={() => setRejecting(null)}
                activeOpacity={0.7}
              >
                <AppText
                  variant="medium"
                  style={[styles.modalGhostButtonText, { color: muted }]}
                >
                  Cancelar
                </AppText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalConfirmButton,
                  { backgroundColor: brand },
                ]}
                onPress={rejectConfirmed}
                activeOpacity={0.85}
              >
                <AppText variant="bold" style={styles.modalConfirmButtonText}>
                  Enviar parecer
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
  // Texto logo abaixo do calendário: mais de um mês pode ser escolhido.
  multiMonthHint: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 10,
    textAlign: "center",
    paddingHorizontal: 8,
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
  // Botão "Pedir aprovação do Conselho Fiscal": largura total, abaixo
  // da barra Link / QR Code / Visualizar, separado por divisor. Só
  // tesoureiro e admin veem.
  requestDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 12,
  },
  requestButton: {
    height: 46,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  requestButtonText: {
    color: "#fff",
    fontSize: 14,
    flexShrink: 1,
  },
  // Card "Aprovações": uma linha por pedido — meses + pílula de
  // status, uma linha de meta, botões. Sem texto longo de parecer.
  approvalRow: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  approvalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  approvalMonths: {
    fontSize: 15,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  statusPillText: {
    fontSize: 11,
  },
  approvalMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  approvalButtons: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
  },
  // Um só estilo para os botões da linha (fantasma e cheio só mudam
  // borda/fundo e cor do texto, no componente `ApprovalButton`).
  approvalButton: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  approvalButtonText: {
    fontSize: 13,
  },
  // Modal "Não aprovar".
  rejectMonths: {
    fontSize: 13,
    textAlign: "center",
    marginTop: 4,
  },
  rejectHint: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 12,
  },
  rejectInput: {
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 76,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginTop: 8,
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
