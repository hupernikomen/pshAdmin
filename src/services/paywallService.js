/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Gerencia a cobrança Pix de R$ 1,00 para 15 dias de geração de relatórios
 * e a atualização do prazo de liberação no Firestore.
 */
import { doc, updateDoc } from "firebase/firestore";
import { db } from "../firebaseConnection";
import { PLAN_CONFIG } from "../constants/appConfig";
import { gerarPagamentoPix, verificarStatusPagamento } from "./mercadoPagoService";

const MS_POR_DIA = 24 * 60 * 60 * 1000;

export function calcularNovaExpiracaoRelatorio(_igreja, agoraMs = Date.now()) {
  return Number(agoraMs) + PLAN_CONFIG.DIAS_LIBERACAO_RELATORIO * MS_POR_DIA;
}

export async function processarAssinaturaPix({
  emailUsuario,
  nomeIgreja,
  igrejaId,
  accessToken = "",
}) {
  return await gerarPagamentoPix({
    plano: "RELATORIO_15_DIAS",
    valor: PLAN_CONFIG.VALOR_RELATORIO_PIX,
    emailUsuario,
    nomeIgreja,
    igrejaId,
    accessToken,
  });
}

export async function checarStatusPagamentoPix(paymentId, accessToken = "") {
  return await verificarStatusPagamento(paymentId, accessToken);
}

export async function salvarLiberacaoRelatorioNaIgreja(
  igrejaId,
  igrejaAtual,
  agoraMs = Date.now()
) {
  const novaExpiracao = calcularNovaExpiracaoRelatorio(igrejaAtual, agoraMs);
  if (!igrejaId) return novaExpiracao;

  try {
    const igrejaRef = doc(db, "igrejas", igrejaId);
    await updateDoc(igrejaRef, {
      relatorioExpiraEm: novaExpiracao,
      ultimoPagamentoRelatorioEm: agoraMs,
      valorUltimoPagamentoRelatorio: PLAN_CONFIG.VALOR_RELATORIO_PIX,
      updatedAt: agoraMs,
    });
  } catch (e) {
    console.log("Erro ao salvar liberação de relatório no Firestore:", e);
    throw e;
  }

  return novaExpiracao;
}