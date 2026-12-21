/**
 * RESPONSABILIDADE DESTE CONTEXTO:
 * Gerencia todas as operações financeiras, saldos, reservas, despesas fixas e lixeira da igreja ativa:
 * - Busca e mantém o histórico de registros financeiros (entradas, saídas e movimentos informativos de caixinha)
 * - Delega o cálculo de saldo realizado, disponível e projetado para src/domain/saldoRegras.js
 * - Delega regras puras de caixinhas e reserva de emergência para src/domain/caixinhasRegras.js
 * - Delega cálculo de pendências futuras para src/domain/despesasFuturasRegras.js
 * - Delega avaliação de status de liberação de relatórios para src/domain/planoRegras.js
 * - Gerencia Caixinhas e Reservas (carregar, criar, depositar, retirar, excluir, configurar e autocriar reserva)
 * - Gerencia Despesas Fixas da igreja ativa
 * - Controla registros enviados para a Lixeira
 * - Fornece formatadores monetários e auxiliares de data financeira
 */
import React, {
  createContext,
  useEffect,
  useState,
  useContext,
  useRef,
  useMemo,
} from "react";
import { db } from "../firebaseConnection";
import {
  doc,
  collection,
  getDocs,
  increment,
  query,
  runTransaction,
  where,
  addDoc,
  updateDoc,
  deleteDoc,
  orderBy,
} from "firebase/firestore";
import { AuthContext } from "./AuthContext";
import { IgrejaContext } from "./IgrejaContext";
// CORREÇÃO 27 — obterNomeMes vivia aqui com a lista de meses copiada;
// a lista única está em constants/meses.js e esta função só delega.
import { obterNomeMes } from "../constants/meses";
import {
  arred as arredondarMoney,
  calcularSaldoRealizado,
  calcularSaldoDisponivel,
  calcularSaldoProjetado,
} from "../domain/saldoRegras";
import {
  NOME_RESERVA_EMERGENCIA,
  chaveMesCaixinha,
  isReservaEmergencia,
  calcularTotalReservado,
} from "../domain/caixinhasRegras";
import { totaisPendentesDespesas } from "../domain/despesasFuturasRegras";
import { avaliarStatusRelatorioIgreja } from "../domain/planoRegras";
import {
  listarDespesasFixas,
  enriquecerDespesaFixa,
} from "../services/despesasFixasService";

export const FinanceiroContext = createContext({});

export { NOME_RESERVA_EMERGENCIA };

export function chaveMesAtual(data = new Date()) {
  return chaveMesCaixinha(data);
}

