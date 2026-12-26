/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para a gestão de membros da igreja:
 * - Listagem de membros vinculados à igreja ativa.
 * - Cadastro de novos membros por e-mail e atribuição de papéis (Admin, Tesoureiro, Conselheiro Fiscal).
 * - Atualização de papéis e remoção de membros.
 * - Sincronização e consulta do último acesso dos membros.
 */
import {
  collection,
  addDoc,
  getDocs,
  doc,
  updateDoc,
  deleteDoc,
  query,
  where,
} from "firebase/firestore";
import { db } from "../firebaseConnection";

// Compatibilidade (26/12/2026): o papel "leitura" foi renomeado para
// "fiscal". Membros já cadastrados ainda têm "leitura" no
// Firestore — o valor é normalizado na LEITURA (aqui e em IgrejaContext),
// sem migração de dados. A ausência de papel também cai no novo padrão.
export function normalizarPapel(papel) {
  if (papel === "leitura") return "fiscal";
  return papel || "fiscal";
}

export async function buscarMembrosDaIgreja(igrejaId) {
  if (!igrejaId) return [];
  const q = query(
    collection(db, "membros"),
    where("igrejaId", "==", igrejaId)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data() || {};
    // Normaliza o papel legado "leitura" na leitura (ver normalizarPapel).
    return { id: d.id, ...data, papel: normalizarPapel(data.papel) };
  });
}

export async function cadastrarMembroNaIgreja({ igrejaId, email, papel }) {
  const limpo = String(email || "").trim().toLowerCase();
  if (!limpo) throw new Error("Informe o e-mail do membro.");

  // Valida se já existe
  const q = query(
    collection(db, "membros"),
    where("igrejaId", "==", igrejaId),
    where("email", "==", limpo)
  );
  const snap = await getDocs(q);
  if (!snap.empty) {
    throw new Error("Este e-mail já está cadastrado nesta igreja.");
  }

  const payload = {
    igrejaId,
    email: limpo,
    // Normaliza o papel legado "leitura" na escrita (ver normalizarPapel).
    papel: papel ? normalizarPapel(papel) : "tesoureiro",
    createdAt: Date.now(),
  };

  const ref = await addDoc(collection(db, "membros"), payload);
  return { id: ref.id, ...payload };
}

export async function alterarPapelMembroFirestore(membroId, novoPapel) {
  if (!membroId) throw new Error("ID de membro inválido.");
  const ref = doc(db, "membros", membroId);
  await updateDoc(ref, {
    // Normaliza o papel legado "leitura" na escrita (ver normalizarPapel).
    papel: normalizarPapel(novoPapel),
    updatedAt: Date.now(),
  });
}

export async function removerMembroFirestore(membroId) {
  if (!membroId) throw new Error("ID de membro inválido.");
  await deleteDoc(doc(db, "membros", membroId));
}

export async function sincronizarUltimoAcessoMembro({ igrejaId, userId, email }) {
  if (!igrejaId || !userId) return;

  try {
    // CORREÇÃO 32 — antes esta função baixava TODOS os membros da
    // igreja (`getDocs` sem filtro) para achar um só. Agora a busca
    // é dirigida: por `uid` e, se não achar, por `email`. As queries
    // usam UM campo cada (índice automático) e o filtro por
    // `igrejaId` é feito no cliente — uma query composta
    // (`igrejaId` + `uid`) exigiria índice composto no console.
    const emailUser = String(email || "").trim().toLowerCase();
    let docMembro = null;

    const qUid = query(
      collection(db, "membros"),
      where("uid", "==", userId)
    );
    const snapUid = await getDocs(qUid);
    docMembro =
      snapUid.docs.find((d) => (d.data() || {}).igrejaId === igrejaId) ||
      null;

    if (!docMembro) {
      // CORREÇÃO 32 (ajuste do coordenador) — o código antigo também
      // aceitava o uid no campo `userId` (`data.uid || data.userId`);
      // sem esta 2ª busca, um membro que só tenha `userId` deixaria
      // de ser encontrado. Só roda quando a busca por `uid` erra.
      const qUserId = query(
        collection(db, "membros"),
        where("userId", "==", userId)
      );
      const snapUserId = await getDocs(qUserId);
      docMembro =
        snapUserId.docs.find(
          (d) => (d.data() || {}).igrejaId === igrejaId
        ) || null;
    }

    if (!docMembro && emailUser) {
      const qEmail = query(
        collection(db, "membros"),
        where("email", "==", emailUser)
      );
      const snapEmail = await getDocs(qEmail);
      docMembro =
        snapEmail.docs.find((d) => (d.data() || {}).igrejaId === igrejaId) ||
        null;
    }

    if (docMembro) {
      await updateDoc(doc(db, "membros", docMembro.id), {
        ultimoAcesso: Date.now(),
        uid: docMembro.data()?.uid || userId,
      });
    }
  } catch (e) {
    console.log("Erro ao atualizar ultimoAcesso do membro:", e);
  }
}

export async function buscarInfoUltimoAcesso(igrejaId) {
  if (!igrejaId) return null;

  try {
    const qMembros = query(
      collection(db, "membros"),
      where("igrejaId", "==", igrejaId)
    );
    const snap = await getDocs(qMembros);
    if (snap.empty) return null;

    let maisRecente = null;

    for (const d of snap.docs) {
      const data = d.data() || {};
      const ts = Number(data.ultimoAcesso || 0) || 0;
      if (!ts) continue;

      if (!maisRecente || ts > maisRecente.ts) {
        // CORREÇÃO 32 — removidas as consultas à coleção `usuarios`
        // (por `uid` e por `email`). Nenhum código deste repositório
        // ESCREVE em `usuarios` (grep em `src/` e `functions/` em
        // 21/12/2026: só estas duas leituras e comentários em
        // `functions/index.js` dizendo que ela nunca é apagada), então
        // as consultas sempre erravam — 1 `getDoc` + 1 query por
        // membro com `ultimoAcesso`, sem nunca devolver um nome. O
        // nome agora vem só do doc do membro (`nome`/`displayName`/
        // `usuarioNome`) e, como antes, do prefixo do e-mail.
        const nome = String(
          data.nome || data.displayName || data.usuarioNome || ""
        ).trim();
        const email = String(data.email || "").trim();

        maisRecente = {
          ts,
          nome: nome || (email ? email.split("@")[0] : "") || "Membro",
        };
      }
    }

    return maisRecente;
  } catch (e) {
    console.log("Erro ao buscar último acesso:", e);
    return null;
  }
}