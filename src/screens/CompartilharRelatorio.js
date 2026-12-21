/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de compartilhamento de relatórios por QR code.
 * - Permite selecionar os meses (últimos 12, até o mês atual) e gerar
 *   um link público + QR code com o PDF do relatório.
 * - Um link pode cobrir vários meses: os PDFs mensais são gerados um a
 *   um, mesclados em um único documento e enviados como uma só partilha.
 * - Lista as partilhas ativas da igreja, com exclusão ("Excluir
 *   exibição") — excluir apaga o documento da partilha e o link morre
 *   na hora, pois a página pública consulta o documento a cada acesso.
 * - Tocar numa partilha da lista mostra o QR code dela de novo (o QR é
 *   reconstruído a partir do shareId salvo — não gera nada de novo).
 * - Só admin/tesoureiro (`podeEditarFinanceiro()`) podem compartilhar;
 *   membros de leitura veem apenas um aviso.
 *
 * A seleção de meses usa uma telinha flutuante delicada, ancorada ao
 * campo (mesmo estilo do AppPicker): cartão pequeno com sombra suave,
<<<<<<< HEAD
 * sem escurecer a tela e sem o seletor grande do Android. O QR usa
 * uma telinha central (é um conteúdo para olhar, não um seletor).
=======
 * só com a largura necessária e sem escurecer a tela, sem o seletor
 * grande do Android. O QR usa uma telinha central (é um conteúdo para
 * olhar, não um seletor).
>>>>>>> 2290e09054b864441b4ca2faabebedebe399f761
 *
 * Os dados de cada mês são calculados EXATAMENTE como em Reports.js
 * (mesmo `intervalo`, `montarHistoricoPeriodo`, `calcularCaixinhasAteData`
 * e `resumo` com `seedSaldoInicial`/`acumuladoAte`/`realizadoNoIntervalo`):
 * as funções são puras sobre `dadosFinancas`, `caixinhas` e
 * `igrejaAtiva` do contexto, então basta calcular o intervalo do mês
 * desejado — não há lógica financeira nova aqui.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  Pressable,
  Modal,
  Dimensions,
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
import AppText from "../componentes/AppText";
import { gerarRelatorioPDFBytes } from "../utils/relatorioPdf";
import { mesclarPdfs } from "../domain/mesclarPdfs";
import { chaveMes, indiceMesChave } from "../domain/chaveMes";
import { calcularCaixinhasAteData } from "../domain/caixinhasRegras";
import { avaliarStatusRelatorioIgreja } from "../domain/planoRegras";
import {
  seedSaldoInicial,
  realizadoNoIntervalo,
  acumuladoAte,
  montarHistoricoPeriodo,
} from "../services/reports_srv";
import {
  BACKEND_VISUALIZACAO_URL,
  criarPartilha,
  listarPartilhas,
  excluirPartilha,
} from "../services/relatorioCompartilhadoService";
// CORREÇÃO 27 — MESES vivia copiado em Reports.js, Dizimos.js e no
// FinanceiroContext.js; agora vem de constants/meses.js.
import { MESES } from "../constants/meses";
import { useFinanceiro } from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";
import { usePreferencias } from "../context/PreferenciasContext";

// Formata a chave "AAAA-MM" como "MM/AAAA" para exibição.
function formatarChaveMes(chave) {
  if (typeof chave !== "string" || chave.length !== 7) return chave || "";
  return `${chave.slice(5, 7)}/${chave.slice(0, 4)}`;
}

export default function CompartilharRelatorio({ navigation }) {
  const { dadosFinancas, caixinhas, financasProntas, formatoMoeda } =
    useFinanceiro();
  const { igrejaAtiva, podeEditarFinanceiro } = useIgreja();
  const { ocultarNomesDoadores } = usePreferencias();

  const { showAlert } = useAppAlert();
  const { user, authPronto } = useAuth();
  const { colors, dark } = useTheme();
  const insets = useSafeAreaInsets();

  const [selecionados, setSelecionados] = useState([]);
  const [gerando, setGerando] = useState(false);
  const [partilhaAtual, setPartilhaAtual] = useState(null);
  const [partilhas, setPartilhas] = useState([]);
  const [carregandoLista, setCarregandoLista] = useState(false);
  // Telinha flutuante de seleção dos meses (estilo AppPicker).
  const [modalMeses, setModalMeses] = useState(false);
  const [selecaoTemp, setSelecaoTemp] = useState([]);
  // Posição do campo "Meses" na tela, medida na hora de abrir: é ela
  // que ancora a telinha flutuante.
  const [ancoraMeses, setAncoraMeses] = useState(null);
  const campoMesesRef = useRef(null);
  // Telinha flutuante com o QR code ({ url, meses } ou null).
  const [qrModal, setQrModal] = useState(null);
  const selecaoInicialAplicada = useRef(false);

  const principal = colors.principal || colors.primary || "#65C556";
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const bg = colors.background;
  const border = colors.border || (dark ? "#333" : "#ececec");
  const text = colors.text;
  const danger = "#D32F2F";

  const podeCompartilhar = podeEditarFinanceiro();
  const igrejaId = igrejaAtiva?.id || null;

  // Paywall: o relatório por QR segue a mesma liberação do botão atual
  // de compartilhar — sem liberação ativa, gerar vai para a tela de
  // pagamento, igual ao "Gerar relatório" de Reports.js.
  const statusRelatorio = useMemo(
    () => avaliarStatusRelatorioIgreja(igrejaAtiva),
    [igrejaAtiva]
  );

  // Últimos 12 meses terminando no mês atual, em ordem cronológica.
  const mesesDisponiveis = useMemo(() => {
    const agora = new Date();
    const lista = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(agora.getFullYear(), agora.getMonth() - i, 1);
      lista.push({
        chave: chaveMes(d),
        rotulo: `${MESES[d.getMonth()]} de ${d.getFullYear()}`,
      });
    }
    return lista;
  }, []);

  // Por padrão, só o mês atual selecionado (aplicado uma única vez,
  // para o usuário poder desmarcar tudo se quiser).
  useEffect(() => {
    if (
      mesesDisponiveis.length > 0 &&
      !selecaoInicialAplicada.current
    ) {
      selecaoInicialAplicada.current = true;
      setSelecionados([mesesDisponiveis[mesesDisponiveis.length - 1].chave]);
    }
  }, [mesesDisponiveis]);

  const ocultarDizimistasNoRelatorio = useMemo(() => {
    const flagIgreja = igrejaAtiva?.privacidade?.ocultarNomesDoadores;
    if (typeof flagIgreja === "boolean") return flagIgreja;
    if (typeof ocultarNomesDoadores === "boolean") return ocultarNomesDoadores;
    return true;
  }, [igrejaAtiva?.privacidade?.ocultarNomesDoadores, ocultarNomesDoadores]);

  // Mesma computação de Reports.js, parametrizada pela chave "AAAA-MM".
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

  // Resumo da seleção para o campo que abre a telinha de meses.
  const resumoSelecao = useMemo(() => {
    if (selecionados.length === 0) return "Selecione os meses";
    if (selecionados.length <= 2)
      return [...selecionados].sort().map(formatarChaveMes).join(", ");
    return `${selecionados.length} meses selecionados`;
  }, [selecionados]);

  function abrirModalMeses() {
    setSelecaoTemp([...selecionados]);
    // Mede o campo e só então abre, para a telinha já nascer ancorada
    // logo abaixo dele (ou acima, quando não há espaço embaixo).
    campoMesesRef.current?.measureInWindow((x, y, width, height) => {
      if (!width || !height) {
        setAncoraMeses(null);
        setModalMeses(true);
        return;
      }
      const janela = Dimensions.get("window");
      const alturaEstimada = Math.min(
        420,
        mesesDisponiveis.length * 44 + 130
      );
      const espacoAbaixo = janela.height - (y + height + 8);
      const paraCima = espacoAbaixo < 200 && y > espacoAbaixo;
      setAncoraMeses({ x, y, width, height, paraCima, alturaEstimada });
      setModalMeses(true);
    });
  }

  function alternarMesTemp(chave) {
    setSelecaoTemp((prev) =>
      prev.includes(chave)
        ? prev.filter((c) => c !== chave)
        : [...prev, chave]
    );
  }

  function confirmarMeses() {
    setSelecionados([...selecaoTemp].sort());
    setModalMeses(false);
  }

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

  async function onGerar() {
    if (!statusRelatorio.liberado) {
      navigation.navigate("Paywall");
      return;
    }

    if (selecionados.length === 0) {
      showAlert({
        title: "Selecione um mês",
        message: "Escolha ao menos um mês para gerar o link e o QR code.",
      });
      return;
    }

    setGerando(true);
    try {
      // Ordem cronológica: a chave "AAAA-MM" ordena lexicograficamente.
      const mesesOrdenados = [...selecionados].sort();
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
      setPartilhaAtual(nova);
      await carregarPartilhas();
      // O QR abre na telinha flutuante (não mais no meio da tela).
      setQrModal({ url: nova.url, meses: nova.meses || [] });
    } catch (e) {
      console.error("ERRO partilha QR:", e);
      showAlert({
        title: "Não foi possível gerar o link",
        message:
          e?.message ||
          "O link não foi gerado. Tente novamente; se o problema continuar, feche e abra o aplicativo e tente de novo.",
      });
    } finally {
      setGerando(false);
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

  if (!authPronto) return <Load />;
  if (!financasProntas && !(dadosFinancas || []).length) return <Load />;
  // Enquanto gera o PDF, mostra o Load (mesmo padrão de Dizimos.js para
  // estados de carregamento); o botão também fica desabilitado.
  if (gerando) return <Load />;

  // Membro de leitura: só vê o aviso, sem as ações.
  if (!podeCompartilhar) {
    return (
      <View
        style={[
          styles.container,
          {
            backgroundColor: bg,
            paddingHorizontal: 14,
            paddingTop: Math.max(insets.top, 10) + 8,
          },
        ]}
      >
        <View style={[styles.block, { backgroundColor: card }]}>
          <Ionicons name="qr-code-outline" size={28} color={muted} />
          <AppText
            variant="medium"
            style={[styles.avisoTitulo, { color: text }]}
          >
            Compartilhar relatório
          </AppText>
          <AppText
            variant="regular"
            style={[styles.avisoTexto, { color: muted }]}
          >
            Somente o administrador e o tesoureiro da igreja podem
            compartilhar relatórios por QR code.
          </AppText>
        </View>
      </View>
    );
  }

<<<<<<< HEAD
  // Geometria da telinha de meses, ancorada ao campo "Meses".
  const janela = Dimensions.get("window");
  const larguraPopupMeses = ancoraMeses
    ? Math.min(ancoraMeses.width, 340)
    : Math.min(janela.width - 40, 400);
  const esquerdaPopupMeses = ancoraMeses
    ? Math.max(
        12,
        Math.min(ancoraMeses.x, janela.width - larguraPopupMeses - 12)
      )
=======
  // Geometria da telinha de meses, ancorada ao campo "Meses": largura
  // só para o maior mês (nunca a largura toda da tela), alinhada à
  // direita do campo, como o menu do AppPicker.
  const janela = Dimensions.get("window");
  const maiorMes = mesesDisponiveis.reduce(
    (m, mes) => Math.max(m, mes.rotulo.length),
    0
  );
  const larguraPopupMeses = Math.min(
    320,
    Math.max(240, maiorMes * 8.5 + 70)
  );
  const direitaPopupMeses = ancoraMeses
    ? Math.max(0, janela.width - (ancoraMeses.x + ancoraMeses.width))
>>>>>>> 2290e09054b864441b4ca2faabebedebe399f761
    : 0;
  const topoPopupMeses = ancoraMeses
    ? ancoraMeses.paraCima
      ? Math.max(12, ancoraMeses.y - ancoraMeses.alturaEstimada - 8)
      : ancoraMeses.y + ancoraMeses.height + 8
    : 0;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingTop: Math.max(insets.top, 10) + 8 },
        ]}
      >
        <View style={[styles.block, { backgroundColor: card }]}>
          <AppText variant="bold" style={[styles.secaoTitulo, { color: text }]}>
            Meses do relatório
          </AppText>
          <AppText
            variant="regular"
            style={[styles.secaoSubtitulo, { color: muted }]}
          >
            Selecione um ou mais meses. Eles aparecem no mesmo link, em
            sequência.
          </AppText>

          {/* Campo que abre a telinha flutuante de meses. */}
          <Pressable
            ref={campoMesesRef}
            onPress={abrirModalMeses}
            style={[styles.campoMeses, { backgroundColor: card, borderColor: border }]}
          >
            <View style={styles.campoMesesTexto}>
              <AppText variant="regular" style={[styles.campoRotulo, { color: muted }]}>
                Meses
              </AppText>
              <AppText
                variant="medium"
                numberOfLines={1}
                style={[styles.campoValor, { color: selecionados.length > 0 ? text : muted }]}
              >
                {resumoSelecao}
              </AppText>
            </View>
            <Ionicons name="chevron-down" size={18} color={muted} />
          </Pressable>

          <TouchableOpacity
            style={[
              styles.gerarBtn,
              { backgroundColor: principal },
              gerando && { opacity: 0.75 },
            ]}
            onPress={onGerar}
            disabled={gerando || selecionados.length === 0}
            activeOpacity={0.85}
          >
            {gerando ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="qr-code-outline" size={20} color="#fff" />
                <AppText variant="bold" style={styles.gerarBtnText}>
                  Gerar link e QR
                </AppText>
              </>
            )}
          </TouchableOpacity>
        </View>

        <View style={[styles.block, { backgroundColor: card }]}>
          <AppText variant="bold" style={[styles.secaoTitulo, { color: text }]}>
            Exibições ativas
          </AppText>
          <AppText
            variant="regular"
            style={[styles.secaoSubtitulo, { color: muted }]}
          >
            Toque numa exibição para ver o QR code dela novamente.
          </AppText>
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
            partilhas.map((p) => (
              <View
                key={p.shareId}
                style={[styles.partilhaItem, { borderTopColor: border }]}
              >
                <TouchableOpacity
                  onPress={() => abrirQrPartilha(p)}
                  activeOpacity={0.7}
                >
                  <View style={styles.partilhaInfo}>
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
                  </View>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.excluirBtn, { borderColor: danger }]}
                  onPress={() => pedirExcluirPartilha(p)}
                  activeOpacity={0.7}
                >
                  <Ionicons name="trash-outline" size={16} color={danger} />
                  <AppText variant="medium" style={[styles.excluirBtnText, { color: danger }]}>
                    Excluir exibição
                  </AppText>
                </TouchableOpacity>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Telinha flutuante de seleção dos meses (estilo AppPicker):
          cartão pequeno ancorado ao campo, sem escurecer a tela. */}
      <Modal
        visible={modalMeses}
        transparent
        animationType="fade"
        onRequestClose={() => setModalMeses(false)}
      >
        <Pressable
          style={styles.mesesOverlay}
          onPress={() => setModalMeses(false)}
        >
          <Pressable
            style={[
              styles.mesesPopup,
              { backgroundColor: card },
              ancoraMeses
                ? {
                    position: "absolute",
<<<<<<< HEAD
                    left: esquerdaPopupMeses,
=======
                    right: direitaPopupMeses,
>>>>>>> 2290e09054b864441b4ca2faabebedebe399f761
                    top: topoPopupMeses,
                    width: larguraPopupMeses,
                    maxHeight: Math.min(420, ancoraMeses.alturaEstimada),
                  }
<<<<<<< HEAD
                : { width: "92%", maxWidth: 400 },
            ]}
            onPress={() => {}}
          >
            <AppText
              variant="bold"
              style={[styles.modalTitulo, { color: text }]}
            >
              Selecionar meses
            </AppText>
