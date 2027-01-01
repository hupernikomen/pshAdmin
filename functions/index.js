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
// CORREÇÃO 4 — Pagamento único para remover os anúncios, só no servidor
// ------------------------------------------------------------------------
// ANTES: a liberação do relatório era feita pelo próprio celular
// (`salvarLiberacaoRelatorioNaIgreja`, no app, gravava
// `relatorioExpiraEm` direto no Firestore sem nenhuma verificação de
// pagamento) e o app esperava endpoints `criar-pix` / `status-pix`
// que não existiam no backend — e a URL do backend vinha de uma
// variável de ambiente Expo que não existe num app React Native CLI.
//
// DEPOIS (28 Dez 2026 — NÃO EXISTE MAIS PLANO; premium é para sempre):
// - Nova função `mercadoPagoPagamentos` com os endpoints que o app já
//   esperava: `POST /criar-pix` (cria o pagamento Pix no Mercado Pago
//   e devolve `paymentId`, `qrCode`, `qrCodeBase64` e `status`) e
//   `GET /status-pix/:paymentId` (consulta o status real do pagamento).
//   O preço (R$ 14,90) é definido AQUI, no servidor — o valor enviado
//   pelo app é ignorado, para ninguém conseguir gerar um Pix de
//   R$ 0,01 e remover os anúncios.
// - O pagamento é ÚNICO (R$ 14,90, uma só vez, sem mensalidade e sem
//   renovação). O webhook, ao confirmar o pagamento aprovado do tipo
//   `REMOVER_ANUNCIOS`, grava SÓ `isPremium: true` no documento da
//   igreja — sem data de expiração, sem prazo. Os nomes antigos
//   (`RELATORIO_15_DIAS`, `REMOVER_ANUNCIOS_15_DIAS`) ainda são
//   aceitos por compatibilidade com Pix gerados antes da troca, mas
//   liberam o mesmo premium para sempre (e com o preço novo: um Pix
//   antigo de R$ 1,00 não libera nada). Os planos MENSAL/ANUAL foram
//   removidos. O webhook grava ainda `ultimoPagamentoPremiumEm` e
//   `valorUltimoPagamentoPremium` como registro do pagamento.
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
//   4. Testar: gerar um Pix de R$ 14,90 pelo app, pagar, e conferir
//      no log (`firebase functions:log`) se o webhook marcou
//      `isPremium: true` e se a tela de pagamento mostra a confirmação.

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
const crypto = require("crypto");
const { onRequest } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const {
  onDocumentCreated,
  onDocumentUpdated,
} = require("firebase-functions/v2/firestore");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");

admin.initializeApp();
const db = admin.firestore();

// Segredos gerenciados pelo Firebase Secret Manager.
//   MP_ACCESS_TOKEN  — Access Token de produção (correção 1)
//   MP_WEBHOOK_SECRET — chave secreta de webhook da aplicação (correção 2)
const mpAccessToken = defineSecret("MP_ACCESS_TOKEN");
const mpWebhookSecret = defineSecret("MP_WEBHOOK_SECRET");

// Preço do pagamento único para remover os anúncios — definido NO
// SERVIDOR. Tem que ser igual ao de `src/constants/appConfig.js`
// (APP_CONFIG): VALOR_PREMIUM_PIX = 14.9. O valor enviado pelo app
// é ignorado.
const VALOR_PREMIUM_PIX = 14.9;

// URL pública do webhook (a mesma configurada em
// Mercado Pago Developers → Webhooks). Os pagamentos criados aqui
// carregam essa URL, para o Mercado Pago avisar o webhook quando
// o Pix for pago.
const MP_WEBHOOK_URL = "https://mercadopagowebhook-3k7ecdoztq-uc.a.run.app";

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
//   motivo: "exclusao_agendada_vencida" ou "manual".
// É idempotente: se a igreja já não existir e não restar nenhum
// documento dela, devolve `jaExcluida: true` sem apagar nada e sem
// gravar outra auditoria. Se uma execução anterior parou no meio, a
// próxima retoma e apaga o que restou.
// Código de erro quando a exclusão é recusada porque a igreja já
// pagou o Premium (R$ 14,90). A rotina única de exclusão lança este
// erro e os três caminhos que apagam igreja (endpoint manual, painel
// e varredura de exclusão agendada) o reconhecem para responder do
// jeito certo em cada um.
const ERRO_IGREJA_PREMIUM = "IGREJA_PREMIUM_NAO_PODE_SER_EXCLUIDA";

