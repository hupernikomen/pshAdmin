import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  addDoc,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { db } from "../firebaseConnection";
import { arred, dataDoItem, paraTs, parseNumero } from "../utils/financeiro";
import { selecionarSaldoInicial } from "./reports_srv";
import { PLAN_CONFIG } from "../constants/appConfig";

const CHAVE_CONFIG_CAIXA_QR = "@tig_config_caixa_qr";
// Correção 11: o prazo de exclusão tem UMA fonte, `PLAN_CONFIG.DIAS_EXCLUSAO_IGREJA`
// (7 dias). Não há fallback local: se o appConfig não definir, o erro aparece
// em vez de um segundo valor silencioso.
const DIAS_EXCLUSAO = PLAN_CONFIG.DIAS_EXCLUSAO_IGREJA;
const MS_DIAS_EXCLUSAO = DIAS_EXCLUSAO * 24 * 60 * 60 * 1000;

export const PRIVACIDADE_PADRAO = {
  ocultarNomesDoadores: true,
  ocultarNomesApp: false,
  ocultarNomesLeitores: true,
};

export function resolverPrivacidade(privacidadeSalva) {
  const p = privacidadeSalva || {};
  return {
    ocultarNomesDoadores:
      typeof p.ocultarNomesDoadores === "boolean"
        ? p.ocultarNomesDoadores
        : PRIVACIDADE_PADRAO.ocultarNomesDoadores,
    ocultarNomesApp:
      typeof p.ocultarNomesApp === "boolean"
        ? p.ocultarNomesApp
        : PRIVACIDADE_PADRAO.ocultarNomesApp,
    ocultarNomesLeitores:
      typeof p.ocultarNomesLeitores === "boolean"
        ? p.ocultarNomesLeitores
        : PRIVACIDADE_PADRAO.ocultarNomesLeitores,
  };
}

export async function carregarDadosConfiguracoes(igrejaId) {
  if (!igrejaId) {
    return {
      saldoInicialId: null,
      valorSaldo: "",
      saldoSalvo: null,
      configPixBase: null,
      chavePix: "",
    };
  }

  let configPadrao = null;
  try {
    const brutoLocal = await AsyncStorage.getItem(
      `${CHAVE_CONFIG_CAIXA_QR}_${igrejaId}`
    );
    if (brutoLocal) {
      configPadrao = JSON.parse(brutoLocal);
    }
  } catch {}

  try {
    const snapConfig = await getDoc(
      doc(db, "configuracoesCaixaQr", igrejaId)
    );
    if (snapConfig.exists()) {
      configPadrao = {
        ...(configPadrao || {}),
        ...(snapConfig.data() || {}),
      };
    }
  } catch {}

  const q = query(
    collection(db, "registros"),
    where("igrejaId", "==", igrejaId),
    where("tipo", "==", "Saldo inicial")
  );
  const snap = await getDocs(q);

  let saldoInicialId = null;
  let valorSaldo = "";
  let saldoSalvo = null;

  // Correção 17: usa o mesmo critério do relatório (`selecionarSaldoInicial`,
  // o mais antigo) em vez de `snap.docs[0]`, cuja ordem não é garantida
  // (a query não tem `orderBy`). Relatório e tela passam a ler o mesmo doc.
  const saldoInicial = selecionarSaldoInicial(
    snap.docs.map((d) => ({ id: d.id, ...d.data() }))
  );

  if (saldoInicial) {
    const data = saldoInicial;
    const valor =
      Number(data.valorRecebidoTotal) || Number(data.valorTotal) || 0;
    saldoInicialId = data.id;
    valorSaldo = String(valor).replace(".", ",");
    saldoSalvo = arred(valor);
  }

  const chavePix = String(configPadrao?.chavePix || "").trim();

  return {
    saldoInicialId,
    valorSaldo,
    saldoSalvo,
    configPixBase: configPadrao,
    chavePix,
  };
}

