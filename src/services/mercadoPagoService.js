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
// DEPOIS: a URL vem da constante `PAYMENT_BACKEND_URL` de
// `src/constants/appConfig.js` — o mesmo lugar onde já vivem as outras
// configurações do app. Depois de publicar as funções, cole lá a URL da
// Cloud Function `mercadoPagoPagamentos` (console do Firebase → Functions).
// Nenhum segredo vai para o app: o Access Token fica só no servidor.
//
// O formato das chamadas não mudou: o backend expõe
//   POST {PAYMENT_BACKEND_URL}/criar-pix
//   GET  {PAYMENT_BACKEND_URL}/status-pix/{paymentId}
// e devolve { paymentId, qrCode, qrCodeBase64, status } e
// { status, aprovado }, respectivamente.
import { PLAN_CONFIG, PAYMENT_BACKEND_URL } from "../constants/appConfig";
import { auth } from "../firebaseConnection";

export async function createPixPayment({
  plan = "RELATORIO_15_DIAS",
  amount = PLAN_CONFIG.PIX_REPORT_AMOUNT,
  userEmail,
  churchName,
  churchId,
}) {
  if (!PAYMENT_BACKEND_URL) {
    return {
      success: false,
      error: "Serviço de pagamento não configurado no servidor.",
    };
  }

  const createPixEndpoint = `${PAYMENT_BACKEND_URL.replace(/\/+$/, "")}/criar-pix`;

  // O servidor só aceita a criação do Pix de um membro da igreja
  // (Authorization: Bearer <idToken>). Sem token, qualquer pessoa com
  // a URL pública do endpoint gerava Pix em massa para qualquer igreja.
  const user = auth?.currentUser || null;
  if (!user) {
    return {
      success: false,
      error: "Faça login para gerar o Pix.",
    };
  }

  let idToken;
  try {
    idToken = await user.getIdToken();
  } catch (error) {
    console.error("Erro ao obter token de autenticação:", error);
    return {
      success: false,
      error: "Faça login novamente para gerar o Pix.",
    };
  }

  try {
    const response = await fetch(createPixEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        transaction_amount: Number(amount),
        description: `Relatórios (15 dias) - ${churchName || "Igreja"}`,
        email: userEmail || "tesoureiro@apptig.com",
        external_reference: churchId || "",
        metadata: {
          igreja_id: churchId || "",
          plano: plan,
          dias_liberados: PLAN_CONFIG.REPORT_RELEASE_DAYS,
        },
      }),
    });

    const responseData = await response.json();

    if (response.ok && responseData?.paymentId && responseData?.qrCode) {
      return {
        success: true,
        paymentId: responseData.paymentId,
        qrCode: responseData.qrCode,
        qrCodeBase64: responseData.qrCodeBase64 || null,
        status: responseData.status || "pending",
      };
    }

    return {
      success: false,
      error: responseData?.erro || responseData?.message || "Erro ao gerar cobrança Pix.",
    };
  } catch (error) {
    console.error("Erro na requisição Pix ao backend:", error);
    return {
      success: false,
      error: "Não foi possível conectar ao serviço de pagamento.",
    };
  }
}

export async function checkPaymentStatus(paymentId) {
  if (!PAYMENT_BACKEND_URL || !paymentId) {
    return { approved: false, status: "unconfigured" };
  }

  const statusEndpoint = `${PAYMENT_BACKEND_URL.replace(
    /\/+$/,
    ""
  )}/status-pix/${encodeURIComponent(paymentId)}`;

  // O status também exige autenticação (mesmo motivo do /criar-pix).
  const user = auth?.currentUser || null;
  if (!user) {
    return { approved: false, status: "unauthorized" };
  }

  let idToken;
  try {
    idToken = await user.getIdToken();
  } catch (error) {
    console.error("Erro ao obter token de autenticação:", error);
    return { approved: false, status: "unauthorized" };
  }

  try {
    const response = await fetch(statusEndpoint, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });

    if (response.status === 401 || response.status === 403) {
      return { approved: false, status: "unauthorized" };
    }

    const responseData = await response.json();

    return {
      status: responseData?.status || "pending",
      approved: Boolean(responseData?.aprovado) || responseData?.status === "approved",
    };
  } catch (error) {
    console.error("Erro ao verificar status do pagamento:", error);
    return { approved: false, status: "error" };
  }
}
