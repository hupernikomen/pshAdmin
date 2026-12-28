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

// CORREÇÃO 9 — Exclusão de igreja só no servidor, completa e nunca na leitura
// ---------------------------------------------------------------------------
// ANTES: `src/utils/igreja.js` (`excluirIgrejaDefinitivo`) apagava
// `registros`, `caixinhas` e `membros` com `deleteDoc` um a um, direto
// do app, sem batch e sem apagar `despesasFixas`, `caixasQr`,
// `produtosQr`, `configuracoesCaixaQr`, `lixeira`, `gastosProjetados`
// nem `acessosQr`; e `carregarIgrejasDoUsuario` (IgrejaContext) chamava
// essa exclusão automaticamente durante o carregamento, quando
// `exclusaoPrevistaEm` já tinha passado. Uma igreja podia sumir no
// login, pela metade e sem volta.
//
// DEPOIS:
// - Nova rotina `excluirIgrejaCompleta` (só no servidor): apaga TODAS
//   as coleções da igreja em lotes (respeitando o limite de 500
//   escritas por batch), o documento da igreja por último, e grava um
//   registro de auditoria em `auditoriaExclusoes` (quem pediu, quando,
//   quantos documentos por coleção). É idempotente: rodar duas vezes
//   não dá erro e não toca em dados de outra igreja. A coleção
//   `usuarios` NUNCA é apagada.
// - Nova função agendada `limpezaIgrejasExcluidas` (todo dia, 03:00,
//   horário de Brasília): varre as igrejas com `exclusaoPrevistaEm`
//   vencida e exclui cada uma com a mesma rotina. É ela que executa
//   as exclusões agendadas pelo app — nenhuma leitura do app apaga
//   mais nada.
// - Nova função `excluirIgreja` (HTTPS, POST): exclusão imediata e
//   manual, autenticada — exige o ID token do Firebase e que o
//   chamador seja `admin` da igreja (membro em `membros`). O app
//   (`src/utils/igreja.js`) passa a chamar esta função em vez de
//   apagar documentos direto.
// - O agendamento (`agendarExclusaoIgreja`) e o cancelamento
//   (`cancelarExclusaoIgreja`) continuam iguais: só marcam/desmarcam
//   a data. O prazo continua o que o agendamento já usa hoje (item 11
//   da auditoria, a ser corrigido separadamente, não aqui).
//
// PASSOS QUE SÓ VOCÊ PODE FAZER (o código sozinho não basta):
//   1. Publicar as funções:
//        firebase deploy --only functions
//      (os segredos MP_ACCESS_TOKEN e MP_WEBHOOK_SECRET continuam
//       valendo — não precisa gravar de novo. O deploy pode pedir
//       para ativar a API do Cloud Scheduler, necessária para a
//       função agendada — confirme a ativação quando perguntado.)
//   2. Copiar a URL da NOVA função `excluirIgreja` no console do
//      Firebase → Build → Functions e colar em
//      `src/utils/igreja.js`, na constante `BACKEND_EXCLUSAO_URL`.
//      Sem ela, o app não consegue pedir exclusão imediata ao
//      servidor (a limpeza agendada diária continua funcionando).
//   3. Conferir no console do Firebase → Build → Functions que as
//      quatro funções existem: `mercadoPagoPagamentos`,
//      `mercadoPagoWebhook`, `excluirIgreja` e
//      `limpezaIgrejasExcluidas`.
//
// TESTE SEM APAGAR UMA IGREJA DE VERDADE:
//   - Crie uma igreja de teste, agende a exclusão em Configurações
//     e cancele antes do prazo: nada pode sumir e o login seguinte
//     tem que mostrar a igreja normalmente (antes, o carregamento
//     apagava a igreja quando o prazo vencia).
//   - Para testar a exclusão de fato, use a igreja de teste com o
//     prazo já vencido e force a execução da função agendada no
//     console do Google Cloud → Cloud Scheduler → job da
//     `limpezaIgrejasExcluidas` → "Forçar execução"; confira no log
//     (`firebase functions:log`) e na coleção `auditoriaExclusoes`
//     o que foi apagado. Ou chame a função `excluirIgreja` direto
//     com a igreja de teste (só um admin dela consegue).
//
// NOVA FUNCIONALIDADE — Exclusão por inatividade (21 dias)
// --------------------------------------------------------
// A varredura diária `limpezaIgrejasExcluidas` também exclui igrejas
// sem nenhuma movimentação há mais de DIAS_INATIVIDADE_EXCLUSAO dias
// (abaixo), usando a mesma rotina `excluirIgrejaCompleta` (lotes,
// auditoria em `auditoriaExclusoes`, motivo "inatividade_21_dias").
// "Movimentação" é o registro mais recente da igreja em `registros`
// (maior entre `createdAt`/`data`/`reg`); se a igreja não tiver
// nenhum registro, vale a data de criação dela — ou seja, uma igreja
// recém-criada tem 21 dias de carência. Igrejas com exclusão já
// agendada (`exclusaoPrevistaEm`) seguem o caminho que já existe e
// não passam pela regra de inatividade.
// Os 90 dias grátis de relatórios NÃO protegem contra a exclusão:
// uma igreja inativa dentro do período grátis é excluída mesmo
// assim. A ÚNICA exceção é pagamento com os dias contando
// (`relatorioExpiraEm` no futuro com `ultimoPagamentoRelatorioEm`/
// `valorUltimoPagamentoRelatorio`, ou premium ativo com
// `dataExpiracaoPremium` no futuro): nesse caso a exclusão espera
// só até o fim do pagamento e acontece na próxima varredura, pois
// a inatividade já passa de 21 dias. Acesso vitalício (flags
// `acessoVitalicio`/`vitalicio`/`relatorioVitalicio`, ou
// `relatorioExpiraEm` explicitamente `null`) NUNCA é excluído.
// O prazo de 21 dias NÃO tem controle no app (`src/constants/appConfig.js`):
// a ÚNICA fonte do prazo é a constante DIAS_INATIVIDADE_EXCLUSAO
// abaixo, no servidor, onde a exclusão é executada. O aviso na
// criação da igreja (tela de Configurações) mostra a regra em texto
// direto ("21 dias"). Se o prazo aqui mudar um dia, o texto do aviso
// precisa ser atualizado junto.
// O usuário é avisado na criação da igreja (tela de Configurações).
//
// TESTE SEM APAGAR UMA IGREJA DE VERDADE:
//   - Crie uma igreja de teste e não faça nenhuma movimentação nela:
//     o log da varredura diária vai mostrar que ela seria excluída
//     por inatividade (veja o passo a passo no fim deste arquivo e
//     no relatório da entrega). Para testar a exclusão de fato sem
//     esperar 21 dias, mude DIAS_INATIVIDADE_EXCLUSAO para 0 (zero)
//     temporariamente, publique, force a execução e volte o valor
//     para 21 antes de publicar de novo — só com igrejas de teste.

