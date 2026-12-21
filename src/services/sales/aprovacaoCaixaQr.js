// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/sales_srv.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `sales_srv.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.

import {
  collection,
  doc,
  getDoc,
  runTransaction,
} from "firebase/firestore";
import { db } from "../../firebaseConnection";
import { tsDoDia } from "../../utils/financeiro";
import { arred } from "../../utils/money";
import { STATUS_CAIXA_AGUARDANDO_APROVACAO } from "./caixaQrConstantes";

async function resolverNomeCaixaLiberacaoQr(caixa) {
  if (caixa?.qrId) {
    try {
      const acessoSnap = await getDoc(doc(db, "acessosQr", caixa.qrId));
      if (acessoSnap.exists()) {
        const dadosAcesso = acessoSnap.data() || {};
        const nomeLiberacao = String(
          dadosAcesso.nomeCaixa || dadosAcesso.titulo || ""
        ).trim();
        if (nomeLiberacao) return nomeLiberacao;
      }
    } catch {}
  }

  return String(caixa?.nomeCaixa || caixa?.titulo || caixa?.id || "").trim();
}

export async function aprovarOuRejeitarCaixaQr({
  caixa,
  acao = "confirmar",
  userId = null,
}) {
  if (!caixa?.id || !caixa?.igrejaId) {
    throw new Error("Caixa inválido para aprovação.");
  }

  const agora = Date.now();
  const caixaRef = doc(db, "caixasQr", caixa.id);

  if (acao === "rejeitar") {
    // CORREÇÃO 7 — a rejeição verifica o status dentro da transação:
    // um caixa já aprovado não pode mais ser excluído, e rejeitar um
    // caixa que já foi excluído não dá erro (idempotente).
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(caixaRef);
      if (!snap.exists()) {
        return { status: "rejeitado", totalConfirmado: 0, qtdDepois: 0 };
      }
      if (snap.data()?.status === "aprovado") {
        throw new Error("Caixa já aprovado e lançado no financeiro.");
      }
      tx.delete(caixaRef);
      return { status: "rejeitado", totalConfirmado: 0, qtdDepois: 0 };
    });
  }

  const dataHoje = new Date(agora);
  const dataHojeTs = tsDoDia(dataHoje);
  const dataPrazo30Dias = new Date(
    dataHoje.getFullYear(),
    dataHoje.getMonth(),
    dataHoje.getDate() + PRAZO_DEPOIS_DIAS
  );
  const dataPrazo30DiasTs = tsDoDia(dataPrazo30Dias);

  // Nome resolvido ANTES da transação (lê `acessosQr`, fora dela).
  const nomeRefCaixa = await resolverNomeCaixaLiberacaoQr(caixa);

  // CORREÇÃO 7 — a aprovação inteira (lançamento de entrada, contas
  // "A receber" e marcação do caixa como aprovado) acontece numa única
  // transação, lendo o status atual do caixa dentro dela: aprovar o
  // mesmo caixa duas vezes não duplica os lançamentos — a segunda
  // chamada só devolve o resultado da primeira, sem escrever nada.
  return await runTransaction(db, async (tx) => {
    const snap = await tx.get(caixaRef);
    if (!snap.exists()) {
      throw new Error("Caixa não encontrado para aprovação.");
    }

    const dados = snap.data() || {};

    if (dados.status === "aprovado") {
      const totalJa = arred(
        arred(dados.totalEspecie) + arred(dados.totalPix)
      );
      const qtdDepoisJa = (
        Array.isArray(dados.lancamentosDepois) ? dados.lancamentosDepois : []
      ).filter((l) => arred(l?.total) > 0).length;
      return {
        status: "aprovado",
        totalConfirmado: totalJa,
        qtdDepois: qtdDepoisJa,
        jaAprovado: true,
      };
    }

    if (dados.status !== STATUS_CAIXA_AGUARDANDO_APROVACAO) {
      throw new Error("Caixa não está aguardando aprovação.");
    }

    // Totais lidos do documento atualizado do banco, não do objeto
    // recebido (que pode estar desatualizado).
    const totalEspecie = arred(dados.totalEspecie);
    const totalPix = arred(dados.totalPix);
    const totalConfirmado = arred(totalEspecie + totalPix);
    const lancamentosDepois = Array.isArray(dados.lancamentosDepois)
      ? dados.lancamentosDepois
      : [];

    if (totalConfirmado > 0) {
      const detalhesForma = [
        totalEspecie > 0
          ? `Espécie ${totalEspecie.toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            })}`
          : null,
        totalPix > 0
          ? `PIX ${totalPix.toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            })}`
          : null,
      ]
        .filter(Boolean)
        .join(" + ");

      tx.set(doc(collection(db, "registros")), {
        igrejaId: dados.igrejaId || caixa.igrejaId,
        idUsuario: userId,
        tipoMovimento: "entrada",
        tipo: "Vendas",
        descricao: `Fechamento de ${nomeRefCaixa}`,
        observacao: `${detalhesForma}`,
        valorTotal: totalConfirmado,
        valorRecebidoTotal: totalConfirmado,
        valoresRecebidos: [
          {
            id: `cx_${caixa.id}_${agora}`,
            valor: totalConfirmado,
            data: dataHojeTs,
          },
        ],
        status: "quitada",
        origemCaixaQrId: caixa.id,
        data: dataHojeTs,
        reg: agora,
        createdAt: agora,
      });
    }

    let qtdDepoisCriados = 0;
    for (let idx = 0; idx < lancamentosDepois.length; idx++) {
      const lanc = lancamentosDepois[idx] || {};
      const valorLanc = arred(lanc.total);
      if (valorLanc <= 0) continue;

      const comprador = String(lanc.nomeComprador || "Comprador").trim();
      const resumoItens =
        Array.isArray(lanc.itens) && lanc.itens.length > 0
          ? lanc.itens.map((it) => `${it.quantidade || 1}x ${it.nome}`).join(", ")
          : "Venda caixa QR";

      const tsItem = agora + idx + 1;
      tx.set(doc(collection(db, "registros")), {
        igrejaId: dados.igrejaId || caixa.igrejaId,
        idUsuario: userId,
        tipoMovimento: "entrada",
        tipo: "A receber",
        descricao: `${comprador} · ${resumoItens}`,
        nomeComprador: comprador,
        valorTotal: valorLanc,
        valorRecebidoTotal: 0,
        valoresRecebidos: [],
        status: "aberta",
        origemCaixaQrId: caixa.id,
        origemLancamentoId: lanc.id || null,
        data: dataPrazo30DiasTs,
        reg: tsItem,
        createdAt: tsItem,
      });
      qtdDepoisCriados += 1;
    }

    tx.update(caixaRef, {
      status: "aprovado",
      aprovadoEm: agora,
      aprovadoPor: userId,
      atualizadoEm: agora,
    });

    return {
      status: "aprovado",
      totalConfirmado,
      qtdDepois: qtdDepoisCriados,
    };
  });
}
