/**
 * RESPONSABILIDADE DESTE CONTEXTO:
 * Gerencia toda a estrutura organizacional, multi-igrejas, assinaturas e permissões:
 * - Carrega as igrejas vinculadas ao usuário logado e define a igreja ativa
 * - Escuta atualizações da igreja ativa em tempo real (status Premium, expiração, nome, privacidade)
 * - Cria, seleciona e atualiza dados da igreja
 * - Gerencia membros e níveis de acesso (admin, tesoureiro, leitura)
 * - Agenda notificações do sistema vinculadas ao culto e vencimento do plano
 */
import React, { createContext, useEffect, useState, useContext } from "react";
import { db } from "../firebaseConnection";
import {
  doc,
  collection,
  getDocs,
  query,
  where,
  addDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  onSnapshot,
  documentId,
} from "firebase/firestore";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AuthContext } from "./AuthContext";
import { agendarNotificacaoDoSistema } from "../services/notificacoes";
import { PLAN_CONFIG } from "../constants/appConfig";

export const IgrejaContext = createContext({});

const KEY_IGREJA_ATIVA = "@igreja_ativa_id";

const PRIVACIDADE_PADRAO = {
  ocultarNomesDoadores: true,
  ocultarNomesApp: false,
  ocultarNomesLeitores: true,
};