const crypto = require("crypto");
const { onRequest } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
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

// Exclusão por inatividade (nova funcionalidade): igrejas sem nenhuma
// movimentação por este prazo são excluídas pela varredura diária.
// É a ÚNICA fonte do prazo (não existe constante equivalente no
// appConfig — o servidor não lê o appConfig e o aviso na criação da
// igreja mostra "21 dias" em texto direto). Se mudar o prazo aqui,
// atualize o texto do aviso em `src/screens/Settings.js` junto.
const DIAS_INATIVIDADE_EXCLUSAO = 21;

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

// ---------------------------------------------------------------------------
// Exclusão de igreja — SÓ no servidor (correção 9).
// ---------------------------------------------------------------------------
// Coleções que guardam dados de uma igreja, todas com o campo
// `igrejaId` no documento (confirmado no código do app). A coleção
// `configuracoesCaixaQr` não está aqui porque o documento dela tem o
// próprio `igrejaId` como ID — é apagada direto, abaixo.
// A coleção `usuarios` NUNCA é apagada: o usuário pode pertencer a
// outras igrejas.
// O documento da igreja (`igrejas`) é apagado POR ÚLTIMO: se algo
// falhar no meio, a igreja continua existindo (com a exclusão ainda
// agendada) e a próxima execução retoma de onde parou.
const COLECOES_POR_IGREJA = [
  "registros",
  "caixinhas",
  "membros",
  "despesasFixas",
  "caixasQr",
  "produtosQr",
  "lixeira",
  "gastosProjetados",
  "acessosQr",
];

// Limite de escritas por batch do Firestore.
const LIMITE_ESCRITAS_BATCH = 500;

