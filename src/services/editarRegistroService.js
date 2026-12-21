/**
 * RESPONSABILIDADE DESTE SERVIÇO:
 * Concentra as regras de negócio para a edição e exclusão de registros financeiros:
 * - Realiza cálculos de arredondamento monetário e conversão de timestamps/datas.
 * - Ajusta e realinha listas de valores recebidos/pagos e parcelas quando o valor total é modificado.
 * - Mapeia as devoluções de valores para as Caixinhas em caso de exclusão do lançamento.
 * - Gerencia a remoção de recibos salvos no Firebase Storage.
 */
import {
  addDoc,
  collection,
  doc,
  getDoc,
  increment,
  updateDoc,
  deleteDoc,
} from "firebase/firestore";
import { ref, deleteObject } from "firebase/storage";
import { db, storage } from "../firebaseConnection";
import { arred, parseNumero } from "../utils/financeiro";

export { arred, parseNumero };

export function tsParaDate(ts) {
  const n = Number(ts) || 0;
  const d = n ? new Date(n) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

export function formatarData(d) {
  if (!d) return "";
  return d.toLocaleDateString("pt-BR");
}

export function alinharDatasLista(lista, dataAntiga, dataNova) {
  if (!Array.isArray(lista) || lista.length === 0) return lista;
  if (lista.length === 1) {
    return [{ ...lista[0], data: dataNova }];
  }
  return lista.map((p) => {
    const ts = Number(p?.data || 0);
    if (!ts || ts === dataAntiga) return { ...p, data: dataNova };
    return p;
  });
}

// CORREÇÃO 8 — definição única de "parcela paga": status "paga" ou
// "quitada", ou a flag `pago`. É a mesma condição que
// `alinharParcelasPagas` já usava; agora num só lugar, para
// `recalcularParcelas` e `somarParcelasPagas` usarem a mesma regra.
function ehParcelaPaga(p) {
  return p?.status === "paga" || p?.status === "quitada" || p?.pago;
}

export function alinharParcelasPagas(parcelas, dataAntiga, dataNova) {
  if (!Array.isArray(parcelas) || parcelas.length === 0) return parcelas;
  const pagas = parcelas.filter((p) => ehParcelaPaga(p));
  return parcelas.map((p) => {
    const paga = ehParcelaPaga(p);
    if (!paga) return p;
    const ts = Number(p.dataPagamento || p.pagoEm || 0);
    const unica = pagas.length === 1;
    if (unica || !ts || ts === dataAntiga) {
      return { ...p, dataPagamento: dataNova, pagoEm: dataNova };
    }
    return p;
  });
}

// Soma real dos valores de uma lista de pagamentos/recebimentos.
// É a única fonte do total pago/recebido: o campo `valorPagoTotal` /
// `valorRecebidoTotal` do registro deve ser esta soma, nunca o total
// novo atribuído direto (correção 8).
export function somarValoresLista(lista) {
  if (!Array.isArray(lista) || lista.length === 0) return 0;
  return arred(lista.reduce((s, p) => s + (Number(p?.valor) || 0), 0));
}

// Soma dos valores das parcelas já pagas (ver `ehParcelaPaga`).
export function somarParcelasPagas(parcelas) {
  if (!Array.isArray(parcelas) || parcelas.length === 0) return 0;
  return arred(
    parcelas.reduce(
      (s, p) => (ehParcelaPaga(p) ? s + (Number(p?.valor) || 0) : s),
      0
    )
  );
}

// CORREÇÃO 8 — produz, num único caminho, a lista final de
// pagamentos/recebimentos de um registro editado e o total pago/
// recebido real (a soma da lista). Antes, dois trechos do `salvar()`
// se contradiziam: um sobrescrevia o valor do primeiro pagamento com
// o novo total e outro (`alinharDatasLista` sobre a lista original)
// descartava essa alteração — e o total era atribuído direto ao novo
// total, mesmo com o registro só parcialmente pago.
//
// - Cada entrada da lista É um pagamento já feito: seu valor nunca é
//   reescrito, só a data é realinhada (mesma regra de antes, via
//   `alinharDatasLista`).
// - Exceção: pagamento único que cobre o total antigo (registro sem
//   parcelas, com uma só entrada igual ao total) — nesse caso a
//   entrada É o total, e editar o total edita o pagamento.
//   (`ehPagamentoUnicoTotal` é calculado pela tela.)
export function ajustarListaPagamentos(
  listaOriginal,
  { dataAntiga, dataNova, novoTotal, ehPagamentoUnicoTotal = false } = {}
) {
  const lista = Array.isArray(listaOriginal) ? listaOriginal : [];
  if (lista.length === 0) return { lista: [], total: 0 };

  if (ehPagamentoUnicoTotal) {
    const listaFinal = [
      { ...lista[0], valor: arred(novoTotal), data: dataNova },
    ];
    return { lista: listaFinal, total: arred(novoTotal) };
  }

  const listaFinal = alinharDatasLista(lista, dataAntiga, dataNova);
  return { lista: listaFinal, total: somarValoresLista(listaFinal) };
}

// CORREÇÃO 8 — redistribui o novo total SOMENTE entre as parcelas em
// aberto. Parcelas já pagas mantêm valor e data originais: antes, o
// novo total era dividido por todas as parcelas, mudando valores
// históricos já pagos. Se o total não mudou, nada é recalculado.
// Se o novo total for menor que o já pago, lança erro explícito em
// vez de criar valor negativo; se todas as parcelas já estiverem
// pagas e o total aumentar, também lança erro — não há parcela em
// aberto para absorver a diferença. (O `salvar()` da tela já bloqueia
// o primeiro caso antes de chegar aqui; o erro aqui é a segunda
// trava de segurança.)
export function recalcularParcelas(parcelasAntigas, novoValorTotal) {
  if (!Array.isArray(parcelasAntigas) || parcelasAntigas.length === 0) return [];

  const somaTotalAntiga = arred(
    parcelasAntigas.reduce((s, p) => s + (Number(p?.valor) || 0), 0)
  );
  if (arred(novoValorTotal) === somaTotalAntiga) {
    return parcelasAntigas.map((p) => ({ ...p }));
  }

  const somaPagas = somarParcelasPagas(parcelasAntigas);
  const restante = arred(novoValorTotal - somaPagas);

  if (restante < 0) {
    throw new Error(
      "O novo total é menor que o valor já pago nas parcelas. O total não pode ser menor que o já pago."
    );
  }

  const abertas = parcelasAntigas.filter((p) => !ehParcelaPaga(p));
  if (abertas.length === 0) {
    if (restante > 0) {
      throw new Error(
        "Todas as parcelas já foram pagas. Não é possível aumentar o total de um registro totalmente quitado por parcelas."
      );
    }
    // Total igual ao já pago e nada em aberto: nada muda.
    return parcelasAntigas.map((p) => ({ ...p }));
  }

  const n = abertas.length;
  const base = arred(restante / n);
  let indiceAberta = 0;

  return parcelasAntigas.map((p) => {
    if (ehParcelaPaga(p)) return { ...p };
    indiceAberta += 1;
    const ehUltimaAberta = indiceAberta === n;
    const valorAjustado = ehUltimaAberta
      ? arred(restante - base * (n - 1))
      : base;
    return {
      ...p,
      valor: valorAjustado,
    };
  });
}

export function calcularSaldoLivreDisponivel(financeiroCtx) {
  // CORREÇÃO 29 — `financeiroCtx?.resumoFinanceiro` saiu da lista de
  // alvos: o estado foi removido do contexto porque nunca recebia
  // valor (sempre `[]`) e `Number([][chave])` é NaN para todas as
  // chaves abaixo — ele nunca devolvia um número. O primeiro alvo
  // (o próprio contexto, que expõe `saldoDisponivel`) já resolve
  // a chamada feita por EditarRegistro.js.
  const alvos = [
    financeiroCtx,
    financeiroCtx?.dadosFinancas,
    financeiroCtx?.resumo,
  ];

  const chavesDiretas = [
    "saldoLivre",
    "saldoDisponivel",
    "saldoAtualLivre",
    "livre",
  ];

  for (const alvo of alvos) {
    if (!alvo || typeof alvo !== "object") continue;
    for (const chave of chavesDiretas) {
      const val = Number(alvo[chave]);
      if (Number.isFinite(val)) return arred(val);
    }
  }

  const dados = financeiroCtx?.dadosFinancas;
  if (dados && typeof dados === "object") {
    const entradas = Number(dados.totalEntradas ?? dados.entradas ?? NaN);
    const saidas = Number(dados.totalSaidas ?? dados.saidas ?? NaN);
    const reservado = Number(
      dados.totalCaixinhas ?? dados.saldoCaixinhas ?? dados.caixinhas ?? 0
    );
    if (Number.isFinite(entradas) && Number.isFinite(saidas)) {
      return arred(entradas - saidas - (Number.isFinite(reservado) ? reservado : 0));
    }
  }

  return null;
}

export function simularSaldoLivreAposEdicao(
  financeiroCtx,
  item,
  valorAnterior,
  novoValor
) {
  const saldoAtual = calcularSaldoLivreDisponivel(financeiroCtx);
  if (saldoAtual === null) {
    return { conhecido: false, saldoAtual: null, saldoProjetado: null };
  }

  const diferenca = arred(Number(novoValor || 0) - Number(valorAnterior || 0));
  let deltaSaldoLivre = 0;

  if (item?.tipoMovimento === "entrada") {
    deltaSaldoLivre = diferenca;
  } else if (item?.tipoMovimento === "saida") {
    deltaSaldoLivre = -diferenca;
  }

  const saldoProjetado = arred(saldoAtual + deltaSaldoLivre);
  return {
    conhecido: true,
    saldoAtual,
    saldoProjetado,
  };
}

export function montarDevolucoesCaixinha(item) {
  const map = new Map();
  const add = (cxId, valor) => {
    if (!cxId || !(valor > 0)) return;
    map.set(cxId, arred((map.get(cxId) || 0) + valor));
  };

  const pagos = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
  pagos.forEach((p) => {
    if (p?.origemPagamento === "caixinha" && p.caixinhaId) {
      add(p.caixinhaId, Number(p.valor) || 0);
    }
  });

  const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
  parcelas.forEach((p) => {
    if (
      p?.status === "paga" &&
      p?.origemPagamento === "caixinha" &&
      p.caixinhaId
    ) {
      const jaNoPagos = pagos.some(
        (vp) =>
          vp.parcelaNumero === p.numero &&
          vp.origemPagamento === "caixinha" &&
          vp.caixinhaId === p.caixinhaId
      );
      if (!jaNoPagos) {
        add(p.caixinhaId, Number(p.valor) || 0);
      }
    }
  });

  if (
    item.tipoMovimento === "saida" &&
    item.origemPagamento === "caixinha" &&
    item.caixinhaId &&
    pagos.length === 0
  ) {
    add(
      item.caixinhaId,
      Number(item.valorPagoTotal) || Number(item.valorTotal) || 0
    );
  }

  return map;
}

export async function devolverParaCaixinhas(itemAtual, DepositarNaCaixinha) {
  const devolucoes = montarDevolucoesCaixinha(itemAtual);
  if (devolucoes.size === 0) return;

  for (const [caixinhaId, valor] of devolucoes.entries()) {
    if (typeof DepositarNaCaixinha === "function") {
      await DepositarNaCaixinha(caixinhaId, valor);
    } else {
      // CORREÇÃO 7 — o acréscimo é feito com `increment` no servidor,
      // sem ler o saldo antes: duas devoluções simultâneas não perdem
      // valores. A leitura continua só para pular caixinhas que não
      // existem mais (mesmo comportamento de antes).
      const refDoc = doc(db, "caixinhas", caixinhaId);
      const snap = await getDoc(refDoc);
      if (!snap.exists()) continue;
      await updateDoc(refDoc, {
        valor: increment(valor),
        atualizadoEm: Date.now(),
      });
    }
  }
}

export async function removerReciboDoStorage(reciboUrl) {
  if (!reciboUrl || !storage) return;
  try {
    const decodedUrl = decodeURIComponent(reciboUrl);
    const startIndex = decodedUrl.indexOf("/o/");
    if (startIndex === -1) return;

    const endIndex = decodedUrl.indexOf("?");
    const pathWithO = decodedUrl.substring(
      startIndex + 3,
      endIndex !== -1 ? endIndex : undefined
    );

    if (pathWithO) {
      const imageRef = ref(storage, pathWithO);
      await deleteObject(imageRef);
    }
  } catch (e) {
    console.log(
      "Aviso: Não foi possível apagar o recibo do Storage ou ele já não existe.",
      e
    );
  }
}
// CORREÇÃO 31 — acesso ao Firestore que vivia dentro da tela
// EditarRegistro.js. A tela continua responsável por validar (prazo de
// 48h, últimos 3 registros, saldo livre), montar o `patch` e mostrar os
// alertas; aqui ficam só as leituras/escritas no banco.

export async function carregarRegistroPorId(id) {
  if (!id) return null;
  const snap = await getDoc(doc(db, "registros", id));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

export async function atualizarRegistro({ id, patch, projecaoId }) {
  await updateDoc(doc(db, "registros", id), patch);

  if (projecaoId) {
    try {
      await deleteDoc(doc(db, "gastosProjetados", projecaoId));
    } catch (eProj) {
      console.log("Erro ao remover gasto projetado associado:", eProj);
    }
  }
}

export async function excluirRegistroComLixeira({ item, igrejaId }) {
  try {
    const { id: _id, ...resto } = item;
    await addDoc(collection(db, "lixeira"), {
      ...resto,
      registroIdOriginal: item.id,
      dataexclusao: Date.now(),
      igrejaId: item.igrejaId || igrejaId || null,
      idUsuario: item.idUsuario || null,
    });
  } catch (eLixo) {
    console.log("Aviso lixeira:", eLixo);
  }

  await deleteDoc(doc(db, "registros", item.id));
}
