// src/services/qrAcessoService.js
//
// CORREÇÃO 5 — Serviço de QR de verdade (antes era uma cópia de
// configuracoesService.js e quebrava os fluxos de QR).
// ---------------------------------------------------------------
// ANTES: este arquivo era uma cópia inteira do serviço de
// configurações, mas `sales_srv.js` importava dele
// `criarQrAcesso12h` e `qrSessaoConvidado.js` importava `obterSessaoQrAtiva`,
// `limparSessaoQr` e `validarECriarSessaoQr` — nenhuma dessas
// funções existia aqui. Importar um export inexistente quebra o
// carregamento do módulo, ou seja, o fluxo de QR/caixa de vendas e
// a sessão de convidado falhavam.
//
// DEPOIS: as funções de configuração ficam SÓ em
// `configuracoesService.js` (nada duplicado aqui). Este arquivo é o
// serviço de QR de acesso, com as quatro funções que os outros
// módulos esperam, implementadas de verdade sobre as coleções que
// já existem no projeto:
//
//   - `criarQrAcesso12h` — cria o passe de acesso (doc em
//     `acessosQr`, válido por 12h) e devolve o conteúdo do QR.
//   - `validarECriarSessaoQr` — valida o QR lido pelo convidado e
//     cria a sessão de acesso restrito ao caixa.
//   - `obterSessaoQrAtiva` — lê a sessão salva no aparelho e só a
//     devolve se ainda estiver dentro da validade.
//   - `limparSessaoQr` — apaga a sessão salva no aparelho.
//
// A sessão salva usa a mesma chave do `AuthContext`
// (`@tig_sessao_qr_v1`), para os dois lados lerem a mesma sessão.

import { collection, doc, getDoc, setDoc } from "firebase/firestore";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { db } from "../firebaseConnection";

// Mesma chave de sessão usada por AuthContext (entrarComSessaoQr /
// carregarSessaoQrSalva) e por qrSessaoConvidado.js.
const CHAVE_SESSAO_QR = "@tig_sessao_qr_v1";

// Validade do passe de acesso ao caixa: 12 horas.
const DURACAO_ACESSO_MS = 12 * 60 * 60 * 1000;

function gerarQrId() {
  return `${Date.now().toString(36)}${Math.random()
    .toString(36)
    .slice(2, 10)}`.toUpperCase();
}

// Extrai o qrId do conteúdo lido do QR Code. O conteúdo gerado por
// `criarQrAcesso12h` é um JSON com o marcador `tipo` e o `qrId`;
// aceita também o qrId puro, para não quebrar com QRs antigos.
function extrairQrIdDoPayload(valorQr) {
  const texto = String(valorQr || "").trim();
  if (!texto) return "";
  try {
    const parsed = JSON.parse(texto);
    if (parsed && typeof parsed === "object" && parsed.qrId) {
      return String(parsed.qrId).trim();
    }
  } catch {}
  return texto;
}

// Cria um passe de acesso ao caixa válido por 12h e devolve o
// conteúdo a ser exibido no QR Code. O documento em `acessosQr` é
// completado depois por `gerarQrConvidadoCaixa` (caixaId, nomeCaixa,
// chavePix e nomeRecebedor), que usa o `qrId` devolvido aqui.
export async function criarQrAcesso12h({
  igrejaId,
  igrejaNome = "Igreja",
  criadoPorUid = null,
  criadoPorNome = "Tesouraria",
  rota = "PaginaQr",
  titulo = "",
}) {
  if (!igrejaId) {
    throw new Error("Igreja não identificada para gerar o QR de acesso.");
  }

  const agora = Date.now();
  const qrId = gerarQrId();
  const expiraEm = agora + DURACAO_ACESSO_MS;

  await setDoc(doc(db, "acessosQr", qrId), {
    qrId,
    igrejaId,
    igrejaNome,
    rota,
    titulo,
    criadoPorUid,
    criadoPorNome,
    criadoEm: agora,
    expiraEm,
    ativo: true,
  });

  return {
    qrId,
    payloadQr: JSON.stringify({ tipo: "tig-qr-acesso", qrId }),
    expiraEm,
  };
}

// Valida o QR Code lido pelo convidado (na tela de Login) e cria a
// sessão de acesso restrito ao caixa. Lança erro com mensagem clara
// quando o QR é inválido, está desativado ou venceu — a tela de
// Login mostra essa mensagem ao usuário. A sessão devolvida é a
// mesma que `entrarComSessaoQr` (AuthContext) espera, e já fica
// salva no aparelho, para `obterSessaoQrAtiva` encontrá-la.
export async function validarECriarSessaoQr(valorQr) {
  const qrId = extrairQrIdDoPayload(valorQr);
  if (!qrId) {
    throw new Error("QR Code inválido.");
  }

  const snap = await getDoc(doc(db, "acessosQr", qrId));
  if (!snap.exists()) {
    throw new Error("QR Code inválido ou expirado.");
  }

  const dados = snap.data() || {};

  if (dados.ativo === false) {
    throw new Error("QR Code desativado. Peça um novo QR Code ao tesoureiro.");
  }

  if (dados.expiraEm && Number(dados.expiraEm) <= Date.now()) {
    throw new Error("QR Code expirado. Gere um novo QR Code na tela de vendas.");
  }

  if (!dados.igrejaId) {
    throw new Error("QR Code inválido: igreja não identificada.");
  }

  const sessao = {
    modoRestritoQr: true,
    rota: dados.rota || "Caixa",
    rotaPermitida: dados.rota || "Caixa",
    igrejaId: dados.igrejaId,
    igrejaNome: dados.igrejaNome || "Igreja",
    qrId: dados.qrId || qrId,
    caixaId: dados.caixaId || "",
    nomeCaixa: dados.nomeCaixa || dados.titulo || "",
    titulo: dados.titulo || "",
    chavePix: dados.chavePix || "",
    nomeRecebedor: dados.nomeRecebedor || "",
    expiraEm: dados.expiraEm || null,
    criadoEm: Date.now(),
  };

  await AsyncStorage.setItem(CHAVE_SESSAO_QR, JSON.stringify(sessao));
  return sessao;
}

// Devolve a sessão de convidado salva no aparelho, só se ainda
// estiver dentro da validade. Sessão vencida ou sem igreja é
// apagada e devolve `null` (mesmo comportamento do AuthContext ao
// carregar a sessão salva).
export async function obterSessaoQrAtiva() {
  let bruto = null;
  try {
    bruto = await AsyncStorage.getItem(CHAVE_SESSAO_QR);
  } catch {
    return null;
  }
  if (!bruto) return null;

  let dados = null;
  try {
    const parsed = JSON.parse(bruto);
    dados = parsed?.sessaoQr || parsed;
  } catch {
    return null;
  }

  if (!dados?.igrejaId) return null;

  if (dados.expiraEm && Number(dados.expiraEm) < Date.now()) {
    try {
      await AsyncStorage.removeItem(CHAVE_SESSAO_QR);
    } catch {}
    return null;
  }

  return dados;
}

// Apaga a sessão de convidado salva no aparelho (sair do acesso
// restrito ao caixa).
export async function limparSessaoQr() {
  try {
    await AsyncStorage.removeItem(CHAVE_SESSAO_QR);
  } catch {}
  return null;
}
