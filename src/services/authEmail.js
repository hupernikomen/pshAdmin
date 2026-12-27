import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
} from "firebase/auth";
import { auth } from "../firebaseConnection";

function normalizeEmail(email) {
  return String(email || "")
    .trim()
    .toLowerCase();
}

export async function emailSignUp(email, password, name) {
  const e = normalizeEmail(email);
  const s = String(password || "");

  if (!e || !e.includes("@")) {
    throw new Error("Informe um e-mail válido.");
  }
  if (s.length < 6) {
    throw new Error("A senha deve ter pelo menos 6 caracteres.");
  }

  const cred = await createUserWithEmailAndPassword(auth, e, s);

  const displayName = String(name || "").trim();
  if (displayName) {
    await updateProfile(cred.user, { displayName });
  }

  return cred.user;
}

export async function emailSignIn(email, password) {
  const e = normalizeEmail(email);
  const s = String(password || "");

  if (!e || !s) {
    throw new Error("Informe e-mail e senha.");
  }

  const cred = await signInWithEmailAndPassword(auth, e, s);
  return cred.user;
}

export async function resetPassword(email) {
  const e = normalizeEmail(email);
  if (!e || !e.includes("@")) {
    throw new Error("Informe um e-mail válido.");
  }
  await sendPasswordResetEmail(auth, e);
}