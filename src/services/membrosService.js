/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para a gestão de membros da igreja:
 * - Listagem de membros vinculados à igreja ativa.
 * - Cadastro de novos membros por e-mail e atribuição de papéis (Admin, Tesoureiro, Leitura).
 * - Atualização de papéis e remoção de membros.
 * - Sincronização e consulta do último acesso dos membros.
 */
import {
  collection,
  addDoc,
  getDoc,
  getDocs,
  doc,
  updateDoc,
  deleteDoc,
  query,
  where,
} from "firebase/firestore";
import { db } from "../firebaseConnection";

export async function buscarMembrosDaIgreja(igrejaId) {
  if (!igrejaId) return [];
  const q = query(
    collection(db, "membros"),
    where("igrejaId", "==", igrejaId)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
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
    papel: papel || "tesoureiro",
    createdAt: Date.now(),
  };

  const ref = await addDoc(collection(db, "membros"), payload);
  return { id: ref.id, ...payload };
}

export async function alterarPapelMembroFirestore(membroId, novoPapel) {
  if (!membroId) throw new Error("ID de membro inválido.");
  const ref = doc(db, "membros", membroId);
  await updateDoc(ref, {
    papel: novoPapel,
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
    const qMembros = query(
      collection(db, "membros"),
      where("igrejaId", "==", igrejaId)
    );
    const snap = await getDocs(qMembros);
    const emailUser = String(email || "").trim().toLowerCase();

    const docMembro = snap.docs.find((d) => {
      const data = d.data() || {};
      const uidMembro = String(data.uid || data.userId || "").trim();
      const emailMembro = String(data.email || "").trim().toLowerCase();
      return (
        (uidMembro && uidMembro === userId) ||
        (emailUser && emailMembro === emailUser)
      );
    });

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
        let nome = String(
          data.nome || data.displayName || data.usuarioNome || ""
        ).trim();
        const uid = String(data.uid || data.userId || "").trim();
        const email = String(data.email || "").trim();

        if (!nome && uid) {
          try {
            const uSnap = await getDoc(doc(db, "usuarios", uid));
            if (uSnap.exists()) {
              const uData = uSnap.data() || {};
              nome = String(
                uData.nome || uData.displayName || uData.name || ""
              ).trim();
            }
          } catch {}
        }

        if (!nome && email) {
          try {
            const qUsers = query(
              collection(db, "usuarios"),
              where("email", "==", email)
            );
            const uQuery = await getDocs(qUsers);
            if (!uQuery.empty) {
              const uData = uQuery.docs[0].data() || {};
              nome = String(
                uData.nome || uData.displayName || uData.name || ""
              ).trim();
            }
          } catch {}
        }

        if (!nome && email) {
          nome = email.split("@")[0];
        }

        maisRecente = {
          ts,
          nome: nome || "Membro",
        };
      }
    }

    return maisRecente;
  } catch (e) {
    console.log("Erro ao buscar último acesso:", e);
    return null;
  }
}