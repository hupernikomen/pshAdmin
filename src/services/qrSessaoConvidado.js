// src/services/qrSessaoConvidado.js
import AsyncStorage from "@react-native-async-storage/async-storage";

// Mesma chave utilizada no AuthContext.js
const CHAVE_SESSAO_QR_CONVIDADO = "@tig_sessao_qr_v1";

export async function salvarSessaoQrConvidado(sessao) {
  if (!sessao?.igrejaId) return null;
  const payload = {
    modoRestritoQr: true,
    rotaPermitida: "PaginaQr",
    igrejaId: sessao.igrejaId,
    igrejaNome: sessao.igrejaNome || "Igreja",
    qrId: sessao.qrId || "",
    caixaId: sessao.caixaId || "",
    nomeCaixa: sessao.nomeCaixa || "",
    chavePix: sessao.chavePix || "",
    nomeRecebedor: sessao.nomeRecebedor || "",
    expiraEm: sessao.expiraEm || null,
    criadoEm: Date.now(),
  };
  await AsyncStorage.setItem(
    CHAVE_SESSAO_QR_CONVIDADO,
    JSON.stringify(payload)
  );
  return payload;
}

export async function obterSessaoQrConvidado() {
  try {
    const bruto = await AsyncStorage.getItem(CHAVE_SESSAO_QR_CONVIDADO);
    if (!bruto) return null;
    const parsed = JSON.parse(bruto);
    if (parsed?.expiraEm && Number(parsed.expiraEm) < Date.now()) {
      await limparSessaoQrConvidado();
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function limparSessaoQrConvidado() {
  try {
    await AsyncStorage.removeItem(CHAVE_SESSAO_QR_CONVIDADO);
  } catch {}
}