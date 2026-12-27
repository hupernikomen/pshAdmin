// src/services/qrAccessService.js
//
// CORREÇÃO 5 — Serviço de QR de verdade (antes era uma cópia de
// settingsService.js e quebrava os fluxos de QR).
// ---------------------------------------------------------------
// ANTES: este arquivo era uma cópia inteira do serviço de
// configurações, mas `salesService.js` importava dele
// `createQrAccess12h` e `qrSessaoConvidado.js` importava `getActiveQrSession`,
// `clearQrSession` e `validateAndCreateQrSession` — nenhuma dessas
// funções existia aqui. Importar um export inexistente quebra o
// carregamento do módulo, ou seja, o fluxo de QR/caixa de vendas e
// a sessão de convidado falhavam.
//
// DEPOIS: as funções de configuração ficam SÓ em
// `settingsService.js` (nada duplicado aqui). Este arquivo é o
// serviço de QR de acesso, com as quatro funções que os outros
// módulos esperam, implementadas de verdade sobre as coleções que
// já existem no projeto:
//
//   - `createQrAccess12h` — cria o passe de acesso (doc em
//     `acessosQr`, válido por 12h) e devolve o conteúdo do QR.
//   - `validateAndCreateQrSession` — valida o QR lido pelo convidado e
//     cria a sessão de acesso restrito ao caixa.
//   - `getActiveQrSession` — lê a sessão salva no aparelho e só a
//     devolve se ainda estiver dentro da validade.
//   - `clearQrSession` — apaga a sessão salva no aparelho.
//
// A sessão salva usa a mesma chave do `AuthContext`
// (`@tig_sessao_qr_v1`), para os dois lados lerem a mesma sessão.

import { doc, getDoc, setDoc } from "firebase/firestore";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { db } from "../firebaseConnection";

// Mesma chave de sessão usada por AuthContext (entrarComSessaoQr /
// carregarSessaoQrSalva) e por qrSessaoConvidado.js.
const QR_SESSION_KEY = "@tig_sessao_qr_v1";

// Validade do passe de acesso ao caixa: 12 horas.
const ACCESS_DURATION_MS = 12 * 60 * 60 * 1000;

function generateQrId() {
  return `${Date.now().toString(36)}${Math.random()
    .toString(36)
    .slice(2, 10)}`.toUpperCase();
}

// Extrai o qrId do conteúdo lido do QR Code. O conteúdo gerado por
// `createQrAccess12h` é um JSON com o marcador `tipo` e o `qrId`;
// aceita também o qrId puro, para não quebrar com QRs antigos.
function extractQrIdFromPayload(qrValue) {
  const text = String(qrValue || "").trim();
  if (!text) return "";
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && parsed.qrId) {
      return String(parsed.qrId).trim();
    }
  } catch {}
  return text;
}

// Cria um passe de acesso ao caixa válido por 12h e devolve o
// conteúdo a ser exibido no QR Code. O documento em `acessosQr` é
// completado depois por `generateGuestQrCashRegister` (caixaId, nomeCaixa,
// chavePix e nomeRecebedor), que usa o `qrId` devolvido aqui.
export async function createQrAccess12h({
  churchId,
  churchName = "Igreja",
  createdByUid = null,
  createdByName = "Tesouraria",
  route = "PaginaQr",
  title = "",
}) {
  if (!churchId) {
    throw new Error("Igreja não identificada para gerar o QR de acesso.");
  }

  const now = Date.now();
  const qrId = generateQrId();
  const expiresAt = now + ACCESS_DURATION_MS;

  await setDoc(doc(db, "acessosQr", qrId), {
    qrId,
    igrejaId: churchId,
    igrejaNome: churchName,
    rota: route,
    titulo: title,
    criadoPorUid: createdByUid,
    criadoPorNome: createdByName,
    criadoEm: now,
    expiraEm: expiresAt,
    ativo: true,
  });

  return {
    qrId,
    qrPayload: JSON.stringify({ tipo: "tig-qr-acesso", qrId }),
    expiresAt,
  };
}

// Valida o QR Code lido pelo convidado (na tela de Login) e cria a
// sessão de acesso restrito ao caixa. Lança erro com mensagem clara
// quando o QR é inválido, está desativado ou venceu — a tela de
// Login mostra essa mensagem ao usuário. A sessão devolvida é a
// mesma que `entrarComSessaoQr` (AuthContext) espera, e já fica
// salva no aparelho, para `getActiveQrSession` encontrá-la.
export async function validateAndCreateQrSession(qrValue) {
  const qrId = extractQrIdFromPayload(qrValue);
  if (!qrId) {
    throw new Error("QR Code inválido.");
  }

  const snap = await getDoc(doc(db, "acessosQr", qrId));
  if (!snap.exists()) {
    throw new Error("QR Code inválido ou expirado.");
  }

  const data = snap.data() || {};

  if (data.ativo === false) {
    throw new Error("QR Code desativado. Peça um novo QR Code ao tesoureiro.");
  }

  if (data.expiraEm && Number(data.expiraEm) <= Date.now()) {
    throw new Error("QR Code expirado. Gere um novo QR Code na tela de vendas.");
  }

  if (!data.igrejaId) {
    throw new Error("QR Code inválido: igreja não identificada.");
  }

  const session = {
    modoRestritoQr: true,
    rota: data.rota || "Caixa",
    rotaPermitida: data.rota || "Caixa",
    igrejaId: data.igrejaId,
    igrejaNome: data.igrejaNome || "Igreja",
    qrId: data.qrId || qrId,
    caixaId: data.caixaId || "",
    nomeCaixa: data.nomeCaixa || data.titulo || "",
    titulo: data.titulo || "",
    chavePix: data.chavePix || "",
    nomeRecebedor: data.nomeRecebedor || "",
    expiraEm: data.expiraEm || null,
    criadoEm: Date.now(),
  };

  await AsyncStorage.setItem(QR_SESSION_KEY, JSON.stringify(session));
  return session;
}

// Devolve a sessão de convidado salva no aparelho, só se ainda
// estiver dentro da validade. Sessão vencida ou sem igreja é
// apagada e devolve `null` (mesmo comportamento do AuthContext ao
// carregar a sessão salva).
export async function getActiveQrSession() {
  let raw = null;
  try {
    raw = await AsyncStorage.getItem(QR_SESSION_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  let data = null;
  try {
    const parsed = JSON.parse(raw);
    data = parsed?.sessaoQr || parsed;
  } catch {
    return null;
  }

  if (!data?.igrejaId) return null;

  if (data.expiraEm && Number(data.expiraEm) < Date.now()) {
    try {
      await AsyncStorage.removeItem(QR_SESSION_KEY);
    } catch {}
    return null;
  }

  return data;
}

// Apaga a sessão de convidado salva no aparelho (sair do acesso
// restrito ao caixa).
export async function clearQrSession() {
  try {
    await AsyncStorage.removeItem(QR_SESSION_KEY);
  } catch {}
  return null;
}
