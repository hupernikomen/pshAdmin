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
// CORREÇÃO 4 — Liberação de relatórios só no servidor + endpoints de Pix
// ------------------------------------------------------------------------
// ANTES: a liberação do relatório era feita pelo próprio celular
// (`salvarLiberacaoRelatorioNaIgreja`, no app, gravava
// `relatorioExpiraEm` direto no Firestore sem nenhuma verificação de
// pagamento) e o app esperava endpoints `criar-pix` / `status-pix`
// que não existiam no backend — e a URL do backend vinha de uma
// variável de ambiente Expo que não existe num app React Native CLI.
//
// DEPOIS:
// - Nova função `mercadoPagoPagamentos` com os endpoints que o app já
//   esperava: `POST /criar-pix` (cria o pagamento Pix no Mercado Pago
//   e devolve `paymentId`, `qrCode`, `qrCodeBase64` e `status`) e
//   `GET /status-pix/:paymentId` (consulta o status real do pagamento).
//   O preço (R$ 1,00) e os dias liberados (15) são definidos AQUI, no
//   servidor — o valor enviado pelo app é ignorado, para ninguém
//   conseguir gerar um Pix de R$ 0,01 e liberar o relatório.
// - O webhook passa a liberar também o relatório quando o pagamento
//   for do plano `RELATORIO_15_DIAS`: estende `relatorioExpiraEm` a
//   partir da expiração atual (se ainda estiver no futuro) ou de
//   agora, e grava `ultimoPagamentoRelatorioEm` e
//   `valorUltimoPagamentoRelatorio`. A liberação premium (MENSAL/ANUAL)
//   continua exatamente como antes.
// - O app não grava mais nenhum campo de liberação no Firestore.
//
// PASSOS QUE SÓ VOCÊ PODE FAZER (o código sozinho não basta):
//   1. Publicar as funções:
//        firebase deploy --only functions
//      (os segredos MP_ACCESS_TOKEN e MP_WEBHOOK_SECRET das correções
//       1 e 2 continuam valendo — não precisa gravar de novo.)
//   2. Copiar a URL da NOVA função `mercadoPagoPagamentos` no console
//      do Firebase → Build → Functions e colar em
//      `src/constants/appConfig.js`, na constante
//      `BACKEND_PAGAMENTO_URL`. Enquanto ela estiver vazia, o app
//      mostra "Serviço de pagamento não configurado no servidor."
//   3. Confirmar no painel do Mercado Pago Developers → Webhooks que
//      a URL de notificações continua sendo a do webhook abaixo
//      (a mesma de antes — ela não mudou).
//   4. Testar: gerar um Pix de R$ 1,00 pelo app, pagar, e conferir
//      no log (`firebase functions:log`) se o webhook liberou o
//      relatório e se a tela de pagamento mostra a confirmação.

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

// Preço e duração do pacote de relatórios — definidos NO SERVIDOR.
// Têm que ser iguais aos de `src/constants/appConfig.js` (PLAN_CONFIG):
//   VALOR_RELATORIO_PIX = 1.0 e DIAS_LIBERACAO_RELATORIO = 15.
// O valor e os dias enviados pelo app são ignorados.
const VALOR_RELATORIO_PIX = 1.0;
const DIAS_LIBERACAO_RELATORIO = 15;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

// URL pública do webhook (a mesma configurada em
// Mercado Pago Developers → Webhooks). Os pagamentos criados aqui
// carregam essa URL, para o Mercado Pago avisar o webhook quando
// o Pix for pago.
const MP_WEBHOOK_URL = "https://mercadopagowebhook-3k7ecdoztq-uc.a.run.app";

