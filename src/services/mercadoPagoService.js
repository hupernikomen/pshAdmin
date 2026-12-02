// src/services/mercadoPagoService.js

// Em produção, o ideal é executar chamadas sensíveis ao Mercado Pago via backend/Cloud Functions
// para não expor credenciais no aplicativo.
export async function gerarPagamentoPix({
  plano,
  valor,
  emailUsuario,
  nomeIgreja,
  igrejaId,
  accessToken = "",
}) {
  if (!accessToken) {
    return {
      sucesso: false,
      erro: "Token de integração do Mercado Pago não configurado.",
    };
  }

  const dadosPagamento = {
    transaction_amount: Number(valor),
    description: `Assinatura TIG - Plano ${plano} (${nomeIgreja || "Igreja"})`,
    payment_method_id: "pix",
    payer: {
      email: emailUsuario || "tesoureiro@apptig.com",
    },
    // Identificação crucial para o Webhook saber quem pagou, mesmo com o app fechado:
    external_reference: igrejaId || "",
    metadata: {
      igreja_id: igrejaId || "",
      plano: plano || "MENSAL",
    },
  };

  try {
    const response = await fetch("https://api.mercadopago.com/v1/payments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": `${Date.now()}`,
      },
      body: JSON.stringify(dadosPagamento),
    });

    const data = await response.json();

    if (data.status && data.point_of_interaction) {
      return {
        sucesso: true,
        paymentId: data.id,
        qrCode: data.point_of_interaction.transaction_data.qr_code,
        qrCodeBase64: data.point_of_interaction.transaction_data.qr_code_base64,
        status: data.status,
      };
    }

    return {
      sucesso: false,
      erro:
        data.message ||
        data.cause?.[0]?.description ||
        "Erro ao gerar cobrança Pix.",
    };
  } catch (error) {
    console.error("Erro na requisição Pix Mercado Pago:", error);
    return {
      sucesso: false,
      erro: "Não foi possível conectar ao Mercado Pago.",
    };
  }
}

export async function verificarStatusPagamento(paymentId, accessToken = "") {
  if (!accessToken) {
    return { aprovado: false, status: "unconfigured" };
  }

  try {
    const response = await fetch(
      `https://api.mercadopago.com/v1/payments/${paymentId}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    const data = await response.json();

    return {
      status: data.status, // "approved", "pending", "rejected", etc.
      aprovado: data.status === "approved",
    };
  } catch (error) {
    console.error("Erro ao verificar status do pagamento:", error);
    return { aprovado: false, status: "error" };
  }
}