import { db } from "../firebaseConnection";
import { normalizarTexto as normalizarTextoBase } from "../utils/text";
import { parseNumero } from "../utils/financeiro";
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

// CORREÇÃO 24 — parser único de valor monetário: delega a `parseNumero`
// (`src/utils/financeiro.js`). O nome exportado é mantido para não tocar
// nos chamadores (`DespesasFixas.js`, `criar/atualizarDespesaFixa` e
// `enriquecerDespesaFixa` aqui mesmo).
// Diferenças de comportamento corrigidas pela unificação:
// - "1.234.567,89" e "1.234.56" devolviam 0 (a regex de milhar só removia
//   um ponto); agora devolvem 1234567.89 e 123456.
// - "R$ 1.234,56" e "1 234,56" eram aceitos (a limpeza removia "R$" e
//   espaços) e agora devolvem 0 — nenhum chamador passa esse formato:
//   o campo é `decimal-pad` sem máscara, o pré-preenchimento é número
//   puro (`String(valor).replace(".", ",")`) e o Firestore guarda número.
export function parseValorFixo(input) {
  return parseNumero(input);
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

// Correção 23: delega ao `normalizarTexto` único (utils/text.js).
// O `texto || ""` preserva o comportamento exato desta função para
// entradas falsy não-string (ex.: 0 virava "" aqui, enquanto o
// canônico com `??` devolveria "0"); para strings/undefined/null
// o resultado é idêntico.
function normalizarTexto(texto) {
  return normalizarTextoBase(texto || "");
}

function extrairDatasPagamentosSaida(item) {
  if (!item || item.tipoMovimento !== "saida") return [];

  const datas = [];
  const pagosArr = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
  for (const p of pagosArr) {
    const val = Number(p?.valor) || 0;
    const ts = Number(p?.data || p?.pagoEm || p?.dataPagamento || 0);
    if (val > 0 && ts > 0) datas.push(ts);
  }

  if (datas.length > 0) return datas;

  const pagoTotal =
    Number(item.valorPagoTotal) ||
    (item.status === "quitada" || item.status === "paga"
      ? Number(item.valorTotal || item.valor || 0)
      : 0);

  const fallbackTs = Number(
    item.data || item.ultimoPagamentoEm || item.createdAt || item.reg || 0
  );

  if (pagoTotal > 0 && fallbackTs > 0) {
    datas.push(fallbackTs);
  }

  return datas;
}

export function despesaFixaJaPagaNoCiclo(
  docItem,
  vencimentoAlvo,
  dadosFinancas = []
) {
  if (!docItem || !vencimentoAlvo || !Array.isArray(dadosFinancas)) {
    return false;
  }

  const alvoDate = new Date(vencimentoAlvo);
  if (Number.isNaN(alvoDate.getTime())) return false;

  const alvoAno = alvoDate.getFullYear();
  const alvoMes = alvoDate.getMonth();
  const nomeFixaNorm = normalizarTexto(docItem.nome);
  const fixaId = docItem.id ? String(docItem.id) : null;

  return dadosFinancas.some((lancamento) => {
    if (!lancamento || lancamento.tipoMovimento !== "saida") return false;

    const batePorId =
      Boolean(fixaId) &&
      (String(lancamento.despesaFixaId || "") === fixaId ||
        String(lancamento.origemContaId || "") === fixaId);

    const descLancNorm = normalizarTexto(
      lancamento.descricao || lancamento.nome || ""
    );
    const batePorDescricao =
      Boolean(nomeFixaNorm) &&
      descLancNorm.length > 0 &&
      descLancNorm === nomeFixaNorm;

    if (!batePorId && !batePorDescricao) return false;

    const datasPag = extrairDatasPagamentosSaida(lancamento);
    if (datasPag.length === 0) return false;

    return datasPag.some((ts) => {
      const dtPag = new Date(Number(ts));
      if (Number.isNaN(dtPag.getTime())) return false;
      return (
        dtPag.getFullYear() === alvoAno && dtPag.getMonth() === alvoMes
      );
    });
  });
}

function criarDataNoMes(ano, mesIndice, diaDesejado) {
  const dt = new Date(ano, mesIndice, 1);
  const ultimoDiaDoMes = new Date(
    dt.getFullYear(),
    dt.getMonth() + 1,
    0
  ).getDate();
  const diaEfetivo = Math.min(diaDesejado, ultimoDiaDoMes);
  const resultado = new Date(dt.getFullYear(), dt.getMonth(), diaEfetivo);
  resultado.setHours(0, 0, 0, 0);
  return resultado;
}

export function calcularProximoVencimento(
  diaVencimento,
  referencia = new Date(),
  docItem = null,
  dadosFinancas = []
) {
  const diaDesejado = normalizarDiaVencimento(diaVencimento);
  const base = new Date(referencia);
  base.setHours(0, 0, 0, 0);

  const anoBase = base.getFullYear();
  const mesBase = base.getMonth();

  // Dia menor que hoje -> já passou neste mês, vai para o mês seguinte.
  // Dia maior ou igual a hoje -> começa neste mês.
  let offsetMes = diaDesejado < base.getDate() ? 1 : 0;
  let alvo = criarDataNoMes(anoBase, mesBase + offsetMes, diaDesejado);

  if (alvo.getTime() < base.getTime()) {
    offsetMes += 1;
    alvo = criarDataNoMes(anoBase, mesBase + offsetMes, diaDesejado);
  }

  if (docItem && despesaFixaJaPagaNoCiclo(docItem, alvo, dadosFinancas)) {
    offsetMes += 1;
    alvo = criarDataNoMes(anoBase, mesBase + offsetMes, diaDesejado);
  }

  return alvo;
}

export function calcularDiasAteVencimento(dataVencimento, referencia = new Date()) {
  const hojeMs = inicioDoDiaMs(referencia);
  const alvoMs = inicioDoDiaMs(dataVencimento);
  const msPorDia = 1000 * 60 * 60 * 24;
  return Math.round((alvoMs - hojeMs) / msPorDia);
}

export function enriquecerDespesaFixa(
  docItem,
  referencia = new Date(),
  dadosFinancas = []
) {
  const diaVencimento = normalizarDiaVencimento(docItem?.diaVencimento);
  const proximoVencimentoDate = calcularProximoVencimento(
    diaVencimento,
    referencia,
    docItem,
    dadosFinancas
  );
  const diasRestantes = calcularDiasAteVencimento(
    proximoVencimentoDate,
    referencia
  );

  const valorNum = parseValorFixo(docItem?.valorFixo);
  const valorVariavel =
    typeof docItem?.valorVariavel === "boolean"
      ? docItem.valorVariavel
      : valorNum <= 0;

  const categoriaBem =
    docItem?.categoriaBem === "duravel"
      ? "duravel"
      : docItem?.categoriaBem === "fixa" || docItem?.despesaFixa
      ? "fixa"
      : "consumo";

  return {
    ...docItem,
    nome: String(docItem?.nome || "").trim(),
    valorVariavel,
    valorFixo: valorVariavel ? 0 : valorNum,
    diaVencimento,
    categoriaBem,
    despesaFixa: true,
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
  referencia = new Date(),
  dadosFinancas = []
) {
  return (itens || [])
    .map((item) => enriquecerDespesaFixa(item, referencia, dadosFinancas))
    .filter(
      (item) =>
        item.ativo &&
        item.diasRestantes >= 0 &&
        item.diasRestantes <= diasLimite
    )
    .sort((a, b) => a.diasRestantes - b.diasRestantes);
}

export async function listarDespesasFixas(igrejaId, dadosFinancas = []) {
  if (!igrejaId) return [];
  const q = query(collection(db, COLECAO), where("igrejaId", "==", igrejaId));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) =>
      enriquecerDespesaFixa({ id: d.id, ...d.data() }, new Date(), dadosFinancas)
    )
    .sort((a, b) => a.diasRestantes - b.diasRestantes);
}

