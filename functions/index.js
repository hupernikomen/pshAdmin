// functions/index.js
//
// CORREÇÃO 1 — Token do Mercado Pago fora do código
// -------------------------------------------------
// O Access Token de produção vive apenas como segredo do Firebase
// (Secret Manager) e é lido em runtime com `defineSecret`.
// Este arquivo não contém nenhum segredo.
// Configurado com: firebase functions:secrets:set MP_ACCESS_TOKEN
//
// CORREÇÃO 2 — Webhook do Mercado Pago com verificação de assinatura
// -------------------------------------------------------------------
// ANTES: o webhook aceitava `paymentId` vindo de query ou body, sem
// validar a assinatura do Mercado Pago, e confiava em
// `external_reference` / `metadata.igreja_id` para liberar a igreja.
// Qualquer pessoa podia chamar a função com o ID de um pagamento
// aprovado de outra igreja e liberar a sua.
//
// DEPOIS: antes de qualquer processamento, a função valida a
// assinatura que o Mercado Pago envia no header `x-signature`
// (HMAC-SHA256 do manifesto `id:{data.id};request-id:{x-request-id};
// ts:{ts};`, com a chave secreta de webhook da aplicação).
// Sem assinatura válida, responde 401 e não libera nada.
// Depois, reconsulta o pagamento na API do Mercado Pago e só libera
// a igreja se ele estiver aprovado, em BRL, com valor maior que zero
// e com `external_reference` (igreja) presente. E não processa o
// mesmo pagamento duas vezes (idempotência por `ultimoPagamentoId`).
//
// PASSOS QUE SÓ VOCÊ PODE FAZER (o código sozinho não basta):
//   1. Pegar a CHAVE SECRETA DE WEBHOOK no painel do Mercado Pago:
//      Mercado Pago Developers → Suas integrações → sua aplicação
//      → Webhooks → Configurar notificações → copie a "chave secreta"
//      (não é o Access Token — é outra chave, só do webhook).
//   2. Gravar a chave como segredo, na raiz do projeto:
//        firebase functions:secrets:set MP_WEBHOOK_SECRET
//      (cole a chave secreta do webhook quando o comando pedir).
//      O MP_ACCESS_TOKEN da correção 1 continua valendo — não precisa
//      gravar de novo.
//   3. Publicar as funções:
//        firebase deploy --only functions
//   4. Testar: faça um pagamento Pix de teste e confira no log da
//      função (`firebase functions:log`) se a assinatura foi aceita
//      e a igreja foi liberada. Um webhook falso (sem assinatura)
//      deve aparecer no log como rejeitado com 401.
//
// Nenhuma outra mudança foi feita aqui: a lógica de liberação
// (plano MENSAL = 30 dias, ANUAL = 365 dias) é a mesma.

const crypto = require("crypto");
const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");

admin.initializeApp();
const db = admin.firestore();

// Segredos gerenciados pelo Firebase Secret Manager.
//   MP_ACCESS_TOKEN  — Access Token de produção (correção 1)
//   MP_WEBHOOK_SECRET — chave secreta de webhook da aplicação (correção 2)
const mpAccessToken = defineSecret("MP_ACCESS_TOKEN");
const mpWebhookSecret = defineSecret("MP_WEBHOOK_SECRET");

// Valida a assinatura do Mercado Pago.
// O header vem como: x-signature: ts=...,v1=<hmac hex>
// O manifesto assinado é: id:{data.id};request-id:{x-request-id};ts:{ts};
function assinaturaWebhookValida(req, dataId, segredo) {
  const xSignature = req.headers["x-signature"];
  const xRequestId = req.headers["x-request-id"];

  if (!xSignature || !xRequestId || !dataId) {
    return false;
  }

  // Extrai ts e v1 do header x-signature
  const partes = Object.fromEntries(
    String(xSignature)
      .split(",")
      .map((p) => {
        const [chave, ...resto] = p.trim().split("=");
        return [chave, resto.join("=")];
      })
  );
  const ts = partes.ts;
  const v1 = partes.v1;

  if (!ts || !v1) {
    return false;
  }

  const manifesto = `id:${dataId};request-id:${xRequestId};ts:${ts};`;
  const esperado = crypto
    .createHmac("sha256", segredo)
    .update(manifesto)
    .digest("hex");

  // Comparação em tempo constante para não vazar informação de timing
  const bufRecebido = Buffer.from(v1, "utf8");
  const bufEsperado = Buffer.from(esperado, "utf8");
  if (bufRecebido.length !== bufEsperado.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufRecebido, bufEsperado);
}