async function excluirIgrejaCompleta(igrejaId, { solicitadoPor = null, motivo = "manual" } = {}) {
  if (!igrejaId) {
    throw new Error("Igreja não identificada.");
  }

  const igrejaRef = db.collection("igrejas").doc(String(igrejaId));
  const igrejaSnap = await igrejaRef.get();
  const igrejaExiste = igrejaSnap.exists;
  const nomeIgreja = igrejaExiste
    ? String(igrejaSnap.data()?.nome || "Igreja")
    : null;

  // Igreja Premium (pagou R$ 14,90) não pode ser excluída por ninguém —
  // nem admin da igreja, nem desenvolvedor. A trava fica aqui, na
  // rotina única de exclusão, para nenhum caminho (manual, painel ou
  // exclusão agendada) conseguir apagar uma igreja que já pagou.
  if (igrejaExiste && igrejaSnap.data()?.isPremium === true) {
    throw new Error(ERRO_IGREJA_PREMIUM);
  }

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

// Permissão especial de desenvolvedor (dono do app).
// Coleção `permissoesDev`: um documento por e-mail (id = e-mail em
// minúsculas), com `permissoes` = lista de nomes, ex.: ["excluirIgreja"].
// Quem tem a permissão pode fazer aquela ação em QUALQUER igreja, sem
// precisar ser membro dela. Gerenciado no Console do Firebase (só o
// dono do projeto edita — as regras negam o acesso do app).
async function chamadorTemPermissaoDev(uid, email, permissao) {
  if (!permissao) return false;
  let emailNormalizado = String(email || "").trim().toLowerCase();
  if (!emailNormalizado && uid) {
    try {
      const usuario = await admin.auth().getUser(String(uid));
      emailNormalizado = String(usuario?.email || "").trim().toLowerCase();
    } catch (e) {
      console.warn("permissoesDev: não foi possível obter o e-mail do chamador.", e?.message || e);
      return false;
    }
  }
  if (!emailNormalizado) return false;
  try {
    const snap = await db.collection("permissoesDev").doc(emailNormalizado).get();
    if (!snap.exists) {
      console.log(`permissoesDev: documento ${emailNormalizado} não existe.`);
      return false;
    }
    const dados = snap.data() || {};
    // Procura o campo de permissões pelo nome normalizado (minúsculas,
    // sem acento) — aceita "permissoes", "permissões", "Permissoes" etc.
    // Se não achar pelo nome, procura a permissão em qualquer campo do
    // documento: só o dono do projeto escreve aqui, então o valor vale
    // onde estiver.
    const contemPermissao = (valor) => {
      if (Array.isArray(valor)) return valor.includes(permissao);
      if (typeof valor === "string") return valor === permissao;
      if (valor && typeof valor === "object") return Object.values(valor).includes(permissao);
      return false;
    };
    let permissoes;
    for (const [chave, valor] of Object.entries(dados)) {
      if (String(chave).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() === "permissoes") {
        permissoes = valor;
        break;
      }
    }
    if (permissoes === undefined) {
      for (const valor of Object.values(dados)) {
        if (contemPermissao(valor)) {
          permissoes = valor;
          break;
        }
      }
    }
    // Log de diagnóstico (31 Dez 2026): mostra os campos que o
    // documento realmente tem e o valor encontrado.
    console.log(`permissoesDev: ${emailNormalizado} campos=${JSON.stringify(Object.keys(dados))} permissoes=${JSON.stringify(permissoes)} (tipo ${Array.isArray(permissoes) ? "array" : typeof permissoes}).`);
    return contemPermissao(permissoes);
  } catch (e) {
    console.warn("permissoesDev: falha ao ler a permissão.", e?.message || e);
    return false;
  }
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

// POST /criar-pix — cria um pagamento Pix único de R$ 14,90 para remover os anúncios para sempre.
// Corpo aceito (o que o app envia): transaction_amount, description, email,
// external_reference (id da igreja) e metadata { igreja_id, plano }.
// O valor e os dias são definidos pelo SERVIDOR; o que vem do app é ignorado.
async function criarPagamentoPix(req, res, token, uid) {
  const corpo = req.body || {};
  const plano = corpo?.metadata?.plano || corpo?.plano || "REMOVER_ANUNCIOS";
  const igrejaId =
    corpo?.external_reference || corpo?.metadata?.igreja_id || "";
  const email =
    typeof corpo?.email === "string" && corpo.email.includes("@")
      ? corpo.email
      : "tesoureiro@apptig.com";
  const descricao =
    typeof corpo?.description === "string" && corpo.description.trim()
      ? corpo.description.trim()
      : "Remover anúncios para sempre - Igreja";

  // Aceita o nome novo e os antigos (Pix gerados antes da troca, ou app
  // antigo ainda instalado, continuam valendo).
  if (
    plano !== "REMOVER_ANUNCIOS" &&
    plano !== "REMOVER_ANUNCIOS_15_DIAS" &&
    plano !== "RELATORIO_15_DIAS"
  ) {
    return res.status(400).json({ erro: "Tipo de pagamento não suportado." });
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
    Number(corpo.transaction_amount) !== VALOR_PREMIUM_PIX
  ) {
    console.warn(
      `criar-pix: valor enviado pelo app (${corpo.transaction_amount}) difere do preço do servidor (${VALOR_PREMIUM_PIX}). Usando o preço do servidor.`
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
        transaction_amount: VALOR_PREMIUM_PIX,
        description: descricao,
        payment_method_id: "pix",
        payer: { email },
        external_reference: String(igrejaId),
        notification_url: MP_WEBHOOK_URL,
        metadata: {
          igreja_id: String(igrejaId),
          plano: "REMOVER_ANUNCIOS",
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
        const plano = paymentData.metadata?.plano || "";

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

        // 4. Liberação — SÓ no servidor. Não existe mais plano: o
        // único pagamento é o único de R$ 14,90 para remover os
        // anúncios para sempre (`REMOVER_ANUNCIOS`; os nomes antigos
        // `RELATORIO_15_DIAS` e `REMOVER_ANUNCIOS_15_DIAS` ainda são
        // aceitos por compatibilidade com Pix gerados antes da troca,
        // mas liberam o mesmo premium para sempre — e com o preço
        // novo). Exige o valor cheio (R$ 14,90) e grava SÓ
        // `isPremium: true` — sem data de expiração.
        if (
          plano === "REMOVER_ANUNCIOS" ||
          plano === "REMOVER_ANUNCIOS_15_DIAS" ||
          plano === "RELATORIO_15_DIAS"
        ) {
          if (paymentData.transaction_amount < VALOR_PREMIUM_PIX) {
            console.warn(
              `Pagamento ${paymentId} de remoção de anúncios com valor abaixo de R$ ${VALOR_PREMIUM_PIX.toFixed(2)} — nada a liberar.`
            );
            return res.status(200).send("OK");
          }

          await igrejaRef.update({
            isPremium: true,
            ultimoPagamentoPremiumEm: Date.now(),
            valorUltimoPagamentoPremium: paymentData.transaction_amount,
            ultimoPagamentoId: String(paymentId),
            ultimoPagamentoEm: Date.now(),
            updatedAt: Date.now(),
          });

          console.log(
            `Sucesso: Anúncios removidos para sempre para a igreja ${igrejaId} (Pagamento ${paymentId}).`
          );
        } else {
          // Pagamento de outro tipo (ex.: criado fora do app, sem o
          // identificador `REMOVER_ANUNCIOS`): não libera nada.
          console.warn(
            `Pagamento ${paymentId} aprovado com tipo "${plano}" — sem liberação (só REMOVER_ANUNCIOS libera).`
          );
          return res.status(200).send("OK");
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
// Exclusão de igreja — agendada + manual (correção 9).
// ---------------------------------------------------------------------------
// Varredura diária das exclusões de igreja.
// Roda todo dia às 03:00 (horário de Brasília) e exclui as igrejas
// com exclusão agendada que venceu (correção 9). Não há mais
// exclusão automática por inatividade — a regra foi retirada em
// 28 Dez 2026 (era perigosa: uma igreja parada podia sumir sem
// ninguém pedir). Uma falha numa igreja não impede as outras
// (cada uma tem seu próprio try/catch). Nenhuma leitura do app
// dispara exclusão.
exports.limpezaIgrejasExcluidas = onSchedule(
  { schedule: "0 3 * * *", timeZone: "America/Sao_Paulo" },
  async () => {
    const agora = Date.now();

    // Exclusões agendadas que venceram.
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
          if (error?.message === ERRO_IGREJA_PREMIUM) {
            // A igreja virou Premium depois de agendar a exclusão:
            // cancela o agendamento para a varredura não tentar de
            // novo todo dia. A igreja fica — só o agendamento some.
            try {
              await db.collection("igrejas").doc(d.id).update({
                exclusaoPrevistaEm: null,
                exclusaoSolicitadaPor: null,
              });
              console.log(`limpezaIgrejasExcluidas: igreja ${d.id} é Premium — agendamento de exclusão cancelado.`);
            } catch (e) {
              console.error(`limpezaIgrejasExcluidas: não consegui cancelar o agendamento da igreja Premium ${d.id}:`, e);
            }
          } else {
            // Não interrompe a varredura: a igreja fica para a próxima
            // execução diária (o prazo continua vencido).
            console.error(`Erro ao excluir igreja ${d.id} na limpeza:`, error);
          }
        }
      }
    }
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
  let emailChamador = "";
  try {
    const decodificado = await admin.auth().verifyIdToken(token);
    uid = decodificado?.uid;
    emailChamador = String(decodificado?.email || "");
  } catch (error) {
    console.warn("excluirIgreja: token inválido.", error?.message || error);
    return res.status(401).json({ erro: "Não autenticado." });
  }
  if (!uid) {
    return res.status(401).json({ erro: "Não autenticado." });
  }

  // 2. Pode excluir quem for admin da igreja OU tiver a permissão de
  // desenvolvedor `excluirIgreja` (coleção `permissoesDev`). A exclusão
  // por dev fica registrada na auditoria com o motivo "manual-dev".
  try {
    const ehDev = await chamadorTemPermissaoDev(uid, emailChamador, "excluirIgreja");
    const ehAdmin = ehDev ? true : await chamadorEhAdminDaIgreja(uid, igrejaId);
    // Log de diagnóstico (31 Dez 2026): prova que o código com a
    // checagem de dev está no ar e mostra o que ela decidiu. Se esta
    // linha não aparecer no registro da função, o deploy não atualizou
    // a função e ela ainda é a versão antiga (só admin da igreja).
    console.log(`excluirIgreja: chamador ${uid} (${emailChamador || "sem e-mail"}) ehDev=${ehDev} igreja=${igrejaId}.`);
    if (!ehAdmin) {
      console.warn(`excluirIgreja: usuário ${uid} não é admin da igreja ${igrejaId}.`);
      return res.status(403).json({ erro: "Apenas administradores da igreja podem excluí-la." });
    }

    // 3. Exclui no servidor (rotina única, idempotente).
    const resultado = await excluirIgrejaCompleta(igrejaId, {
      solicitadoPor: uid,
      motivo: ehDev ? "manual-dev" : "manual",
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
    if (error?.message === ERRO_IGREJA_PREMIUM) {
      console.warn(`excluirIgreja: igreja ${igrejaId} é Premium e não pode ser excluída.`);
      return res.status(403).json({ erro: "Esta igreja já pagou o Premium e não pode ser excluída." });
    }
    console.error(`Erro ao excluir igreja ${igrejaId}:`, error);
    return res.status(500).json({ erro: "Não foi possível excluir a igreja." });
  }
});

// ---------------------------------------------------------------------------
// APROVAÇÃO DE RELATÓRIO PELO CONSELHO FISCAL (29 Dez 2026).
// ---------------------------------------------------------------------------
// Na assembleia, o tesoureiro lê o relatório financeiro e o Conselho
// Fiscal dá o parecer — aprovando ou não. No app, o fluxo é:
//   1. O tesoureiro (ou o admin) seleciona os meses na tela de
//      Relatórios e pede a aprovação. O app gera o PDF daqueles
//      meses, sobe uma cópia para o Storage
//      (`relatorios/aprovacao-{aprovacaoId}.pdf`) e chama
//      `pedirAprovacaoRelatorio` — o PDF fica guardado para sempre,
//      é o documento aprovado, congelado no momento do pedido.
//   2. O fiscal vê o pedido pendente e responde por
//      `responderAprovacaoRelatorio` (aprova ou não aprova, com
//      motivo). Basta 1 fiscal aprovar.
//   3. Se reprovado, o tesoureiro corrige e reenvia — cada reenvio
//      é um pedido NOVO, com PDF novo; o reprovado fica no
//      histórico, com o motivo.
//   4. Os avisos por push são enviados pelos triggers abaixo, que
//      leem os pedidos em `aprovacoesRelatorio`: pedido novo avisa
//      os fiscais da igreja; o parecer avisa quem pediu e os admins
//      da igreja. O escopo é SEMPRE a igreja do pedido (a busca é
//      `membros where igrejaId == X`) — ninguém de outra igreja é
//      notificado.
//
// POR QUE O PAPEL É VERIFICADO AQUI (e não nas regras): os
// documentos de membro têm IDs automáticos (`addDoc`), então as
// regras do Firestore não conseguem procurar "o membro deste
// usuário nesta igreja" — o mesmo motivo pelo qual `excluirIgreja`
// valida o papel aqui (ver `chamadorEhAdminDaIgreja`). As regras
// de `aprovacoesRelatorio` negam `create` e `update` a clientes
// (`allow create, update: if false`) — só o servidor escreve o
// status. O cancelamento de um pedido pendente é a única escrita
// direta do app (só quem criou, por regra).
//
// Documento `aprovacoesRelatorio/{aprovacaoId}`:
//   { igrejaId, meses: ["AAAA-MM", ...], arquivoPath,
//     criadoPor, criadoPorNome, criadoEm,
//     status: "pendente" | "aprovado" | "reprovado",
//     aprovadoPor, aprovadoPorNome, aprovadoEm,
//     reprovadoPor, reprovadoPorNome, reprovadoEm, motivoReprovacao }

// Verifica se o chamador é `tesoureiro` ou `admin` da igreja
// (membro em `membros` com o uid dele e um desses papéis) —
// análogo ao `chamadorEhAdminDaIgreja` da exclusão. Usado pelo
// pedido de aprovação: o fiscal não pede aprovação do próprio
// relatório. (O nome de quem pede vem de outra leitura do mesmo
// documento — ver `nomeDoMembro`.)
async function chamadorEhTesoureiroOuAdmin(uid, igrejaId) {
  if (!uid || !igrejaId) return false;
  const snap = await db
    .collection("membros")
    .where("igrejaId", "==", String(igrejaId))
    .where("uid", "==", String(uid))
    .limit(1)
    .get();
  if (snap.empty) return false;
  const papel = snap.docs[0].data()?.papel;
  return papel === "tesoureiro" || papel === "admin";
}

// Verifica se o chamador é Conselheiro Fiscal da igreja (membro em
// `membros` com o uid dele e papel "fiscal" — "leitura" é o valor
// legado das versões ≤1.5.7, que ainda existe em membros antigos).
// Usado pela resposta ao pedido.
async function chamadorEhFiscalDaIgreja(uid, igrejaId) {
  if (!uid || !igrejaId) return false;
  const snap = await db
    .collection("membros")
    .where("igrejaId", "==", String(igrejaId))
    .where("uid", "==", String(uid))
    .limit(1)
    .get();
  if (snap.empty) return false;
  const papel = snap.docs[0].data()?.papel;
  return papel === "fiscal" || papel === "leitura";
}

// Nome de exibição de um membro: o nome gravado no documento do
// membro, ou o prefixo do e-mail. O token do Firebase também traz
// o e-mail (`decodificado.email`) como último recurso.
function nomeDoMembro(dadosMembro, email) {
  const nome = String(
    dadosMembro?.nome ||
      dadosMembro?.displayName ||
      dadosMembro?.usuarioNome ||
      ""
  ).trim();
  if (nome) return nome;
  const emailLimpo = String(email || "").trim();
  if (emailLimpo.includes("@")) return emailLimpo.split("@")[0];
  return "";
}

// Meses "AAAA-MM" -> "MM/AAAA" (ex.: "10/2026, 11/2026"). Valores
// fora do formato são ignorados (nunca quebram a notificação).
function formatarMesesTexto(meses) {
  if (!Array.isArray(meses)) return "";
  return meses
    .filter((m) => typeof m === "string" && /^\d{4}-\d{2}$/.test(m))
    .sort()
    .map((m) => `${m.slice(5, 7)}/${m.slice(0, 4)}`)
    .join(", ");
}

function mesesAprovacaoValidos(meses) {
  return (
    Array.isArray(meses) &&
    meses.length >= 1 &&
    meses.length <= 12 &&
    meses.every((m) => typeof m === "string" && /^\d{4}-\d{2}$/.test(m))
  );
}

// Autentica o chamador pelo ID token do Firebase (mesmo padrão do
// `excluirIgreja`). Devolve o uid, ou responde 401 e devolve null.
async function autenticarChamadorAprovacao(req, res) {
  const authHeader = String(req.headers.authorization || "");
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";
  if (!token) {
    res.status(401).json({ erro: "Não autenticado." });
    return null;
  }

  try {
    const decodificado = await admin.auth().verifyIdToken(token);
    if (!decodificado?.uid) {
      res.status(401).json({ erro: "Não autenticado." });
      return null;
    }
    return decodificado;
  } catch (error) {
    console.warn(
      "aprovação de relatório: token inválido.",
      error?.message || error
    );
    res.status(401).json({ erro: "Não autenticado." });
    return null;
  }
}

// POST / — cria um pedido de aprovação de relatório.
// Corpo: { aprovacaoId, igrejaId, meses, arquivoPath, criadoPorNome }.
// Header: Authorization: Bearer <ID token do Firebase do usuário>.
// Só `tesoureiro` ou `admin` da igreja conseguem pedir; qualquer
// outra pessoa recebe 403 e nada é criado. O PDF já foi enviado
// pelo app para `relatorios/aprovacao-{aprovacaoId}.pdf` — a função
// confere que o arquivo existe antes de criar o pedido.
exports.pedirAprovacaoRelatorio = onRequest(async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") {
    return res.status(204).send("");
  }

  if (req.method !== "POST") {
    return res.status(405).json({ erro: "Use POST." });
  }

  const aprovacaoId = String(req.body?.aprovacaoId || "").trim();
  const igrejaId = String(req.body?.igrejaId || "").trim();
  const meses = req.body?.meses;
  const arquivoPath = String(req.body?.arquivoPath || "").trim();
  const criadoPorNomeCorpo = String(req.body?.criadoPorNome || "").trim();

  if (!aprovacaoId || !/^[A-Za-z0-9_-]+$/.test(aprovacaoId)) {
    return res.status(400).json({ erro: "Pedido não identificado." });
  }
  if (!igrejaId) {
    return res.status(400).json({ erro: "Igreja não identificada." });
  }
  if (!mesesAprovacaoValidos(meses)) {
    return res.status(400).json({ erro: "Selecione ao menos um mês." });
  }
  if (arquivoPath !== `relatorios/aprovacao-${aprovacaoId}.pdf`) {
    return res.status(400).json({ erro: "Arquivo do relatório inválido." });
  }

  // 1. Autentica o chamador pelo ID token do Firebase.
  const decodificado = await autenticarChamadorAprovacao(req, res);
  if (!decodificado) return undefined;
  const uid = decodificado.uid;

  try {
    // 2. Só tesoureiro ou admin da igreja podem pedir.
    const podePedir = await chamadorEhTesoureiroOuAdmin(uid, igrejaId);
    if (!podePedir) {
      console.warn(
        `pedirAprovacaoRelatorio: usuário ${uid} não é tesoureiro nem admin da igreja ${igrejaId}.`
      );
      return res.status(403).json({
        erro: "Apenas o tesoureiro ou o administrador podem pedir a aprovação.",
      });
    }
    // O nome de quem pede vem do documento do membro (o helper
    // acima só devolve o booleano).
    const membroSnap = await db
      .collection("membros")
      .where("igrejaId", "==", igrejaId)
      .where("uid", "==", uid)
      .limit(1)
      .get();
    const nomeMembro = membroSnap.empty
      ? ""
      : nomeDoMembro(membroSnap.docs[0].data(), decodificado.email);

    const docRef = db.collection("aprovacoesRelatorio").doc(aprovacaoId);

    // 3. Idempotência: se o pedido já existe (o app repetiu a
    //    chamada por falha de rede), devolve o existente sem criar
    //    outro — desde que seja do mesmo solicitante.
    const existenteSnap = await docRef.get();
    if (existenteSnap.exists) {
      const existente = existenteSnap.data() || {};
      if (existente.criadoPor !== uid) {
        return res
          .status(409)
          .json({ erro: "Já existe um pedido com este identificador." });
      }
      return res.status(200).json({
        ok: true,
        aprovacaoId,
        criadoPor: existente.criadoPor || uid,
        criadoPorNome: existente.criadoPorNome || "",
        criadoEm: existente.criadoEm || 0,
        status: existente.status || "pendente",
      });
    }

    // 4. Não pode haver outro pedido pendente para exatamente os
    //    mesmos meses (o app já bloqueia na tela — isto é a defesa
    //    em profundidade, para chamadas diretas à função). A busca
    //    é só por `igrejaId` e o `status` é filtrado aqui — uma
    //    query composta (`igrejaId` + `status`) exigiria índice
    //    composto no console (o app evita isso em todo lugar).
    const mesesOrdenados = [...meses].sort();
    const daIgrejaSnap = await db
      .collection("aprovacoesRelatorio")
      .where("igrejaId", "==", igrejaId)
      .get();
    const duplicado = daIgrejaSnap.docs.some((d) => {
      const dados = d.data() || {};
      if (dados.status !== "pendente") return false;
      const outros = Array.isArray(dados.meses)
        ? [...dados.meses].sort()
        : [];
      return (
        outros.length === mesesOrdenados.length &&
        outros.every((m, i) => m === mesesOrdenados[i])
      );
    });
    if (duplicado) {
      return res.status(409).json({
        erro: "Já existe um pedido pendente para esses meses.",
      });
    }

    // 5. O PDF tem que existir no Storage antes do pedido nascer —
    //    sem ele, o fiscal não teria o que visualizar.
    const arquivo = admin
      .storage()
      .bucket()
      .file(arquivoPath);
    const [existe] = await arquivo.exists();
    if (!existe) {
      return res.status(400).json({
        erro: "O PDF do relatório não foi encontrado. Gere o relatório novamente.",
      });
    }

    const agora = Date.now();
    await docRef.set({
      igrejaId,
      meses: mesesOrdenados,
      arquivoPath,
      criadoPor: uid,
      criadoPorNome: nomeMembro || criadoPorNomeCorpo || "",
      criadoEm: agora,
      status: "pendente",
      aprovadoPor: null,
      aprovadoPorNome: "",
      aprovadoEm: null,
      reprovadoPor: null,
      reprovadoPorNome: "",
      reprovadoEm: null,
      motivoReprovacao: "",
    });

    console.log(
      `Pedido de aprovação ${aprovacaoId} criado para a igreja ${igrejaId} (${formatarMesesTexto(mesesOrdenados)}).`
    );

    return res.status(200).json({
      ok: true,
      aprovacaoId,
      criadoPor: uid,
      criadoPorNome: nomeMembro || criadoPorNomeCorpo || "",
      criadoEm: agora,
      status: "pendente",
    });
  } catch (error) {
    console.error(
      `Erro ao criar pedido de aprovação ${aprovacaoId}:`,
      error
    );
    return res
      .status(500)
      .json({ erro: "Não foi possível enviar o pedido de aprovação." });
  }
});

// POST / — registra o parecer do Conselho Fiscal num pedido.
// Corpo: { aprovacaoId, decisao: "aprovado" | "reprovado", motivo }.
// Header: Authorization: Bearer <ID token do Firebase do usuário>.
// Só um Conselheiro Fiscal da igreja consegue responder; o pedido
// tem que estar pendente; quem responde não pode ser quem pediu. O
// motivo é obrigatório quando a decisão é "reprovado" — é o que o
// tesoureiro vai ver para corrigir o relatório.
exports.responderAprovacaoRelatorio = onRequest(async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") {
    return res.status(204).send("");
  }

  if (req.method !== "POST") {
    return res.status(405).json({ erro: "Use POST." });
  }

  const aprovacaoId = String(req.body?.aprovacaoId || "").trim();
  const decisao = String(req.body?.decisao || "").trim();
  const motivo = String(req.body?.motivo || "").trim();

  if (!aprovacaoId) {
    return res.status(400).json({ erro: "Pedido não identificado." });
  }
  if (decisao !== "aprovado" && decisao !== "reprovado") {
    return res
      .status(400)
      .json({ erro: "Decisão inválida: escolha aprovar ou não aprovar." });
  }
  if (decisao === "reprovado" && !motivo) {
    return res.status(400).json({
      erro: "Informe o motivo para o tesoureiro corrigir o relatório.",
    });
  }

  // 1. Autentica o chamador pelo ID token do Firebase.
  const decodificado = await autenticarChamadorAprovacao(req, res);
  if (!decodificado) return undefined;
  const uid = decodificado.uid;

  try {
    const docRef = db.collection("aprovacoesRelatorio").doc(aprovacaoId);

    // 2. A leitura do pedido, a checagem do papel e a gravação do
    //    parecer acontecem numa transação: dois fiscais respondendo
    //    ao mesmo tempo não conseguem aprovar o pedido duas vezes.
    const resultado = await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) {
        return { erro: "Pedido não encontrado.", status: 404 };
      }
      const pedido = snap.data() || {};

      if (pedido.status !== "pendente") {
        return { erro: "Este pedido já foi respondido.", status: 409 };
      }

      if (pedido.criadoPor === uid) {
        return {
          erro: "Você não pode responder ao próprio pedido.",
          status: 403,
        };
      }

      // O papel de fiscal é verificado aqui (as regras não
      // conseguem — ver o cabeçalho desta seção).
      const ehFiscal = await chamadorEhFiscalDaIgreja(
        uid,
        String(pedido.igrejaId)
      );
      if (!ehFiscal) {
        return {
          erro: "Apenas o Conselheiro Fiscal pode dar o parecer.",
          status: 403,
        };
      }
      // O nome do fiscal vem do documento do membro (o helper
      // acima só devolve o booleano).
      const membroSnap = await db
        .collection("membros")
        .where("igrejaId", "==", String(pedido.igrejaId))
        .where("uid", "==", uid)
        .limit(1)
        .get();
      const nomeFiscal = membroSnap.empty
        ? ""
        : nomeDoMembro(membroSnap.docs[0].data(), decodificado.email);

      const agora = Date.now();
      const atualizacao =
        decisao === "aprovado"
          ? {
              status: "aprovado",
              aprovadoPor: uid,
              aprovadoPorNome: nomeFiscal,
              aprovadoEm: agora,
            }
          : {
              status: "reprovado",
              reprovadoPor: uid,
              reprovadoPorNome: nomeFiscal,
              reprovadoEm: agora,
              motivoReprovacao: motivo,
            };
      tx.update(docRef, atualizacao);

      return { ok: true, nomeFiscal, atualizacao };
    });

    if (!resultado.ok) {
      console.warn(
        `responderAprovacaoRelatorio: pedido ${aprovacaoId} recusado (${resultado.status}): ${resultado.erro}`
      );
      return res
        .status(resultado.status || 400)
        .json({ erro: resultado.erro });
    }

    const atualizadoSnap = await docRef.get();
    const atualizado = atualizadoSnap.data() || {};
    console.log(
      `Pedido de aprovação ${aprovacaoId} ${decisao} por ${uid} (${resultado.nomeFiscal}).`
    );

    return res.status(200).json({
      ok: true,
      aprovacao: {
        aprovacaoId,
        igrejaId: atualizado.igrejaId || null,
        meses: Array.isArray(atualizado.meses) ? atualizado.meses : [],
        arquivoPath: atualizado.arquivoPath || null,
        criadoPor: atualizado.criadoPor || null,
        criadoPorNome: atualizado.criadoPorNome || "",
        criadoEm: atualizado.criadoEm || 0,
        status: atualizado.status || decisao,
        aprovadoPor: atualizado.aprovadoPor || null,
        aprovadoPorNome: atualizado.aprovadoPorNome || "",
        aprovadoEm: atualizado.aprovadoEm || 0,
        reprovadoPor: atualizado.reprovadoPor || null,
        reprovadoPorNome: atualizado.reprovadoPorNome || "",
        reprovadoEm: atualizado.reprovadoEm || 0,
        motivoReprovacao: atualizado.motivoReprovacao || "",
      },
    });
  } catch (error) {
    console.error(
      `Erro ao responder pedido de aprovação ${aprovacaoId}:`,
      error
    );
    return res
      .status(500)
      .json({ erro: "Não foi possível registrar o parecer." });
  }
});

