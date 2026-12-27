import { GoogleSignin } from "@react-native-google-signin/google-signin";
import {
  GoogleAuthProvider,
  signInWithCredential,
  signOut as firebaseSignOut,
} from "firebase/auth";
import { auth } from "../firebaseConnection";

const WEB_CLIENT_ID =
  "53234150017-ef5jlf4qgsuoa5ufi9qv8r110tqpq67l.apps.googleusercontent.com";

export function configureGoogleSignIn() {
  GoogleSignin.configure({
    webClientId: WEB_CLIENT_ID,
    offlineAccess: true,
    scopes: ["profile", "email"],
  });
}

export async function googleSignIn() {
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });

  try {
    const currentUser = await GoogleSignin.getCurrentUser();
    if (currentUser) await GoogleSignin.signOut();
  } catch (e) {}

  const response = await GoogleSignin.signIn();
  const idToken = response?.data?.idToken ?? response?.idToken;

  if (!idToken) {
    throw new Error("Não foi possível obter o idToken do Google");
  }

  const credential = GoogleAuthProvider.credential(idToken);
  const result = await signInWithCredential(auth, credential);
  return result.user;
}

export async function signOutFromAccount() {
  try {
    await GoogleSignin.signOut();
  } catch (e) {}
  await firebaseSignOut(auth);
}