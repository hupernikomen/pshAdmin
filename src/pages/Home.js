// src/pages/Home.js
import { useEffect, useMemo, useState } from "react";
import {
  View,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  Modal,
  Pressable,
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

const PRAZO_PROXIMA_CONTA_DIAS = 7;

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
    saldoProjetado,
    caixinhas,
    dadosFinancas,
    load,
    financasProntas,
    HistoricoMovimentos,
    CarregarCaixinhas,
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

  const [refreshing, setRefreshing] = useState(false);
  const [cardAbertoId, setCardAbertoId] = useState(null);
  const [pickerAberto, setPickerAberto] = useState(false);
  const [trocandoIgreja, setTrocandoIgreja] = useState(false);
  const [ultimoAcessoTexto, setUltimoAcessoTexto] = useState(null);
  const [processandoReserva, setProcessandoReserva] = useState(false);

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

  function formatarValorSemMoeda(valor, sinal = "+") {
    const num = Number(valor) || 0;
    const texto = formatoMoeda
      ? formatoMoeda.format(num)
      : num.toFixed(2).replace(".", ",");
    return sinal ? `${sinal} ${texto}` : texto;
  }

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
            } catch (errUser) { }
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
            } catch (errEmail) { }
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
          } catch (errUpdate) { }
        }
      } catch (e) {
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
    } catch (e) {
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
    } catch (e) {
      showAlert({
        title: "Erro",
        message: "Não foi possível trocar de igreja.",
      });
    } finally {
      setTrocandoIgreja(false);
    }
  }

  function handlePagarProximaConta(item) {
    if (!item) return;

    if (!temPermissaoEscrita) {
      showAlert({
        title: "Sem permissão",
        message: "Seu perfil atual não permite registrar pagamentos.",
      });
      return;
    }

    if (!podeBaixarParcela(item)) {
      showAlert({
        title: "Ordem das parcelas",
        message: "Pague a parcela anterior em aberto antes desta.",
      });
      return;
    }

    setCardAbertoId(null);

    const fnPagamento =
      financeiro.BaixarPagamento ||
      financeiro.RegistrarPagamento ||
      financeiro.PagarConta ||
      financeiro.baixarPagamento;

    if (typeof fnPagamento === "function") {
      showAlert({
        title: "Confirmar pagamento",
        message: `Deseja pagar "${item.descricao || item.tipo || "Conta"
          }" no valor de R$ ${formatoMoeda.format(Number(item.falta) || 0)}?`,
        buttons: [
          { text: "Cancelar", style: "cancel" },
          {
            text: "Pagar",
            style: "default",
            onPress: async () => {
              try {
                await fnPagamento(item);
                await Promise.all([
                  HistoricoMovimentos?.(),
                  CarregarCaixinhas?.(),
                ]);
              } catch (e) {
                showAlert({
                  title: "Erro",
                  message: "Não foi possível concluir o pagamento.",
                });
              }
            },
          },
        ],
      });
      return;
    }

    navigation.navigate("APagar", { itemSelecionado: item });
  }

  const onRefresh = async () => {
    if (semIgreja) {
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    await Promise.all([HistoricoMovimentos(), CarregarCaixinhas?.()]);
    setRefreshing(false);
  };

  const lista = dadosFinancas || [];
  const agora = useMemo(() => new Date(), [igrejaAtiva?.id, lista.length]);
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
    const pendentes = montarItensAPagar(lista);
    const inicioHoje = inicioDoDiaTs(agora);
    const limite20Dias = fimDoDiaTs(
      new Date(
        agora.getFullYear(),
        agora.getMonth(),
        agora.getDate() + PRAZO_PROXIMA_CONTA_DIAS
      )
    );

    const elegiveis = pendentes
      .map((item) => {
        const vencTs = normalizarDataTs(
          item.vencimento || item.dataVencimento || item.data
        );
        return { item, vencTs };
      })
      .filter(({ vencTs }) => vencTs >= inicioHoje && vencTs <= limite20Dias)
      .sort((a, b) => a.vencTs - b.vencTs);

    const escolhido = elegiveis[0];
    if (!escolhido) return null;

    const { item: candidato, vencTs } = escolhido;
    const prazoTexto = formatarPrazoVencimento(vencTs, agora);
    const parcelaTexto = candidato.isParcela
      ? ` · Parc. ${candidato.parcelaNumero}/${candidato.parcelaTotal}`
      : "";
    const nomeConta =
      candidato.descricao || candidato.tipo || "Conta a vencer";

    return {
      id: "proxima-conta-20d",
      rawItem: candidato,
      label: nomeConta,
      sub: `${prazoTexto}${parcelaTexto}`,
      value: formatarValorSemMoeda(Number(candidato.falta) || 0, "-"),
      icon: "alarm-outline",
      tint: dark ? "#2E2210" : "#FFFBEB",
      iconColor: "#D97706",
    };
  }, [lista, agora, formatoMoeda, dark]);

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
        label: "Despesas Futuras",
        sub: "Parcelamentos e combinados",
        value: formatarValorSemMoeda(despesasFuturas, "-"),
        icon: "arrow-up-outline",
        tint: dark ? "#2A1515" : "#FEF2F2",
        iconColor: "#EF4444",
        route: "APagar",
      },
      {
        id: "3",
        label: "Dízimos",
        sub: `Méd. de R$ ${formatoMoeda.format(mediaDizimosFechados)} / mês`,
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
    acoesRapidas: temPermissaoEscrita
      ? [
        {
          id: "qr-acesso",
          label: "QR Code de Acesso",
          icone: "qr-code-outline",
          destaque: true,
          onPress: () => navigation.navigate("GerarQrAcesso"),
        },
      ]
      : [],
  };

  if (!semIgreja && !financasProntas && !refreshing) return <Load />;
  if (load && !refreshing && !semIgreja) return <Load />;

  const emergenciaAberta = cardAbertoId === lembreteEmergencia?.id;
  const proximaAberta = cardAbertoId === contaAVencer?.id;

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      {!semIgreja && <ManchaTopo cor={dark ? colors.background : colors.principal} />}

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
          <FlatList
            data={resumoItens}
            keyExtractor={(item) => item.id}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.content}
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
                      subtitle={`Dia ${lembreteEmergencia.diaAgendado} · Livre R$ ${formatoMoeda.format(caixaGeral)}`}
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
                          label: "Pagar",
                          icon: "checkmark",
                          backgroundColor: "#16A34A",
                          onPress: () =>
                            handlePagarProximaConta(contaAVencer.rawItem),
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
                onPress={() => { }}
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
  secaoTitulo: {
    fontSize: 13,
    paddingHorizontal: 4,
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