=======
                : { width: 280, maxWidth: "92%" },
            ]}
            onPress={() => {}}
          >
>>>>>>> 2290e09054b864441b4ca2faabebedebe399f761
            <ScrollView
              style={styles.modalLista}
              showsVerticalScrollIndicator
              nestedScrollEnabled
            >
              {mesesDisponiveis.map(({ chave, rotulo }, index) => {
                const marcado = selecaoTemp.includes(chave);
                const ultimo = index === mesesDisponiveis.length - 1;
                return (
                  <Pressable
                    key={chave}
                    style={[
                      styles.mesItem,
                      !ultimo && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: border,
                      },
                      marcado && { backgroundColor: principal + "14" },
                    ]}
                    onPress={() => alternarMesTemp(chave)}
                  >
                    <Ionicons
                      name={marcado ? "checkbox" : "square-outline"}
                      size={22}
                      color={marcado ? principal : muted}
                    />
                    <AppText
                      variant="regular"
                      style={[styles.mesRotulo, { color: text }]}
                    >
                      {rotulo}
                    </AppText>
                  </Pressable>
                );
              })}
            </ScrollView>
            <View style={styles.modalBotoes}>
              <TouchableOpacity
                style={[styles.modalBtnFantasma, { borderColor: border }]}
                onPress={() => setModalMeses(false)}
                activeOpacity={0.7}
              >
                <AppText variant="medium" style={[styles.modalBtnFantasmaTexto, { color: muted }]}>
                  Cancelar
                </AppText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnConfirmar, { backgroundColor: principal }]}
                onPress={confirmarMeses}
                activeOpacity={0.85}
              >
                <AppText variant="bold" style={styles.modalBtnConfirmarTexto}>
                  Confirmar
                </AppText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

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
    paddingHorizontal: 14,
  },
  block: {
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
  },
  secaoTitulo: {
    fontSize: 16,
  },
  secaoSubtitulo: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4,
    marginBottom: 8,
  },
  campoMeses: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 4,
  },
  campoMesesTexto: {
    flex: 1,
  },
  campoRotulo: {
    fontSize: 13,
    lineHeight: 15,
    marginBottom: 2,
  },
  campoValor: {
    fontSize: 15,
    lineHeight: 20,
  },
  gerarBtn: {
    marginTop: 16,
    height: 52,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  gerarBtnText: {
    color: "#fff",
    fontSize: 16,
  },
  partilhaItem: {
    marginTop: 10,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  partilhaInfo: {
    marginBottom: 10,
  },
  partilhaMeses: {
    fontSize: 15,
  },
  partilhaData: {
    fontSize: 12,
    marginTop: 2,
  },
  excluirBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
  },
  excluirBtnText: {
    fontSize: 14,
  },
  vazioTexto: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 8,
  },
  avisoTitulo: {
    fontSize: 17,
    marginTop: 12,
  },
  avisoTexto: {
    fontSize: 14,
    lineHeight: 20,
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
  // Telinha de meses: sem escurecer a tela, ancorada ao campo "Meses",
  // com sombra suave (o "delicado", no estilo do AppPicker).
  mesesOverlay: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  mesesPopup: {
    borderRadius: 14,
    padding: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 8,
  },
  modalTitulo: {
    fontSize: 17,
    marginBottom: 8,
  },
  modalLista: {
    maxHeight: 360,
  },
  mesItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 8,
  },
  mesRotulo: {
    fontSize: 15,
    flex: 1,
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
<<<<<<< HEAD
});
=======
});
>>>>>>> 2290e09054b864441b4ca2faabebedebe399f761
