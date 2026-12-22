/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de relatórios: o calendário permite selecionar UM OU MAIS meses e
 * os 3 botões (Link, QR Code e WhatsApp) geram a partilha do relatório
 * dos meses selecionados — o mesmo link pode cobrir vários meses: os
 * PDFs mensais são gerados um a um, mesclados em um único documento e
 * enviados como uma só partilha (mesmo fluxo da antiga tela de
 * compartilhamento, extinta em 22 Dez 2026).
 *
 * - A lista "Exibições ativas" vive nesta mesma tela, com exclusão
 *   ("Excluir exibição") — excluir apaga o documento da partilha e o
 *   link morre na hora, pois a página pública consulta o documento a
 *   cada acesso. Tocar numa partilha da lista mostra o QR code dela de
 *   novo (o QR é reconstruído a partir do shareId salvo — não gera
 *   nada de novo).
 * - Não há mais geração de PDF local (o botão de gerar PDF foi
 *   removido): o relatório só existe como link compartilhado.
 * - Só admin/tesoureiro (`podeEditarFinanceiro()`) podem compartilhar;
 *   membros de leitura veem o calendário e apenas um aviso.
 * - O paywall é o mesmo de antes: sem liberação ativa, no lugar dos
 *   3 botões aparece "Liberar Relatório" (que vai para a tela de
 *   pagamento).
 *
 * Os dados de cada mês são calculados EXATAMENTE como em Reports.js
 * fazia para o mês único (mesmo `intervalo`, `montarHistoricoPeriodo`,
 * `calcularCaixinhasAteData` e `resumo` com `seedSaldoInicial` /
 * `acumuladoAte` / `realizadoNoIntervalo`): as funções são puras sobre
 * `dadosFinancas`, `caixinhas` e `igrejaAtiva` do contexto, então basta
 * calcular o intervalo do mês desejado — não há lógica financeira nova
 * aqui.
 */
import { useCallback, useMemo, useState } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  Pressable,
  Modal,
  StyleSheet,
  ActivityIndicator,
  Linking,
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
// CORREÇÃO 27 — MESES vivia copiado aqui, em Dizimos.js e no
// FinanceiroContext.js; agora vem de constants/meses.js.
import { MESES } from "../constants/meses";

// Formata a chave "AAAA-MM" como "MM/AAAA" para exibição.
function formatarChaveMes(chave) {
  if (typeof chave !== "string" || chave.length !== 7) return chave || "";
  return `${chave.slice(5, 7)}/${chave.slice(0, 4)}`;
}

