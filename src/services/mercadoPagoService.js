// src/services/mercadoPagoService.js
//
// CORREÇÃO 4 — URL do backend sem variável de ambiente Expo
// ----------------------------------------------------------
// ANTES: a URL do backend vinha de `process.env.EXPO_PUBLIC_MP_BACKEND_URL`
// ou `process.env.MP_BACKEND_URL`. Num app React Native CLI (não Expo),
// `process.env` não existe em runtime — a URL ficava vazia e toda
// tentativa de gerar o Pix devolvia "Serviço de pagamento não configurado
// no servidor."
//
// DEPOIS: a URL vem da constante `BACKEND_PAGAMENTO_URL` de
// `src/constants/appConfig.js` — o mesmo lugar onde já vivem as outras
// configurações do app. Depois de publicar as funções, cole lá a URL da
// Cloud Function `mercadoPagoPagamentos` (console do Firebase → Functions).
// Nenhum segredo vai para o app: o Access Token fica só no servidor.
//
// O formato das chamadas não mudou: o backend expõe
//   POST {BACKEND_PAGAMENTO_URL}/criar-pix
//   GET  {BACKEND_PAGAMENTO_URL}/status-pix/{paymentId}
// e devolve { paymentId, qrCode, qrCodeBase64, status } e
// { status, aprovado }, respectivamente.
import { PLAN_CONFIG, BACKEND_PAGAMENTO_URL } from "../constants/appConfig";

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
