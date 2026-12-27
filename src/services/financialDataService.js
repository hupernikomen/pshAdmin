/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra o acesso ao Firestore que vivia dentro de
 * `src/context/FinanceiroContext.js` (correção 31):
 * - Leitura de registros, caixinhas e lixeira da igreja ativa
 *   (com o fallback sem `orderBy`, como antes, para igrejas sem o
 *   índice composto).
 * - Criação de caixinhas (incluindo a autocriação da Reserva de
 *   emergência) e registro do movimento correspondente no histórico.
 * - Depósito/retirada em caixinha em transação (correção 7), com
 *   `increment` no servidor e lançamento no histórico na mesma
 *   transação.
 * - Exclusão e atualização de caixinha.
 *
 * O contexto continua responsável por: estado, guardas de permissão
 * (`podeEditarFinanceiro`), validações que dependem do estado
 * (saldo disponível, caixinha encontrada), recarregamentos e o
 * `value` exposto — que não mudou (mesmos nomes, mesmos valores).
 * Nenhuma tela precisou mudar.
 */
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  orderBy,
  query,
  runTransaction,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "../firebaseConnection";
import { roundCurrency as roundMoney } from "../domain/balanceRules";
import { EMERGENCY_RESERVE_NAME } from "../domain/cashBoxRules";

export async function fetchChurchRecords(churchId) {
  let list = [];

  try {
    const q = query(
      collection(db, "registros"),
      where("igrejaId", "==", churchId),
      orderBy("reg", "desc")
    );
    const snap = await getDocs(q);
    list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (indexError) {
    const q2 = query(
      collection(db, "registros"),
      where("igrejaId", "==", churchId)
    );
    const snap2 = await getDocs(q2);
    list = snap2.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.reg || b.data || 0) - (a.reg || a.data || 0));
  }

  return list;
}

export async function fetchChurchCashBoxes(churchId) {
  let list = [];

  try {
    const q = query(
      collection(db, "caixinhas"),
      where("igrejaId", "==", churchId),
      orderBy("reg", "desc")
    );
    const snap = await getDocs(q);
    list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    const q2 = query(
      collection(db, "caixinhas"),
      where("igrejaId", "==", churchId)
    );
    const snap2 = await getDocs(q2);
    list = snap2.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  return list;
}

export async function fetchChurchTrash(churchId) {
  const q = query(
    collection(db, "lixeira"),
    where("igrejaId", "==", churchId),
    orderBy("dataexclusao", "desc")
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// CORREÇÃO 7 — quando recebe a transação (`tx`), o lançamento no
// histórico é criado DENTRO dela, junto com o ajuste do saldo da
// caixinha. Sem `tx` o comportamento é o de antes (addDoc avulso),
// usado por CriarCaixinha.
export async function recordCashBoxMovementHistory(
  { churchId, userId, cashBox, cashBoxAction, amount },
  tx = null
) {
  const now = Date.now();
  const cashBoxName = String(cashBox?.name || "Caixinha").trim();
  const isWithdrawal = cashBoxAction === "retirar";

  const payload = {
    igrejaId: churchId,
    idUsuario: userId,
    tipoMovimento: "caixinha",
    tipoRegistro: "caixinha",
    isCaixinha: true,
    acaoCaixinha: isWithdrawal ? "retirar" : "guardar",
    caixinhaId: cashBox?.id || null,
    nomeCaixinha: cashBoxName,
    caixinhaNome: cashBoxName,
    tipo: "Caixinha",
    descricao: isWithdrawal
      ? `Retirada · ${cashBoxName}`
      : `Guardado · ${cashBoxName}`,
    valor: roundMoney(amount),
    valorTotal: roundMoney(amount),
    data: now,
    reg: now,
    createdAt: now,
  };

  if (tx) {
    tx.set(doc(collection(db, "registros")), payload);
    return;
  }

  await addDoc(collection(db, "registros"), payload);
}

export async function createEmergencyReserveDocument({ churchId, userId }) {
  const now = Date.now();

  const payload = {
    igrejaId: churchId,
    idUsuario: userId,
    nome: EMERGENCY_RESERVE_NAME,
    valor: 0,
    diaReservaEmergencia: null,
    valorMensalEmergencia: 0,
    ultimoCicloReservaEmergencia: null,
    editavel: false,
    naoExcluir: true,
    reg: now,
    createdAt: now,
  };

  const docRef = await addDoc(collection(db, "caixinhas"), payload);

  return {
    id: docRef.id,
    ...payload,
  };
}

export async function createCashBoxDocument({ churchId, userId, name, amount }) {
  const docRef = await addDoc(collection(db, "caixinhas"), {
    igrejaId: churchId,
    idUsuario: userId,
    nome: name,
    valor: amount,
    reg: Date.now(),
    createdAt: Date.now(),
  });
  return docRef;
}

// CORREÇÃO 7 — ajuste do saldo e lançamento no histórico na mesma
// transação, com `increment` no servidor: dois depósitos simultâneos
// não perdem valores e não existe saldo atualizado sem o lançamento
// correspondente.
export async function depositToCashBoxTx({
  churchId,
  userId,
  cashBoxId,
  amount,
  cashBoxName,
}) {
  await runTransaction(db, async (tx) => {
    const cashBoxRef = doc(db, "caixinhas", cashBoxId);
    const cashBoxSnap = await tx.get(cashBoxRef);
    if (!cashBoxSnap.exists()) throw new Error("Caixinha não encontrada.");

    tx.update(cashBoxRef, { valor: increment(amount) });

    await recordCashBoxMovementHistory(
      {
        churchId,
        userId,
        cashBox: {
          id: cashBoxId,
          nome: cashBoxSnap.data()?.nome || cashBoxName,
        },
        cashBoxAction: "guardar",
        amount,
      },
      tx
    );
  });
}

// CORREÇÃO 7 — leitura do saldo, validação e débito dentro da
// transação: o "saldo insuficiente" é verificado no valor atual do
// banco (não no estado da tela) e duas retiradas simultâneas não
// deixam o saldo negativo nem perdem valores.
export async function withdrawFromCashBoxTx({
  churchId,
  userId,
  cashBoxId,
  amount,
  cashBoxName,
}) {
  await runTransaction(db, async (tx) => {
    const cashBoxRef = doc(db, "caixinhas", cashBoxId);
    const cashBoxSnap = await tx.get(cashBoxRef);
    if (!cashBoxSnap.exists()) throw new Error("Caixinha não encontrada.");

    const current = Number(cashBoxSnap.data()?.valor) || 0;
    if (amount > current + 0.001) {
      throw new Error("Saldo insuficiente na caixinha.");
    }

    tx.update(cashBoxRef, { valor: increment(-amount) });

    await recordCashBoxMovementHistory(
      {
        churchId,
        userId,
        cashBox: {
          id: cashBoxId,
          nome: cashBoxSnap.data()?.nome || cashBoxName,
        },
        cashBoxAction: "retirar",
        amount,
      },
      tx
    );
  });
}

export async function deleteCashBoxDocument(cashBoxId) {
  await deleteDoc(doc(db, "caixinhas", cashBoxId));
}

export async function updateCashBoxDocument(cashBoxId, patch) {
  await updateDoc(doc(db, "caixinhas", cashBoxId), patch);
}