// Converte número, Date ou Timestamp do Firestore para milissegundos.
function paraMs(valor) {
  if (!valor) return 0;
  if (typeof valor === "number") return valor;
  if (typeof valor.toMillis === "function") return valor.toMillis();
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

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

// ---------------------------------------------------------------------------
// Endpoints de pagamento Pix usados pelo app (correção 4).
// Base da URL: a URL desta função (console do Firebase → Functions).
//   POST /criar-pix          → cria o pagamento Pix e devolve o QR Code
//   GET  /status-pix/:id     → consulta o status real do pagamento
// ---------------------------------------------------------------------------
exports.mercadoPagoPagamentos = onRequest(
  { secrets: [mpAccessToken] },
  async (req, res) => {
    // CORS simples para a chamada não falhar se um dia vier do navegador.
    res.set("Access-Control-Allow-Origin", "*");
    res.set("Access-Control-Allow-Headers", "Content-Type");
    res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    if (req.method === "OPTIONS") {
      return res.status(204).send("");
    }

    const token = mpAccessToken.value();
    if (!token) {
      console.error(
        "MP_ACCESS_TOKEN não configurado. Rode: firebase functions:secrets:set MP_ACCESS_TOKEN"
      );
      return res.status(500).json({ erro: "Erro interno" });
    }

    const caminho = String(req.path || req.url || "")
      .split("?")[0]
      .replace(/\/+$/, "");

    if (req.method === "POST" && caminho === "/criar-pix") {
      return criarPagamentoPix(req, res, token);
    }

    if (req.method === "GET" && caminho.startsWith("/status-pix/")) {
      const paymentId = decodeURIComponent(
        caminho.replace("/status-pix/", "")
      );
      return consultarStatusPix(res, token, paymentId);
    }

    return res.status(404).json({ erro: "Rota não encontrada." });
  }
);

// POST /criar-pix — cria um pagamento Pix de R$ 1,00 para 15 dias de relatórios.
// Corpo aceito (o que o app envia): transaction_amount, description, email,
// external_reference (id da igreja) e metadata { igreja_id, plano, dias_liberados }.
// O valor e os dias são definidos pelo SERVIDOR; o que vem do app é ignorado.
async function criarPagamentoPix(req, res, token) {
  const corpo = req.body || {};
  const plano = corpo?.metadata?.plano || corpo?.plano || "RELATORIO_15_DIAS";
  const igrejaId =
    corpo?.external_reference || corpo?.metadata?.igreja_id || "";
  const email =
    typeof corpo?.email === "string" && corpo.email.includes("@")
      ? corpo.email
      : "tesoureiro@apptig.com";
  const descricao =
    typeof corpo?.description === "string" && corpo.description.trim()
      ? corpo.description.trim()
      : "Relatórios (15 dias) - Igreja";

  if (plano !== "RELATORIO_15_DIAS") {
    return res.status(400).json({ erro: "Plano não suportado." });
  }

  if (!igrejaId) {
    return res.status(400).json({ erro: "Igreja não identificada." });
  }

  if (
    corpo?.transaction_amount !== undefined &&
    Number(corpo.transaction_amount) !== VALOR_RELATORIO_PIX
  ) {
    console.warn(
      `criar-pix: valor enviado pelo app (${corpo.transaction_amount}) difere do preço do servidor (${VALOR_RELATORIO_PIX}). Usando o preço do servidor.`
    );
  }

  try {
    // O Mercado Pago exige o header X-Idempotency-Key na criação de
    // pagamentos — sem ele, a API responde 400 "X-Idempotency-Key can't
    // be null". Uma chave única por tentativa: se a mesma requisição for
    // repetida por falha de rede, o Mercado Pago devolve o pagamento
    // original em vez de criar outro.
    const chaveIdempotencia = crypto.randomUUID();

    const response = await fetch("https://api.mercadopago.com/v1/payments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": chaveIdempotencia,
      },
      body: JSON.stringify({
        transaction_amount: VALOR_RELATORIO_PIX,
        description: descricao,
        payment_method_id: "pix",
        payer: { email },
        external_reference: String(igrejaId),
        notification_url: MP_WEBHOOK_URL,
        metadata: {
          igreja_id: String(igrejaId),
          plano: "RELATORIO_15_DIAS",
          dias_liberados: DIAS_LIBERACAO_RELATORIO,
        },
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("Erro ao criar pagamento Pix no Mercado Pago:", data);
      return res
        .status(502)
        .json({ erro: data?.message || "Erro ao gerar cobrança Pix." });
    }

    const qrCode =
      data?.point_of_interaction?.transaction_data?.qr_code || null;
    const qrCodeBase64 =
      data?.point_of_interaction?.transaction_data?.qr_code_base64 || null;

    if (!qrCode) {
      console.error("Pagamento Pix criado sem QR Code:", data?.id);
      return res.status(502).json({ erro: "Erro ao gerar cobrança Pix." });
    }

    // Formato que o app (mercadoPagoService.js) já espera.
    return res.status(200).json({
      paymentId: String(data.id),
      qrCode,
      qrCodeBase64,
      status: data.status || "pending",
    });
  } catch (error) {
    console.error("Erro ao criar pagamento Pix:", error);
    return res.status(502).json({ erro: "Erro ao gerar cobrança Pix." });
  }
}

// GET /status-pix/:paymentId — consulta o status real do pagamento.
// Resposta: { status, aprovado } — o formato que o app já espera.
async function consultarStatusPix(res, token, paymentId) {
  if (!paymentId) {
    return res.status(200).json({ status: "not_found", aprovado: false });
  }

  try {
    const response = await fetch(
      `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    if (response.status === 404) {
      return res.status(200).json({ status: "not_found", aprovado: false });
    }

    const data = await response.json();

    if (!response.ok) {
      console.error("Erro ao consultar pagamento no Mercado Pago:", data);
      return res.status(200).json({ status: "error", aprovado: false });
    }

    return res.status(200).json({
      status: data.status || "pending",
      aprovado: data.status === "approved",
    });
  } catch (error) {
    console.error("Erro ao consultar status do pagamento:", error);
    return res.status(200).json({ status: "error", aprovado: false });
  }
}

// ---------------------------------------------------------------------------
// Webhook do Mercado Pago — libera a igreja SÓ no servidor, após o
// pagamento ser aprovado e a assinatura ser validada (correções 2 e 4).
// ---------------------------------------------------------------------------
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

        // 4. Liberação conforme o plano — SÓ no servidor.
        if (plano === "RELATORIO_15_DIAS") {
          // Pacote de relatórios: exige o valor cheio (R$ 1,00) e libera
          // os dias informados, limitados a 15 (o valor gravado pelo
          // criar-pix é sempre 15; o limite impede que um metadata
          // adulterado libere mais dias do que o pacote permite).
          if (paymentData.transaction_amount < VALOR_RELATORIO_PIX) {
            console.warn(
              `Pagamento ${paymentId} do plano de relatório com valor abaixo de R$ ${VALOR_RELATORIO_PIX.toFixed(2)} — nada a liberar.`
            );
            return res.status(200).send("OK");
          }

          const dias = Math.min(
            Math.max(
              Number(paymentData.metadata?.dias_liberados) ||
                DIAS_LIBERACAO_RELATORIO,
              1
            ),
            DIAS_LIBERACAO_RELATORIO
          );

          // Estende a partir da expiração atual, se ainda estiver no
          // futuro (renovação não encurta o prazo), ou de agora.
          const expiraAtualMs = paraMs(igrejaSnap.data()?.relatorioExpiraEm);
          const baseMs = Math.max(expiraAtualMs, Date.now());
          const novaExpiracaoRelatorio = baseMs + dias * MS_POR_DIA;

          await igrejaRef.update({
            relatorioExpiraEm: novaExpiracaoRelatorio,
            ultimoPagamentoRelatorioEm: Date.now(),
            valorUltimoPagamentoRelatorio: paymentData.transaction_amount,
            ultimoPagamentoId: String(paymentId),
            ultimoPagamentoEm: Date.now(),
            updatedAt: Date.now(),
          });

          console.log(
            `Sucesso: Relatório liberado por ${dias} dias para a igreja ${igrejaId} (Pagamento ${paymentId}).`
          );
        } else {
          // Plano premium (MENSAL = 30 dias, ANUAL = 365 dias) — igual a antes.
          const agora = new Date();
          if (plano === "ANUAL") {
            agora.setDate(agora.getDate() + 365);
          } else {
            agora.setDate(agora.getDate() + 30);
          }
          const novaExpiracao = agora.getTime();

          await igrejaRef.update({
            isPremium: true,
            dataExpiracaoPremium: novaExpiracao,
            ultimoPagamentoId: String(paymentId),
            ultimoPagamentoEm: Date.now(),
          });

          console.log(`Sucesso: Igreja ${igrejaId} liberada (Plano ${plano}, Pagamento ${paymentId}).`);
        }
      } catch (error) {
        console.error("Erro ao processar webhook do Mercado Pago:", error);
        return res.status(500).send("Erro interno");
      }
    }

    // Sempre retorna 200 OK para o Mercado Pago não ficar reenviando a notificação
    return res.status(200).send("OK");
  }
);