function CabecalhoRelatorio({ titulo = "Relatórios", paddingTop, colors }) {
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
  // Meses selecionados no calendário (chaves "AAAA-MM"). Por padrão,
  // só o mês atual. A seleção persiste ao trocar de ano, porque as
  // chaves carregam o ano.
  const [mesesSelecionados, setMesesSelecionados] = useState(() => [
    chaveMes(agora),
  ]);
  const [anoCalendario, setAnoCalendario] = useState(agora.getFullYear());
  const [gerando, setGerando] = useState(false);
  const [partilhaAtual, setPartilhaAtual] = useState(null);
  const [partilhas, setPartilhas] = useState([]);
  const [carregandoLista, setCarregandoLista] = useState(false);
  // Telinha flutuante com o QR code ({ url, meses } ou null).
  const [qrModal, setQrModal] = useState(null);

  const principal = colors.principal || colors.primary || "#65C556";
  const bloqueadoCorBotao = "#E5A91C";
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const bg = colors.background;
  const border = colors.border || (dark ? "#333" : "#ececec");
  const text = colors.text;
  const suave = colors.suave || (dark ? "#2a2c30" : "#f4f5f7");
  const danger = "#D32F2F";

  const podeCompartilhar = podeEditarFinanceiro();
  const igrejaId = igrejaAtiva?.id || null;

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

  // Mesma computação que Reports.js fazia para o mês único,
  // parametrizada pela chave "AAAA-MM".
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

  // Recarrega a lista ao abrir a tela e sempre que voltar para ela.
  useFocusEffect(
    useCallback(() => {
      carregarPartilhas();
    }, [carregarPartilhas])
  );

  // Alterna um mês no calendário: a chave "AAAA-MM" entra ou sai.
  function onToggleMes(ano, indiceMes) {
    const chave = chaveMes(new Date(ano, indiceMes, 1));
    if (!chave) return;
    setMesesSelecionados((prev) =>
      prev.includes(chave)
        ? prev.filter((c) => c !== chave)
        : [...prev, chave].sort()
    );
  }

  // Resumo da seleção para a linha abaixo do calendário.
  const resumoSelecao = useMemo(() => {
    if (mesesSelecionados.length === 0) return "Selecione os meses";
    if (mesesSelecionados.length <= 2)
      return [...mesesSelecionados].sort().map(formatarChaveMes).join(", ");
    return `${mesesSelecionados.length} meses selecionados`;
  }, [mesesSelecionados]);

  // Total de registros somado dos meses selecionados.
  const totalRegistrosSelecionados = useMemo(
    () =>
      mesesSelecionados.reduce(
        (acc, chave) => acc + montarDadosDoMes(chave).historicoPeriodo.length,
        0
      ),
    [mesesSelecionados, montarDadosDoMes]
  );

  // URL pública de uma partilha, reconstruída a partir do shareId.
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
      // Mesmo padrão de PagamentoPixScreen.js.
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

  // Gera a partilha dos meses selecionados (mesmo fluxo da antiga
  // tela de compartilhamento): meses em ordem cronológica, um PDF por mês,
  // mesclados num só documento, enviados como uma só partilha. Devolve
  // a partilha criada ({ shareId, url, meses }) ou null se falhar.
  async function gerarPartilha() {
    if (mesesSelecionados.length === 0) {
      showAlert({
        title: "Selecione um mês",
        message: "Escolha ao menos um mês para gerar o relatório.",
      });
      return null;
    }

    setGerando(true);
    try {
      // Ordem cronológica: a chave "AAAA-MM" ordena lexicograficamente.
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

  async function onCompartilharWhatsApp() {
    const nova = await gerarPartilha();
    if (!nova) return;
    const rotuloMeses =
      nova.meses.length <= 3
        ? nova.meses.map(formatarChaveMes).join(", ")
        : `${nova.meses.length} meses`;
    const texto = `Relatório financeiro (${rotuloMeses}): ${nova.url}`;
    const urlWhatsApp = `https://wa.me/?text=${encodeURIComponent(texto)}`;
    try {
      await Linking.openURL(urlWhatsApp);
    } catch (e) {
      console.log("Erro ao abrir WhatsApp:", e);
      showAlert({
        title: "Não foi possível abrir o WhatsApp",
        message:
          "O WhatsApp não parece estar instalado neste aparelho. Você pode copiar o link do relatório e enviá-lo por outro aplicativo.",
        buttons: [
          { text: "Cancelar", style: "cancel" },
          {
            text: "Copiar link",
            onPress: () => copiarLink(nova.url),
          },
        ],
      });
    }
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
      if (qrModal && partilha.shareId && qrModal.url.endsWith(`/${partilha.shareId}`)) {
        setQrModal(null);
      }
      await carregarPartilhas();
    } catch (e) {
      console.error("ERRO excluir partilha:", e);
      showAlert({
        title: "Não foi possível excluir",
        message:
          e?.message ||
          "A exibição não foi excluída. Tente novamente.",
      });
    }
  }

  const topPaddingHeader = Math.max(insets.top, 10) + 8;

  if (!authPronto) return <Load />;
  if (!financasProntas && !(dadosFinancas || []).length) return <Load />;
  // Enquanto gera a partilha, mostra o Load em tela cheia; os botões
  // também ficam desabilitados.
  if (gerando) return <Load />;

  const botoesCompartilhar = [
    {
      key: "link",
      rotulo: "Link",
      icone: "link-outline",
      onPress: onCompartilharLink,
    },
    {
      key: "qr",
      rotulo: "QR Code",
      icone: "qr-code-outline",
      onPress: onCompartilharQr,
    },
    {
      key: "whatsapp",
      rotulo: "WhatsApp",
      icone: "logo-whatsapp",
      onPress: onCompartilharWhatsApp,
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <CabecalhoRelatorio
          titulo="Relatórios"
          paddingTop={topPaddingHeader}
          colors={colors}
        />

        <View
          style={[
            styles.block,
            { backgroundColor: card, shadowColor: text },
          ]}
        >
          <SeletorMesAno
            multiplo
            ano={anoCalendario}
            onChangeAno={setAnoCalendario}
            mesesSelecionados={mesesSelecionados}
            onToggleMes={onToggleMes}
          />

          <View style={[styles.filtroAtivo, { borderTopColor: border }]}>
            <Ionicons name="calendar-outline" size={14} color={muted} />
            <AppText
              variant="regular"
              style={[styles.filtroAtivoText, { color: muted }]}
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
        </View>

        <View
          style={[
            styles.block,
            { backgroundColor: card, shadowColor: text },
          ]}
        >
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
                <Ionicons
                  name="lock-open-outline"
                  size={20}
                  color="#fff"
                />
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
                {botoesCompartilhar.map((botao) => (
                  <TouchableOpacity
                    key={botao.key}
                    style={[
                      styles.compartilharBtn,
                      { backgroundColor: suave },
                      gerando && { opacity: 0.75 },
                    ]}
                    onPress={botao.onPress}
                    disabled={gerando}
                    activeOpacity={0.85}
                  >
                    <Ionicons
                      name={botao.icone}
                      size={20}
                      color={text}
                    />
                    <AppText
                      variant="medium"
                      style={[styles.compartilharBtnText, { color: text }]}
                    >
                      {botao.rotulo}
                    </AppText>
                  </TouchableOpacity>
                ))}
              </View>

              <AppText
                variant="regular"
                style={[styles.mensagemStatus, { color: muted }]}
              >
                {mensagemStatus}
              </AppText>
            </>
          )}
        </View>

        {podeCompartilhar && (
          <>
            <View
              style={[
                styles.block,
                { backgroundColor: card, shadowColor: text },
              ]}
            >
              <View style={styles.secaoHeader}>
                <AppText variant="bold" style={[styles.secaoTitulo, { color: text }]}>
                  Exibições ativas
                </AppText>
                {partilhas.length > 0 && (
                  <View style={[styles.contadorPill, { backgroundColor: suave }]}>
                    <AppText variant="medium" style={[styles.contadorPillTexto, { color: muted }]}>
                      {partilhas.length}
                    </AppText>
                  </View>
                )}
              </View>
              {carregandoLista && partilhas.length === 0 ? (
                <ActivityIndicator color={principal} style={{ marginTop: 12 }} />
              ) : partilhas.length === 0 ? (
                <AppText
                  variant="regular"
                  style={[styles.vazioTexto, { color: muted }]}
                >
                  Nenhum relatório compartilhado no momento.
                </AppText>
              ) : (
                partilhas.map((p, index) => (
                  <View
                    key={p.shareId}
                    style={[
                      styles.partilhaItem,
                      index > 0 && {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: border,
                      },
                    ]}
                  >
                    <TouchableOpacity
                      style={styles.partilhaInfo}
                      onPress={() => abrirQrPartilha(p)}
                      activeOpacity={0.7}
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
                        Criado em{" "}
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
                    <TouchableOpacity
                      style={styles.excluirIcone}
                      onPress={() => pedirExcluirPartilha(p)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="trash-outline" size={20} color={danger} />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </View>
            {partilhas.length > 0 && (
              <AppText
                variant="regular"
                style={[styles.listaDica, { color: muted }]}
              >
                Toque numa exibição para ver o QR code dela novamente.
              </AppText>
            )}
          </>
        )}
      </ScrollView>

      {/* Telinha flutuante com o QR code. */}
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
                <QRCode value={qrModal.url} size={220} quietZone={3} />
              </View>
            ) : null}
            <AppText
              variant="regular"
              style={[styles.urlTexto, { color: muted }]}
            >
              {qrModal?.url || ""}
            </AppText>
            <View style={styles.modalBotoes}>
              <TouchableOpacity
                style={[styles.modalBtnFantasma, { borderColor: border }]}
                onPress={() => setQrModal(null)}
                activeOpacity={0.7}
              >
                <AppText variant="medium" style={[styles.modalBtnFantasmaTexto, { color: muted }]}>
                  Fechar
                </AppText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnConfirmar, { backgroundColor: principal }]}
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
  // CORREÇÃO 29 — estilos mortos removidos: menuBackdrop, menuMesBox,
  // menuMesScroll, menuMesTitulo, menuMesItem, menuMesTexto e
  // menuDivider eram do seletor de mês antigo; o seletor atual é o
  // componente SeletorMesAno e nenhum `styles.menu*` era usado.
  // A cor da sombra vem do tema (inline, colors.text).
  block: {
    borderRadius: 22,
    padding: 16,
    marginBottom: 16,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 3,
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
    marginTop: 0,
    height: 52,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  pdfBtnText: {
    color: "#fff",
    fontSize: 16,
  },
  botoesRow: {
    marginTop: 0,
    flexDirection: "row",
    gap: 8,
  },
  compartilharBtn: {
    flex: 1,
    height: 52,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  compartilharBtnText: {
    fontSize: 14,
  },
  mensagemStatus: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 14,
    textAlign: "center",
  },
  avisoTexto: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 0,
    textAlign: "center",
  },
  secaoTitulo: {
    fontSize: 16,
  },
  secaoHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  contadorPill: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  contadorPillTexto: {
    fontSize: 12,
  },
  listaDica: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: -6,
    marginBottom: 14,
    paddingHorizontal: 4,
  },
  partilhaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
  },
  partilhaInfo: {
    flex: 1,
  },
  partilhaMeses: {
    fontSize: 15,
  },
  partilhaData: {
    fontSize: 12,
    marginTop: 2,
  },
  excluirIcone: {
    padding: 6,
  },
  vazioTexto: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 8,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 400,
    borderRadius: 20,
    padding: 16,
    maxHeight: "80%",
  },
  modalTitulo: {
    fontSize: 17,
    marginBottom: 8,
  },
  modalBotoes: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  modalBtnFantasma: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBtnFantasmaTexto: {
    fontSize: 15,
  },
  modalBtnConfirmar: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  modalBtnConfirmarTexto: {
    color: "#fff",
    fontSize: 15,
  },
  qrMeses: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 2,
  },
  qrWrap: {
    alignItems: "center",
    marginTop: 14,
    marginBottom: 12,
  },
  urlTexto: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
});