// Apaga todos os documentos de uma coleção cujo `igrejaId` seja o
// informado, em lotes de até 500 escritas por batch. Devolve quantos
// documentos foram apagados.
async function apagarColecaoPorIgreja(nomeColecao, igrejaId) {
  let apagados = 0;

  for (;;) {
    const snap = await db
      .collection(nomeColecao)
      .where("igrejaId", "==", igrejaId)
      .limit(LIMITE_ESCRITAS_BATCH)
      .get();

    if (snap.empty) break;

    const lote = db.batch();
    snap.docs.forEach((d) => lote.delete(d.ref));
    await lote.commit();
    apagados += snap.size;

    // Se veio menos que o limite, não há mais nada nesta coleção.
    if (snap.size < LIMITE_ESCRITAS_BATCH) break;
  }

  return apagados;
}

// Apaga uma igreja por completo, no servidor. Rotina única usada pela
// função agendada e pela exclusão manual — nunca pelo app direto.
//   solicitadoPor: uid de quem pediu (ou o `exclusaoSolicitadaPor`
//     gravado no agendamento) — só para a auditoria.
//   motivo: "exclusao_agendada_vencida", "manual" ou "inatividade_21_dias".
//   ultimaMovimentacaoEm: ms da última movimentação (só no motivo de
//     inatividade) — vai para a auditoria, para saber por que a igreja
//     foi considerada inativa.
// É idempotente: se a igreja já não existir e não restar nenhum
// documento dela, devolve `jaExcluida: true` sem apagar nada e sem
// gravar outra auditoria. Se uma execução anterior parou no meio, a
// próxima retoma e apaga o que restou.
async function excluirIgrejaCompleta(igrejaId, { solicitadoPor = null, motivo = "manual", ultimaMovimentacaoEm = null } = {}) {
  if (!igrejaId) {
    throw new Error("Igreja não identificada.");
  }

  const igrejaRef = db.collection("igrejas").doc(String(igrejaId));
  const igrejaSnap = await igrejaRef.get();
  const igrejaExiste = igrejaSnap.exists;
  const nomeIgreja = igrejaExiste
    ? String(igrejaSnap.data()?.nome || "Igreja")
    : null;

  const contagemPorColecao = {};
  let totalExcluidos = 0;

  for (const nomeColecao of COLECOES_POR_IGREJA) {
    const apagados = await apagarColecaoPorIgreja(nomeColecao, String(igrejaId));
    contagemPorColecao[nomeColecao] = apagados;
    totalExcluidos += apagados;
  }

  // `configuracoesCaixaQr` usa o próprio igrejaId como ID do documento.
  const configQrRef = db.collection("configuracoesCaixaQr").doc(String(igrejaId));
  const configQrSnap = await configQrRef.get();
  if (configQrSnap.exists) {
    await configQrRef.delete();
    contagemPorColecao.configuracoesCaixaQr = 1;
    totalExcluidos += 1;
  } else {
    contagemPorColecao.configuracoesCaixaQr = 0;
  }

  if (igrejaExiste) {
    await igrejaRef.delete();
    contagemPorColecao.igrejas = 1;
    totalExcluidos += 1;
  } else {
    contagemPorColecao.igrejas = 0;
  }

  // Nada a apagar e igreja já inexistente: execução repetida — não
  // grava auditoria duplicada.
  if (!igrejaExiste && totalExcluidos === 0) {
    return {
      igrejaId: String(igrejaId),
      nomeIgreja: null,
      jaExcluida: true,
      contagemPorColecao,
      totalExcluidos: 0,
    };
  }

  // Registro de auditoria da exclusão (coleção só do servidor).
  await db.collection("auditoriaExclusoes").add({
    igrejaId: String(igrejaId),
    nomeIgreja,
    solicitadoPor: solicitadoPor || null,
    motivo,
    excluidaEm: Date.now(),
    ultimaMovimentacaoEm: ultimaMovimentacaoEm || null,
    contagemPorColecao,
    totalExcluidos,
  });

  console.log(
    `Igreja ${igrejaId} excluída (${motivo}): ${totalExcluidos} documento(s) — ` +
      JSON.stringify(contagemPorColecao)
  );

  return {
    igrejaId: String(igrejaId),
    nomeIgreja,
    jaExcluida: false,
    contagemPorColecao,
    totalExcluidos,
  };
}

