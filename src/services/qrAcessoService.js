// // src/services/qrAcessoService.js
// import AsyncStorage from "@react-native-async-storage/async-storage";
// import {
//   addDoc,
//   collection,
//   doc,
//   getDoc,
//   getDocs,
//   query,
//   serverTimestamp,
//   updateDoc,
//   where,
// } from "firebase/firestore";
// import { db } from "../firebaseConnection";

// const CHAVE_SESSAO_QR = "@tig_sessao_qr_v1";
// const DURACAO_12H_MS = 12 * 60 * 60 * 1000;
// const COLECAO_QR = "acessosQr";
// const COLECAO_REGISTROS_QR = "registrosQr";

// export async function criarQrAcesso12h({
//   igrejaId,
//   igrejaNome,
//   criadoPorUid,
//   criadoPorNome,
//   rota = "PaginaQr",
//   titulo = "Acesso restrito",
// }) {
//   if (!igrejaId) throw new Error("Igreja não selecionada.");

//   const agora = Date.now();
//   const expiraEm = agora + DURACAO_12H_MS;

//   const ref = await addDoc(collection(db, COLECAO_QR), {
//     igrejaId,
//     igrejaNome: igrejaNome || "Igreja",
//     rota,
//     titulo,
//     ativo: true,
//     criadoPorUid: criadoPorUid || null,
//     criadoPorNome: criadoPorNome || "Tesouraria",
//     criadoEm: agora,
//     expiraEm,
//     criadoEmServer: serverTimestamp(),
//   });

//   const payloadQr = JSON.stringify({
//     v: 1,
//     qrId: ref.id,
//     igrejaId,
//     rota,
//   });

//   return {
//     qrId: ref.id,
//     payloadQr,
//     expiraEm,
//   };
// }

// export async function revogarQrAcesso(qrId) {
//   if (!qrId) return;
//   await updateDoc(doc(db, COLECAO_QR, qrId), {
//     ativo: false,
//     revogadoEm: Date.now(),
//   });
// }

// export async function validarECriarSessaoQr(rawQrValue) {
//   let dadosQr = null;
//   try {
//     dadosQr = typeof rawQrValue === "string" ? JSON.parse(rawQrValue) : rawQrValue;
//   } catch {
//     throw new Error("QR Code inválido.");
//   }

//   const qrId = dadosQr?.qrId;
//   if (!qrId) {
//     throw new Error("QR Code sem identificação de acesso.");
//   }

//   const snap = await getDoc(doc(db, COLECAO_QR, qrId));
//   if (!snap.exists()) {
//     throw new Error("Acesso por QR Code não encontrado.");
//   }

//   const docData = snap.data() || {};
//   const agora = Date.now();

//   if (docData.ativo === false) {
//     throw new Error("Este QR Code foi desativado.");
//   }

//   const expiraQr = Number(docData.expiraEm) || 0;
//   if (!expiraQr || agora >= expiraQr) {
//     throw new Error("Este QR Code expirou (validade de 12h encerrada).");
//   }

//   const sessao = {
//     qrId,
//     igrejaId: docData.igrejaId,
//     igrejaNome: docData.igrejaNome || "Igreja",
//     rota: docData.rota || "PaginaQr",
//     titulo: docData.titulo || "Acesso restrito",
//     iniciadoEm: agora,
//     expiraEm: Math.min(expiraQr, agora + DURACAO_12H_MS),
//   };

//   await AsyncStorage.setItem(CHAVE_SESSAO_QR, JSON.stringify(sessao));
//   return sessao;
// }

// export async function obterSessaoQrAtiva() {
//   try {
//     const raw = await AsyncStorage.getItem(CHAVE_SESSAO_QR);
//     if (!raw) return null;

//     const sessao = JSON.parse(raw);
//     if (!sessao?.qrId || !sessao?.igrejaId) {
//       await limparSessaoQr();
//       return null;
//     }

//     if (Date.now() >= Number(sessao.expiraEm || 0)) {
//       await limparSessaoQr();
//       return null;
//     }

//     // Confere no Firestore se o QR ainda está ativo
//     const snap = await getDoc(doc(db, COLECAO_QR, sessao.qrId));
//     if (!snap.exists()) {
//       await limparSessaoQr();
//       return null;
//     }

//     const docData = snap.data() || {};
//     if (docData.ativo === false || Date.now() >= Number(docData.expiraEm || 0)) {
//       await limparSessaoQr();
//       return null;
//     }

//     return sessao;
//   } catch {
//     return null;
//   }
// }

// export async function limparSessaoQr() {
//   await AsyncStorage.removeItem(CHAVE_SESSAO_QR);
// }

// export async function salvarRegistroQr({ igrejaId, qrId, descricao, valor }) {
//   if (!igrejaId || !qrId) {
//     throw new Error("Sessão QR inválida para salvar registro.");
//   }

//   const registro = {
//     igrejaId,
//     qrId,
//     descricao: String(descricao || "").trim(),
//     valor: Number(valor) || 0,
//     criadoEm: Date.now(),
//     criadoEmServer: serverTimestamp(),
//   };

//   const docRef = await addDoc(collection(db, COLECAO_REGISTROS_QR), registro);
//   return { id: docRef.id, ...registro };
// }

// export async function listarRegistrosQr({ igrejaId, qrId }) {
//   if (!igrejaId || !qrId) return [];

//   const q = query(
//     collection(db, COLECAO_REGISTROS_QR),
//     where("igrejaId", "==", igrejaId),
//     where("qrId", "==", qrId)
//   );

//   const snap = await getDocs(q);
//   return snap.docs
//     .map((d) => ({ id: d.id, ...d.data() }))
//     .sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0));
// }