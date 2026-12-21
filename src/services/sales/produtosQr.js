// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/sales_srv.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `sales_srv.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  where,
} from "firebase/firestore";
import { db } from "../../firebaseConnection";

export async function listarProdutosQr(igrejaId) {
  if (!igrejaId) return [];
  const q = query(
    collection(db, "produtosQr"),
    where("igrejaId", "==", igrejaId),
    limit(100)
  );
  const snap = await getDocs(q);
  const itens = snap.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  }));
  return itens.sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0));
}

export async function criarProdutoQr({
  igrejaId,
  igrejaNome = "",
  qrId = "",
  nome,
  preco,
}) {
  const nomeLimpo = String(nome || "").trim();
  const precoNum = Number(preco);

  if (!igrejaId) {
    throw new Error("Igreja do acesso QR não identificada.");
  }
  if (!nomeLimpo) {
    throw new Error("Informe o nome do produto.");
  }
  if (!Number.isFinite(precoNum) || precoNum <= 0) {
    throw new Error("Informe um preço válido maior que zero.");
  }

  const agora = Date.now();
  const docRef = await addDoc(collection(db, "produtosQr"), {
    igrejaId,
    igrejaNome,
    qrId,
    nome: nomeLimpo,
    preco: Number(precoNum.toFixed(2)),
    ativo: true,
    criadoEm: agora,
  });

  return {
    id: docRef.id,
    igrejaId,
    igrejaNome,
    qrId,
    nome: nomeLimpo,
    preco: Number(precoNum.toFixed(2)),
    ativo: true,
    criadoEm: agora,
  };
}

export async function excluirProdutoQr(produtoId) {
  if (!produtoId) return;
  await deleteDoc(doc(db, "produtosQr", produtoId));
}