// Verifica se o chamador é `admin` da igreja (membro em `membros`
// com o uid dele e papel "admin"). Usado só pela exclusão manual.
async function chamadorEhAdminDaIgreja(uid, igrejaId) {
  if (!uid || !igrejaId) return false;
  const snap = await db
    .collection("membros")
    .where("igrejaId", "==", String(igrejaId))
    .where("uid", "==", String(uid))
    .limit(1)
    .get();
  if (snap.empty) return false;
  return snap.docs[0].data()?.papel === "admin";
}

// Extrai e valida o ID token do Firebase do header Authorization.
// Devolve o uid do chamador, ou null quando não há token ou ele é inválido.
// Mesmo padrão do `excluirIgreja` (abaixo).
async function autenticarChamador(req) {
  const authHeader = String(req.headers.authorization || "");
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";
  if (!token) return null;
  try {
    const decodificado = await admin.auth().verifyIdToken(token);
    return decodificado?.uid || null;
  } catch (error) {
    console.warn("autenticarChamador: token inválido.", error?.message || error);
    return null;
  }
}

// Verdadeiro quando o usuário é membro da igreja (qualquer papel).
// Mesma consulta do `chamadorEhAdminDaIgreja`, sem exigir o papel admin.
async function chamadorEhMembroDaIgreja(uid, igrejaId) {
  if (!uid || !igrejaId) return false;
  const snap = await db
    .collection("membros")
    .where("igrejaId", "==", String(igrejaId))
    .where("uid", "==", String(uid))
    .limit(1)
    .get();
  return !snap.empty;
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
    res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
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
      const uid = await autenticarChamador(req);
      if (!uid) {
        return res.status(401).json({ erro: "Não autenticado." });
      }
      return criarPagamentoPix(req, res, token, uid);
    }

    if (req.method === "GET" && caminho.startsWith("/status-pix/")) {
      const paymentId = decodeURIComponent(
        caminho.replace("/status-pix/", "")
      );
      const uid = await autenticarChamador(req);
      if (!uid) {
        return res.status(401).json({ erro: "Não autenticado." });
      }
      return consultarStatusPix(res, token, paymentId, uid);
    }

    return res.status(404).json({ erro: "Rota não encontrada." });
  }
);