export async function criarDespesaFixa(payload) {
  const agora = Date.now();
  const valorVariavel = Boolean(payload.valorVariavel);
  const docData = {
    igrejaId: payload.igrejaId,
    idUsuario: payload.idUsuario || null,
    nome: String(payload.nome || "").trim(),
    valorVariavel,
    valorFixo: valorVariavel ? 0 : parseValorFixo(payload.valorFixo),
    diaVencimento: normalizarDiaVencimento(payload.diaVencimento),
    categoriaBem: payload.categoriaBem === "duravel" ? "duravel" : "fixa",
    despesaFixa: true,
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
  const valorVariavel =
    payload.valorVariavel !== undefined ? Boolean(payload.valorVariavel) : undefined;

  const dadosAtualizados = {
    ...(payload.nome !== undefined ? { nome: String(payload.nome).trim() } : {}),
    ...(valorVariavel !== undefined ? { valorVariavel } : {}),
    ...(payload.valorFixo !== undefined
      ? { valorFixo: valorVariavel ? 0 : parseValorFixo(payload.valorFixo) }
      : {}),
    ...(payload.diaVencimento !== undefined
      ? { diaVencimento: normalizarDiaVencimento(payload.diaVencimento) }
      : {}),
    ...(payload.categoriaBem !== undefined
      ? {
          categoriaBem:
            payload.categoriaBem === "duravel" ? "duravel" : "fixa",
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