// ---------------------------------------------------------------------------
// Push da aprovação de relatório (FCM).
// ---------------------------------------------------------------------------
// O app registra o token FCM de cada aparelho em
// `usuarios/{uid}.fcmTokens` (ver `src/services/pushNotifications.js`).
// Estes triggers leem os pedidos em `aprovacoesRelatorio` e enviam
// o aviso SÓ para os membros daquela igreja:
//   - pedido criado (pendente) → todos os fiscais da igreja;
//   - parecer (aprovado/reprovado) → quem pediu + os admins da
//     igreja, exceto quem deu o parecer.
// A busca é sempre `membros where igrejaId == <a igreja do pedido>`
// — nenhum membro de outra igreja entra na lista, por construção.
// Tokens inválidos (aparelho desinstalado, token expirado) são
// removidos do documento do usuário, para a lista não acumular
// tokens mortos.

// Lista os membros de uma igreja com um dos papéis informados.
// Devolve [{ uid, email, nome }] sem repetir uid (um usuário pode
// ter mais de um documento de membro na mesma igreja).
async function buscarMembrosPorPapel(igrejaId, papeis) {
  const snap = await db
    .collection("membros")
    .where("igrejaId", "==", String(igrejaId))
    .get();
  const porUid = new Map();
  snap.forEach((d) => {
    const dados = d.data() || {};
    const papel = dados.papel === "leitura" ? "fiscal" : dados.papel;
    if (!papeis.includes(papel)) return;
    const uid = String(dados.uid || "");
    if (!uid || porUid.has(uid)) return;
    porUid.set(uid, {
      uid,
      email: String(dados.email || ""),
      nome: nomeDoMembro(dados, dados.email),
    });
  });
  return Array.from(porUid.values());
}

