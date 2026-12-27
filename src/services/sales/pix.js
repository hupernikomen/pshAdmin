// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/salesService.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `salesService.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.

function cleanPixText(text, maxLen, fallback = "IGREJA") {
  const normalized = String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 .\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

  const base = normalized || fallback;
  return base.slice(0, maxLen);
}

function tlv(id, amount) {
  const str = String(amount ?? "");
  const length = String(str.length).padStart(2, "0");
  return `${id}${length}${str}`;
}

function crc16Ccitt(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function generatePixPayload({
  amount = 0,
  pixKey = "",
  receiverName = "",
  city = "",
  txid = "QR1",
  pixConfig = null,
}) {
  const key = String(pixKey || pixConfig?.chavePix || "").trim();
  if (!key) {
    throw new Error(
    "Configure a chave Pix da igreja em Configurações antes de gerar o QR."
  );
  }

  const cleanName = cleanPixText(
    receiverName || pixConfig?.nomeRecebedor,
    25,
    "IGREJA"
  );
  const cleanCity = cleanPixText(
    city || pixConfig?.cidade,
    15,
    "SAO PAULO"
  );
  const cleanTxid = cleanPixText(txid, 25, "QR1").replace(/\s+/g, "");

  const gui = tlv("00", "br.gov.bcb.pix");
  const keyTlv = tlv("01", key);
  const merchantAccountInfo = tlv("26", `${gui}${keyTlv}`);

  const payloadFormatIndicator = tlv("00", "01");
  const merchantCategoryCode = tlv("52", "0000");
  const transactionCurrency = tlv("53", "986");

  const amountNum = Number(amount) || 0;
  const transactionAmount =
    amountNum > 0 ? tlv("54", amountNum.toFixed(2)) : "";

  const countryCode = tlv("58", "BR");
  const merchantName = tlv("59", cleanName);
  const merchantCity = tlv("60", cleanCity);
  const additionalDataField = tlv("62", tlv("05", cleanTxid || "QR1"));

  const withoutCrc = `${payloadFormatIndicator}${merchantAccountInfo}${merchantCategoryCode}${transactionCurrency}${transactionAmount}${countryCode}${merchantName}${merchantCity}${additionalDataField}6304`;
  const crc = crc16Ccitt(withoutCrc);

  return `${withoutCrc}${crc}`;
}
