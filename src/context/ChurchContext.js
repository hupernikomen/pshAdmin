/**
 * RESPONSABILIDADE DESTE CONTEXTO:
 * Gerencia toda a estrutura organizacional, multi-igrejas, assinaturas e permissões:
 * - Carrega as igrejas vinculadas ao usuário logado e define a igreja ativa
 * - Escuta atualizações da igreja ativa em tempo real (status Premium, expiração, nome, privacidade)
 * - Cria, seleciona e atualiza dados da igreja
 * - Gerencia membros e níveis de acesso (admin, tesoureiro, fiscal)
 * - Agenda notificações do sistema vinculadas ao culto e vencimento do plano
 */
import { createContext, useEffect, useState, useContext } from "react";
import { db } from "../firebaseConnection";
import {
  doc,
  collection,
  getDocs,
  query,
  where,
  addDoc,
  updateDoc,
  getDoc,
  onSnapshot,
  documentId,
} from "firebase/firestore";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AuthContext } from "./AuthContext";
import { scheduleSystemNotification } from "../services/notifications";
import { normalizeRole } from "../services/membersService";

export const ChurchContext = createContext({});

const ACTIVE_CHURCH_KEY = "@igreja_ativa_id";

const DEFAULT_PRIVACY = {
  ocultarNomesDoadores: true,
  ocultarNomesApp: false,
  ocultarNomesLeitores: true,
};

function resolvePrivacy(savedPrivacy) {
  const p = savedPrivacy || {};
  return {
    ocultarNomesDoadores:
      typeof p.ocultarNomesDoadores === "boolean"
        ? p.ocultarNomesDoadores
        : DEFAULT_PRIVACY.ocultarNomesDoadores,
    ocultarNomesApp:
      typeof p.ocultarNomesApp === "boolean"
        ? p.ocultarNomesApp
        : DEFAULT_PRIVACY.ocultarNomesApp,
    ocultarNomesLeitores:
      typeof p.ocultarNomesLeitores === "boolean"
        ? p.ocultarNomesLeitores
        : DEFAULT_PRIVACY.ocultarNomesLeitores,
  };
}

function normalizeEmail(email) {
  return String(email || "")
    .trim()
    .toLowerCase();
}

function buildActiveChurch(item, firestoreData = {}) {
  if (!item) return null;
  const reportExpiresAt =
    firestoreData.relatorioExpiraEm ??
    item.relatorioExpiraEm ??
    firestoreData.dataExpiracaoPremium ??
    item.dataExpiracaoPremium ??
    null;

  return {
    id: item.igrejaId,
    nome: firestoreData.nome || item.nome,
    papel: item.papel,
    membroId: item.membroId,
    createdAt: firestoreData.createdAt || item.createdAt || null,
    exclusaoAgendadaEm:
      firestoreData.exclusaoAgendadaEm || item.exclusaoAgendadaEm || null,
    exclusaoPrevistaEm:
      firestoreData.exclusaoPrevistaEm || item.exclusaoPrevistaEm || null,
    isPremium: firestoreData.isPremium ?? item.isPremium ?? false,
    dataExpiracaoPremium:
      firestoreData.dataExpiracaoPremium ?? item.dataExpiracaoPremium ?? null,
    relatorioExpiraEm: reportExpiresAt,
    privacidade: resolvePrivacy(
      firestoreData.privacidade ?? item.privacidade
    ),
  };
}