// Lê os tokens FCM dos usuários informados (`usuarios/{uid}`).
// Devolve [{ uid, token }] — um usuário pode ter vários aparelhos.
async function buscarTokensDeUsuarios(uids) {
  const pares = [];
  for (const uid of uids) {
    try {
      const snap = await db.collection("usuarios").doc(String(uid)).get();
      if (!snap.exists) continue;
      const tokens = snap.data()?.fcmTokens;
      if (!Array.isArray(tokens)) continue;
      tokens.forEach((t) => {
        if (typeof t === "string" && t.length > 0) {
          pares.push({ uid: String(uid), token: t });
        }
      });
    } catch (e) {
      console.log(`Push: não foi possível ler tokens de ${uid}:`, e);
    }
  }
  return pares;
}

// Envia a notificação para os tokens informados e remove do
// documento do usuário os tokens que o FCM diz que não existem
// mais (aparelho desinstalado ou token expirado).
async function enviarPushAprovacao({ paresToken, title, body, data }) {
  if (!paresToken || paresToken.length === 0) {
    console.log("Push aprovação: ninguém com token para avisar.");
    return;
  }

  const messages = paresToken.map(({ token }) => ({
    token,
    notification: { title, body },
    data: {
      tipo: "aprovacao_relatorio",
      aprovacaoId: String(data?.aprovacaoId || ""),
      igrejaId: String(data?.igrejaId || ""),
      status: String(data?.status || ""),
    },
  }));

  let resposta;
  try {
    resposta = await admin.messaging().sendEach(messages);
  } catch (e) {
    console.error("Push aprovação: erro ao enviar:", e);
    return;
  }

  const invalidos = [];
  (resposta?.responses || []).forEach((r, i) => {
    if (r.success) return;
    const codigo = r.error?.code || "";
    if (
      codigo === "messaging/invalid-registration-token" ||
      codigo === "messaging/registration-token-not-registered"
    ) {
      invalidos.push(paresToken[i]);
    } else {
      console.log(
        `Push aprovação: falha ao enviar para ${paresToken[i]?.uid}:`,
        codigo,
        r.error?.message || ""
      );
    }
  });

  // Remove os tokens mortos (um por usuário, sem apagar os válidos
  // dos outros aparelhos do mesmo usuário).
  for (const { uid, token } of invalidos) {
    try {
      await db
        .collection("usuarios")
        .doc(uid)
        .update({
          fcmTokens: admin.firestore.FieldValue.arrayRemove(token),
        });
      console.log(`Push aprovação: token inválido removido de ${uid}.`);
    } catch (e) {
      console.log(`Push aprovação: não foi possível remover token de ${uid}:`, e);
    }
  }

  console.log(
    `Push aprovação: ${resposta?.successCount || 0}/${messages.length} enviado(s).`
  );
}