function resolverPrivacidade(privacidadeSalva) {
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

function normalizarEmail(email) {
  return String(email || "")
    .trim()
    .toLowerCase();
}

function montarIgrejaAtiva(item, dadosFirestore = {}) {
  if (!item) return null;
  const relatorioExpiraEm =
    dadosFirestore.relatorioExpiraEm ??
    item.relatorioExpiraEm ??
    dadosFirestore.dataExpiracaoPremium ??
    item.dataExpiracaoPremium ??
    null;

  return {
    id: item.igrejaId,
    nome: dadosFirestore.nome || item.nome,
    papel: item.papel,
    membroId: item.membroId,
    createdAt: dadosFirestore.createdAt || item.createdAt || null,
    exclusaoAgendadaEm:
      dadosFirestore.exclusaoAgendadaEm || item.exclusaoAgendadaEm || null,
    exclusaoPrevistaEm:
      dadosFirestore.exclusaoPrevistaEm || item.exclusaoPrevistaEm || null,
    isPremium: dadosFirestore.isPremium ?? item.isPremium ?? false,
    dataExpiracaoPremium:
      dadosFirestore.dataExpiracaoPremium ?? item.dataExpiracaoPremium ?? null,
    relatorioExpiraEm,
    privacidade: resolverPrivacidade(
      dadosFirestore.privacidade ?? item.privacidade
    ),
  };
}

function isErroRede(e) {
  const code = String(e?.code || "").toLowerCase();
  const msg = String(e?.message || e || "").toLowerCase();
  return (
    code.includes("unavailable") ||
    code.includes("network") ||
    msg.includes("offline") ||
    msg.includes("network") ||
    msg.includes("failed to get") ||
    msg.includes("could not reach") ||
    msg.includes("firestore/unavailable")
  );
}

export function IgrejaProvider({ children }) {
  const { user, uid, authPronto } = useContext(AuthContext);

  const [igrejasDoUsuario, setIgrejasDoUsuario] = useState([]);
  const [igrejaAtiva, setIgrejaAtiva] = useState(null);
  const [igrejasProntas, setIgrejasProntas] = useState(false);
  const [semConexao, setSemConexao] = useState(false);

  function getUserId() {
    return uid || user?.uid || null;
  }

  function getEmail() {
    return normalizarEmail(user?.email);
  }

  function getIgrejaId() {
    return igrejaAtiva?.id || null;
  }

  function podeEditarFinanceiro() {
    const p = igrejaAtiva?.papel;
    return p === "admin" || p === "tesoureiro";
  }

  function atualizarIgrejaLocal(dadosAtualizados) {
    setIgrejaAtiva((prev) => ({
      ...prev,
      ...dadosAtualizados,
    }));
  }

  useEffect(() => {
    if (!igrejaAtiva?.id) return;

    const unsubscribe = onSnapshot(
      doc(db, "igrejas", igrejaAtiva.id),
      (docSnap) => {
        if (docSnap.exists()) {
          const dadosFirestore = docSnap.data();
          setIgrejaAtiva((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              isPremium: dadosFirestore.isPremium ?? prev.isPremium,
              dataExpiracaoPremium:
                dadosFirestore.dataExpiracaoPremium ?? prev.dataExpiracaoPremium,
              relatorioExpiraEm:
                dadosFirestore.relatorioExpiraEm !== undefined
                  ? dadosFirestore.relatorioExpiraEm
                  : prev.relatorioExpiraEm,
              nome: dadosFirestore.nome ?? prev.nome,
              exclusaoAgendadaEm:
                dadosFirestore.exclusaoAgendadaEm !== undefined
                  ? dadosFirestore.exclusaoAgendadaEm
                  : prev.exclusaoAgendadaEm,
              exclusaoPrevistaEm:
                dadosFirestore.exclusaoPrevistaEm !== undefined
                  ? dadosFirestore.exclusaoPrevistaEm
                  : prev.exclusaoPrevistaEm,
              privacidade: dadosFirestore.privacidade
                ? resolverPrivacidade(dadosFirestore.privacidade)
                : prev.privacidade,
            };
          });
        }
      },
      (error) => {
        console.log("Erro ao escutar mudanças da igreja em tempo real:", error);
      }
    );

    return () => unsubscribe();
  }, [igrejaAtiva?.id]);

  useEffect(() => {
    if (!authPronto || !uid) return;

    (async () => {
      try {
        await agendarNotificacaoDoSistema("LEMBRETE_CULTO");
        const dataAviso =
          igrejaAtiva?.relatorioExpiraEm || igrejaAtiva?.dataExpiracaoPremium;
        if (dataAviso) {
          await agendarNotificacaoDoSistema("AVISO_VENCIMENTO_PLANO", dataAviso);
        }
      } catch (err) {
        console.log("Erro ao configurar notificações em segundo plano:", err);
      }
    })();
  }, [authPronto, uid, igrejaAtiva?.relatorioExpiraEm, igrejaAtiva?.dataExpiracaoPremium]);

  useEffect(() => {
    if (!authPronto) return;

    if (!uid) {
      setIgrejasDoUsuario([]);
      setIgrejaAtiva(null);
      setIgrejasProntas(true);
      return;
    }

    carregarIgrejasDoUsuario();
  }, [authPronto, uid, user?.email]);

  async function carregarIgrejasDoUsuario() {
    const email = getEmail();
    const userId = getUserId();
    if (!email && !userId) {
      setIgrejasProntas(true);
      setSemConexao(false);
      return;
    }

    try {
      setIgrejasProntas(false);
      setSemConexao(false);

      const mapa = new Map();

      if (email) {
        const qEmail = query(
          collection(db, "membros"),
          where("email", "==", email)
        );
        const snapEmail = await getDocs(qEmail);
        snapEmail.forEach((d) => {
          const data = d.data();
          mapa.set(data.igrejaId, {
            membroId: d.id,
            igrejaId: data.igrejaId,
            papel: data.papel || "leitura",
            email: data.email,
            uid: data.uid || null,
          });
        });
      }

      if (userId) {
        const qUid = query(
          collection(db, "membros"),
          where("uid", "==", userId)
        );
        const snapUid = await getDocs(qUid);
        snapUid.forEach((d) => {
          const data = d.data();
          if (!mapa.has(data.igrejaId)) {
            mapa.set(data.igrejaId, {
              membroId: d.id,
              igrejaId: data.igrejaId,
              papel: data.papel || "leitura",
              email: data.email,
              uid: data.uid || null,
            });
          }
        });
      }

      const membros = Array.from(mapa.values());

      await Promise.all(
        membros.map(async (m) => {
          if (userId && !m.uid && m.membroId) {
            try {
              await updateDoc(doc(db, "membros", m.membroId), { uid: userId });
              m.uid = userId;
            } catch (e) {
              console.log("Erro ao vincular uid no membro:", e);
            }
          }
        })
      );

      // CORREÇÃO 32 — leitura em lote das igrejas do usuário.
      // Antes: um `getDoc` SEQUENCIAL por igreja (N leituras, N
      // idas ao servidor, uma após a outra). Agora: uma única query
      // `where(documentId(), "in", ids)` por lote de até 30 ids
      // (limite do operador `in` do Firestore), ou seja, 1 leitura
      // em lote para o caso comum (o usuário pertence a poucas
      // igrejas; cada lote é 1 round-trip em vez de 30).
      // Comportamento preservado: igrejas sem documento são
      // ignoradas; erro de rede aborta o carregamento como antes
      // (o `catch` externo marca `semConexao`).
      const lista = [];
      const ids = membros.map((m) => m.igrejaId).filter(Boolean);

      if (ids.length > 0) {
        const LIMITE_IN = 30;
        const dadosPorIgreja = new Map();

        for (let i = 0; i < ids.length; i += LIMITE_IN) {
          const lote = ids.slice(i, i + LIMITE_IN);
          try {
            const qIgrejas = query(
              collection(db, "igrejas"),
              where(documentId(), "in", lote)
            );
            const snapIgrejas = await getDocs(qIgrejas);
            snapIgrejas.forEach((d) => dadosPorIgreja.set(d.id, d.data()));
          } catch (e) {
            console.log("Erro ao ler igrejas em lote:", e);
            if (isErroRede(e)) throw e;
          }
        }

        for (const m of membros) {
          const data = dadosPorIgreja.get(m.igrejaId);
          if (!data) continue;

          const exclusaoPrevistaEm = Number(data.exclusaoPrevistaEm) || 0;
          const exclusaoAgendadaEm = Number(data.exclusaoAgendadaEm) || 0;

          // CORREÇÃO 9 — nenhuma leitura apaga igreja. Antes, uma igreja
          // com `exclusaoPrevistaEm` vencida era apagada aqui mesmo,
          // durante o carregamento (sem confirmação, no login). Agora
          // ela continua na lista, com o estado "exclusão agendada"
          // (a tela de Configurações já mostra isso), e a exclusão de
          // fato é feita só no servidor, pela função agendada diária.

          lista.push({
            igrejaId: m.igrejaId,
            nome: data.nome || "Igreja",
            papel: m.papel,
            membroId: m.membroId,
            createdAt: data.createdAt || null,
            exclusaoAgendadaEm: exclusaoAgendadaEm || null,
            exclusaoPrevistaEm: exclusaoPrevistaEm || null,
            isPremium: data.isPremium || false,
            dataExpiracaoPremium: data.dataExpiracaoPremium || null,
            relatorioExpiraEm:
              data.relatorioExpiraEm ?? data.dataExpiracaoPremium ?? null,
            privacidade: resolverPrivacidade(data.privacidade),
          });
        }
      }

      setIgrejasDoUsuario(lista);
      setSemConexao(false);

      const salva = await AsyncStorage.getItem(KEY_IGREJA_ATIVA);
      let escolhida =
        (salva && lista.find((i) => i.igrejaId === salva)) || lista[0] || null;

      if (escolhida) {
        setIgrejaAtiva(montarIgrejaAtiva(escolhida, escolhida));
      } else {
        setIgrejaAtiva(null);
        try {
          await AsyncStorage.removeItem(KEY_IGREJA_ATIVA);
        } catch (_) {}
      }
    } catch (e) {
      console.log("Erro carregarIgrejasDoUsuario:", e);
      const offline = isErroRede(e);
      setSemConexao(offline);

      if (!offline) {
        setIgrejasDoUsuario([]);
        setIgrejaAtiva(null);
      }
    } finally {
      setIgrejasProntas(true);
    }
  }

  async function selecionarIgreja(igrejaId) {
    const item = igrejasDoUsuario.find((i) => i.igrejaId === igrejaId);
    if (!item) return;

    try {
      const snap = await getDoc(doc(db, "igrejas", igrejaId));
      if (snap.exists()) {
        const dados = snap.data();
        setIgrejaAtiva(montarIgrejaAtiva(item, dados));
      } else {
        setIgrejaAtiva(montarIgrejaAtiva(item));
      }
    } catch (e) {
      setIgrejaAtiva(montarIgrejaAtiva(item));
    }

    try {
      await AsyncStorage.setItem(KEY_IGREJA_ATIVA, igrejaId);
    } catch (e) {
      console.log("Erro ao salvar igreja ativa:", e);
    }
  }

  async function criarIgreja(nome) {
    const userId = getUserId();
    const email = getEmail();
    if (!userId || !email) {
      throw new Error("Faça login para criar uma igreja.");
    }
    const nomeLimpo = String(nome || "").trim();
    if (!nomeLimpo) {
      throw new Error("Informe o nome da igreja.");
    }

    const agora = Date.now();
    const diasGratis = Number(PLAN_CONFIG.DIAS_GRATIS_INICIAIS ?? 90);
    const msPorDia = 24 * 60 * 60 * 1000;
    const relatorioExpiraEm =
      typeof PLAN_CONFIG.calcularVencimentoInicialRelatorioMs === "function"
        ? PLAN_CONFIG.calcularVencimentoInicialRelatorioMs(agora)
        : diasGratis > 0
        ? agora + diasGratis * msPorDia
        : null;
    const privacidadeInicial = { ...PRIVACIDADE_PADRAO };

    const igrejaRef = await addDoc(collection(db, "igrejas"), {
      nome: nomeLimpo,
      createdAt: agora,
      createdBy: userId,
      isPremium: false,
      dataExpiracaoPremium: null,
      relatorioExpiraEm,
      privacidade: privacidadeInicial,
    });

    const membroRef = await addDoc(collection(db, "membros"), {
      igrejaId: igrejaRef.id,
      email,
      uid: userId,
      papel: "admin",
      createdAt: agora,
    });

    try {
      await addDoc(collection(db, "caixinhas"), {
        igrejaId: igrejaRef.id,
        idUsuario: userId,
        nome: "Reserva de emergência",
        valor: 0,
        editavel: false,
        naoExcluir: true,
        reg: agora,
        createdAt: agora,
      });
    } catch (errCaixa) {
      console.log("Erro ao criar caixinha padrão:", errCaixa);
    }

    const nova = {
      igrejaId: igrejaRef.id,
      nome: nomeLimpo,
      papel: "admin",
      membroId: membroRef.id,
      createdAt: agora,
      exclusaoAgendadaEm: null,
      exclusaoPrevistaEm: null,
      isPremium: false,
      dataExpiracaoPremium: null,
      relatorioExpiraEm,
      privacidade: privacidadeInicial,
    };

    setIgrejasDoUsuario((prev) => [...prev, nova]);
    setIgrejaAtiva(montarIgrejaAtiva(nova, nova));
    await AsyncStorage.setItem(KEY_IGREJA_ATIVA, igrejaRef.id);

    return igrejaRef.id;
  }

  async function atualizarNomeIgreja(novoNome) {
    const igrejaId = getIgrejaId();
    if (!igrejaId) throw new Error("Nenhuma igreja ativa.");
    if (igrejaAtiva?.papel !== "admin") {
      throw new Error("Apenas administradores podem alterar o nome da igreja.");
    }

    const nomeLimpo = String(novoNome || "").trim();
    if (!nomeLimpo) throw new Error("Informe o nome da igreja.");

    await updateDoc(doc(db, "igrejas", igrejaId), {
      nome: nomeLimpo,
      updatedAt: Date.now(),
    });

    setIgrejaAtiva((prev) => (prev ? { ...prev, nome: nomeLimpo } : prev));
    setIgrejasDoUsuario((prev) =>
      prev.map((ig) =>
        ig.igrejaId === igrejaId ? { ...ig, nome: nomeLimpo } : ig
      )
    );
  }

  async function adicionarMembro({ email, papel }) {
    const igrejaId = getIgrejaId();
    if (!igrejaId) throw new Error("Nenhuma igreja ativa.");
    if (igrejaAtiva?.papel !== "admin") {
      throw new Error("Apenas administradores podem cadastrar membros.");
    }

    const emailNorm = normalizarEmail(email);
    if (!emailNorm) throw new Error("Informe um e-mail válido.");

    const papelOk = ["admin", "tesoureiro", "leitura"].includes(papel)
      ? papel
      : "leitura";

    const qMesma = query(
      collection(db, "membros"),
      where("igrejaId", "==", igrejaId),
      where("email", "==", emailNorm)
    );
    const snapMesma = await getDocs(qMesma);
    if (!snapMesma.empty) {
      throw new Error("Este e-mail já é membro desta igreja.");
    }

    await addDoc(collection(db, "membros"), {
      igrejaId,
      email: emailNorm,
      uid: null,
      papel: papelOk,
      createdAt: Date.now(),
    });
  }

  async function listarMembros() {
    const igrejaId = getIgrejaId();
    if (!igrejaId) return [];

    const q = query(
      collection(db, "membros"),
      where("igrejaId", "==", igrejaId)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  async function atualizarPapelMembro(membroId, papel) {
    if (igrejaAtiva?.papel !== "admin") {
      throw new Error("Apenas administradores.");
    }
    const papelOk = ["admin", "tesoureiro", "leitura"].includes(papel)
      ? papel
      : "leitura";
    await updateDoc(doc(db, "membros", membroId), { papel: papelOk });
  }

  async function removerMembro(membroId) {
    if (igrejaAtiva?.papel !== "admin") {
      throw new Error("Apenas administradores.");
    }
    await deleteDoc(doc(db, "membros", membroId));
  }

  return (
    <IgrejaContext.Provider
      value={{
        igrejasDoUsuario,
        igrejaAtiva,
        igrejasProntas,
        semConexao,
        carregarIgrejasDoUsuario,
        selecionarIgreja,
        criarIgreja,
        atualizarNomeIgreja,
        adicionarMembro,
        listarMembros,
        atualizarPapelMembro,
        removerMembro,
        podeEditarFinanceiro,
        getIgrejaId,
        atualizarIgrejaLocal,
      }}
    >
      {children}
    </IgrejaContext.Provider>
  );
}

export function useIgreja() {
  return useContext(IgrejaContext);
}