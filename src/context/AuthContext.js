// src/context/AuthContext.js
import { createContext, useContext, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebaseConnection";
import {
  configureGoogleSignIn,
  googleSignIn,
  signOutFromAccount,
} from "../services/authGoogle";
import {
  emailSignUp,
  emailSignIn,
  resetPassword,
} from "../services/authEmail";

export const AuthContext = createContext({});

const QR_SESSION_KEY = "@tig_sessao_qr_v1";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [qrSession, setQrSession] = useState(null);
  const [qrSessionReady, setQrSessionReady] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadSavedQrSession() {
      try {
        const raw = await AsyncStorage.getItem(QR_SESSION_KEY);
        if (!raw) {
          if (active) setQrSessionReady(true);
          return;
        }
        const parsed = JSON.parse(raw);
        const data = parsed?.sessaoQr || parsed;

        if (data?.expiraEm && Number(data.expiraEm) < Date.now()) {
          await AsyncStorage.removeItem(QR_SESSION_KEY);
          if (active) {
            setQrSession(null);
            setQrSessionReady(true);
          }
          return;
        }

        if (active) {
          setQrSession(data?.igrejaId ? data : null);
          setQrSessionReady(true);
        }
      } catch {
        if (active) {
          setQrSession(null);
          setQrSessionReady(true);
        }
      }
    }

    loadSavedQrSession();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    configureGoogleSignIn();

    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });

    return () => unsub();
  }, []);

  async function signInWithQrSession(qrData) {
    if (!qrData?.igrejaId) {
      throw new Error("Sessão QR inválida: igreja não identificada.");
    }

    const normalized = {
      modoRestritoQr: true,
      rotaPermitida: qrData.rota || "Caixa",
      igrejaId: qrData.igrejaId,
      igrejaNome: qrData.igrejaNome || "Igreja",
      qrId: qrData.qrId || qrData.id || "",
      caixaId: qrData.caixaId || "",
      nomeCaixa: qrData.nomeCaixa || qrData.titulo || "",
      chavePix: qrData.chavePix || "",
      nomeRecebedor: qrData.nomeRecebedor || "",
      expiraEm: qrData.expiraEm || null,
      criadoEm: Date.now(),
    };

    await AsyncStorage.setItem(QR_SESSION_KEY, JSON.stringify(normalized));
    setQrSession(normalized);
    return normalized;
  }

  async function signOutQrSession() {
    try {
      await AsyncStorage.removeItem(QR_SESSION_KEY);
    } finally {
      setQrSession(null);
    }
  }

  async function signInWithGoogle() {
    await signOutQrSession();
    const u = await googleSignIn();
    setUser(u);
    return u;
  }

  async function signInWithEmail(email, password) {
    await signOutQrSession();
    const u = await emailSignIn(email, password);
    setUser(u);
    return u;
  }

  async function signUpWithEmail(email, password, name) {
    await signOutQrSession();
    const u = await emailSignUp(email, password, name);
    setUser(u);
    return u;
  }

  async function sendPasswordReset(email) {
    await resetPassword(email);
  }

  async function logout() {
    await signOutFromAccount();
    await signOutQrSession();
    setUser(null);
  }

  const isQrSessionActive = Boolean(qrSession?.igrejaId && !user);

  return (
    <AuthContext.Provider
      value={{
        user,
        uid: user?.uid ?? null,
        authReady,
        qrSession,
        qrSessionReady,
        isQrSessionActive,
        signInWithQrSession,
        signOutQrSession,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        sendPasswordReset,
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