export async function salvarSaldoInicialConfig({
  igrejaAlvoId,
  usuarioId,
  textoValor,
  saldoIdAtual,
}) {
  if (!igrejaAlvoId || !usuarioId) {
    return { saldoInicialId: saldoIdAtual || null, valorSalvo: null };
  }

  const textoLimpo = String(textoValor || "").trim();
  if (!textoLimpo) {
    return { saldoInicialId: saldoIdAtual || null, valorSalvo: null };
  }

  const valor = arred(parseNumero(textoLimpo));
  if (!Number.isFinite(valor) || valor < 0) {
    throw new Error("Informe um saldo inicial válido.");
  }

  let idAtual = saldoIdAtual || null;
  let duplicados = 0;

  if (!idAtual) {
    const qExistente = query(
      collection(db, "registros"),
      where("igrejaId", "==", igrejaAlvoId),
      where("tipo", "==", "Saldo inicial")
    );
    const snapExistente = await getDocs(qExistente);
    if (!snapExistente.empty) {
      // Correção 17: se houver mais de um "Saldo inicial", o canônico é o
      // mais antigo (mesmo critério do relatório). Os demais NÃO são
      // apagados aqui: dois documentos podem ter valores diferentes e
      // apagar um deles seria perda de dado financeiro. Eles ficam
      // inertes para leitura/edição (ambas usam o mais antigo) até uma
      // limpeza manual/comparação de valores — ver `duplicados` no retorno.
      duplicados = Math.max(0, snapExistente.docs.length - 1);
      const maisAntigo = selecionarSaldoInicial(
        snapExistente.docs.map((d) => ({ id: d.id, ...d.data() }))
      );
      idAtual = maisAntigo ? maisAntigo.id : snapExistente.docs[0].id;
    }
  }

  if (idAtual) {
    // Correção 17: a edição preserva a data histórica. Antes,
    // `valoresRecebidos` era reescrito com `data: Date.now()`, mudando a
    // data do saldo inicial para hoje a cada edição. Agora o recebimento
    // mantém a data (e o `id`) do recebimento existente; `data`/`reg`/
    // `createdAt` do documento nem entram no `updateDoc`, então também
    // são preservados.
    const snapAtual = await getDoc(doc(db, "registros", idAtual));
    const atual = snapAtual.exists() ? snapAtual.data() : {};
    const recebidosAtuais = Array.isArray(atual.valoresRecebidos)
      ? atual.valoresRecebidos
      : [];
    const primeiroRecebimento = recebidosAtuais[0] || {};
    const dataOriginal =
      paraTs(primeiroRecebimento.data) ||
      dataDoItem(atual) ||
      Date.now(); // só para doc sem nenhuma data (malformado); não há o que preservar
    const idRecebimento =
      primeiroRecebimento.id != null
        ? String(primeiroRecebimento.id)
        : String(dataOriginal);

    await updateDoc(doc(db, "registros", idAtual), {
      valorTotal: valor,
      valorRecebidoTotal: valor,
      valoresRecebidos: [
        { valor, data: dataOriginal, id: idRecebimento },
      ],
      status: "quitada",
      updatedAt: Date.now(),
    });
  } else {
    const agora = Date.now();
    const ref = await addDoc(collection(db, "registros"), {
      igrejaId: igrejaAlvoId,
      idUsuario: usuarioId,
      tipoMovimento: "entrada",
      tipo: "Saldo inicial",
      data: agora,
      descricao: "Saldo inicial",
      valorTotal: valor,
      valoresRecebidos: [{ valor, data: agora, id: String(agora) }],
      valorRecebidoTotal: valor,
      observacao: "",
      status: "quitada",
      reg: agora,
      createdAt: agora,
    });
    idAtual = ref.id;
  }

  return {
    saldoInicialId: idAtual,
    valorSalvo: valor,
    // Correção 17: nº de "Saldo inicial" extras encontrados (além do
    // canônico). > 0 indica que existe duplicado a limpar manualmente.
    saldoInicialDuplicados: duplicados,
  };
}

export async function salvarChavePixConfig({
  igrejaId,
  nomeIgreja,
  nomeAtual,
  textoChave,
  configPixBase,
}) {
  if (!igrejaId) return null;

  const chaveLimpa = String(textoChave || "").trim();
  const baseAtual = configPixBase || {};
  const recebedorLimpo = String(
    baseAtual.nomeRecebedor || nomeIgreja || ""
  ).trim();

  const payloadPadrao = {
    ...baseAtual,
    igrejaId,
    nomeCaixa:
      String(baseAtual.nomeCaixa || nomeAtual || "").trim() ||
      "Caixa Principal",
    chavePix: chaveLimpa,
    nomeRecebedor: recebedorLimpo,
    caixaIdPadrao: baseAtual.caixaIdPadrao || "",
    atualizadoEm: Date.now(),
  };

  try {
    await AsyncStorage.setItem(
      `${CHAVE_CONFIG_CAIXA_QR}_${igrejaId}`,
      JSON.stringify(payloadPadrao)
    );
  } catch {}

  await setDoc(doc(db, "configuracoesCaixaQr", igrejaId), payloadPadrao, {
    merge: true,
  });

  if (baseAtual.caixaIdPadrao) {
    try {
      await updateDoc(doc(db, "caixasQr", baseAtual.caixaIdPadrao), {
        chavePix: chaveLimpa,
        nomeRecebedor: payloadPadrao.nomeRecebedor,
        atualizadoEm: Date.now(),
      });
    } catch {}
  }

  return { chavePix: chaveLimpa, configPixBase: payloadPadrao };
}

export async function salvarPrivacidadeIgreja(igrejaId, atualizado) {
  if (!igrejaId) return;
  await updateDoc(doc(db, "igrejas", igrejaId), {
    privacidade: atualizado,
    updatedAt: Date.now(),
  });
}

export async function agendarExclusaoIgreja(igrejaId, uid) {
  if (!igrejaId) return null;
  const agora = Date.now();
  const previstaEm = agora + MS_DIAS_EXCLUSAO;

  await updateDoc(doc(db, "igrejas", igrejaId), {
    exclusaoAgendadaEm: agora,
    exclusaoPrevistaEm: previstaEm,
    exclusaoSolicitadaPor: uid || null,
    updatedAt: agora,
  });

  return previstaEm;
}

export async function cancelarExclusaoIgreja(igrejaId) {
  if (!igrejaId) return;
  await updateDoc(doc(db, "igrejas", igrejaId), {
    exclusaoAgendadaEm: null,
    exclusaoPrevistaEm: null,
    exclusaoSolicitadaPor: null,
    updatedAt: Date.now(),
  });
}