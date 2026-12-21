// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/sales_srv.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `sales_srv.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.

import { arred } from "../../utils/money";
import { STATUS_CAIXA_ABERTO } from "./caixaQrConstantes";
import { parsePrecoInput } from "./formatacaoVendas";

export function extrairTimestampRegistro(reg) {
  const raw =
    reg?.criadoEm ||
    reg?.createdAt ||
    reg?.dataHora ||
    reg?.data ||
    reg?.timestamp ||
    null;
  if (!raw) return 0;
  if (typeof raw === "number") return raw;
  if (typeof raw?.toMillis === "function") return raw.toMillis();
  if (typeof raw?.seconds === "number") return raw.seconds * 1000;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatarDataHoraRegistro(reg) {
  const ts = extrairTimestampRegistro(reg);
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function normalizarColecaoLancamento(colecao) {
  if (!colecao) return [];
  if (Array.isArray(colecao)) {
    return colecao.filter((item) => item && typeof item === "object");
  }
  if (typeof colecao === "object") {
    return Object.entries(colecao)
      .map(([id, item]) =>
        item && typeof item === "object" ? { id, ...item } : null
      )
      .filter(Boolean);
  }
  return [];
}

export function extrairValorRegistro(reg) {
  const candidato =
    reg?.total ?? reg?.valor ?? reg?.valorTotal ?? reg?.quantia ?? reg?.preco;
  if (typeof candidato === "number") return candidato;
  if (typeof candidato === "string") {
    return Number(parsePrecoInput(candidato).toFixed(2));
  }
  return 0;
}

export function somarListaLancamentos(colecao) {
  const lista = normalizarColecaoLancamento(colecao);
  const soma = lista.reduce(
    (acc, item) => acc + (extrairValorRegistro(item) || 0),
    0
  );
  return Number(Math.max(0, soma).toFixed(2));
}

export function caixaPossuiLancamentos(docCaixa) {
  if (
    !docCaixa ||
    typeof docCaixa !== "object" ||
    docCaixa.status !== STATUS_CAIXA_ABERTO
  ) {
    return false;
  }
  const especieItens = normalizarColecaoLancamento(docCaixa?.lancamentosEspecie);
  const pixItens = normalizarColecaoLancamento(docCaixa?.lancamentosPix);
  const depoisItens = normalizarColecaoLancamento(docCaixa?.lancamentosDepois);

  if (
    especieItens.length === 0 &&
    pixItens.length === 0 &&
    depoisItens.length === 0
  ) {
    return false;
  }

  const somaTotal =
    somarListaLancamentos(especieItens) +
    somarListaLancamentos(pixItens) +
    somarListaLancamentos(depoisItens);

  return somaTotal > 0;
}

export function caixaPossuiLancamentosParaAprovacao(docCaixa) {
  if (!docCaixa || typeof docCaixa !== "object") return false;
  const especieItens = normalizarColecaoLancamento(docCaixa?.lancamentosEspecie);
  const pixItens = normalizarColecaoLancamento(docCaixa?.lancamentosPix);
  const depoisItens = normalizarColecaoLancamento(docCaixa?.lancamentosDepois);

  const somaItens =
    somarListaLancamentos(especieItens) +
    somarListaLancamentos(pixItens) +
    somarListaLancamentos(depoisItens);
  const totalCampo = arred(docCaixa?.totalGeral);

  return Math.max(somaItens, totalCampo) > 0;
}

export function resumirItensRegistro(reg, forma) {
  if (Array.isArray(reg?.itens) && reg.itens.length > 0) {
    return reg.itens
      .map((entry) => {
        const nome = entry?.produto?.nome || entry?.nome || "Item";
        const qtd = Number(entry?.quantidade || entry?.qtd || 1);
        return qtd > 1 ? `${qtd}x ${nome}` : nome;
      })
      .join(", ");
  }
  if (reg?.descricao) return String(reg.descricao);
  if (reg?.observacao) return String(reg.observacao);
  if (reg?.nome) return String(reg.nome);
  if (forma === "pix") return "Recebimento via PIX";
  if (forma === "depois") return "Conta marcada para Depois";
  return "Recebimento em espécie";
}

export function extrairLancamentosCamposCaixa(docCaixa) {
  if (!caixaPossuiLancamentos(docCaixa)) {
    return [];
  }
  const origens = [
    { campo: "lancamentosEspecie", forma: "especie" },
    { campo: "lancamentosPix", forma: "pix" },
    { campo: "lancamentosDepois", forma: "depois" },
  ];

  const combinados = [];
  for (const { campo, forma } of origens) {
    const lista = normalizarColecaoLancamento(docCaixa?.[campo]);
    lista.forEach((item, idx) => {
      combinados.push({
        ...item,
        __rawItem: item,
        __campoOrigem: campo,
        __indiceOrigem: idx,
        __forma: forma,
        __valor: extrairValorRegistro(item),
        __ts: extrairTimestampRegistro(item),
        __idHistorico: String(
          item?.id || item?.vendaId || item?.codigo || `${campo}_${idx}`
        ),
      });
    });
  }

  return combinados.sort((a, b) => b.__ts - a.__ts);
}

export function removerItemDeColecao(colecao, itemAlvo) {
  const listaAtual = normalizarColecaoLancamento(colecao);
  let novaLista = [];
  let itemRemovido = itemAlvo?.__rawItem || null;

  if (Array.isArray(colecao)) {
    const idxAlvo =
      itemAlvo?.__indiceOrigem != null &&
      itemAlvo.__indiceOrigem >= 0 &&
      itemAlvo.__indiceOrigem < colecao.length
        ? itemAlvo.__indiceOrigem
        : colecao.findIndex(
            (entry) =>
              entry === itemAlvo?.__rawItem ||
              (entry?.id &&
                itemAlvo?.id &&
                String(entry.id) === String(itemAlvo.id))
          );

    if (idxAlvo >= 0) {
      itemRemovido = colecao[idxAlvo];
      novaLista = colecao.filter((_, i) => i !== idxAlvo);
    } else {
      novaLista = colecao.filter(
        (entry) =>
          !(
            entry?.id &&
            itemAlvo?.id &&
            String(entry.id) === String(itemAlvo.id)
          )
      );
    }
  } else if (colecao && typeof colecao === "object") {
    const mapaAtual = { ...colecao };
    const chaveObjeto = Object.keys(mapaAtual).find(
      (k) =>
        k === String(itemAlvo?.id || "") ||
        mapaAtual[k] === itemAlvo?.__rawItem ||
        (mapaAtual[k]?.id &&
          itemAlvo?.id &&
          String(mapaAtual[k].id) === String(itemAlvo.id))
    );
    if (chaveObjeto) {
      itemRemovido = mapaAtual[chaveObjeto];
      delete mapaAtual[chaveObjeto];
    }
    novaLista = mapaAtual;
  } else {
    novaLista = listaAtual.filter(
      (entry) =>
        !(
          entry?.id &&
          itemAlvo?.id &&
          String(entry.id) === String(itemAlvo.id)
        )
    );
  }

  return { novaLista, itemRemovido };
}
