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
 * - Só admin/tesoureiro (`podeEditarFinanceiro()`) podem compartilhar;
 *   membros de leitura veem apenas um aviso.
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

  function alternarMes(chave) {
    setSelecionados((prev) =>
      prev.includes(chave)
        ? prev.filter((c) => c !== chave)
        : [...prev, chave]
    );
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

          {mesesDisponiveis.map(({ chave, rotulo }) => {
            const marcado = selecionados.includes(chave);
            return (
              <TouchableOpacity
                key={chave}
                style={[
                  styles.mesItem,
                  { borderBottomColor: border },
                  marcado && { backgroundColor: principal + "14" },
                ]}
                onPress={() => alternarMes(chave)}
                activeOpacity={0.7}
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
              </TouchableOpacity>
            );
          })}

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

        {partilhaAtual && (
          <View style={[styles.block, { backgroundColor: card }]}>
            <AppText
              variant="bold"
              style={[styles.secaoTitulo, { color: text }]}
            >
              QR code gerado
            </AppText>
            <AppText
              variant="regular"
              style={[styles.secaoSubtitulo, { color: muted }]}
            >
              {(partilhaAtual.meses || []).map(formatarChaveMes).join(", ")}
            </AppText>
            <View style={styles.qrWrap}>
              <QRCode value={partilhaAtual.url} size={200} quietZone={3} />
            </View>
            <AppText
              variant="regular"
              style={[styles.urlTexto, { color: muted }]}
            >
              {partilhaAtual.url}
            </AppText>
          </View>
        )}

        <View style={[styles.block, { backgroundColor: card }]}>
          <AppText variant="bold" style={[styles.secaoTitulo, { color: text }]}>
            Exibições ativas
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
  mesItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
  },
  mesRotulo: {
    fontSize: 15,
    flex: 1,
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
});