function isNetworkError(e) {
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

export function ChurchProvider({ children }) {
  const { user, uid, authReady } = useContext(AuthContext);

  const [userChurches, setUserChurches] = useState([]);
  const [activeChurch, setActiveChurch] = useState(null);
  const [churchesReady, setChurchesReady] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

  function getUserId() {
    return uid || user?.uid || null;
  }

  function getEmail() {
    return normalizeEmail(user?.email);
  }

  function getChurchId() {
    return activeChurch?.id || null;
  }

  function canEditFinances() {
    const p = activeChurch?.papel;
    return p === "admin" || p === "tesoureiro";
  }

  function updateLocalChurch(updatedData) {
    setActiveChurch((prev) => ({
      ...prev,
      ...updatedData,
    }));
  }

  useEffect(() => {
    if (!activeChurch?.id) return;

    const unsubscribe = onSnapshot(
      doc(db, "igrejas", activeChurch.id),
      (docSnap) => {
        if (docSnap.exists()) {
          const firestoreData = docSnap.data();
          setActiveChurch((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              isPremium: firestoreData.isPremium ?? prev.isPremium,
              dataExpiracaoPremium:
                firestoreData.dataExpiracaoPremium ?? prev.dataExpiracaoPremium,
              relatorioExpiraEm:
                firestoreData.relatorioExpiraEm !== undefined
                  ? firestoreData.relatorioExpiraEm
                  : prev.relatorioExpiraEm,
              nome: firestoreData.nome ?? prev.nome,
              exclusaoAgendadaEm:
                firestoreData.exclusaoAgendadaEm !== undefined
                  ? firestoreData.exclusaoAgendadaEm
                  : prev.exclusaoAgendadaEm,
              exclusaoPrevistaEm:
                firestoreData.exclusaoPrevistaEm !== undefined
                  ? firestoreData.exclusaoPrevistaEm
                  : prev.exclusaoPrevistaEm,
              privacidade: firestoreData.privacidade
                ? resolvePrivacy(firestoreData.privacidade)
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
  }, [activeChurch?.id]);

  useEffect(() => {
    if (!authReady || !uid) return;

    (async () => {
      try {
        await scheduleSystemNotification("LEMBRETE_CULTO");
        const noticeDate =
          activeChurch?.relatorioExpiraEm || activeChurch?.dataExpiracaoPremium;
        if (noticeDate) {
          await scheduleSystemNotification("AVISO_VENCIMENTO_PLANO", noticeDate);
        }
      } catch (err) {
        console.log("Erro ao configurar notificações em segundo plano:", err);
      }
    })();
  }, [authReady, uid, activeChurch?.relatorioExpiraEm, activeChurch?.dataExpiracaoPremium]);

  useEffect(() => {
    if (!authReady) return;

    if (!uid) {
      setUserChurches([]);
      setActiveChurch(null);
      setChurchesReady(true);
      return;
    }

    loadUserChurches();
  }, [authReady, uid, user?.email]);

  async function loadUserChurches() {
    const email = getEmail();
    const userId = getUserId();
    if (!email && !userId) {
      setChurchesReady(true);
      setIsOffline(false);
      return;
    }

    try {
      setChurchesReady(false);
      setIsOffline(false);

      const map = new Map();

      if (email) {
        const emailQuery = query(
          collection(db, "membros"),
          where("email", "==", email)
        );
        const emailSnap = await getDocs(emailQuery);
        emailSnap.forEach((d) => {
          const data = d.data();
          map.set(data.igrejaId, {
            membroId: d.id,
            igrejaId: data.igrejaId,
            papel: normalizeRole(data.papel),
            email: data.email,
            uid: data.uid || null,
          });
        });
      }

      if (userId) {
        const uidQuery = query(
          collection(db, "membros"),
          where("uid", "==", userId)
        );
        const uidSnap = await getDocs(uidQuery);
        uidSnap.forEach((d) => {
          const data = d.data();
          if (!map.has(data.igrejaId)) {
            map.set(data.igrejaId, {
              membroId: d.id,
              igrejaId: data.igrejaId,
              papel: normalizeRole(data.papel),
              email: data.email,
              uid: data.uid || null,
            });
          }
        });
      }

      const members = Array.from(map.values());

      await Promise.all(
        members.map(async (m) => {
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
      const list = [];
      const ids = members.map((m) => m.igrejaId).filter(Boolean);

      if (ids.length > 0) {
        const IN_LIMIT = 30;
        const dataByChurch = new Map();

        for (let i = 0; i < ids.length; i += IN_LIMIT) {
          const batch = ids.slice(i, i + IN_LIMIT);
          try {
            const churchesQuery = query(
              collection(db, "igrejas"),
              where(documentId(), "in", batch)
            );
            const churchesSnap = await getDocs(churchesQuery);
            churchesSnap.forEach((d) => dataByChurch.set(d.id, d.data()));
          } catch (e) {
            console.log("Erro ao ler igrejas em lote:", e);
            if (isNetworkError(e)) throw e;
          }
        }

        for (const m of members) {
          const data = dataByChurch.get(m.igrejaId);
          if (!data) continue;

          const deletionExpectedAt = Number(data.exclusaoPrevistaEm) || 0;
          const deletionScheduledAt = Number(data.exclusaoAgendadaEm) || 0;

          // CORREÇÃO 9 — nenhuma leitura apaga igreja. Antes, uma igreja
          // com `exclusaoPrevistaEm` vencida era apagada aqui mesmo,
          // durante o carregamento (sem confirmação, no login). Agora
          // ela continua na lista, com o estado "exclusão agendada"
          // (a tela de Configurações já mostra isso), e a exclusão de
          // fato é feita só no servidor, pela função agendada diária.

          list.push({
            igrejaId: m.igrejaId,
            nome: data.nome || "Igreja",
            papel: m.papel,
            membroId: m.membroId,
            createdAt: data.createdAt || null,
            exclusaoAgendadaEm: deletionScheduledAt || null,
            exclusaoPrevistaEm: deletionExpectedAt || null,
            isPremium: data.isPremium || false,
            dataExpiracaoPremium: data.dataExpiracaoPremium || null,
            relatorioExpiraEm:
              data.relatorioExpiraEm ?? data.dataExpiracaoPremium ?? null,
            privacidade: resolvePrivacy(data.privacidade),
          });
        }
      }

      setUserChurches(list);
      setIsOffline(false);

      const saved = await AsyncStorage.getItem(ACTIVE_CHURCH_KEY);
      let chosen =
        (saved && list.find((i) => i.igrejaId === saved)) || list[0] || null;

      if (chosen) {
        setActiveChurch(buildActiveChurch(chosen, chosen));
      } else {
        setActiveChurch(null);
        try {
          await AsyncStorage.removeItem(ACTIVE_CHURCH_KEY);
        } catch (_) {}
      }
    } catch (e) {
      console.log("Erro carregarIgrejasDoUsuario:", e);
      const offline = isNetworkError(e);
      setIsOffline(offline);

      if (!offline) {
        setUserChurches([]);
        setActiveChurch(null);
      }
    } finally {
      setChurchesReady(true);
    }
  }

  async function selectChurch(churchId) {
    const item = userChurches.find((i) => i.igrejaId === churchId);
    if (!item) return;

    try {
      const snap = await getDoc(doc(db, "igrejas", churchId));
      if (snap.exists()) {
        const data = snap.data();
        setActiveChurch(buildActiveChurch(item, data));
      } else {
        setActiveChurch(buildActiveChurch(item));
      }
    } catch (e) {
      setActiveChurch(buildActiveChurch(item));
    }

    try {
      await AsyncStorage.setItem(ACTIVE_CHURCH_KEY, churchId);
    } catch (e) {
      console.log("Erro ao salvar igreja ativa:", e);
    }
  }

  async function createChurch(name) {
    const userId = getUserId();
    const email = getEmail();
    if (!userId || !email) {
      throw new Error("Faça login para criar uma igreja.");
    }
    const cleanName = String(name || "").trim();
    if (!cleanName) {
      throw new Error("Informe o nome da igreja.");
    }

    const now = Date.now();

    // Item 1 (28 Dez 2026) — o bloqueio foi desligado: a igreja nova
    // NÃO nasce mais com `relatorioExpiraEm` (janela gratuita de 90
    // dias de relatórios). Esse campo agora significa só "anúncios
    // removidos" e só o webhook grava ele, ao confirmar um pagamento.
    // Não gravar `null` aqui de propósito: `null` explícito seria
    // lido como acesso vitalício (`isLifetimePlan`) e a igreja nunca
    // veria anúncios. Sem o campo, a igreja vê anúncios desde o
    // primeiro dia até pagar os R$ 1,00.
    const initialPrivacy = { ...DEFAULT_PRIVACY };

    const churchRef = await addDoc(collection(db, "igrejas"), {
      nome: cleanName,
      createdAt: now,
      createdBy: userId,
      isPremium: false,
      dataExpiracaoPremium: null,
      privacidade: initialPrivacy,
    });

    const memberRef = await addDoc(collection(db, "membros"), {
      igrejaId: churchRef.id,
      email,
      uid: userId,
      papel: "admin",
      createdAt: now,
    });

    try {
      await addDoc(collection(db, "caixinhas"), {
        igrejaId: churchRef.id,
        idUsuario: userId,
        nome: "Reserva de emergência",
        valor: 0,
        editavel: false,
        naoExcluir: true,
        reg: now,
        createdAt: now,
      });
    } catch (errCaixa) {
      console.log("Erro ao criar caixinha padrão:", errCaixa);
    }

    const newChurch = {
      igrejaId: churchRef.id,
      nome: cleanName,
      papel: "admin",
      membroId: memberRef.id,
      createdAt: now,
      exclusaoAgendadaEm: null,
      exclusaoPrevistaEm: null,
      isPremium: false,
      dataExpiracaoPremium: null,
      privacidade: initialPrivacy,
    };

    setUserChurches((prev) => [...prev, newChurch]);
    setActiveChurch(buildActiveChurch(newChurch, newChurch));
    await AsyncStorage.setItem(ACTIVE_CHURCH_KEY, churchRef.id);

    return churchRef.id;
  }

  async function updateChurchName(newName) {
    const churchId = getChurchId();
    if (!churchId) throw new Error("Nenhuma igreja ativa.");
    if (activeChurch?.papel !== "admin") {
      throw new Error("Apenas administradores podem alterar o nome da igreja.");
    }

    const cleanName = String(newName || "").trim();
    if (!cleanName) throw new Error("Informe o nome da igreja.");

    await updateDoc(doc(db, "igrejas", churchId), {
      nome: cleanName,
      updatedAt: Date.now(),
    });

    setActiveChurch((prev) => (prev ? { ...prev, nome: cleanName } : prev));
    setUserChurches((prev) =>
      prev.map((church) =>
        church.igrejaId === churchId ? { ...church, nome: cleanName } : church
      )
    );
  }

  return (
    <ChurchContext.Provider
      value={{
        userChurches,
        activeChurch,
        churchesReady,
        isOffline,
        loadUserChurches,
        selectChurch,
        createChurch,
        updateChurchName,
        canEditFinances,
        getChurchId,
        updateLocalChurch,
      }}
    >
      {children}
    </ChurchContext.Provider>
  );
}

export function useChurch() {
  return useContext(ChurchContext);
}
