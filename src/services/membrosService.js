/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para a gestão de membros da igreja:
 * - Listagem de membros vinculados à igreja ativa.
 * - Cadastro de novos membros por e-mail e atribuição de papéis (Admin, Tesoureiro, Leitura).
 * - Atualização de papéis e remoção de membros.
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