// Pedido criado → avisa os fiscais da igreja.
exports.notificarPedidoAprovacao = onDocumentCreated(
  "aprovacoesRelatorio/{aprovacaoId}",
  async (event) => {
    try {
      const snap = event.data;
      if (!snap) return;
      const pedido = snap.data() || {};
      if (pedido.status !== "pendente") return;

      const igrejaId = String(pedido.igrejaId || "");
      if (!igrejaId) return;
      const aprovacaoId = String(event.params?.aprovacaoId || snap.id || "");

      const fiscais = await buscarMembrosPorPapel(igrejaId, ["fiscal"]);
      if (fiscais.length === 0) {
        console.log(
          `Push aprovação: pedido ${aprovacaoId} sem fiscal na igreja ${igrejaId} — ninguém para avisar.`
        );
        return;
      }

      const paresToken = await buscarTokensDeUsuarios(
        fiscais.map((f) => f.uid)
      );

      await enviarPushAprovacao({
        paresToken,
        title: "Novo pedido de aprovação",
        body: `Relatório de ${formatarMesesTexto(pedido.meses)} aguardando parecer do Conselho Fiscal.`,
        data: { aprovacaoId, igrejaId, status: "pendente" },
      });
    } catch (e) {
      // O trigger nunca pode quebrar o pedido: o pedido já foi
      // criado; se o push falhar, só registra e segue (a tela mostra
      // o pedido em tempo real mesmo sem a notificação).
      console.error("Push aprovação (pedido criado):", e);
    }
  }
);

