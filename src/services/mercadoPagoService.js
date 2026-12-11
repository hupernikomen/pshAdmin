// src/services/mercadoPagoService.js
import { PLAN_CONFIG } from "../constants/appConfig";

// Defina a URL do seu backend/Cloud Function (ex.: via env/config) para manter o access token seguro no servidor.
const BACKEND_PAGAMENTO_URL =
  process.env.EXPO_PUBLIC_MP_BACKEND_URL ||
  process.env.MP_BACKEND_URL ||
  "";

export async function gerarPagamentoPix({
  plano = "RELATORIO_15_DIAS",
  valor = PLAN_CONFIG.VALOR_RELATORIO_PIX,
  emailUsuario,
  nomeIgreja,
  igrejaId,
}) {
  if (!BACKEND_PAGAMENTO_URL) {
    return {
      sucesso: false,
      erro: "Serviço de pagamento não configurado no servidor.",
    };
  }

  const endpointCriarPix = `${BACKEND_PAGAMENTO_URL.replace(/\/+$/, "")}/criar-pix`;

  try {
    const response = await fetch(endpointCriarPix, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        transaction_amount: Number(valor),
        description: `Relatórios (15 dias) - ${nomeIgreja || "Igreja"}`,
        email: emailUsuario || "tesoureiro@apptig.com",
        external_reference: igrejaId || "",
        metadata: {
          igreja_id: igrejaId || "",
          plano,
          dias_liberados: PLAN_CONFIG.DIAS_LIBERACAO_RELATORIO,
        },
      }),
    });

    const data = await response.json();

    if (response.ok && data?.paymentId && data?.qrCode) {
      return {
        sucesso: true,
        paymentId: data.paymentId,
        qrCode: data.qrCode,
        qrCodeBase64: data.qrCodeBase64 || null,
        status: data.status || "pending",
      };
    }

    return {
      sucesso: false,
      erro: data?.erro || data?.message || "Erro ao gerar cobrança Pix.",
    };
  } catch (error) {
    console.error("Erro na requisição Pix ao backend:", error);
    return {
      sucesso: false,
      erro: "Não foi possível conectar ao serviço de pagamento.",
    };
  }
}

export async function verificarStatusPagamento(paymentId) {
  if (!BACKEND_PAGAMENTO_URL || !paymentId) {
    return { aprovado: false, status: "unconfigured" };
  }

  const endpointStatus = `${BACKEND_PAGAMENTO_URL.replace(
    /\/+$/,
    ""
  )}/status-pix/${encodeURIComponent(paymentId)}`;

  try {
    const response = await fetch(endpointStatus, {
      method: "GET",
    });

    const data = await response.json();

    return {
      status: data?.status || "pending",
      aprovado: Boolean(data?.aprovado) || data?.status === "approved",
    };
  } catch (error) {
    console.error("Erro ao verificar status do pagamento:", error);
    return { aprovado: false, status: "error" };
  }
}