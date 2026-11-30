// src/context/AuthContext.js
import { createContext, useContext, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebaseConnection";
import {
  configurarGoogleSignIn,
  entrarComGoogle,
  sairDaConta,
} from "../services/authGoogle";
import {
  cadastrarComEmail,
  entrarComEmail,
  redefinirSenha,
} from "../services/authEmail";

export const AuthContext = createContext({});

const CHAVE_SESSAO_QR = "@tig_sessao_qr_v1";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authPronto, setAuthPronto] = useState(false);
  const [sessaoQr, setSessaoQr] = useState(null);
  const [sessaoQrPronta, setSessaoQrPronta] = useState(false);

  useEffect(() => {
    let ativo = true;

    async function carregarSessaoQrSalva() {
      try {
        const bruto = await AsyncStorage.getItem(CHAVE_SESSAO_QR);
        if (!bruto) {
          if (ativo) setSessaoQrPronta(true);
          return;
        }
        const parsed = JSON.parse(bruto);
        const dados = parsed?.sessaoQr || parsed;

        if (dados?.expiraEm && Number(dados.expiraEm) < Date.now()) {
          await AsyncStorage.removeItem(CHAVE_SESSAO_QR);
          if (ativo) {
            setSessaoQr(null);
            setSessaoQrPronta(true);
          }
          return;
        }

        if (ativo) {
          setSessaoQr(dados?.igrejaId ? dados : null);
          setSessaoQrPronta(true);
        }
      } catch {
        if (ativo) {
          setSessaoQr(null);
          setSessaoQrPronta(true);
        }
      }
    }

    carregarSessaoQrSalva();
    return () => {
      ativo = false;
    };
  }, []);

  useEffect(() => {
    configurarGoogleSignIn();

    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthPronto(true);
    });

    return () => unsub();
  }, []);

  async function entrarComSessaoQr(dadosQr) {
    if (!dadosQr?.igrejaId) {
      throw new Error("Sessão QR inválida: igreja não identificada.");
    }

    const normalizada = {
      modoRestritoQr: true,
      rotaPermitida: dadosQr.rota || "PaginaQr",
      igrejaId: dadosQr.igrejaId,
      igrejaNome: dadosQr.igrejaNome || "Igreja",
      qrId: dadosQr.qrId || dadosQr.id || "",
      caixaId: dadosQr.caixaId || "",
      nomeCaixa: dadosQr.nomeCaixa || dadosQr.titulo || "",
      chavePix: dadosQr.chavePix || "",
      nomeRecebedor: dadosQr.nomeRecebedor || "",
      expiraEm: dadosQr.expiraEm || null,
      criadoEm: Date.now(),
    };

    await AsyncStorage.setItem(CHAVE_SESSAO_QR, JSON.stringify(normalizada));
    setSessaoQr(normalizada);
    return normalizada;
  }

  async function sairSessaoQr() {
    try {
      await AsyncStorage.removeItem(CHAVE_SESSAO_QR);
    } finally {
      setSessaoQr(null);
    }
  }

  async function loginComGoogle() {
    await sairSessaoQr();
    const u = await entrarComGoogle();
    setUser(u);
    return u;
  }

  async function loginComEmail(email, senha) {
    await sairSessaoQr();
    const u = await entrarComEmail(email, senha);
    setUser(u);
    return u;
  }

  async function registrarComEmail(email, senha, nome) {
    await sairSessaoQr();
    const u = await cadastrarComEmail(email, senha, nome);
    setUser(u);
    return u;
  }

  async function enviarRedefinicaoSenha(email) {
    await redefinirSenha(email);
  }

  async function logout() {
    await sairDaConta();
    await sairSessaoQr();
    setUser(null);
  }

  const isSessaoQrAtiva = Boolean(sessaoQr?.igrejaId && !user);

  return (
    <AuthContext.Provider
      value={{
        user,
        uid: user?.uid ?? null,
        authPronto,
        sessaoQr,
        sessaoQrPronta,
        isSessaoQrAtiva,
        entrarComSessaoQr,
        sairSessaoQr,
        loginComGoogle,
        loginComEmail,
        registrarComEmail,
        enviarRedefinicaoSenha,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

export default AuthProvider;