exports.mercadoPagoWebhook = onRequest(
  { secrets: [mpAccessToken, mpWebhookSecret] },
  async (req, res) => {
    const token = mpAccessToken.value();
    const segredoWebhook = mpWebhookSecret.value();

    if (!token || !segredoWebhook) {
      console.error(
        "Segredos do Mercado Pago não configurados. Rode: " +
          "firebase functions:secrets:set MP_ACCESS_TOKEN e " +
          "firebase functions:secrets:set MP_WEBHOOK_SECRET"
      );
      return res.status(500).send("Erro interno");
    }

    // O Mercado Pago envia o ID do pagamento na query (?data.id=123) ou no body
    const topic = req.query.topic || req.query.type || req.body?.type;
    const paymentId = req.query["data.id"] || req.query.id || req.body?.data?.id;

    if (topic === "payment" && paymentId) {
      // 0. Verifica a assinatura ANTES de processar qualquer coisa.
      // Sem assinatura válida, é uma chamada forjada — rejeita.
      if (!assinaturaWebhookValida(req, String(paymentId), segredoWebhook)) {
        console.warn(
          `Webhook rejeitado: assinatura inválida (pagamento ${paymentId}).`
        );
        return res.status(401).send("Assinatura inválida");
      }

      try {
        // 1. Consulta os detalhes reais do pagamento direto no Mercado Pago
        const response = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        const paymentData = await response.json();

        // 2. Só libera se o pagamento foi realmente aprovado, em BRL,
        //    com valor maior que zero e com a igreja identificada
        if (paymentData.status !== "approved") {
          console.log(
            `Pagamento ${paymentId} com status "${paymentData.status}" — nada a liberar.`
          );
          return res.status(200).send("OK");
        }

        if (paymentData.currency_id !== "BRL") {
          console.warn(
            `Pagamento ${paymentId} em moeda inesperada: ${paymentData.currency_id}.`
          );
          return res.status(200).send("OK");
        }

        if (!paymentData.transaction_amount || paymentData.transaction_amount <= 0) {
          console.warn(`Pagamento ${paymentId} sem valor válido.`);
          return res.status(200).send("OK");
        }

        const igrejaId = paymentData.external_reference || paymentData.metadata?.igreja_id;
        const plano = paymentData.metadata?.plano || "MENSAL";

        if (!igrejaId) {
          console.warn(`Pagamento ${paymentId} aprovado, mas sem igreja identificada.`);
          return res.status(200).send("OK");
        }

        const igrejaRef = db.collection("igrejas").doc(igrejaId);

        // 3. Idempotência: se este pagamento já liberou a igreja, não
        //    processa de novo (o Mercado Pago pode reenviar a notificação)
        const igrejaSnap = await igrejaRef.get();
        if (igrejaSnap.exists && igrejaSnap.data().ultimoPagamentoId === String(paymentId)) {
          console.log(`Pagamento ${paymentId} já processado antes — ignorado.`);
          return res.status(200).send("OK");
        }

        // Calcula a nova data de expiração (mesma lógica do utils/assinatura.js)
        const agora = new Date();
        if (plano === "ANUAL") {
          agora.setDate(agora.getDate() + 365);
        } else {
          agora.setDate(agora.getDate() + 30);
        }
        const novaExpiracao = agora.getTime();

        // 4. Atualiza o documento da igreja no Firestore na nuvem
        await igrejaRef.update({
          isPremium: true,
          dataExpiracaoPremium: novaExpiracao,
          ultimoPagamentoId: String(paymentId),
          ultimoPagamentoEm: Date.now(),
        });

        console.log(`Sucesso: Igreja ${igrejaId} liberada (Plano ${plano}, Pagamento ${paymentId}).`);
      } catch (error) {
        console.error("Erro ao processar webhook do Mercado Pago:", error);
        return res.status(500).send("Erro interno");
      }
    }

    // Sempre retorna 200 OK para o Mercado Pago não ficar reenviando a notificação
    return res.status(200).send("OK");
  }
);
