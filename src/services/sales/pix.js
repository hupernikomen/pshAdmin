// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/sales_srv.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `sales_srv.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.

function limparTextoPix(texto, maxLen, fallback = "IGREJA") {
  const normalizado = String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 .\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

  const base = normalizado || fallback;
  return base.slice(0, maxLen);
}

function tlv(id, valor) {
  const str = String(valor ?? "");
  const tamanho = String(str.length).padStart(2, "0");
  return `${id}${tamanho}${str}`;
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

export function gerarPayloadPix({
  valor = 0,
  chavePix = "",
  nomeRecebedor = "",
  cidade = "",
  txid = "QR1",
  configPix = null,
}) {
  const chave = String(chavePix || configPix?.chavePix || "").trim();
  if (!chave) {
    throw new Error(
    "Configure a chave Pix da igreja em Configurações antes de gerar o QR."
  );
  }

  const nomeLimpo = limparTextoPix(
    nomeRecebedor || configPix?.nomeRecebedor,
    25,
    "IGREJA"
  );
  const cidadeLimpa = limparTextoPix(
    cidade || configPix?.cidade,
    15,
    "SAO PAULO"
  );
  const txidLimpo = limparTextoPix(txid, 25, "QR1").replace(/\s+/g, "");

  const gui = tlv("00", "br.gov.bcb.pix");
  const chaveTlv = tlv("01", chave);
  const merchantAccountInfo = tlv("26", `${gui}${chaveTlv}`);

  const payloadFormatIndicator = tlv("00", "01");
  const merchantCategoryCode = tlv("52", "0000");
  const transactionCurrency = tlv("53", "986");

  const valorNum = Number(valor) || 0;
  const transactionAmount =
    valorNum > 0 ? tlv("54", valorNum.toFixed(2)) : "";

  const countryCode = tlv("58", "BR");
  const merchantName = tlv("59", nomeLimpo);
  const merchantCity = tlv("60", cidadeLimpa);
  const additionalDataField = tlv("62", tlv("05", txidLimpo || "QR1"));

  const semCrc = `${payloadFormatIndicator}${merchantAccountInfo}${merchantCategoryCode}${transactionCurrency}${transactionAmount}${countryCode}${merchantName}${merchantCity}${additionalDataField}6304`;
  const crc = crc16Ccitt(semCrc);

  return `${semCrc}${crc}`;
}
