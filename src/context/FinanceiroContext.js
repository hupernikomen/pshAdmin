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
// CORREÇÃO 31 — o acesso ao Firestore (leituras de registros,
// caixinhas e lixeira, transações de depósito/retirada, criação e
// exclusão de caixinha) vive em services/financeiroDataService.js.
// Aqui ficam estado, guardas de permissão, validações que dependem do
// estado e os recarregamentos; o `value` do provider não mudou.
import {
  atualizarCaixinhaDocumento,
  buscarCaixinhasIgreja,
  buscarLixeiraIgreja,
  buscarRegistrosIgreja,
  criarCaixinhaDocumento,
  criarReservaEmergenciaDocumento,
  depositarNaCaixinhaTx,
  excluirCaixinhaDocumento,
  registrarMovimentoCaixinhaHistorico as registrarMovimentoCaixinhaHistoricoNoBanco,
  retirarDaCaixinhaTx,
} from "../services/financeiroDataService";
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

  // CORREÇÃO 29 — estados mortos removidos: resumoFinanceiro,
  // futurosTotal, dadosParcelas, usuarioDoAS, notificacao e aviso.
  // Nenhum deles recebia valor no provider e nenhum consumidor os
  // lia (o único uso era `financeiroCtx?.resumoFinanceiro` como
  // alvo em editarRegistroService.js, que nunca devolvia número —
  // ver comentário lá — e os dois `setAviso` de Registro.js
  // escreviam num valor que nenhuma tela exibia).
  const [saldo, setSaldo] = useState(0);
  const [dadosFinancas, setDadosFinanceiros] = useState([]);
  const [load, setLoad] = useState(false);
  const [swipedItemId, setSwipedItemId] = useState(null);
  const [lixo, setLixo] = useState([]);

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
      const lista = await buscarRegistrosIgreja(igrejaId);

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

  async function registrarMovimentoCaixinhaHistorico(
    { igrejaId, caixinha, acaoCaixinha, valor },
    tx = null
  ) {
    await registrarMovimentoCaixinhaHistoricoNoBanco(
      { igrejaId, userId: getUserId(), caixinha, acaoCaixinha, valor },
      tx
    );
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
      return await criarReservaEmergenciaDocumento({
        igrejaId,
        userId: getUserId(),
      });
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
      const lista = await buscarCaixinhasIgreja(igrejaId);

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
    const docRef = await criarCaixinhaDocumento({
      igrejaId,
      userId,
      nome: nomeLimpo,
      valor,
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
    // transação, com `increment` no servidor (agora em
    // financeiroDataService.js): dois depósitos simultâneos não perdem
    // valores e não existe saldo atualizado sem o lançamento
    // correspondente.
    await depositarNaCaixinhaTx({
      igrejaId,
      userId: getUserId(),
      caixinhaId,
      valor: v,
      nomeCaixinha: cx.nome,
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
    // transação (agora em financeiroDataService.js): o "saldo
    // insuficiente" é verificado no valor atual do banco (não no
    // estado da tela) e duas retiradas simultâneas não deixam o saldo
    // negativo nem perdem valores.
    await retirarDaCaixinhaTx({
      igrejaId,
      userId: getUserId(),
      caixinhaId,
      valor: v,
      nomeCaixinha: cx.nome,
    });

    await Promise.all([CarregarCaixinhas(), HistoricoMovimentos()]);
  }

  async function ExcluirCaixinha(caixinhaId) {
    if (!podeEditarFinanceiro()) throw new Error("Sem permissão.");
    await excluirCaixinhaDocumento(caixinhaId);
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

    await atualizarCaixinhaDocumento(cx.id, {
      diaReservaEmergencia: diaLimpo || null,
      valorMensalEmergencia: valorLimpo,
    });

    await CarregarCaixinhas();
  }

  async function RegistrarDecisaoReservaMes(cicloChave, acao = "reservado") {
    if (!podeEditarFinanceiro()) throw new Error("Sem permissão.");

    const cx = caixinhas.find(isReservaEmergencia);
    if (!cx) throw new Error("Caixinha Reserva de emergência não encontrada.");

    await atualizarCaixinhaDocumento(cx.id, {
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
      setLixo(await buscarLixeiraIgreja(igrejaId));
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
        saldo,
        saldoDisponivel,
        totalReservado,
        totalAReceber,
        totalAPagar,
        totalDespesasFixas,
        saldoProjetado,
        caixinhas,
        despesasFixas,
        lixo,
        load,
        setLoad,
        financasProntas,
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