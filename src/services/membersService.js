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
export function normalizeRole(role) {
  if (role === "leitura") return "fiscal";
  return role || "fiscal";
}

export async function fetchChurchMembers(churchId) {
  if (!churchId) return [];
  const q = query(
    collection(db, "membros"),
    where("igrejaId", "==", churchId)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const memberData = d.data() || {};
    // Normaliza o papel legado "leitura" na leitura (ver normalizeRole).
    return { id: d.id, ...memberData, papel: normalizeRole(memberData.papel) };
  });
}

export async function registerChurchMember({ churchId, email, role }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) throw new Error("Informe o e-mail do membro.");

  // Valida se já existe
  const q = query(
    collection(db, "membros"),
    where("igrejaId", "==", churchId),
    where("email", "==", cleanEmail)
  );
  const snap = await getDocs(q);
  if (!snap.empty) {
    throw new Error("Este e-mail já está cadastrado nesta igreja.");
  }

  const payload = {
    igrejaId: churchId,
    email: cleanEmail,
    // Normaliza o papel legado "leitura" na escrita (ver normalizeRole).
    papel: role ? normalizeRole(role) : "tesoureiro",
    createdAt: Date.now(),
  };

  const docRef = await addDoc(collection(db, "membros"), payload);
  return { id: docRef.id, ...payload };
}

export async function updateMemberRole(memberId, newRole) {
  if (!memberId) throw new Error("ID de membro inválido.");
  const docRef = doc(db, "membros", memberId);
  await updateDoc(docRef, {
    // Normaliza o papel legado "leitura" na escrita (ver normalizeRole).
    papel: normalizeRole(newRole),
    updatedAt: Date.now(),
  });
}

export async function removeMember(memberId) {
  if (!memberId) throw new Error("ID de membro inválido.");
  await deleteDoc(doc(db, "membros", memberId));
}

export async function syncMemberLastAccess({ churchId, userId, email }) {
  if (!churchId || !userId) return;

  try {
    // CORREÇÃO 32 — antes esta função baixava TODOS os membros da
    // igreja (`getDocs` sem filtro) para achar um só. Agora a busca
    // é dirigida: por `uid` e, se não achar, por `email`. As queries
    // usam UM campo cada (índice automático) e o filtro por
    // `igrejaId` é feito no cliente — uma query composta
    // (`igrejaId` + `uid`) exigiria índice composto no console.
    const userEmail = String(email || "").trim().toLowerCase();
    let memberDoc = null;

    const uidQuery = query(
      collection(db, "membros"),
      where("uid", "==", userId)
    );
    const uidSnap = await getDocs(uidQuery);
    memberDoc =
      uidSnap.docs.find((d) => (d.data() || {}).igrejaId === churchId) ||
      null;

    if (!memberDoc) {
      // CORREÇÃO 32 (ajuste do coordenador) — o código antigo também
      // aceitava o uid no campo `userId` (`data.uid || data.userId`);
      // sem esta 2ª busca, um membro que só tenha `userId` deixaria
      // de ser encontrado. Só roda quando a busca por `uid` erra.
      const userIdQuery = query(
        collection(db, "membros"),
        where("userId", "==", userId)
      );
      const userIdSnap = await getDocs(userIdQuery);
      memberDoc =
        userIdSnap.docs.find(
          (d) => (d.data() || {}).igrejaId === churchId
        ) || null;
    }

    if (!memberDoc && userEmail) {
      const emailQuery = query(
        collection(db, "membros"),
        where("email", "==", userEmail)
      );
      const emailSnap = await getDocs(emailQuery);
      memberDoc =
        emailSnap.docs.find((d) => (d.data() || {}).igrejaId === churchId) ||
        null;
    }

    if (memberDoc) {
      await updateDoc(doc(db, "membros", memberDoc.id), {
        ultimoAcesso: Date.now(),
        uid: memberDoc.data()?.uid || userId,
      });
    }
  } catch (e) {
    console.log("Erro ao atualizar ultimoAcesso do membro:", e);
  }
}

export async function fetchLastAccessInfo(churchId) {
  if (!churchId) return null;

  try {
    const membersQuery = query(
      collection(db, "membros"),
      where("igrejaId", "==", churchId)
    );
    const snap = await getDocs(membersQuery);
    if (snap.empty) return null;

    let mostRecent = null;

    for (const d of snap.docs) {
      const memberData = d.data() || {};
      const ts = Number(memberData.ultimoAcesso || 0) || 0;
      if (!ts) continue;

      if (!mostRecent || ts > mostRecent.ts) {
        // CORREÇÃO 32 — removidas as consultas à coleção `usuarios`
        // (por `uid` e por `email`). Nenhum código deste repositório
        // ESCREVE em `usuarios` (grep em `src/` e `functions/` em
        // 21/12/2026: só estas duas leituras e comentários em
        // `functions/index.js` dizendo que ela nunca é apagada), então
        // as consultas sempre erravam — 1 `getDoc` + 1 query por
        // membro com `ultimoAcesso`, sem nunca devolver um nome. O
        // nome agora vem só do doc do membro (`nome`/`displayName`/
        // `usuarioNome`) e, como antes, do prefixo do e-mail.
        const name = String(
          memberData.nome || memberData.displayName || memberData.usuarioNome || ""
        ).trim();
        const email = String(memberData.email || "").trim();

        mostRecent = {
          ts,
          name: name || (email ? email.split("@")[0] : "") || "Membro",
        };
      }
    }

    return mostRecent;
  } catch (e) {
    console.log("Erro ao buscar último acesso:", e);
    return null;
  }
}