// POST /criar-pix — cria um pagamento Pix de R$ 1,00 para 15 dias de relatórios.
// Corpo aceito (o que o app envia): transaction_amount, description, email,
// external_reference (id da igreja) e metadata { igreja_id, plano, dias_liberados }.
// O valor e os dias são definidos pelo SERVIDOR; o que vem do app é ignorado.
async function criarPagamentoPix(req, res, token, uid) {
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

  // Só um membro da igreja pode criar o Pix para ela. Sem isso, qualquer
  // pessoa com a URL pública do endpoint gerava Pix em massa, para
  // qualquer igreja (a URL está no repositório, em appConfig.js).
  if (!(await chamadorEhMembroDaIgreja(uid, igrejaId))) {
    console.warn(
      `criar-pix: usuário ${uid} não é membro da igreja ${igrejaId}.`
    );
    return res.status(403).json({ erro: "Você não é membro desta igreja." });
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
async function consultarStatusPix(res, token, paymentId, uid) {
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

    // Só um membro da igreja do pagamento pode consultar o status.
    // A igreja é o external_reference que o /criar-pix gravou no pagamento.
    const igrejaId = String(data.external_reference || "").trim();
    if (!igrejaId || !(await chamadorEhMembroDaIgreja(uid, igrejaId))) {
      console.warn(
        `status-pix: usuário ${uid} não é membro da igreja do pagamento ${paymentId}.`
      );
      return res.status(403).json({ status: "forbidden", aprovado: false });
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

// ---------------------------------------------------------------------------
// Exclusão por inatividade — NOVA FUNCIONALIDADE (correção 9).
// ---------------------------------------------------------------------------
// "Movimentação" de uma igreja é o registro mais recente dela em
// `registros`: o maior valor entre `createdAt`, `data` e `reg` de cada
// documento, convertido com `paraMs` (número, Date ou Timestamp do
// Firestore). A leitura é uma varredura paginada (500 por página) e
// não precisa de índice composto no Firestore — a varredura roda uma
// vez por dia no servidor e a quantidade de registros por igreja é
// pequena para este app. Se a igreja não tiver nenhum registro, a
// data de criação dela conta como última atividade (carência de 21
// dias para igrejas recém-criadas).

// Data (ms) da última movimentação da igreja, ou 0 se ela não tiver
// nenhum registro em `registros`.
async function obterUltimaMovimentacaoMs(igrejaId) {
  let ultima = 0;
  let ultimoDoc = null;

  for (;;) {
    let consulta = db
      .collection("registros")
      .where("igrejaId", "==", String(igrejaId))
      .limit(LIMITE_ESCRITAS_BATCH);
    if (ultimoDoc) {
      consulta = consulta.startAfter(ultimoDoc);
    }

    const snap = await consulta.get();
    if (snap.empty) break;

    for (const d of snap.docs) {
      const dados = d.data() || {};
      const candidato = Math.max(
        paraMs(dados.createdAt),
        paraMs(dados.data),
        paraMs(dados.reg)
      );
      if (candidato > ultima) ultima = candidato;
    }

    ultimoDoc = snap.docs[snap.docs.length - 1];
    if (snap.size < LIMITE_ESCRITAS_BATCH) break;
  }

  return ultima;
}

// Data (ms) de criação da igreja, a partir do documento em `igrejas`
// (o app grava `createdAt` em milissegundos; os outros campos são
// os mesmos que o app aceita ao ler a data de criação).
function obterCriacaoIgrejaMs(dadosIgreja) {
  const candidato =
    dadosIgreja?.createdAt ??
    dadosIgreja?.criadoEm ??
    dadosIgreja?.dataCriacao ??
    dadosIgreja?.reg ??
    null;
  return paraMs(candidato);
}

// Acesso vitalício — igual ao app (`src/domain/planoRegras.js`,
// `isPlanoVitalicio`): as flags OU `relatorioExpiraEm`
// explicitamente `null` (o app grava `null` quando a liberação é
// vitalícia). Uma igreja vitalícia NUNCA é excluída por inatividade.
function ehAcessoVitalicio(dadosIgreja) {
  if (!dadosIgreja || typeof dadosIgreja !== "object") return false;
  const temFlagVitalicio = Boolean(
    dadosIgreja.acessoVitalicio ||
      dadosIgreja.vitalicio ||
      dadosIgreja.relatorioVitalicio
  );
  const expiraEmExplicitamenteNulo =
    Object.prototype.hasOwnProperty.call(dadosIgreja, "relatorioExpiraEm") &&
    dadosIgreja.relatorioExpiraEm === null;
  return temFlagVitalicio || expiraEmExplicitamenteNulo;
}

// Fim do pagamento ativo (ms) da igreja, ou 0 quando não há nenhum.
// Só PAGAMENTO protege contra a exclusão por inatividade — o período
// grátis de 90 dias de relatórios NÃO protege: `relatorioExpiraEm`
// no futuro só conta quando há marcador de pagamento
// (`ultimoPagamentoRelatorioEm` ou `valorUltimoPagamentoRelatorio`),
// igual ao `jaTevePagamento` do app. Premium ativo (`isPremium` +
// `dataExpiracaoPremium` no futuro) também é pagamento.
function fimPagamentoAtivoMs(dadosIgreja) {
  if (!dadosIgreja || typeof dadosIgreja !== "object") return 0;
  const jaTevePagamento = Boolean(
    dadosIgreja.ultimoPagamentoRelatorioEm ||
      dadosIgreja.valorUltimoPagamentoRelatorio
  );
  const relatorioPago = jaTevePagamento
    ? paraMs(dadosIgreja.relatorioExpiraEm)
    : 0;
  const premium = dadosIgreja.isPremium
    ? paraMs(dadosIgreja.dataExpiracaoPremium)
    : 0;
  return Math.max(relatorioPago, premium);
}

// Segunda fase da varredura diária: exclui igrejas sem nenhuma
// movimentação há mais de DIAS_INATIVIDADE_EXCLUSAO dias. Igrejas
// com exclusão já agendada (`exclusaoPrevistaEm`) são puladas —
// elas seguem o caminho da fase 1 e não passam por aqui. Uma falha
// numa igreja não impede as outras.
async function excluirIgrejasInativas(agora) {
  const limiteMs = DIAS_INATIVIDADE_EXCLUSAO * MS_POR_DIA;
  let verificadas = 0;
  let excluidas = 0;
  let protegidas = 0;
  let ultimoDoc = null;

  for (;;) {
    let consulta = db.collection("igrejas").limit(LIMITE_ESCRITAS_BATCH);
    if (ultimoDoc) {
      consulta = consulta.startAfter(ultimoDoc);
    }

    const snap = await consulta.get();
    if (snap.empty) break;

    for (const d of snap.docs) {
      verificadas += 1;
      const dados = d.data() || {};

      // Exclusão já agendada: segue a fase 1, não a de inatividade.
      if (paraMs(dados.exclusaoPrevistaEm) > 0) {
        continue;
      }

      const ultimaMovimentacao = await obterUltimaMovimentacaoMs(d.id);
      const ultimaAtividade =
        ultimaMovimentacao > 0
          ? ultimaMovimentacao
          : obterCriacaoIgrejaMs(dados);
      const diasSemMovimento =
        ultimaAtividade > 0
          ? Math.max(0, Math.floor((agora - ultimaAtividade) / MS_POR_DIA))
          : 0;

      if (ultimaAtividade <= 0 || agora - ultimaAtividade <= limiteMs) {
        console.log(
          `limpezaIgrejasExcluidas: igreja ${d.id} ativa ` +
            `(${diasSemMovimento} dia(s) sem movimento) — mantida.`
        );
        continue;
      }

      // Acesso vitalício: nunca é excluído por inatividade.
      if (ehAcessoVitalicio(dados)) {
        console.log(
          `limpezaIgrejasExcluidas: igreja ${d.id} vitalícia — nunca excluída.`
        );
        protegidas += 1;
        continue;
      }

      // Pagamento com os dias contando: espera só até o fim do
      // pagamento; a exclusão acontece na próxima varredura, pois
      // a inatividade já passa de 21 dias. O período grátis de
      // 90 dias NÃO protege (ver `fimPagamentoAtivoMs`).
      const fimPagamentoMs = fimPagamentoAtivoMs(dados);
      if (fimPagamentoMs > agora) {
        console.log(
          `limpezaIgrejasExcluidas: igreja ${d.id} com pagamento ativo até ` +
            `${new Date(fimPagamentoMs).toISOString()} — exclusão adiada.`
        );
        protegidas += 1;
        continue;
      }

      try {
        await excluirIgrejaCompleta(d.id, {
          solicitadoPor: "limpeza_inatividade",
          motivo: "inatividade_21_dias",
          ultimaMovimentacaoEm: ultimaMovimentacao > 0 ? ultimaMovimentacao : null,
        });
        excluidas += 1;
      } catch (error) {
        // Não interrompe a varredura: a igreja fica para a próxima
        // execução diária.
        console.error(`Erro ao excluir igreja inativa ${d.id} na limpeza:`, error);
      }
    }

    ultimoDoc = snap.docs[snap.docs.length - 1];
    if (snap.size < LIMITE_ESCRITAS_BATCH) break;
  }

  console.log(
    `limpezaIgrejasExcluidas: inatividade — ${verificadas} igreja(s) verificada(s), ${excluidas} excluída(s) por inatividade, ${protegidas} protegida(s) (vitalícia/pagamento ativo).`
  );
}

// ---------------------------------------------------------------------------
// Exclusão de igreja — agendada + manual (correção 9).
// ---------------------------------------------------------------------------
// Varredura diária das exclusões de igreja.
// Roda todo dia às 03:00 (horário de Brasília), em duas fases:
//   Fase 1 — exclusões agendadas que venceram (correção 9).
//   Fase 2 — igrejas sem movimentação há mais de
//     DIAS_INATIVIDADE_EXCLUSAO dias (nova funcionalidade).
// Uma falha numa igreja não impede as outras (cada uma tem seu
// próprio try/catch). Nenhuma leitura do app dispara exclusão.
exports.limpezaIgrejasExcluidas = onSchedule(
  { schedule: "0 3 * * *", timeZone: "America/Sao_Paulo" },
  async () => {
    const agora = Date.now();

    // Fase 1 — exclusões agendadas que venceram.
    const snap = await db
      .collection("igrejas")
      .where("exclusaoPrevistaEm", "<=", agora)
      .get();

    if (snap.empty) {
      console.log("limpezaIgrejasExcluidas: nenhuma igreja com exclusão vencida.");
    } else {
      console.log(
        `limpezaIgrejasExcluidas: ${snap.size} igreja(s) com exclusão vencida.`
      );

      for (const d of snap.docs) {
        const dados = d.data() || {};
        try {
          await excluirIgrejaCompleta(d.id, {
            solicitadoPor: dados.exclusaoSolicitadaPor || "agendamento",
            motivo: "exclusao_agendada_vencida",
          });
        } catch (error) {
          // Não interrompe a varredura: a igreja fica para a próxima
          // execução diária (o prazo continua vencido).
          console.error(`Erro ao excluir igreja ${d.id} na limpeza:`, error);
        }
      }
    }

    // Fase 2 — exclusão por inatividade.
    await excluirIgrejasInativas(agora);
  }
);

// POST / — exclusão imediata e manual de uma igreja.
// Corpo: { igrejaId }.
// Header: Authorization: Bearer <ID token do Firebase do usuário>.
// Só um `admin` da igreja consegue excluir; qualquer outra pessoa
// recebe 403 e nada é apagado. O app (`src/utils/igreja.js`) chama
// esta função — ele nunca mais apaga documentos de igreja direto.
exports.excluirIgreja = onRequest(async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") {
    return res.status(204).send("");
  }

  if (req.method !== "POST") {
    return res.status(405).json({ erro: "Use POST." });
  }

  const igrejaId = String(req.body?.igrejaId || "").trim();
  if (!igrejaId) {
    return res.status(400).json({ erro: "Igreja não identificada." });
  }

  // 1. Autentica o chamador pelo ID token do Firebase.
  const authHeader = String(req.headers.authorization || "");
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";
  if (!token) {
    return res.status(401).json({ erro: "Não autenticado." });
  }

  let uid;
  try {
    const decodificado = await admin.auth().verifyIdToken(token);
    uid = decodificado?.uid;
  } catch (error) {
    console.warn("excluirIgreja: token inválido.", error?.message || error);
    return res.status(401).json({ erro: "Não autenticado." });
  }
  if (!uid) {
    return res.status(401).json({ erro: "Não autenticado." });
  }

  // 2. Só um admin da igreja pode excluir.
  try {
    const ehAdmin = await chamadorEhAdminDaIgreja(uid, igrejaId);
    if (!ehAdmin) {
      console.warn(`excluirIgreja: usuário ${uid} não é admin da igreja ${igrejaId}.`);
      return res.status(403).json({ erro: "Apenas administradores da igreja podem excluí-la." });
    }

    // 3. Exclui no servidor (rotina única, idempotente).
    const resultado = await excluirIgrejaCompleta(igrejaId, {
      solicitadoPor: uid,
      motivo: "manual",
    });

    return res.status(200).json({
      ok: true,
      jaExcluida: resultado.jaExcluida,
      igrejaId: resultado.igrejaId,
      nomeIgreja: resultado.nomeIgreja,
      totalExcluidos: resultado.totalExcluidos,
      contagemPorColecao: resultado.contagemPorColecao,
    });
  } catch (error) {
    console.error(`Erro ao excluir igreja ${igrejaId}:`, error);
    return res.status(500).json({ erro: "Não foi possível excluir a igreja." });
  }
});

// COMPARTILHAMENTO DE RELATÓRIO POR QR — visualização pública
// -----------------------------------------------------------
// O app (tela de Relatórios) gera um PDF com os meses escolhidos,
// envia para o Storage em `relatorios/<shareId>.pdf` e grava os
// metadados em `relatoriosCompartilhados/<shareId>`:
//   { igrejaId, criadoPor, criadoEm, meses: ["AAAA-MM", ...],
//     arquivoPath }
// Esta função serve o PDF num link público (sem login): quem tem o
// link vê o relatório. Não há validade automática — o link some
// quando a partilha é excluída (a exclusão apaga o documento E o
// arquivo; sem o documento, esta função responde 404).
// Não há botão de baixar na página (uma pessoa decidida ainda
// consegue salvar/imprimir pelo navegador — limitação conhecida).
// A URL pública exata desta função só aparece no deploy.
// Nenhuma autenticação aqui por desenho: o link é público.

// Escapa texto vindo do banco antes de interpolar no HTML.
function escaparHtml(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Página servida quando o link não vale mais (partilha excluída ou
// shareId inválido) ou quando o arquivo do PDF não existe.
function paginaLinkIndisponivel() {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Link indisponível</title>
<style>
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: #f2f2f2; color: #222; margin: 0; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 16px; }
  main { background: #fff; border: 1px solid #ddd; border-radius: 8px; padding: 32px 24px; max-width: 420px; text-align: center; }
  h1 { margin: 0 0 12px; font-size: 20px; }
  p { margin: 0; font-size: 15px; color: #555; }
</style>
</head>
<body>
<main>
<h1>Link indisponível</h1>
<p>Este link de relatório não está mais disponível.</p>
</main>
</body>
</html>`;
}

// Página de visualização: cabeçalho com o nome da igreja e os
// meses cobertos, e o PDF embutido ocupando quase toda a tela.
// Sem botão de baixar.
function paginaVisualizacaoRelatorio(nomeIgreja, mesesFormatados) {
  const titulo = escaparHtml(nomeIgreja);
  const subtitulo = mesesFormatados
    ? `Relatório — ${escaparHtml(mesesFormatados)}`
    : "Relatório compartilhado";
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo} — Relatório</title>
<style>
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: #f2f2f2; color: #222; display: flex; flex-direction: column; }
  header { background: #fff; padding: 12px 16px; border-bottom: 1px solid #ddd; }
  header h1 { margin: 0; font-size: 18px; }
  header p { margin: 4px 0 0; font-size: 14px; color: #555; }
  iframe { flex: 1; width: 100%; border: 0; background: #fff; }
</style>
</head>
<body>
<header>
<h1>${titulo}</h1>
<p>${subtitulo}</p>
</header>
<iframe src="?pdf=1" title="Relatório em PDF"></iframe>
</body>
</html>`;
}

// GET /<shareId> — página de visualização do relatório.
// GET /<shareId>?pdf=1 — os bytes do PDF.
// O shareId vem do caminho da URL. Link público: sem autenticação.
exports.verRelatorio = onRequest(async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ erro: "Use GET." });
  }

  const shareId = String(req.path || "").replace(/^\/+/, "");
  if (!/^[A-Za-z0-9_-]+$/.test(shareId)) {
    return res.status(404).send(paginaLinkIndisponivel());
  }

  try {
    const snap = await db.collection("relatoriosCompartilhados").doc(shareId).get();
    if (!snap.exists) {
      return res.status(404).send(paginaLinkIndisponivel());
    }
    const dados = snap.data() || {};

    // ?pdf=1: serve os bytes do PDF.
    if (req.query && req.query.pdf === "1") {
      const arquivoPath =
        typeof dados.arquivoPath === "string" && dados.arquivoPath.length > 0
          ? dados.arquivoPath
          : `relatorios/${shareId}.pdf`;
      // Bucket padrão do projeto (psh-admin-8c0f7.firebasestorage.app).
      const arquivo = admin.storage().bucket().file(arquivoPath);
      const [existe] = await arquivo.exists();
      if (!existe) {
        return res.status(404).send(paginaLinkIndisponivel());
      }
      const [conteudo] = await arquivo.download();
      res.set("Content-Type", "application/pdf");
      res.set("Content-Disposition", 'inline; filename="relatorio.pdf"');
      return res.status(200).send(conteudo);
    }

    // Sem ?pdf=1: página de visualização com o PDF embutido.
    let nomeIgreja = "Relatório compartilhado";
    const igrejaId = dados.igrejaId;
    if (typeof igrejaId === "string" && igrejaId.length > 0) {
      const igrejaSnap = await db.collection("igrejas").doc(igrejaId).get();
      if (igrejaSnap.exists) {
        const nome = igrejaSnap.data() && igrejaSnap.data().nome;
        if (typeof nome === "string" && nome.length > 0) {
          nomeIgreja = nome;
        }
      }
    }

    // Meses "AAAA-MM" -> "MM/AAAA" (ex.: "11/2026, 12/2026").
    // Valores fora do formato são ignorados (nunca quebram a página).
    const meses = Array.isArray(dados.meses) ? dados.meses : [];
    const mesesFormatados = meses
      .filter((m) => typeof m === "string" && /^\d{4}-\d{2}$/.test(m))
      .map((m) => `${m.slice(5, 7)}/${m.slice(0, 4)}`)
      .join(", ");

    return res.status(200).send(paginaVisualizacaoRelatorio(nomeIgreja, mesesFormatados));
  } catch (error) {
    console.error(`Erro ao servir relatório compartilhado ${shareId}:`, error);
    return res.status(500).json({ erro: "Não foi possível carregar o relatório." });
  }
});
