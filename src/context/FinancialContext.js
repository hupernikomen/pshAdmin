/**
 * RESPONSABILIDADE DESTE CONTEXTO:
 * Gerencia todas as operações financeiras, saldos, reservas, despesas fixas e lixeira da igreja ativa:
 * - Busca e mantém o histórico de registros financeiros (entradas, saídas e movimentos informativos de caixinha)
 * - Delega o cálculo de saldo realizado, disponível e projetado para s../domain/balanceRules.js
 * - Delega regras puras de caixinhas e reserva de emergência para s../domain/cashBoxRules.js
 * - Delega cálculo de pendências futuras para s../domain/futureExpensesRules.js
 * - Delega avaliação de status de liberação de relatórios para s../domain/planRules.js
 * - Gerencia Caixinhas e Reservas (carregar, criar, depositar, retirar, excluir, configurar e autocriar reserva)
 * - Gerencia Despesas Fixas da igreja ativa
 * - Controla registros enviados para a Lixeira
 * - Fornece formatadores monetários e auxiliares de data financeira
 */
import {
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
  updateCashBoxDocument,
  fetchChurchCashBoxes,
  fetchChurchTrash,
  fetchChurchRecords,
  createCashBoxDocument,
  createEmergencyReserveDocument,
  depositToCashBoxTx,
  deleteCashBoxDocument,
  recordCashBoxMovementHistory as recordCashBoxMovementHistoryInDatabase,
  withdrawFromCashBoxTx,
} from "../services/financialDataService";
import { AuthContext } from "./AuthContext";
import { ChurchContext } from "./ChurchContext";
// CORREÇÃO 27 — obterNomeMes vivia aqui com a lista de meses copiada;
// a lista única está em constants/meses.js e esta função só delega.
import { getMonthName } from "../constants/months";
import {
  roundCurrency,
  calculateRealizedBalance,
  calculateAvailableBalance,
  calculateProjectedBalance,
} from "../domain/balanceRules";
import {
  EMERGENCY_RESERVE_NAME,
  isEmergencyReserve,
  calculateTotalReserved,
} from "../domain/cashBoxRules";
import { pendingExpenseTotals } from "../domain/futureExpensesRules";
import { evaluateChurchReportStatus } from "../domain/planRules";
import {
  listFixedExpenses,
  enrichFixedExpense,
} from "../services/fixedExpensesService";

export const FinancialContext = createContext({});

export { EMERGENCY_RESERVE_NAME };

