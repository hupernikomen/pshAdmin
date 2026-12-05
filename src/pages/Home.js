// src/pages/Home.js
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  Modal,
  Pressable,
  Animated,
} from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "react-native-vector-icons/Ionicons";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "../firebaseConnection";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import Load from "../componentes/Load";
import Saldo from "../componentes/Saldo";
import SwipeCard from "../componentes/SwipeCard";
import HomeTopo from "../componentes/HomeTopo";
import HomeEmptyState from "../componentes/HomeEmptyState";
import ManchaTopo from "../componentes/ManchaTopo";
import AppText from "../componentes/AppText";
import { useAppTheme } from "../context/ThemeContext";
import { arred, fimDoDiaTs, dataDoItem } from "../utils/financeiro";

import {
  useFinanceiro,
  NOME_RESERVA_EMERGENCIA,
  chaveMesAtual,
} from "../context/FinanceiroContext";
import { useIgreja } from "../context/IgrejaContext";

import {
  entradasNoMes,
  saidasNoMes,
  inicioMediaDizimos,
  mesesHorizonteProjecao,
} from "../services/homeService";
import { montarItensAPagar, podeBaixarParcela } from "../services/aPagarService";
import {
  aprovarOuRejeitarCaixaQr,
  listarCaixasPendentesAprovacaoQr,
} from "../services/caixaService";

const PRAZO_PROXIMA_CONTA_DIAS = 7;
const AnimatedFlatList = Animated.createAnimatedComponent(FlatList);

function inicioDoDiaTs(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
}

function normalizarDataTs(raw) {
  if (!raw) return 0;
  if (raw instanceof Date) return raw.getTime();
  if (typeof raw === "object" && typeof raw.toMillis === "function") {
    return raw.toMillis();
  }
  if (typeof raw === "number") return raw;
  if (typeof raw === "string") {
    const s = raw.trim();
    const brMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (brMatch) {
      const dia = Number(brMatch[1]);
      const mes = Number(brMatch[2]) - 1;
      const ano = Number(brMatch[3]);
      return new Date(ano, mes, dia).getTime();
    }
    const parsed = Date.parse(s);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function formatarPrazoVencimento(vencimentoTs, agora) {
  const hojeInicio = inicioDoDiaTs(agora);
  const vencInicio = inicioDoDiaTs(new Date(Number(vencimentoTs)));
  const diffDias = Math.round(
    (vencInicio - hojeInicio) / (1000 * 60 * 60 * 24)
  );

  if (diffDias <= 0) return "Vence hoje";
  if (diffDias === 1) return "Vence amanhã";
  return `Vence em ${diffDias} dias`;
}

function extrairPrimeiroNomeValido(membro) {
  const candidatos = [
    membro?.nomeUsuario,
    membro?.displayName,
    membro?.userName,
    membro?.nomePessoa,
    membro?.nomeCompleto,
    membro?.nome,
  ];

  for (const item of candidatos) {
    const texto = String(item || "").trim();
    if (!texto || texto.includes("@")) continue;
    const primeiro = texto.split(" ")[0];
    if (primeiro) {
      return primeiro.charAt(0).toUpperCase() + primeiro.slice(1);
    }
  }

  const email = String(membro?.email || membro?.nome || "").trim();
  if (email.includes("@")) {
    const prefixo = email.split("@")[0];
    if (prefixo) {
      return prefixo.charAt(0).toUpperCase() + prefixo.slice(1);
    }
  }

  return "Membro";
}

function formatarUltimoAcesso(membro) {
  const ts = normalizarDataTs(
    membro?.ultimoAcesso ||
      membro?.lastSeenAt ||
      membro?.ultimoLogin ||
      membro?.atualizadoEm
  );
  if (!ts) return null;

  const agora = new Date();
  const data = new Date(ts);
  const mesmoDia =
    data.getDate() === agora.getDate() &&
    data.getMonth() === agora.getMonth() &&
    data.getFullYear() === agora.getFullYear();

  const nomeMembro = extrairPrimeiroNomeValido(membro);

  if (mesmoDia) {
    const hora = data.toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `${nomeMembro} entrou às ${hora}`;
  }

  const diaMes = data.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
  });
  return `${nomeMembro} entrou em ${diaMes}`;
}