export function FinanceiroProvider({ children }) {
  const { user, uid } = useContext(AuthContext);
  const { igrejaAtiva, getIgrejaId, podeEditarFinanceiro } =
    useContext(IgrejaContext);

  const [resumoFinanceiro, setResumoFinanceiro] = useState([]);
  const [saldo, setSaldo] = useState(0);
  const [dadosFinancas, setDadosFinanceiros] = useState([]);
  const [futurosTotal, setFuturosTotal] = useState(0);
  const [dadosParcelas, setDadosParcelas] = useState([]);
  const [load, setLoad] = useState(false);
  const [swipedItemId, setSwipedItemId] = useState(null);
  const [usuarioDoAS, setUsuarioDoAS] = useState(null);
  const [notificacao, setNotificacao] = useState("");
  const [lixo, setLixo] = useState([]);
  const [aviso, setAviso] = useState({});

  const [caixinhas, setCaixinhas] = useState([]);
  const [totalReservado, setTotalReservado] = useState(0);
  const [despesasFixas, setDespesasFixas] = useState([]);
  const [financasProntas, setFinancasProntas] = useState(false);

  const criandoReservaRef = useRef(false);

  const statusRelatorio = useMemo(
    () => avaliarStatusRelatorioIgreja(igrejaAtiva),
    [igrejaAtiva]
  );

  function getUserId() {
    return uid || user?.uid || null;
  }

  function podeGerarPdf() {
    return Boolean(statusRelatorio.liberado);
  }

  useEffect(() => {
    if (!igrejaAtiva?.id) {
      setDadosFinanceiros([]);
      setCaixinhas([]);
      setDespesasFixas([]);
      setSaldo(0);
      setTotalReservado(0);
      setFinancasProntas(true);
      return;
    }

    let cancelled = false;
    (async () => {
      setFinancasProntas(false);
      try {
        const listaHist = await HistoricoMovimentos();
        await Promise.all([
          CarregarCaixinhas(),
          CarregarDespesasFixas(listaHist),
        ]);
      } finally {
        if (!cancelled) setFinancasProntas(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [igrejaAtiva?.id]);

  async function CarregarDespesasFixas(listaFinancas = dadosFinancas) {
    const igrejaId = getIgrejaId();
    if (!igrejaId) {
      setDespesasFixas([]);
      return [];
    }

    try {
      const lista = await listarDespesasFixas(igrejaId, listaFinancas);
      const enriquecidas = (lista || []).map((item) =>
        enriquecerDespesaFixa(item, new Date(), listaFinancas)
      );
      setDespesasFixas(enriquecidas);
      return enriquecidas;
    } catch (e) {
      console.log("Erro CarregarDespesasFixas:", e);
      setDespesasFixas([]);
      return [];
    }
  }

  async function HistoricoMovimentos() {
    const igrejaId = getIgrejaId();
    if (!igrejaId) {
      setDadosFinanceiros([]);
      setSaldo(0);
      return [];
    }

    try {
      let lista = [];

      try {
        const q = query(
          collection(db, "registros"),
          where("igrejaId", "==", igrejaId),
          orderBy("reg", "desc")
        );
        const snap = await getDocs(q);
        lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch (errIndex) {
        const q2 = query(
          collection(db, "registros"),
          where("igrejaId", "==", igrejaId)
        );
        const snap2 = await getDocs(q2);
        lista = snap2.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (b.reg || b.data || 0) - (a.reg || a.data || 0));
      }

      setDadosFinanceiros(lista);
      setSaldo(calcularSaldoRealizado(lista));
      return lista;
    } catch (e) {
      console.log("Erro HistoricoMovimentos:", e);
      setDadosFinanceiros([]);
      setSaldo(0);
      return [];
    }
  }

  // CORREÇÃO 7 — quando recebe a transação (`tx`), o lançamento no
  // histórico é criado DENTRO dela, junto com o ajuste do saldo da
  // caixinha. Sem `tx` o comportamento é o de antes (addDoc avulso),
  // usado por CriarCaixinha.
  async function registrarMovimentoCaixinhaHistorico(
    { igrejaId, caixinha, acaoCaixinha, valor },
    tx = null
  ) {
    const userId = getUserId();
    const agora = Date.now();
    const nomeCaixinha = String(caixinha?.nome || "Caixinha").trim();
    const ehRetirada = acaoCaixinha === "retirar";

    const payload = {
      igrejaId,
      idUsuario: userId,
      tipoMovimento: "caixinha",
      tipoRegistro: "caixinha",
      isCaixinha: true,
      acaoCaixinha: ehRetirada ? "retirar" : "guardar",
      caixinhaId: caixinha?.id || null,
      nomeCaixinha,
      caixinhaNome: nomeCaixinha,
      tipo: "Caixinha",
      descricao: ehRetirada
        ? `Retirada · ${nomeCaixinha}`
        : `Guardado · ${nomeCaixinha}`,
      valor: arredondarMoney(valor),
      valorTotal: arredondarMoney(valor),
      data: agora,
      reg: agora,
      createdAt: agora,
    };

    if (tx) {
      tx.set(doc(collection(db, "registros")), payload);
      return;
    }

    await addDoc(collection(db, "registros"), payload);
  }

  async function ResumoFinanceiro() {
    return HistoricoMovimentos();
  }

  async function BuscarSaldo() {
    const lista = await HistoricoMovimentos();
    return calcularSaldoRealizado(lista);
  }

  async function garantirReservaEmergencia(igrejaId, listaAtual) {
    const jaExiste = (listaAtual || []).some(isReservaEmergencia);
    if (jaExiste) return null;

    if (criandoReservaRef.current) return null;
    criandoReservaRef.current = true;

    try {
      const userId = getUserId();
      const agora = Date.now();

      const payload = {
        igrejaId,
        idUsuario: userId,
        nome: NOME_RESERVA_EMERGENCIA,
        valor: 0,
        diaReservaEmergencia: null,
        valorMensalEmergencia: 0,
        ultimoCicloReservaEmergencia: null,
        editavel: false,
        naoExcluir: true,
        reg: agora,
        createdAt: agora,
      };

      const docRef = await addDoc(collection(db, "caixinhas"), payload);

      return {
        id: docRef.id,
        ...payload,
      };
    } catch (err) {
      console.log("Erro ao autocriar Reserva de emergência:", err);
      return null;
    } finally {
      criandoReservaRef.current = false;
    }
  }

  async function CarregarCaixinhas() {
    const igrejaId = getIgrejaId();
    if (!igrejaId) {
      setCaixinhas([]);
      setTotalReservado(0);
      return [];
    }

    try {
      let lista = [];

      try {
        const q = query(
          collection(db, "caixinhas"),
          where("igrejaId", "==", igrejaId),
          orderBy("reg", "desc")
        );
        const snap = await getDocs(q);
        lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch (e) {
        const q2 = query(
          collection(db, "caixinhas"),
          where("igrejaId", "==", igrejaId)
        );
        const snap2 = await getDocs(q2);
        lista = snap2.docs.map((d) => ({ id: d.id, ...d.data() }));
      }

      if (podeEditarFinanceiro()) {
        const novaCaixinha = await garantirReservaEmergencia(igrejaId, lista);
        if (novaCaixinha) {
          lista.unshift(novaCaixinha);
        }
      }

      setCaixinhas(lista);
      setTotalReservado(calcularTotalReservado(lista));
      return lista;
    } catch (e2) {
      console.log("Erro geral CarregarCaixinhas:", e2);
      setCaixinhas([]);
      setTotalReservado(0);
      return [];
    }
  }

  async function CriarCaixinha(nome, valorInicial = 0) {
    const igrejaId = getIgrejaId();
    const userId = getUserId();
    if (!igrejaId) throw new Error("Nenhuma igreja ativa.");
    if (!podeEditarFinanceiro()) throw new Error("Sem permissão.");

    const valor = arredondarMoney(valorInicial);
    if (valor > 0) {
      const disponivel = calcularSaldoDisponivel(saldo, totalReservado);
      if (valor > disponivel + 0.001) {
        throw new Error(
          "Valor maior que o caixa geral disponível para reservar."
        );
      }
    }

    const nomeLimpo = String(nome || "").trim();
    const docRef = await addDoc(collection(db, "caixinhas"), {
      igrejaId,
      idUsuario: userId,
      nome: nomeLimpo,
      valor,
      reg: Date.now(),
      createdAt: Date.now(),
    });

    if (valor > 0) {
      await registrarMovimentoCaixinhaHistorico({
        igrejaId,
        caixinha: { id: docRef.id, nome: nomeLimpo },
        acaoCaixinha: "guardar",
        valor,
      });
      await HistoricoMovimentos();
    }

    await CarregarCaixinhas();
  }

  async function DepositarNaCaixinha(caixinhaId, valor) {
    if (!podeEditarFinanceiro()) throw new Error("Sem permissão.");
    const igrejaId = getIgrejaId();
    if (!igrejaId) throw new Error("Nenhuma igreja ativa.");

    const v = arredondarMoney(valor);
    if (v <= 0) throw new Error("Valor inválido.");

    const disponivel = calcularSaldoDisponivel(saldo, totalReservado);
    if (v > disponivel + 0.001) {
      throw new Error(
        "Valor maior que o caixa geral disponível para reservar."
      );
    }

    const cx = caixinhas.find((c) => c.id === caixinhaId);
    if (!cx) throw new Error("Caixinha não encontrada.");

    // CORREÇÃO 7 — ajuste do saldo e lançamento no histórico na mesma
    // transação, com `increment` no servidor: dois depósitos
    // simultâneos não perdem valores e não existe saldo atualizado sem
    // o lançamento correspondente.
    await runTransaction(db, async (tx) => {
      const cxRef = doc(db, "caixinhas", caixinhaId);
      const cxSnap = await tx.get(cxRef);
      if (!cxSnap.exists()) throw new Error("Caixinha não encontrada.");

      tx.update(cxRef, { valor: increment(v) });

      await registrarMovimentoCaixinhaHistorico(
        {
          igrejaId,
          caixinha: {
            id: caixinhaId,
            nome: cxSnap.data()?.nome || cx.nome,
          },
          acaoCaixinha: "guardar",
          valor: v,
        },
        tx
      );
    });

    await Promise.all([CarregarCaixinhas(), HistoricoMovimentos()]);
  }

  async function RetirarDaCaixinha(caixinhaId, valor) {
    if (!podeEditarFinanceiro()) throw new Error("Sem permissão.");
    const igrejaId = getIgrejaId();
    if (!igrejaId) throw new Error("Nenhuma igreja ativa.");

    const v = arredondarMoney(valor);
    if (v <= 0) throw new Error("Valor inválido.");

    const cx = caixinhas.find((c) => c.id === caixinhaId);
    if (!cx) throw new Error("Caixinha não encontrada.");

    // CORREÇÃO 7 — leitura do saldo, validação e débito dentro da
    // transação: o "saldo insuficiente" é verificado no valor atual do
    // banco (não no estado da tela) e duas retiradas simultâneas não
    // deixam o saldo negativo nem perdem valores.
    await runTransaction(db, async (tx) => {
      const cxRef = doc(db, "caixinhas", caixinhaId);
      const cxSnap = await tx.get(cxRef);
      if (!cxSnap.exists()) throw new Error("Caixinha não encontrada.");

      const atual = Number(cxSnap.data()?.valor) || 0;
      if (v > atual + 0.001) {
        throw new Error("Saldo insuficiente na caixinha.");
      }

      tx.update(cxRef, { valor: increment(-v) });

      await registrarMovimentoCaixinhaHistorico(
        {
          igrejaId,
          caixinha: {
            id: caixinhaId,
            nome: cxSnap.data()?.nome || cx.nome,
          },
          acaoCaixinha: "retirar",
          valor: v,
        },
        tx
      );
    });

    await Promise.all([CarregarCaixinhas(), HistoricoMovimentos()]);
  }

  async function ExcluirCaixinha(caixinhaId) {
    if (!podeEditarFinanceiro()) throw new Error("Sem permissão.");
    await deleteDoc(doc(db, "caixinhas", caixinhaId));
    await CarregarCaixinhas();
  }

  async function ConfigurarReservaEmergencia(diaDoMes, valorMensal) {
    if (!podeEditarFinanceiro()) throw new Error("Sem permissão.");

    const cx = caixinhas.find(isReservaEmergencia);
    if (!cx) throw new Error("Caixinha Reserva de emergência não encontrada.");

    const diaLimpo =
      diaDoMes === null || diaDoMes === undefined || diaDoMes === ""
        ? null
        : Math.min(31, Math.max(1, parseInt(diaDoMes, 10) || 0));

    const valorLimpo = arredondarMoney(Math.max(0, Number(valorMensal) || 0));

    await updateDoc(doc(db, "caixinhas", cx.id), {
      diaReservaEmergencia: diaLimpo || null,
      valorMensalEmergencia: valorLimpo,
    });

    await CarregarCaixinhas();
  }

  async function RegistrarDecisaoReservaMes(cicloChave, acao = "reservado") {
    if (!podeEditarFinanceiro()) throw new Error("Sem permissão.");

    const cx = caixinhas.find(isReservaEmergencia);
    if (!cx) throw new Error("Caixinha Reserva de emergência não encontrada.");

    await updateDoc(doc(db, "caixinhas", cx.id), {
      ultimoCicloReservaEmergencia: cicloChave,
      ultimaAcaoReservaEmergencia: acao,
    });

    await CarregarCaixinhas();
  }

  async function BuscarLixeira() {
    const igrejaId = getIgrejaId();
    if (!igrejaId) {
      setLixo([]);
      return;
    }
    try {
      const q = query(
        collection(db, "lixeira"),
        where("igrejaId", "==", igrejaId),
        orderBy("dataexclusao", "desc")
      );
      const snap = await getDocs(q);
      setLixo(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch (e) {
      console.log("Erro BuscarLixeira:", e);
    }
  }

  // CORREÇÃO 27 — obterNomeMes delega para constants/meses.js (a lista
  // de meses vivia copiada aqui, em Reports.js e em Dizimos.js).
  // Mantida no valor do contexto para não tocar nos chamadores.

  const formatoMoeda = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const saldoDisponivel = calcularSaldoDisponivel(saldo, totalReservado);

  const { totalAReceber, totalAPagar } = totaisPendentesDespesas(dadosFinancas);
  const saldoProjetado = calcularSaldoProjetado(
    saldo,
    totalAReceber,
    totalAPagar
  );

  const totalDespesasFixas = arredondarMoney(
    (despesasFixas || [])
      .filter((fx) => fx && fx.ativo !== false)
      .reduce((acc, fx) => acc + (Number(fx.valorFixo) || 0), 0)
  );

  return (
    <FinanceiroContext.Provider
      value={{
        dadosFinancas,
        resumoFinanceiro,
        saldo,
        saldoDisponivel,
        totalReservado,
        totalAReceber,
        totalAPagar,
        totalDespesasFixas,
        saldoProjetado,
        caixinhas,
        despesasFixas,
        futurosTotal,
        dadosParcelas,
        lixo,
        load,
        setLoad,
        financasProntas,
        usuarioDoAS,
        setUsuarioDoAS,
        aviso,
        setAviso,
        notificacao,
        setNotificacao,
        swipedItemId,
        setSwipedItemId,
        HistoricoMovimentos,
        ResumoFinanceiro,
        BuscarSaldo,
        BuscarLixeira,
        obterNomeMes,
        formatoMoeda,
        CarregarCaixinhas,
        CarregarDespesasFixas,
        CriarCaixinha,
        DepositarNaCaixinha,
        RetirarDaCaixinha,
        ExcluirCaixinha,
        ConfigurarReservaEmergencia,
        RegistrarDecisaoReservaMes,
        podeGerarPdf,
        statusRelatorio,
      }}
    >
      {children}
    </FinanceiroContext.Provider>
  );
}

export function useFinanceiro() {
  return useContext(FinanceiroContext);
}