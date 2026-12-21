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
import { arred as arredondarMoney } from "../domain/saldoRegras";
import { NOME_RESERVA_EMERGENCIA } from "../domain/caixinhasRegras";

export async function buscarRegistrosIgreja(igrejaId) {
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

  return lista;
}

export async function buscarCaixinhasIgreja(igrejaId) {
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

  return lista;
}

export async function buscarLixeiraIgreja(igrejaId) {
  const q = query(
    collection(db, "lixeira"),
    where("igrejaId", "==", igrejaId),
    orderBy("dataexclusao", "desc")
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// CORREÇÃO 7 — quando recebe a transação (`tx`), o lançamento no
// histórico é criado DENTRO dela, junto com o ajuste do saldo da
// caixinha. Sem `tx` o comportamento é o de antes (addDoc avulso),
// usado por CriarCaixinha.
export async function registrarMovimentoCaixinhaHistorico(
  { igrejaId, userId, caixinha, acaoCaixinha, valor },
  tx = null
) {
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

export async function criarReservaEmergenciaDocumento({ igrejaId, userId }) {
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
}

export async function criarCaixinhaDocumento({ igrejaId, userId, nome, valor }) {
  const docRef = await addDoc(collection(db, "caixinhas"), {
    igrejaId,
    idUsuario: userId,
    nome,
    valor,
    reg: Date.now(),
    createdAt: Date.now(),
  });
  return docRef;
}

// CORREÇÃO 7 — ajuste do saldo e lançamento no histórico na mesma
// transação, com `increment` no servidor: dois depósitos simultâneos
// não perdem valores e não existe saldo atualizado sem o lançamento
// correspondente.
export async function depositarNaCaixinhaTx({
  igrejaId,
  userId,
  caixinhaId,
  valor,
  nomeCaixinha,
}) {
  await runTransaction(db, async (tx) => {
    const cxRef = doc(db, "caixinhas", caixinhaId);
    const cxSnap = await tx.get(cxRef);
    if (!cxSnap.exists()) throw new Error("Caixinha não encontrada.");

    tx.update(cxRef, { valor: increment(valor) });

    await registrarMovimentoCaixinhaHistorico(
      {
        igrejaId,
        userId,
        caixinha: {
          id: caixinhaId,
          nome: cxSnap.data()?.nome || nomeCaixinha,
        },
        acaoCaixinha: "guardar",
        valor,
      },
      tx
    );
  });
}

// CORREÇÃO 7 — leitura do saldo, validação e débito dentro da
// transação: o "saldo insuficiente" é verificado no valor atual do
// banco (não no estado da tela) e duas retiradas simultâneas não
// deixam o saldo negativo nem perdem valores.
export async function retirarDaCaixinhaTx({
  igrejaId,
  userId,
  caixinhaId,
  valor,
  nomeCaixinha,
}) {
  await runTransaction(db, async (tx) => {
    const cxRef = doc(db, "caixinhas", caixinhaId);
    const cxSnap = await tx.get(cxRef);
    if (!cxSnap.exists()) throw new Error("Caixinha não encontrada.");

    const atual = Number(cxSnap.data()?.valor) || 0;
    if (valor > atual + 0.001) {
      throw new Error("Saldo insuficiente na caixinha.");
    }

    tx.update(cxRef, { valor: increment(-valor) });

    await registrarMovimentoCaixinhaHistorico(
      {
        igrejaId,
        userId,
        caixinha: {
          id: caixinhaId,
          nome: cxSnap.data()?.nome || nomeCaixinha,
        },
        acaoCaixinha: "retirar",
        valor,
      },
      tx
    );
  });
}

export async function excluirCaixinhaDocumento(caixinhaId) {
  await deleteDoc(doc(db, "caixinhas", caixinhaId));
}

export async function atualizarCaixinhaDocumento(caixinhaId, patch) {
  await updateDoc(doc(db, "caixinhas", caixinhaId), patch);
}
