/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para a criação de novos registros financeiros:
 * - Validação e arredondamento de valores monetários e datas.
 * - Cálculo e montagem de cronogramas de parcelas e pagamentos associados.
 * - Envio de recibos e comprovantes para o Firebase Storage com tratamento de timeout.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  runTransaction,
  updateDoc,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { db, storage } from "../firebaseConnection";
import { arred, parseNumero } from "../utils/financeiro";

export { arred, parseNumero };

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
// CORREÇÃO 31 — movida de src/screens/Registro.js: é pura (só
// calcula o próximo vencimento a partir do dia e da data-base) e era
// usada só por `baixarOrigemVinculada`, que também veio para cá.
export function calcularProximoVencimentoFixa(diaVencimento, dataBaseTs = Date.now()) {
  const dia = Math.max(1, Math.min(31, Number(diaVencimento) || 10));
  const base = new Date(Number(dataBaseTs) || Date.now());
  const proximoMes = new Date(base.getFullYear(), base.getMonth() + 1, 1);
  const ultimoDiaProximoMes = new Date(
    proximoMes.getFullYear(),
    proximoMes.getMonth() + 1,
    0
  ).getDate();
  const diaAjustado = Math.min(dia, ultimoDiaProximoMes);
  return new Date(
    proximoMes.getFullYear(),
    proximoMes.getMonth(),
    diaAjustado,
    12,
    0,
    0,
    0
  ).getTime();
}

// CORREÇÃO 31 — movida de src/screens/Registro.js (`salvar()`):
// cria o registro e debita a caixinha de origem na MESMA transação
// do Firestore (correção 7). O upload do recibo continua fora da
// transação e acontece antes, na tela. Os dados que eram lidos do
// closure da tela (igrejaId, uid, tipoMovimento, origemPagamento,
// caixinhaId) agora chegam no 3º parâmetro.
export async function salvarRegistroComDebito(
payloadRegistro,
valorPagoAgora,
{ igrejaId, idUsuario, tipoMovimento, origemPagamento, caixinhaId }
) {
  const precisaDebitar =
    tipoMovimento === "saida" &&
    origemPagamento === "caixinha" &&
    caixinhaId &&
    valorPagoAgora > 0;

  const registroRef = doc(collection(db, "registros"));
  const movimentoRef = precisaDebitar
    ? doc(collection(db, "registros"))
    : null;

  await runTransaction(db, async (tx) => {
    tx.set(registroRef, payloadRegistro);

    if (!precisaDebitar) return;

    const cxRef = doc(db, "caixinhas", caixinhaId);
    const cxSnap = await tx.get(cxRef);
    if (!cxSnap.exists()) throw new Error("Caixinha não encontrada.");

    const dadosCx = cxSnap.data() || {};
    const atual = Number(dadosCx.valor) || 0;
    if (valorPagoAgora > atual + 0.001) {
      throw new Error("Saldo insuficiente na caixinha.");
    }

    tx.update(cxRef, { valor: increment(-valorPagoAgora) });

    const agora = Date.now();
    const nomeCaixinha = String(dadosCx.nome || "Caixinha").trim();
    tx.set(movimentoRef, {
      igrejaId,
      idUsuario,
      tipoMovimento: "caixinha",
      tipoRegistro: "caixinha",
      isCaixinha: true,
      acaoCaixinha: "retirar",
      caixinhaId,
      nomeCaixinha,
      caixinhaNome: nomeCaixinha,
      tipo: "Caixinha",
      descricao: `Retirada · ${nomeCaixinha}`,
      valor: arred(valorPagoAgora),
      valorTotal: arred(valorPagoAgora),
      data: agora,
      reg: agora,
      createdAt: agora,
    });
  });

  return registroRef.id;
}

// CORREÇÃO 31 — movida de src/screens/Registro.js (`salvar()`):
// apaga o gasto projetado que originou o registro. Falha silenciosa
// (só log), como antes.
export async function removerProjecaoVinculada(veioDaProjecao, projecaoId) {
  if (veioDaProjecao && projecaoId) {
    try {
      await deleteDoc(doc(db, "gastosProjetados", projecaoId));
    } catch (eProj) {
      console.log("Erro ao remover gasto projetado após registro:", eProj);
    }
  }
}