export default function Home() {
  const financeiro = useFinanceiro();
  const {
    saldo,
    saldoDisponivel,
    totalReservado,
    totalAReceber,
    totalAPagar,
    totalDespesasFixas,
    saldoProjetado,
    caixinhas,
    despesasFixas,
    dadosFinancas,
    load,
    financasProntas,
    HistoricoMovimentos,
    CarregarCaixinhas,
    CarregarDespesasFixas,
    DepositarNaCaixinha,
    RegistrarDecisaoReservaMes,
    formatoMoeda,
  } = financeiro;

  const {
    igrejaAtiva,
    igrejasDoUsuario,
    selecionarIgreja,
    podeEditarFinanceiro,
  } = useIgreja();

  const { isDark, toggleLightDark } = useAppTheme();
  const { user, logout } = useAuth();
  const { showAlert } = useAppAlert();
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const scrollY = useRef(new Animated.Value(0)).current;

  const [refreshing, setRefreshing] = useState(false);
  const [cardAbertoId, setCardAbertoId] = useState(null);
  const [pickerAberto, setPickerAberto] = useState(false);
  const [trocandoIgreja, setTrocandoIgreja] = useState(false);
  const [ultimoAcessoTexto, setUltimoAcessoTexto] = useState(null);
  const [processandoReserva, setProcessandoReserva] = useState(false);
  const [caixasPendentes, setCaixasPendentes] = useState([]);
  const [processandoCaixaId, setProcessandoCaixaId] = useState(null);

  const foto = user?.photoURL || null;
  const nome = user?.displayName || "Conta";
  const semIgreja = !igrejaAtiva?.id;
  const variasIgrejas = (igrejasDoUsuario || []).length > 1;
  const temPermissaoEscrita = podeEditarFinanceiro
    ? podeEditarFinanceiro()
    : true;

  const principal = colors.principal || colors.primary;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const bg = colors.background;

  const manchaTranslateY = scrollY.interpolate({
    inputRange: [0, 320],
    outputRange: [0, -190],
    extrapolate: "extend",
  });

  function formatarValorSemMoeda(valor, sinal = "+") {
    const num = Number(valor) || 0;
    const texto = formatoMoeda
      ? formatoMoeda.format(num)
      : num.toFixed(2).replace(".", ",");
    return sinal ? `${sinal} ${texto}` : texto;
  }

  const carregarCaixasPendentes = useCallback(async () => {
    if (!igrejaAtiva?.id || !temPermissaoEscrita) {
      setCaixasPendentes([]);
      return [];
    }
    try {
      const listaCaixas = await listarCaixasPendentesAprovacaoQr(
        igrejaAtiva.id
      );
      setCaixasPendentes(listaCaixas);
      return listaCaixas;
    } catch {
      setCaixasPendentes([]);
      return [];
    }
  }, [igrejaAtiva?.id, temPermissaoEscrita]);

  useEffect(() => {
    carregarCaixasPendentes();
  }, [carregarCaixasPendentes]);

  useEffect(() => {
    navigation.setOptions({ headerShown: false });
  }, [navigation]);

  useEffect(() => {
    let ativo = true;

    async function sincronizarUltimoAcesso() {
      if (!igrejaAtiva?.id) {
        if (ativo) setUltimoAcessoTexto(null);
        return;
      }

      try {
        const agoraTs = Date.now();
        const snap = await getDocs(
          query(
            collection(db, "membros"),
            where("igrejaId", "==", igrejaAtiva.id)
          )
        );

        let maisRecenteAnterior = null;
        let maiorTsAnterior = 0;
        let docUsuarioAtual = null;
        let dadosUsuarioAtual = null;

        for (const docSnap of snap.docs) {
          const dados = docSnap.data() || {};
          const pertenceAoUsuarioAtual =
            Boolean(user?.uid) &&
            (dados.uid === user.uid ||
              dados.userId === user.uid ||
              (user.email &&
                String(dados.email || "").toLowerCase() ===
                  String(user.email).toLowerCase()));

          if (pertenceAoUsuarioAtual) {
            docUsuarioAtual = docSnap.id;
            dadosUsuarioAtual = dados;
            continue;
          }

          const ts = normalizarDataTs(
            dados?.ultimoAcesso ||
              dados?.lastSeenAt ||
              dados?.ultimoLogin ||
              dados?.atualizadoEm
          );

          if (ts > maiorTsAnterior) {
            maiorTsAnterior = ts;
            maisRecenteAnterior = dados;
          }
        }

        if (maisRecenteAnterior) {
          const jaTemNomeValido = [
            maisRecenteAnterior.nomeUsuario,
            maisRecenteAnterior.displayName,
            maisRecenteAnterior.userName,
            maisRecenteAnterior.nomePessoa,
            maisRecenteAnterior.nomeCompleto,
            maisRecenteAnterior.nome,
          ].some((v) => {
            const s = String(v || "").trim();
            return s && !s.includes("@");
          });

          const uidMembroAnterior =
            maisRecenteAnterior.uid || maisRecenteAnterior.userId;
          const emailMembroAnterior = String(
            maisRecenteAnterior.email || maisRecenteAnterior.nome || ""
          )
            .trim()
            .toLowerCase();

          if (!jaTemNomeValido && uidMembroAnterior) {
            try {
              const userSnap = await getDoc(
                doc(db, "usuarios", uidMembroAnterior)
              );
              if (userSnap.exists()) {
                const userData = userSnap.data() || {};
                const nomeEncontrado =
                  userData.nome || userData.displayName || userData.name;
                if (nomeEncontrado && !String(nomeEncontrado).includes("@")) {
                  maisRecenteAnterior = {
                    ...maisRecenteAnterior,
                    nomeUsuario: nomeEncontrado,
                  };
                }
              }
            } catch {}
          }

          const aindaSemNome = [
            maisRecenteAnterior.nomeUsuario,
            maisRecenteAnterior.displayName,
            maisRecenteAnterior.userName,
            maisRecenteAnterior.nomePessoa,
            maisRecenteAnterior.nomeCompleto,
            maisRecenteAnterior.nome,
          ].every((v) => {
            const s = String(v || "").trim();
            return !s || s.includes("@");
          });

          if (aindaSemNome && emailMembroAnterior.includes("@")) {
            try {
              const usuariosSnap = await getDocs(
                query(
                  collection(db, "usuarios"),
                  where("email", "==", emailMembroAnterior)
                )
              );
              const primeiroUser = usuariosSnap.docs[0]?.data();
              const nomePorEmail =
                primeiroUser?.nome ||
                primeiroUser?.displayName ||
                primeiroUser?.name;
              if (nomePorEmail && !String(nomePorEmail).includes("@")) {
                maisRecenteAnterior = {
                  ...maisRecenteAnterior,
                  nomeUsuario: nomePorEmail,
                };
              }
            } catch {}
          }
        }

        const textoFormatado = maisRecenteAnterior
          ? formatarUltimoAcesso(maisRecenteAnterior)
          : null;

        if (ativo) {
          setUltimoAcessoTexto(textoFormatado);
        }

        if (docUsuarioAtual) {
          try {
            const payloadAtualizacao = {
              ultimoAcesso: agoraTs,
            };
            const nomeRealAtual = String(user?.displayName || "").trim();
            if (nomeRealAtual && !nomeRealAtual.includes("@")) {
              payloadAtualizacao.nomeUsuario = nomeRealAtual;
              if (
                !dadosUsuarioAtual?.nome ||
                String(dadosUsuarioAtual.nome).includes("@")
              ) {
                payloadAtualizacao.nome = nomeRealAtual;
              }
            }

            await updateDoc(
              doc(db, "membros", docUsuarioAtual),
              payloadAtualizacao
            );
          } catch {}
        }
      } catch {
        if (ativo) setUltimoAcessoTexto(null);
      }
    }

    sincronizarUltimoAcesso();
    return () => {
      ativo = false;
    };
  }, [igrejaAtiva?.id, user?.uid, user?.email, user?.displayName]);

  async function handleLogout() {
    try {
      await logout();
    } catch {
      showAlert({
        title: "Erro",
        message: "Não foi possível sair.",
      });
    }
  }

  async function handleSelecionarIgreja(igrejaId) {
    if (!igrejaId || igrejaId === igrejaAtiva?.id || trocandoIgreja) {
      setPickerAberto(false);
      return;
    }

    try {
      setTrocandoIgreja(true);
      setPickerAberto(false);
      await selecionarIgreja?.(igrejaId);
    } catch {
      showAlert({
        title: "Erro",
        message: "Não foi possível trocar de igreja.",
      });
    } finally {
      setTrocandoIgreja(false);
    }
  }

  async function handleConfirmarCaixaQr(caixaAlvo) {
    if (!caixaAlvo?.id || processandoCaixaId) return;
    if (!temPermissaoEscrita) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil atual não permite aprovar caixas.",
      });
      return;
    }

    try {
      setProcessandoCaixaId(caixaAlvo.id);
      const res = await aprovarOuRejeitarCaixaQr({
        caixa: caixaAlvo,
        acao: "confirmar",
        userId: user?.uid || null,
      });
      setCaixasPendentes((prev) => prev.filter((c) => c.id !== caixaAlvo.id));
      setCardAbertoId(null);
      await Promise.all([HistoricoMovimentos?.(), CarregarCaixinhas?.()]);
      showAlert({
        title: "Caixa confirmado",
        message: `Recebidos R$ ${formatoMoeda.format(
          res.totalConfirmado
        )} lançados no histórico${
          res.qtdDepois > 0
            ? ` e ${res.qtdDepois} ${
                res.qtdDepois === 1 ? "item" : "itens"
              } enviados para A receber (30 dias).`
            : "."
        }`,
      });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível confirmar o caixa.",
      });
    } finally {
      setProcessandoCaixaId(null);
    }
  }

  async function executarRejeicaoCaixaQr(caixaAlvo) {
    if (!caixaAlvo?.id || processandoCaixaId) return;

    try {
      setProcessandoCaixaId(caixaAlvo.id);
      await aprovarOuRejeitarCaixaQr({
        caixa: caixaAlvo,
        acao: "rejeitar",
        userId: user?.uid || null,
      });
      setCaixasPendentes((prev) => prev.filter((c) => c.id !== caixaAlvo.id));
      setCardAbertoId(null);
      showAlert({
        title: "Caixa rejeitado",
        message:
          "O caixa foi rejeitado, excluído do banco e não entrou no financeiro.",
      });
    } catch (e) {
      showAlert({
        title: "Erro ao excluir caixa",
        message: e?.message || "Não foi possível rejeitar o caixa.",
      });
    } finally {
      setProcessandoCaixaId(null);
    }
  }

  function handleRejeitarCaixaQr(caixaAlvo) {
    if (!caixaAlvo?.id || processandoCaixaId) return;
    if (!temPermissaoEscrita) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil atual não permite rejeitar caixas.",
      });
      return;
    }

    const nomeCaixaAlvo =
      String(caixaAlvo?.nomeCaixa || caixaAlvo?.titulo || "").trim() || "Caixa";

    showAlert({
      title: "Confirmar rejeição",
      message: `Deseja rejeitar e excluir "${nomeCaixaAlvo}" (${formatarValorSemMoeda(
        caixaAlvo.totalGeral,
        "+"
      )})? Essa decisão não tem volta`,
      buttons: [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Rejeitar",
          style: "destructive",
          onPress: () => executarRejeicaoCaixaQr(caixaAlvo),
        },
      ],
    });
  }

  function handlePagarProximaConta(alertaObj) {
    if (!alertaObj) return;

    if (!temPermissaoEscrita) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil atual não permite registrar pagamentos.",
      });
      return;
    }

    setCardAbertoId(null);

    if (alertaObj.origem === "fixa") {
      const fixa = alertaObj.rawItem || {};
      const valorFixa = Number(
        alertaObj.valor ?? fixa.valorFixo ?? fixa.valor ?? 0
      );
      const valorArred = Number.isFinite(valorFixa)
        ? Number(valorFixa.toFixed(2))
        : 0;
      const ministerioFixa = String(
        fixa.ministerio || fixa.ministerioNome || alertaObj.ministerio || ""
      ).trim();

      navigation.navigate("Registro", {
        preencherGasto: {
          tipoMovimento: "saida",
          tipo: "Fixa",
          categoriaBem: fixa.categoriaBem || "consumo",
          descricao: fixa.nome || alertaObj.label || "Despesa fixa",
          ministerio: ministerioFixa,
          ministerioId: fixa.ministerioId || "",
          valor: valorArred,
          valorPrevisto: valorArred,
          observacao: fixa.observacao || "",
          data: new Date().getTime(),
        },
      });
      return;
    }

    const item = alertaObj.rawItem || {};
    if (!podeBaixarParcela(item)) {
      showAlert({
        title: "Ordem das parcelas",
        message: "Pague a parcela anterior em aberto antes desta.",
      });
      return;
    }

    const valorFalta = Number(
      alertaObj.valor ?? item.falta ?? item.valorParcela ?? item.valor ?? 0
    );
    const valorArred = Number.isFinite(valorFalta)
      ? Number(valorFalta.toFixed(2))
      : 0;
    const ministerioItem = String(
      item.ministerio || item.ministerioNome || alertaObj.ministerio || ""
    ).trim();

    navigation.navigate("Registro", {
      preencherGasto: {
        tipoMovimento: "saida",
        tipo: item.tipo || (item.isParcela ? "Parcelada" : "Futura"),
        categoriaBem: item.categoriaBem || "consumo",
        descricao: item.descricao || item.tipo || alertaObj.label || "Conta",
        ministerio: ministerioItem,
        ministerioId: item.ministerioId || "",
        valor: valorArred,
        valorPrevisto: valorArred,
        observacao: item.observacao || "",
        data: new Date().getTime(),
        origemContaId: item.id || null,
        parcelaNumero: item.parcelaNumero || null,
      },
    });
  }

  const onRefresh = async () => {
    if (semIgreja) {
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    await Promise.all([
      HistoricoMovimentos(),
      CarregarCaixinhas?.(),
      CarregarDespesasFixas?.(),
      carregarCaixasPendentes(),
    ]);
    setRefreshing(false);
  };

  const lista = dadosFinancas || [];
  const agora = useMemo(() => new Date(), [igrejaAtiva?.id]);
  const mesAtual = agora.getMonth();
  const anoAtual = agora.getFullYear();
  const limiteHoje = fimDoDiaTs(agora);

  const entradasMesAtual = lista.reduce(
    (acc, i) => acc + entradasNoMes(i, mesAtual, anoAtual, limiteHoje),
    0
  );

  const saidasMesAtual = lista.reduce(
    (acc, i) => acc + saidasNoMes(i, mesAtual, anoAtual, limiteHoje),
    0
  );

  const saldoAtual = Number(saldo) || 0;
  const caixaGeral = Number(saldoDisponivel) || 0;
  const emCaixinhas = Number(totalReservado) || 0;
  const qtdCaixinhas = (caixinhas || []).length;
  const saldoAnterior = arred(saldoAtual - entradasMesAtual + saidasMesAtual);

  const aReceberTotal = arred(Number(totalAReceber) || 0);
  const despesasFuturas = arred(Number(totalAPagar) || 0);
  const projecaoFutura = arred(
    Number(saldoProjetado) || saldoAtual + aReceberTotal - despesasFuturas
  );
  const projecaoMeses = mesesHorizonteProjecao(lista);

  const lembreteEmergencia = useMemo(() => {
    const cxEmergencia = (caixinhas || []).find(
      (c) => c.nome === NOME_RESERVA_EMERGENCIA
    );
    if (!cxEmergencia) return null;

    const diaAgendado = Number(cxEmergencia.diaReservaEmergencia) || 0;
    const valorMensal = arred(Number(cxEmergencia.valorMensalEmergencia) || 0);
    if (diaAgendado < 1 || diaAgendado > 31 || valorMensal <= 0) return null;

    const cicloAtual = chaveMesAtual(agora);
    if (cxEmergencia.ultimoCicloReservaEmergencia === cicloAtual) {
      return null;
    }

    const diaHoje = agora.getDate();
    if (diaHoje < diaAgendado) return null;

    return {
      id: "reserva-emergencia-mensal",
      caixinhaId: cxEmergencia.id,
      nome: NOME_RESERVA_EMERGENCIA,
      diaAgendado,
      valorMensal,
      cicloAtual,
    };
  }, [caixinhas, agora]);

  async function handleConfirmarReservaMensal() {
    if (!lembreteEmergencia || processandoReserva) return;

    if (!temPermissaoEscrita) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil atual não permite movimentar caixinhas.",
      });
      return;
    }

    const disponivelAtual = arred(Number(saldoDisponivel) || 0);
    if (lembreteEmergencia.valorMensal > disponivelAtual + 0.001) {
      showAlert({
        title: "Saldo insuficiente",
        message: `Você precisa de R$ ${formatoMoeda.format(
          lembreteEmergencia.valorMensal
        )}, mas o caixa livre disponível é R$ ${formatoMoeda.format(
          disponivelAtual
        )}.`,
      });
      return;
    }

    try {
      setProcessandoReserva(true);
      await DepositarNaCaixinha(
        lembreteEmergencia.caixinhaId,
        lembreteEmergencia.valorMensal
      );
      await RegistrarDecisaoReservaMes(
        lembreteEmergencia.cicloAtual,
        "reservado"
      );
      setCardAbertoId(null);
      showAlert({
        title: "Reserva realizada",
        message: `R$ ${formatoMoeda.format(
          lembreteEmergencia.valorMensal
        )} reservados na ${NOME_RESERVA_EMERGENCIA}.`,
      });
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível reservar o valor.",
      });
    } finally {
      setProcessandoReserva(false);
    }
  }

  async function handleDesistirReservaMensal() {
    if (!lembreteEmergencia || processandoReserva) return;

    if (!temPermissaoEscrita) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil atual não permite alterar este lembrete.",
      });
      return;
    }

    try {
      setProcessandoReserva(true);
      await RegistrarDecisaoReservaMes(
        lembreteEmergencia.cicloAtual,
        "desistiu"
      );
      setCardAbertoId(null);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível atualizar o lembrete.",
      });
    } finally {
      setProcessandoReserva(false);
    }
  }

  const contaAVencer = useMemo(() => {
    const inicioHoje = inicioDoDiaTs(agora);
    const limitePrazo = fimDoDiaTs(
      new Date(
        agora.getFullYear(),
        agora.getMonth(),
        agora.getDate() + PRAZO_PROXIMA_CONTA_DIAS
      )
    );

    const pendentes = montarItensAPagar(lista).map((item) => {
      const vencTs = normalizarDataTs(
        item.vencimento || item.dataVencimento || item.data
      );
      const parcelaTexto = item.isParcela
        ? ` · Parc. ${item.parcelaNumero}/${item.parcelaTotal}`
        : "";
      return {
        origem: "futura",
        rawItem: item,
        vencTs,
        label: item.descricao || item.tipo || "Conta a vencer",
        ministerio: item.ministerio || item.ministerioNome || "",
        extraSub: parcelaTexto,
        valor: Number(item.falta) || 0,
      };
    });

    const fixasAtivas = (despesasFixas || [])
      .filter((fx) => fx && fx.ativo !== false)
      .map((fx) => {
        const vencTs = normalizarDataTs(
          fx.proximoVencimentoMs || fx.proximoVencimentoDate
        );
        return {
          origem: "fixa",
          rawItem: fx,
          vencTs,
          label: fx.nome || "Despesa fixa",
          ministerio: fx.ministerio || fx.ministerioNome || "",
          extraSub: " · Fixa",
          valor: Number(fx.valorFixo) || 0,
        };
      });

    const elegiveis = [...pendentes, ...fixasAtivas]
      .filter(({ vencTs }) => vencTs >= inicioHoje && vencTs <= limitePrazo)
      .sort((a, b) => a.vencTs - b.vencTs);

    const escolhido = elegiveis[0];
    if (!escolhido) return null;

    const prazoTexto = formatarPrazoVencimento(escolhido.vencTs, agora);

    return {
      id: "proxima-conta-7d",
      origem: escolhido.origem,
      rawItem: escolhido.rawItem,
      label: escolhido.label,
      ministerio: escolhido.ministerio,
      sub: `${prazoTexto}${escolhido.extraSub}`,
      value: formatarValorSemMoeda(escolhido.valor, "-"),
      valor: escolhido.valor,
      icon: "alarm-outline",
      tint: dark ? "#2E2210" : "#FFFBEB",
      iconColor: "#D97706",
    };
  }, [lista, despesasFixas, agora, formatoMoeda, dark]);

  const totalDizimosMes = lista
    .filter((i) => {
      if (i.tipoMovimento !== "entrada") return false;
      const t = String(i.tipo || "").toLowerCase();
      return t.includes("dizimo") || t.includes("dízimo");
    })
    .reduce(
      (acc, i) => acc + entradasNoMes(i, mesAtual, anoAtual, limiteHoje),
      0
    );

  let mediaDizimosFechados = 0;
  const inicioMedia = inicioMediaDizimos(igrejaAtiva?.createdAt);

  if (inicioMedia) {
    const siAno = inicioMedia.getFullYear();
    const siMes = inicioMedia.getMonth();
    const idxInicio = siAno * 12 + siMes;
    const idxAtual = anoAtual * 12 + mesAtual;
    const idxUltimoFechado = idxAtual - 1;
    const mesesFechados = idxUltimoFechado - idxInicio + 1;

    if (mesesFechados >= 1) {
      const fimUltimoFechado = new Date(
        Math.floor(idxUltimoFechado / 12),
        (idxUltimoFechado % 12) + 1,
        0,
        23,
        59,
        59,
        999
      ).getTime();

      const totalDizimosFechados = lista
        .filter((i) => {
          if (i.tipoMovimento !== "entrada") return false;
          const t = String(i.tipo || "").toLowerCase();
          return t.includes("dizimo") || t.includes("dízimo");
        })
        .reduce((acc, i) => {
          const recebidos = Array.isArray(i.valoresRecebidos)
            ? i.valoresRecebidos
            : [];

          if (recebidos.length > 0) {
            return (
              acc +
              recebidos.reduce((s, r) => {
                const ts = Number(r.data || 0);
                if (!ts || ts > limiteHoje) return s;
                if (ts < inicioMedia.getTime()) return s;
                if (ts > fimUltimoFechado) return s;
                const d = new Date(ts);
                const idx = d.getFullYear() * 12 + d.getMonth();
                if (idx >= idxInicio && idx <= idxUltimoFechado) {
                  return s + (Number(r.valor) || 0);
                }
                return s;
              }, 0)
            );
          }

          const ts = dataDoItem(i);
          if (!ts || ts > limiteHoje || ts < inicioMedia.getTime()) return acc;
          if (ts > fimUltimoFechado) return acc;
          const d = new Date(ts);
          const idx = d.getFullYear() * 12 + d.getMonth();
          if (idx >= idxInicio && idx <= idxUltimoFechado) {
            return acc + (Number(i.valorRecebidoTotal) || 0);
          }
          return acc;
        }, 0);

      mediaDizimosFechados = totalDizimosFechados / mesesFechados;
    }
  } else if (mesAtual >= 1) {
    let total = 0;
    lista
      .filter((i) => {
        if (i.tipoMovimento !== "entrada") return false;
        const t = String(i.tipo || "").toLowerCase();
        return t.includes("dizimo") || t.includes("dízimo");
      })
      .forEach((i) => {
        for (let m = 0; m < mesAtual; m++) {
          total += entradasNoMes(i, m, anoAtual, limiteHoje);
        }
      });
    mediaDizimosFechados = total / mesAtual;
  }

  const totalFixasAtivas = arred(Number(totalDespesasFixas) || 0);

  const resumoItens = useMemo(
    () => [
      {
        id: "1",
        label: "A receber",
        sub: "Recebimentos futuros",
        value: formatarValorSemMoeda(aReceberTotal, "+"),
        icon: "arrow-down-outline",
        tint: dark ? "#11221c" : "#F0FDF4",
        iconColor: "#10B981",
        route: "AReceber",
      },
      {
        id: "2",
        label: "Despesas Fixas",
        sub: "Recorrências mensais",
        value: formatarValorSemMoeda(totalFixasAtivas, "-"),
        icon: "calendar-outline",
        tint: dark ? "#281D10" : "#FFFBEB",
        iconColor: "#F59E0B",
        route: "DespesasFixas",
      },
      {
        id: "3",
        label: "Despesas Futuras",
        sub: "Parcelamentos e combinados",
        value: formatarValorSemMoeda(despesasFuturas, "-"),
        icon: "arrow-up-outline",
        tint: dark ? "#2A1515" : "#FEF2F2",
        iconColor: "#EF4444",
        route: "APagar",
      },
      {
        id: "4",
        label: "Dízimos",
        sub: `R$ ${formatoMoeda.format(mediaDizimosFechados)}/mês`,
        value: formatarValorSemMoeda(totalDizimosMes, "+"),
        icon: "hand-left-outline",
        tint: dark ? "#111C2E" : "#EFF6FF",
        iconColor: "#3B82F6",
        route: "Dizimos",
      },
    ],
    [
      aReceberTotal,
      despesasFuturas,
      totalFixasAtivas,
      totalDizimosMes,
      mediaDizimosFechados,
      formatoMoeda,
      dark,
    ]
  );

  const topoProps = {
    foto,
    nome,
    igrejaNome: igrejaAtiva?.nome || "Igreja",
    ultimoAcessoTexto,
    variasIgrejas,
    onPressIgreja: () => {
      if (variasIgrejas && !trocandoIgreja) setPickerAberto(true);
    },
    principal,
    text: colors.text,
    isDark,
    toggleLightDark,
    onPressAvatar: () => navigation.navigate("Menu"),
    onPressPaywall: () => navigation.navigate("Paywall"),
    paddingTop: Math.max(insets.top, 8) + 10,
  };

  if (!semIgreja && !financasProntas && !refreshing) return <Load />;
  if (load && !refreshing && !semIgreja) return <Load />;

  const caixaAtualFila = caixasPendentes[0] || null;
  const caixaCardId = caixaAtualFila ? `caixa-qr-${caixaAtualFila.id}` : null;
  const caixaAberta = Boolean(caixaCardId && cardAbertoId === caixaCardId);
  const emergenciaAberta = cardAbertoId === lembreteEmergencia?.id;
  const proximaAberta = cardAbertoId === contaAVencer?.id;

  const nomeCaixaAtual = caixaAtualFila
    ? String(caixaAtualFila.nomeCaixa || caixaAtualFila.titulo || "").trim() ||
      "Caixa"
    : "";

  const subCaixaAtual = caixaAtualFila
    ? `Espécie + PIX R$ ${formatoMoeda.format(
        (Number(caixaAtualFila.totalEspecie) || 0) +
          (Number(caixaAtualFila.totalPix) || 0)
      )} · Depois R$ ${formatoMoeda.format(
        Number(caixaAtualFila.totalDepois) || 0
      )}`
    : "";

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      {!semIgreja && (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFillObject,
            { transform: [{ translateY: manchaTranslateY }] },
          ]}
        >
          <ManchaTopo cor={dark ? colors.background : colors.principal} />
        </Animated.View>
      )}

      {semIgreja ? (
        <HomeEmptyState
          principal={principal}
          text={colors.text}
          muted={muted}
          onPressCriar={() => navigation.navigate("Configuracoes")}
          onPressSair={handleLogout}
          paddingTop={insets.top + 30}
        />
      ) : (
        <>
          <AnimatedFlatList
            data={resumoItens}
            keyExtractor={(item) => item.id}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.content}
            scrollEventThrottle={16}
            onScroll={Animated.event(
              [{ nativeEvent: { contentOffset: { y: scrollY } } }],
              { useNativeDriver: true }
            )}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={[principal]}
                tintColor={principal}
              />
            }
            ListHeaderComponentStyle={{ marginBottom: 7 }}
            ListHeaderComponent={
              <View>
                <HomeTopo {...topoProps} />

                <Saldo
                  caixaGeral={caixaGeral}
                  saldoAtual={saldoAtual}
                  saldoAnterior={saldoAnterior}
                  projecaoFutura={projecaoFutura}
                  projecaoMeses={projecaoMeses}
                  qtdCaixinhas={qtdCaixinhas}
                  emCaixinhas={emCaixinhas}
                />

                {lembreteEmergencia && (
                  <View
                    style={[
                      styles.secaoProximaConta,
                      { borderColor: colors.suave },
                    ]}
                  >
                    <SwipeCard
                      icon="shield-checkmark-outline"
                      iconColor="#10B981"
                      tint={dark ? "#12261d" : "#ECFDF5"}
                      title={lembreteEmergencia.nome}
                      subtitle={`Dia ${
                        lembreteEmergencia.diaAgendado
                      } · Livre R$ ${formatoMoeda.format(caixaGeral)}`}
                      value={formatarValorSemMoeda(
                        lembreteEmergencia.valorMensal,
                        "+"
                      )}
                      open={emergenciaAberta}
                      onOpenChange={(isOpen) => {
                        if (isOpen) {
                          setCardAbertoId(lembreteEmergencia.id);
                        } else if (emergenciaAberta) {
                          setCardAbertoId(null);
                        }
                      }}
                      actions={[
                        {
                          key: "reservar",
                          label: "Reservar",
                          icon: "checkmark",
                          backgroundColor: "#16A34A",
                          onPress: handleConfirmarReservaMensal,
                        },
                        {
                          key: "desistir",
                          label: "Desistir",
                          icon: "close",
                          backgroundColor: "#DC2626",
                          onPress: handleDesistirReservaMensal,
                        },
                      ]}
                      onPress={() =>
                        setCardAbertoId(
                          emergenciaAberta ? null : lembreteEmergencia.id
                        )
                      }
                    />
                  </View>
                )}

                {contaAVencer && (
                  <View
                    style={[
                      styles.secaoProximaConta,
                      { borderColor: colors.suave },
                    ]}
                  >
                    <AppText
                      variant="medium"
                      style={[styles.secaoTitulo, { color: colors.text }]}
                    >
                      Próximos vencimentos
                    </AppText>

                    <SwipeCard
                      icon={contaAVencer.icon}
                      iconColor={contaAVencer.iconColor}
                      tint={contaAVencer.tint}
                      title={contaAVencer.label}
                      subtitle={contaAVencer.sub}
                      value={contaAVencer.value}
                      open={proximaAberta}
                      onOpenChange={(isOpen) => {
                        if (isOpen) {
                          setCardAbertoId(contaAVencer.id);
                        } else if (proximaAberta) {
                          setCardAbertoId(null);
                        }
                      }}
                      actions={[
                        {
                          key: "pagar",
                          label:
                            contaAVencer.origem === "fixa" ? "Registrar" : "Pagar",
                          icon: "checkmark",
                          backgroundColor: "#16A34A",
                          onPress: () => handlePagarProximaConta(contaAVencer),
                        },
                      ]}
                      onPress={() =>
                        setCardAbertoId(
                          proximaAberta ? null : contaAVencer.id
                        )
                      }
                    />
                  </View>
                )}

                {temPermissaoEscrita && caixaAtualFila && (
                  <View
                    style={[
                      styles.secaoProximaConta,
                      { borderColor: colors.suave },
                    ]}
                  >
                    <View style={styles.secaoHeaderRow}>
                      <AppText
                        variant="medium"
                        style={[styles.secaoTitulo, { color: colors.text }]}
                      >
                        Resultado de caixa pendente
                      </AppText>
                      {caixasPendentes.length > 1 && (
                        <AppText
                          variant="regular"
                          style={[styles.secaoContador, { color: muted }]}
                        >
                          {caixasPendentes.length} na fila
                        </AppText>
                      )}
                    </View>

                    <SwipeCard
                      icon="wallet-outline"
                      iconColor={principal}
                      tint={dark ? "#13222e" : "#EFF6FF"}
                      title={nomeCaixaAtual}
                      subtitle={subCaixaAtual}
                      value={formatarValorSemMoeda(
                        caixaAtualFila.totalGeral,
                        "+"
                      )}
                      open={caixaAberta}
                      onOpenChange={(isOpen) => {
                        if (isOpen) {
                          setCardAbertoId(caixaCardId);
                        } else if (caixaAberta) {
                          setCardAbertoId(null);
                        }
                      }}
                      actions={[
                        {
                          key: "confirmar",
                          label: "Confirmar",
                          icon: "checkmark",
                          backgroundColor: "#16A34A",
                          onPress: () => handleConfirmarCaixaQr(caixaAtualFila),
                        },
                        {
                          key: "rejeitar",
                          label: "Rejeitar",
                          icon: "close",
                          backgroundColor: "#DC2626",
                          onPress: () => handleRejeitarCaixaQr(caixaAtualFila),
                        },
                      ]}
                      onPress={() =>
                        setCardAbertoId(caixaAberta ? null : caixaCardId)
                      }
                    />
                  </View>
                )}
              </View>
            }
            renderItem={({ item }) => (
              <SwipeCard
                key={item.id || item.label}
                icon={item.icon}
                iconColor={item.iconColor}
                tint={item.tint}
                title={item.label}
                subtitle={item.sub}
                value={item.value}
                open={cardAbertoId === (item.id || item.label)}
                onOpenChange={(isOpen) => {
                  if (isOpen) {
                    setCardAbertoId(item.id || item.label);
                  } else if (cardAbertoId === (item.id || item.label)) {
                    setCardAbertoId(null);
                  }
                }}
                actions={
                  item.route
                    ? [
                        {
                          key: "go",
                          icon: "arrow-forward",
                          backgroundColor: principal,
                          onPress: () => navigation.navigate(item.route),
                        },
                      ]
                    : []
                }
                onPress={
                  item.route ? () => navigation.navigate(item.route) : undefined
                }
              />
            )}
            ListFooterComponent={<View style={{ height: 100 }} />}
          />

          <Modal
            visible={pickerAberto}
            transparent
            animationType="fade"
            onRequestClose={() => setPickerAberto(false)}
          >
            <Pressable
              style={styles.modalOverlay}
              onPress={() => setPickerAberto(false)}
            >
              <Pressable
                style={[styles.modalCard, { backgroundColor: colors.card }]}
                onPress={() => {}}
              >
                <AppText
                  variant="bold"
                  style={[styles.modalTitle, { color: colors.text }]}
                >
                  Selecionar igreja
                </AppText>

                {(igrejasDoUsuario || []).map((ig) => {
                  const ativa = ig.igrejaId === igrejaAtiva?.id;
                  return (
                    <TouchableOpacity
                      key={ig.igrejaId}
                      style={[
                        styles.opcaoItem,
                        ativa && {
                          backgroundColor: dark ? "#1d2b1f" : "#f1fbf0",
                        },
                      ]}
                      onPress={() => handleSelecionarIgreja(ig.igrejaId)}
                      activeOpacity={0.75}
                    >
                      <AppText
                        variant={ativa ? "bold" : "medium"}
                        style={[
                          styles.opcaoTexto,
                          { color: ativa ? principal : colors.text },
                        ]}
                        numberOfLines={1}
                      >
                        {ig.nome || "Igreja"}
                      </AppText>
                      {ativa && (
                        <Ionicons
                          name="checkmark"
                          size={18}
                          color={principal}
                        />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </Pressable>
            </Pressable>
          </Modal>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    gap: 7,
    paddingHorizontal: 16,
  },
  secaoProximaConta: {
    marginTop: 14,
    padding: 10,
    borderRadius: 20,
    borderWidth: 1.5,
    gap: 7,
  },
  secaoHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  secaoTitulo: {
    fontSize: 13,
  },
  secaoContador: {
    fontSize: 11.5,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    borderRadius: 18,
    padding: 16,
    gap: 6,
  },
  modalTitle: {
    fontSize: 16,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  opcaoItem: {
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  opcaoTexto: {
    flex: 1,
    fontSize: 14,
  },
});