// Parecer dado → avisa quem pediu e os admins da igreja (exceto
// quem deu o parecer).
exports.notificarRespostaAprovacao = onDocumentUpdated(
  "aprovacoesRelatorio/{aprovacaoId}",
  async (event) => {
    try {
      const antes = event.data?.before?.data() || {};
      const depois = event.data?.after?.data() || {};
      if (antes.status === depois.status) return;
      if (depois.status !== "aprovado" && depois.status !== "reprovado") {
        return;
      }

      const igrejaId = String(depois.igrejaId || "");
      if (!igrejaId) return;
      const aprovacaoId = String(
        event.params?.aprovacaoId || event.data?.after?.id || ""
      );
      const mesesTexto = formatarMesesTexto(depois.meses);

      const responsavelUid =
        depois.status === "aprovado"
          ? String(depois.aprovadoPor || "")
          : String(depois.reprovadoPor || "");
      const nomeFiscal =
        depois.status === "aprovado"
          ? String(depois.aprovadoPorNome || "o Conselheiro Fiscal")
          : String(depois.reprovadoPorNome || "o Conselheiro Fiscal");

      const title =
        depois.status === "aprovado"
          ? "Relatório aprovado"
          : "Relatório não aprovado";
      const body =
        depois.status === "aprovado"
          ? `${nomeFiscal} aprovou o relatório de ${mesesTexto}.`
          : `${nomeFiscal}: ${String(depois.motivoReprovacao || "")}.`;

      // Quem pediu + admins da igreja, sem repetir e sem quem deu o
      // parecer (o fiscal já sabe o que respondeu).
      const admins = await buscarMembrosPorPapel(igrejaId, ["admin"]);
      const uids = new Set(admins.map((a) => a.uid));
      if (depois.criadoPor) uids.add(String(depois.criadoPor));
      uids.delete(responsavelUid);
      if (uids.size === 0) return;

      const paresToken = await buscarTokensDeUsuarios(Array.from(uids));

      await enviarPushAprovacao({
        paresToken,
        title,
        body,
        data: { aprovacaoId, igrejaId, status: depois.status },
      });
    } catch (e) {
      // Mesmo que acima: o parecer já foi gravado; se o push
      // falhar, só registra e segue.
      console.error("Push aprovação (parecer):", e);
    }
  }
);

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