export function FinancialProvider({ children }) {
  const { user, uid } = useContext(AuthContext);
  const { activeChurch, getChurchId, canEditFinances } =
    useContext(ChurchContext);

  // CORREÇÃO 29 — estados mortos removidos: resumoFinanceiro,
  // futurosTotal, dadosParcelas, usuarioDoAS, notificacao e aviso.
  // Nenhum deles recebia valor no provider e nenhum consumidor os
  // lia (o único uso era `financeiroCtx?.resumoFinanceiro` como
  // alvo em editarRegistroService.js, que nunca devolvia número —
  // ver comentário lá — e os dois `setAviso` de Registro.js
  // escreviam num valor que nenhuma tela exibia).
  const [balance, setBalance] = useState(0);
  const [financeData, setFinanceData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [swipedItemId, setSwipedItemId] = useState(null);
  const [trash, setTrash] = useState([]);

  const [cashBoxes, setCashBoxes] = useState([]);
  const [totalReserved, setTotalReserved] = useState(0);
  const [fixedExpenses, setFixedExpenses] = useState([]);
  const [financesReady, setFinancesReady] = useState(false);

  const creatingReserveRef = useRef(false);

  const reportStatus = useMemo(
    () => evaluateChurchReportStatus(activeChurch),
    [activeChurch]
  );

  function getUserId() {
    return uid || user?.uid || null;
  }

  useEffect(() => {
    if (!activeChurch?.id) {
      setFinanceData([]);
      setCashBoxes([]);
      setFixedExpenses([]);
      setBalance(0);
      setTotalReserved(0);
      setFinancesReady(true);
      return;
    }

    let cancelled = false;
    (async () => {
      setFinancesReady(false);
      try {
        const historyList = await fetchMovementHistory();
        await Promise.all([
          loadCashBoxes(),
          loadFixedExpenses(historyList),
        ]);
      } finally {
        if (!cancelled) setFinancesReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeChurch?.id]);

  async function loadFixedExpenses(financeList = financeData) {
    const churchId = getChurchId();
    if (!churchId) {
      setFixedExpenses([]);
      return [];
    }

    try {
      const list = await listFixedExpenses(churchId, financeList);
      const enriched = (list || []).map((item) =>
        enrichFixedExpense(item, new Date(), financeList)
      );
      setFixedExpenses(enriched);
      return enriched;
    } catch (e) {
      console.log("Erro CarregarDespesasFixas:", e);
      setFixedExpenses([]);
      return [];
    }
  }

  async function fetchMovementHistory() {
    const churchId = getChurchId();
    if (!churchId) {
      setFinanceData([]);
      setBalance(0);
      return [];
    }

    try {
      const list = await fetchChurchRecords(churchId);

      setFinanceData(list);
      setBalance(calculateRealizedBalance(list));
      return list;
    } catch (e) {
      console.log("Erro HistoricoMovimentos:", e);
      setFinanceData([]);
      setBalance(0);
      return [];
    }
  }

  async function recordCashBoxMovementHistory(
    { churchId, cashBox, cashBoxAction, amount },
    tx = null
  ) {
    await recordCashBoxMovementHistoryInDatabase(
      { churchId, userId: getUserId(), cashBox, cashBoxAction, amount },
      tx
    );
  }

  async function fetchFinancialSummary() {
    return fetchMovementHistory();
  }

  async function fetchBalance() {
    const list = await fetchMovementHistory();
    return calculateRealizedBalance(list);
  }

  async function ensureEmergencyReserve(churchId, currentList) {
    const alreadyExists = (currentList || []).some(isEmergencyReserve);
    if (alreadyExists) return null;

    if (creatingReserveRef.current) return null;
    creatingReserveRef.current = true;

    try {
      return await createEmergencyReserveDocument({
        churchId,
        userId: getUserId(),
      });
    } catch (err) {
      console.log("Erro ao autocriar Reserva de emergência:", err);
      return null;
    } finally {
      creatingReserveRef.current = false;
    }
  }

  async function loadCashBoxes() {
    const churchId = getChurchId();
    if (!churchId) {
      setCashBoxes([]);
      setTotalReserved(0);
      return [];
    }

    try {
      const list = await fetchChurchCashBoxes(churchId);

      if (canEditFinances()) {
        const newCashBox = await ensureEmergencyReserve(churchId, list);
        if (newCashBox) {
          list.unshift(newCashBox);
        }
      }

      setCashBoxes(list);
      setTotalReserved(calculateTotalReserved(list));
      return list;
    } catch (e2) {
      console.log("Erro geral CarregarCaixinhas:", e2);
      setCashBoxes([]);
      setTotalReserved(0);
      return [];
    }
  }

  async function createCashBox(name, initialAmount = 0) {
    const churchId = getChurchId();
    const userId = getUserId();
    if (!churchId) throw new Error("Nenhuma igreja ativa.");
    if (!canEditFinances()) throw new Error("Sem permissão.");

    const amount = roundCurrency(initialAmount);
    if (amount > 0) {
      const available = calculateAvailableBalance(balance, totalReserved);
      if (amount > available + 0.001) {
        throw new Error(
          "Valor maior que o caixa geral disponível para reservar."
        );
      }
    }

    const cleanName = String(name || "").trim();
    const docRef = await createCashBoxDocument({
      churchId,
      userId,
      name: cleanName,
      amount,
    });

    if (amount > 0) {
      await recordCashBoxMovementHistory({
        churchId,
        cashBox: { id: docRef.id, name: cleanName },
        cashBoxAction: "guardar",
        amount,
      });
      await fetchMovementHistory();
    }

    await loadCashBoxes();
  }

  async function depositToCashBox(cashBoxId, amount) {
    if (!canEditFinances()) throw new Error("Sem permissão.");
    const churchId = getChurchId();
    if (!churchId) throw new Error("Nenhuma igreja ativa.");

    const roundedAmount = roundCurrency(amount);
    if (roundedAmount <= 0) throw new Error("Valor inválido.");

    const available = calculateAvailableBalance(balance, totalReserved);
    if (roundedAmount > available + 0.001) {
      throw new Error(
        "Valor maior que o caixa geral disponível para reservar."
      );
    }

    const cashBox = cashBoxes.find((c) => c.id === cashBoxId);
    if (!cashBox) throw new Error("Caixinha não encontrada.");

    // CORREÇÃO 7 — ajuste do saldo e lançamento no histórico na mesma
    // transação, com `increment` no servidor (agora em
    // financeiroDataService.js): dois depósitos simultâneos não perdem
    // valores e não existe saldo atualizado sem o lançamento
    // correspondente.
    await depositToCashBoxTx({
      churchId,
      userId: getUserId(),
      cashBoxId,
      amount: roundedAmount,
      cashBoxName: cashBox.nome,
    });

    await Promise.all([loadCashBoxes(), fetchMovementHistory()]);
  }

  async function withdrawFromCashBox(cashBoxId, amount) {
    if (!canEditFinances()) throw new Error("Sem permissão.");
    const churchId = getChurchId();
    if (!churchId) throw new Error("Nenhuma igreja ativa.");

    const roundedAmount = roundCurrency(amount);
    if (roundedAmount <= 0) throw new Error("Valor inválido.");

    const cashBox = cashBoxes.find((c) => c.id === cashBoxId);
    if (!cashBox) throw new Error("Caixinha não encontrada.");

    // CORREÇÃO 7 — leitura do saldo, validação e débito dentro da
    // transação (agora em financeiroDataService.js): o "saldo
    // insuficiente" é verificado no valor atual do banco (não no
    // estado da tela) e duas retiradas simultâneas não deixam o saldo
    // negativo nem perdem valores.
    await withdrawFromCashBoxTx({
      churchId,
      userId: getUserId(),
      cashBoxId,
      amount: roundedAmount,
      cashBoxName: cashBox.nome,
    });

    await Promise.all([loadCashBoxes(), fetchMovementHistory()]);
  }

  async function deleteCashBox(cashBoxId) {
    if (!canEditFinances()) throw new Error("Sem permissão.");
    await deleteCashBoxDocument(cashBoxId);
    await loadCashBoxes();
  }

  async function configureEmergencyReserve(dayOfMonth, monthlyAmount) {
    if (!canEditFinances()) throw new Error("Sem permissão.");

    const cashBox = cashBoxes.find(isEmergencyReserve);
    if (!cashBox) throw new Error("Caixinha Reserva de emergência não encontrada.");

    const cleanDay =
      dayOfMonth === null || dayOfMonth === undefined || dayOfMonth === ""
        ? null
        : Math.min(31, Math.max(1, parseInt(dayOfMonth, 10) || 0));

    const cleanAmount = roundCurrency(Math.max(0, Number(monthlyAmount) || 0));

    await updateCashBoxDocument(cashBox.id, {
      diaReservaEmergencia: cleanDay || null,
      valorMensalEmergencia: cleanAmount,
    });

    await loadCashBoxes();
  }

  async function recordMonthlyReserveDecision(cycleKey, action = "reservado") {
    if (!canEditFinances()) throw new Error("Sem permissão.");

    const cashBox = cashBoxes.find(isEmergencyReserve);
    if (!cashBox) throw new Error("Caixinha Reserva de emergência não encontrada.");

    await updateCashBoxDocument(cashBox.id, {
      ultimoCicloReservaEmergencia: cycleKey,
      ultimaAcaoReservaEmergencia: action,
    });

    await loadCashBoxes();
  }

  async function fetchTrash() {
    const churchId = getChurchId();
    if (!churchId) {
      setTrash([]);
      return;
    }
    try {
      setTrash(await fetchChurchTrash(churchId));
    } catch (e) {
      console.log("Erro BuscarLixeira:", e);
    }
  }

  // CORREÇÃO 27 — obterNomeMes delega para constants/meses.js (a lista
  // de meses vivia copiada aqui, em Reports.js e em Dizimos.js).
  // Mantida no valor do contexto para não tocar nos chamadores.

  const currencyFormatter = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const availableBalance = calculateAvailableBalance(balance, totalReserved);

  const { totalReceivable, totalPayable } = pendingExpenseTotals(financeData);
  const projectedBalance = calculateProjectedBalance(
    balance,
    totalReceivable,
    totalPayable
  );

  const totalFixedExpenses = roundCurrency(
    (fixedExpenses || [])
      .filter((fx) => fx && fx.ativo !== false)
      .reduce((acc, fx) => acc + (Number(fx.valorFixo) || 0), 0)
  );

  return (
    <FinancialContext.Provider
      value={{
        financeData,
        balance,
        availableBalance,
        totalReserved,
        totalReceivable,
        totalPayable,
        totalFixedExpenses,
        projectedBalance,
        cashBoxes,
        fixedExpenses,
        trash,
        loading,
        setLoading,
        financesReady,
        swipedItemId,
        setSwipedItemId,
        fetchMovementHistory,
        fetchFinancialSummary,
        fetchBalance,
        fetchTrash,
        getMonthName,
        currencyFormatter,
        loadCashBoxes,
        loadFixedExpenses,
        createCashBox,
        depositToCashBox,
        withdrawFromCashBox,
        deleteCashBox,
        configureEmergencyReserve,
        recordMonthlyReserveDecision,
        reportStatus,
      }}
    >
      {children}
    </FinancialContext.Provider>
  );
}

export function useFinancial() {
  return useContext(FinancialContext);
}
