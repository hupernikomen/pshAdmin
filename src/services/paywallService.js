/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para a gestão de assinaturas e Paywall:
 * - Comunicação com o serviço de pagamentos (Pix via Mercado Pago).
 * - Atualização do status da assinatura e datas de expiração no Firestore.
 */
import { doc, updateDoc } from "firebase/firestore";
import { db } from "../firebaseConnection";
import { gerarPagamentoPix, verificarStatusPagamento } from "./mercadoPagoService"; // ou o caminho real do seu utilitário de pagamento
import { calcularDataExpiracao } from "../utils/assinatura";

export async function processarAssinaturaPix({ plano, valor, emailUsuario, nomeIgreja, igrejaId }) {
  return await gerarPagamentoPix({
    plano,
    valor,
    emailUsuario,
    nomeIgreja,
    igrejaId,
  });
}

export async function checarStatusPagamentoPix(paymentId) {
  return await verificarStatusPagamento(paymentId);
}

export async function salvarAssinaturaAtivaNaIgreja(igrejaId, planoEscolhido) {
  const novaExpiracao = calcularDataExpiracao(planoEscolhido);
  if (!igrejaId) return novaExpiracao;

  try {
    const igrejaRef = doc(db, "igrejas", igrejaId);
    await updateDoc(igrejaRef, {
      isPremium: true,
      dataExpiracaoPremium: novaExpiracao,
    });
  } catch (e) {
    console.log("Erro ao salvar assinatura no Firestore:", e);
    throw e;
  }

  return novaExpiracao;
}