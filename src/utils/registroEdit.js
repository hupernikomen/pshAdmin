// src/utils/registroEdit.js
//
// CORREÇÕES 6 e 12 — Regras de edição de registro, num único lugar.
// -----------------------------------------------------------------
// ANTES (correção 6): `EditarRegistro.js` importava um limite que
// nunca existiu aqui — a trava de tempo não bloqueava nada.
// ANTES (correção 12): o prazo de edição estava em quatro valores
// diferentes: 72h numa constante local de Transactions.js, 48h no
// `PLAN_CONFIG.TEMPO_EDICAO_RG`, 24h no fallback daqui e 24h nas
// mensagens da tela.
//
// DEPOIS: este arquivo é a ÚNICA fonte das regras de edição:
//   - prazo de tempo: só `PLAN_CONFIG.TEMPO_EDICAO_RG` (48 horas).
//     Para mudar o prazo, altere só o appConfig.
//   - últimos registros editáveis: só
//     `PLAN_CONFIG.ULTIMOS_REGISTROS_EDITAVEIS` (3 registros).
//     Para mudar a quantidade, altere só o appConfig.
//   - `podeEditarRegistro()` é a única trava de tempo, usada pela
//     tela de edição e pela lista (Transactions.js).
//   - `obterIdsUltimosEditaveis()` / `estaEntreUltimosEditaveis()`
//     são a única regra dos "últimos N registros", usadas pela lista
//     (para mostrar o botão Editar) e pela tela de edição (defesa em
//     profundidade, caso abram a tela direto com qualquer id).
//
// As mensagens das telas usam `getPrazoEdicaoHoras()` e
// `getQuantidadeUltimosEditaveis()`, então acompanham o appConfig
// automaticamente.
import { PLAN_CONFIG } from "../constants/appConfig";

const MS_POR_HORA = 60 * 60 * 1000;

// Valores de segurança caso o appConfig não defina nada. Repetem
// exatamente os valores do appConfig (48h e 3 registros) — não são
// uma segunda fonte, só um fallback para não deixar a regra sem valor.
const PRAZO_EDICAO_PADRAO_MS = 48 * MS_POR_HORA;
const ULTIMOS_EDITAVEIS_PADRAO = 3;

// Prazo único de edição, em milissegundos. Fonte: appConfig.
export function getLimiteEdicaoMs() {
  return PLAN_CONFIG?.TEMPO_EDICAO_RG || PRAZO_EDICAO_PADRAO_MS;
}

// Prazo único de edição, em horas (usado nas mensagens para o usuário).
export function getPrazoEdicaoHoras() {
  return Math.round(getLimiteEdicaoMs() / MS_POR_HORA);
}

// Quantidade única de últimos registros editáveis. Fonte: appConfig.
export function getQuantidadeUltimosEditaveis() {
  const qtd = PLAN_CONFIG?.ULTIMOS_REGISTROS_EDITAVEIS;
  return Number.isFinite(qtd) && qtd > 0
    ? Math.floor(qtd)
    : ULTIMOS_EDITAVEIS_PADRAO;
}

// Converte número, Timestamp do Firestore, Date ou string em ms.
// (Number() direto num Timestamp dá NaN — por isso existe este helper.)
export function converterTimestampParaMs(raw) {
  if (!raw && raw !== 0) return 0;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (typeof raw?.toMillis === "function") return raw.toMillis() || 0;
  if (typeof raw?.seconds === "number") {
    return raw.seconds * 1000 + Math.floor((raw.nanoseconds || 0) / 1e6);
  }
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? 0 : raw.getTime();
  }
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

// Timestamp de referência do registro (criação; a data do lançamento
// só entra como último recurso). Mesma ordem de campos usada pela
// lista do histórico (Transactions.js).
export function extrairTimestampRegistro(item) {
  const candidatosRegistro = [
    item?.criadoEm,
    item?.createdAt,
    item?.registradoEm,
    item?.dataRegistro,
    item?.timestamp,
    item?.dataHora,
    item?.raw?.criadoEm,
    item?.raw?.createdAt,
    item?.raw?.registradoEm,
    item?.raw?.dataRegistro,
    item?.raw?.timestamp,
    item?.raw?.dataHora,
  ];

  for (const raw of candidatosRegistro) {
    const ms = converterTimestampParaMs(raw);
    if (ms > 0) return ms;
  }

  return converterTimestampParaMs(item?.data);
}

// Um movimento de caixinha (ou informativo) não é um registro editável.
export function ehMovimentoCaixinha(item) {
  return (
    item?.tipoMovimento === "caixinha" ||
    item?.tipoMovimento === "informativo" ||
    item?.tipoRegistro === "caixinha" ||
    !!item?.isCaixinha
  );
}

// ÚNICA trava de tempo: o registro só pode ser editado/excluído
// dentro do prazo (48h) contado da criação.
export function podeEditarRegistro(item) {
  const tsCriacao = extrairTimestampRegistro(item);
  if (!tsCriacao) return false;
  const decorridoMs = Date.now() - tsCriacao;
  return decorridoMs >= 0 && decorridoMs <= getLimiteEdicaoMs();
}

export function tempoRestanteEdicao(item) {
  const tsCriacao = extrairTimestampRegistro(item);
  if (!tsCriacao) return 0;
  return Math.max(0, tsCriacao + getLimiteEdicaoMs() - Date.now());
}

// Ids dos N registros não-caixinha mais recentes de `linhas`
// (lista já ordenada da mais recente para a mais antiga, como no
// histórico). Um mesmo registro pode aparecer em várias linhas
// (pagamentos/parcelas), mas conta uma única vez: o que vale é o
// id do registro, não a linha.
export function obterIdsUltimosEditaveis(
  linhas,
  quantidade = getQuantidadeUltimosEditaveis()
) {
  const qtd =
    Number.isFinite(quantidade) && quantidade > 0
      ? Math.floor(quantidade)
      : getQuantidadeUltimosEditaveis();
  const ids = new Set();
  [...(linhas || [])]
    .sort(
      (a, b) => extrairTimestampRegistro(b) - extrairTimestampRegistro(a)
    )
    .forEach((linha) => {
      if (ids.size >= qtd) return;
      if (ehMovimentoCaixinha(linha)) return;
      const idLinha = linha?.id ?? linha?.rowId;
      if (idLinha) ids.add(idLinha);
    });
  return ids;
}

// O registro está entre os N últimos registros editáveis?
export function estaEntreUltimosEditaveis(
  registroId,
  linhas,
  quantidade = getQuantidadeUltimosEditaveis()
) {
  if (!registroId) return false;
  return obterIdsUltimosEditaveis(linhas, quantidade).has(registroId);
}
