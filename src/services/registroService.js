/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para a criação de novos registros financeiros:
 * - Validação e arredondamento de valores monetários e datas.
 * - Cálculo e montagem de cronogramas de parcelas e pagamentos associados.
 * - Envio de recibos e comprovantes para o Firebase Storage com tratamento de timeout.
 */
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "../firebaseConnection";

export function parseNumero(txt) {
  if (txt === null || txt === undefined) return 0;
  let s = String(txt).trim();
  if (!s) return 0;
  if (s.includes(",") && s.includes(".")) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  } else if (s.includes(".")) {
    const parts = s.split(".");
    if (!(parts.length === 2 && parts[1].length <= 2)) {
      s = s.replace(/\./g, "");
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function arred(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

export function inicioDoDia(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
}

export function maisUmMes(d) {
  const x = new Date(d);
  x.setMonth(x.getMonth() + 1);
  return x;
}

export function isDataFutura(d) {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const dia = new Date(d || new Date());
  dia.setHours(0, 0, 0, 0);
  return dia.getTime() > hoje.getTime();
}

export function montarParcelas({
  valorTotal,
  qtd,
  dataBase,
  valorPagoAgora,
  origemPagamento,
  caixinhaId,
  caixinhaNome,
}) {
  const total = arred(valorTotal);
  const n = Math.max(1, parseInt(qtd, 10) || 1);
  const base = arred(total / n);
  let pagoRestante = arred(valorPagoAgora);
  const lista = [];
  const pagamentos = [];

  for (let i = 1; i <= n; i++) {
    const valor = i === n ? arred(total - base * (n - 1)) : base;
    const venc = new Date(dataBase);
    venc.setMonth(venc.getMonth() + (i - 1));
    const vencTs = venc.getTime();

    const cobre = pagoRestante >= valor - 0.001;
    if (cobre) {
      pagoRestante = arred(pagoRestante - valor);
      lista.push({
        numero: i,
        valor,
        vencimento: vencTs,
        status: "paga",
        pagoEm: inicioDoDia(dataBase),
        origemPagamento: origemPagamento || null,
        caixinhaId: origemPagamento === "caixinha" ? caixinhaId : null,
        caixinhaNome: origemPagamento === "caixinha" ? caixinhaNome : null,
      });
      pagamentos.push({
        valor,
        data: inicioDoDia(dataBase),
        id: `${Date.now()}_${i}`,
        parcelaNumero: i,
        origemPagamento: origemPagamento || null,
        caixinhaId: origemPagamento === "caixinha" ? caixinhaId : null,
        caixinhaNome: origemPagamento === "caixinha" ? caixinhaNome : null,
      });
    } else {
      lista.push({
        numero: i,
        valor,
        vencimento: vencTs,
        status: "aberta",
        pagoEm: null,
        origemPagamento: null,
        caixinhaId: null,
        caixinhaNome: null,
      });
    }
  }

  const valorPagoTotal = arred(
    lista.filter((p) => p.status === "paga").reduce((a, p) => a + p.valor, 0)
  );

  return {
    parcelas: lista,
    valoresPagos: pagamentos,
    valorPagoTotal,
    status: valorPagoTotal >= total - 0.001 ? "quitada" : "aberta",
  };
}

export async function salvarImagemNoStorage(uri, igrejaId) {
  if (!uri) return null;
  try {
    const response = await fetch(uri);
    const blob = await response.blob();

    const idSeguro = igrejaId || "sem_igreja";
    const nomeArquivo = `recibos/${idSeguro}_${Date.now()}.jpg`;
    const storageRef = ref(storage, nomeArquivo);

    const uploadPromise = uploadBytes(storageRef, blob);
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Timeout no upload")), 20000)
    );

    const snapshot = await Promise.race([uploadPromise, timeoutPromise]);
    if (blob.close) blob.close();

    const downloadUrl = await getDownloadURL(snapshot.ref);
    return downloadUrl;
  } catch (e) {
    console.log("Erro no upload do recibo:", e);
    throw new Error(
      "Falha ao enviar o recibo. Verifique sua conexão com a internet."
    );
  }
}