import {
  obterSessaoQrAtiva,
  limparSessaoQr,
  validarECriarSessaoQr,
} from "./qrAcessoService";
import AsyncStorage from "@react-native-async-storage/async-storage";

const CHAVE_SESSAO_QR = "@tig_sessao_qr_v1";

export async function salvarSessaoQrConvidado(sessao) {
  if (!sessao?.igrejaId) return null;
  const payload = {
    modoRestritoQr: true,
    rotaPermitida: "Caixa",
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
  await AsyncStorage.setItem(CHAVE_SESSAO_QR, JSON.stringify(payload));
  return payload;
}

export async function obterSessaoQrConvidado() {
  return obterSessaoQrAtiva();
}

export async function limparSessaoQrConvidado() {
  return limparSessaoQr();
}

export { validarECriarSessaoQr };