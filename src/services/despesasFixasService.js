// src/services/despesasFixasService.js
import { db } from "../firebaseConnection";
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  query,
  where,
} from "firebase/firestore";

const COLECAO = "despesasFixas";
const DIAS_ALERTA_PADRAO = 5;

export function parseValorFixo(input) {
  if (typeof input === "number") {
    return Number.isFinite(input) ? Number(input.toFixed(2)) : 0;
  }
  if (!input) return 0;
  const limpo = String(input)
    .replace(/[^\d,.-]/g, "")
    .replace(/\.(?=\d{3}(?:,|$))/g, "")
    .replace(",", ".");
  const n = Number(limpo);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

export function normalizarDiaVencimento(dia) {
  const n = parseInt(dia, 10);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(31, n));
}

export function inicioDoDiaMs(data = new Date()) {
  const d = new Date(data);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Calcula a próxima data de vencimento a partir de hoje (ou de uma data de referência)
 * com base no dia fixo do mês (1 a 31). Se o dia já passou neste mês, usa o próximo mês.
 */
export function calcularProximoVencimento(diaVencimento, referencia = new Date()) {
  const diaDesejado = normalizarDiaVencimento(diaVencimento);
  const base = new Date(referencia);
  base.setHours(0, 0, 0, 0);

  const criarDataNoMes = (ano, mesIndice) => {
    const ultimoDiaDoMes = new Date(ano, mesIndice + 1, 0).getDate();
    const diaEfetivo = Math.min(diaDesejado, ultimoDiaDoMes);
    const dt = new Date(ano, mesIndice, diaEfetivo);
    dt.setHours(0, 0, 0, 0);
    return dt;
  };

  let alvo = criarDataNoMes(base.getFullYear(), base.getMonth());
  if (alvo.getTime() < base.getTime()) {
    alvo = criarDataNoMes(base.getFullYear(), base.getMonth() + 1);
  }
  return alvo;
}

export function calcularDiasAteVencimento(dataVencimento, referencia = new Date()) {
  const hojeMs = inicioDoDiaMs(referencia);
  const alvoMs = inicioDoDiaMs(dataVencimento);
  const msPorDia = 1000 * 60 * 60 * 24;
  return Math.round((alvoMs - hojeMs) / msPorDia);
}

export function enriquecerDespesaFixa(docItem, referencia = new Date()) {
  const diaVencimento = normalizarDiaVencimento(docItem?.diaVencimento);
  const proximoVencimentoDate = calcularProximoVencimento(
    diaVencimento,
    referencia
  );
  const diasRestantes = calcularDiasAteVencimento(
    proximoVencimentoDate,
    referencia
  );

  return {
    ...docItem,
    nome: String(docItem?.nome || "").trim(),
    valorFixo: parseValorFixo(docItem?.valorFixo),
    diaVencimento,
    categoriaBem: docItem?.categoriaBem === "duravel" ? "duravel" : "consumo",
    ministerio: docItem?.ministerio || "",
    observacao: docItem?.observacao || "",
    ativo: docItem?.ativo !== false,
    proximoVencimentoDate,
    proximoVencimentoMs: proximoVencimentoDate.getTime(),
    diasRestantes,
  };
}

export function filtrarAlertasVencimento(
  itens,
  diasLimite = DIAS_ALERTA_PADRAO,
  referencia = new Date()
) {
  return (itens || [])
    .map((item) => enriquecerDespesaFixa(item, referencia))
    .filter(
      (item) =>
        item.ativo &&
        item.diasRestantes >= 0 &&
        item.diasRestantes <= diasLimite
    )
    .sort((a, b) => a.diasRestantes - b.diasRestantes);
}

export async function listarDespesasFixas(igrejaId) {
  if (!igrejaId) return [];
  const q = query(collection(db, COLECAO), where("igrejaId", "==", igrejaId));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => enriquecerDespesaFixa({ id: d.id, ...d.data() }))
    .sort((a, b) => a.diasRestantes - b.diasRestantes);
}

export async function criarDespesaFixa(payload) {
  const agora = Date.now();
  const docData = {
    igrejaId: payload.igrejaId,
    idUsuario: payload.idUsuario || null,
    nome: String(payload.nome || "").trim(),
    valorFixo: parseValorFixo(payload.valorFixo),
    diaVencimento: normalizarDiaVencimento(payload.diaVencimento),
    categoriaBem: payload.categoriaBem === "duravel" ? "duravel" : "consumo",
    ministerio: payload.ministerio || "",
    observacao: String(payload.observacao || "").trim(),
    ativo: payload.ativo !== false,
    createdAt: agora,
    updatedAt: agora,
  };
  const ref = await addDoc(collection(db, COLECAO), docData);
  return enriquecerDespesaFixa({ id: ref.id, ...docData });
}

export async function atualizarDespesaFixa(id, payload) {
  const dadosAtualizados = {
    ...(payload.nome !== undefined ? { nome: String(payload.nome).trim() } : {}),
    ...(payload.valorFixo !== undefined
      ? { valorFixo: parseValorFixo(payload.valorFixo) }
      : {}),
    ...(payload.diaVencimento !== undefined
      ? { diaVencimento: normalizarDiaVencimento(payload.diaVencimento) }
      : {}),
    ...(payload.categoriaBem !== undefined
      ? {
          categoriaBem:
            payload.categoriaBem === "duravel" ? "duravel" : "consumo",
        }
      : {}),
    ...(payload.ministerio !== undefined
      ? { ministerio: payload.ministerio || "" }
      : {}),
    ...(payload.observacao !== undefined
      ? { observacao: String(payload.observacao).trim() }
      : {}),
    ...(payload.ativo !== undefined ? { ativo: Boolean(payload.ativo) } : {}),
    updatedAt: Date.now(),
  };

  await updateDoc(doc(db, COLECAO, id), dadosAtualizados);
}

export async function excluirDespesaFixa(id) {
  await deleteDoc(doc(db, COLECAO, id));
}