// CORREÇÃO 31 — movida de src/screens/Registro.js (`salvar()`):
// avança o vencimento da despesa fixa e/ou dá baixa na conta de
// origem (parcela ou conta avulsa). `despesaFixaId`, `origemContaId`
// e `parcelaNumeroOrigem` eram lidos do closure da tela e agora
// chegam como parâmetros. Falhas aqui continuam só logadas, como antes.
export async function baixarOrigemVinculada({
valorPagoAgora,
dataPagTs,
origemEfetiva,
caixinhaIdEfetivo,
caixinhaNomeEfetivo,
despesaFixaId,
origemContaId,
parcelaNumeroOrigem,
}) {
  if (!(valorPagoAgora > 0)) return;

  if (despesaFixaId) {
    try {
      const fixaRef = doc(db, "despesasFixas", despesaFixaId);
      const fixaSnap = await getDoc(fixaRef);
      if (fixaSnap.exists()) {
        const fixaDados = fixaSnap.data() || {};
        const proxMs = calcularProximoVencimentoFixa(
          fixaDados.diaVencimento,
          dataPagTs || Date.now()
        );
        await updateDoc(fixaRef, {
          proximoVencimentoMs: proxMs,
          proximoVencimentoDate: proxMs,
          ultimoPagamentoEm: dataPagTs || Date.now(),
          atualizadoEm: Date.now(),
        });
      }
    } catch (eFixa) {
      console.log("Erro ao avançar vencimento da despesa fixa:", eFixa);
    }
  }

  if (origemContaId) {
    try {
      const regRef = doc(db, "registros", origemContaId);
      const regSnap = await getDoc(regRef);
      if (regSnap.exists()) {
        const regDados = regSnap.data() || {};
        const parcelas = Array.isArray(regDados.parcelas)
          ? regDados.parcelas
          : [];
        const pagamentosAtuais = Array.isArray(regDados.valoresPagos)
          ? regDados.valoresPagos
          : [];
        const novoTotalPago = arred(
          (Number(regDados.valorPagoTotal) || 0) + valorPagoAgora
        );
        const totalRegistro = Number(regDados.valorTotal) || 0;

        if (parcelas.length > 0 && parcelaNumeroOrigem != null) {
          const parcelasAtualizadas = parcelas.map((p) => {
            if (Number(p.numero) !== Number(parcelaNumeroOrigem)) return p;
            return {
              ...p,
              status: "paga",
              pagoEm: dataPagTs,
              dataPagamento: dataPagTs,
              origemPagamento: origemEfetiva,
              caixinhaId: caixinhaIdEfetivo,
              caixinhaNome: caixinhaNomeEfetivo,
            };
          });
          const todasPagas = parcelasAtualizadas.every(
            (p) => p.status === "paga" || p.status === "quitada"
          );

          await updateDoc(regRef, {
            parcelas: parcelasAtualizadas,
            valoresPagos: [
              ...pagamentosAtuais,
              {
                valor: valorPagoAgora,
                data: dataPagTs,
                id: `${dataPagTs}_${Date.now()}`,
                parcelaNumero: parcelaNumeroOrigem,
                origemPagamento: origemEfetiva,
                caixinhaId: caixinhaIdEfetivo,
                caixinhaNome: caixinhaNomeEfetivo,
              },
            ],
            valorPagoTotal: novoTotalPago,
            status: todasPagas ? "quitada" : "aberta",
            updatedAt: Date.now(),
          });
        } else {
          await updateDoc(regRef, {
            valoresPagos: [
              ...pagamentosAtuais,
              {
                valor: valorPagoAgora,
                data: dataPagTs,
                id: `${dataPagTs}_${Date.now()}`,
                origemPagamento: origemEfetiva,
                caixinhaId: caixinhaIdEfetivo,
                caixinhaNome: caixinhaNomeEfetivo,
              },
            ],
            valorPagoTotal: novoTotalPago,
            status:
              novoTotalPago >= totalRegistro - 0.001 ? "quitada" : "aberta",
            updatedAt: Date.now(),
          });
        }
      }
    } catch (eConta) {
      console.log("Erro ao dar baixa na conta de origem:", eConta);
    }
  }
}

