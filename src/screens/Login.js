/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Autenticação (Login / Cadastro / Recuperação de Senha / Acesso via QR Code).
 * - Coleta as credenciais do usuário (e-mail, senha e nome).
 * - Aciona os métodos de autenticação provindos do AuthContext (Google, E-mail, Cadastro, Redefinição).
 * - Permite login temporário via leitura de QR Code para acesso a caixa/página configurada.
 * - Trata erros de autenticação do Firebase exibindo alertas amigáveis ao usuário.
 */
import { useEffect, useRef, useState } from "react";
import {
  View,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  StatusBar,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  ScrollView,
  Image,
} from "react-native";
import { useTheme } from "@react-navigation/native";
import { useAuth } from "../context/AuthContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Eye, EyeOff, QrCode } from "lucide-react-native";
import { useAppAlert } from "../context/AlertContext";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import QrReaderModal from "../componentes/QrReaderModal";
import { validateAndCreateQrSession } from "../services/qrAccessService";

export default function Login({ onQrSessionCreated }) {
  const { showAlert } = useAppAlert();
  const {
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    signInWithQrSession,
  } = useAuth();
  const insets = useSafeAreaInsets();
  const { colors, dark } = useTheme();

  const mountedRef = useRef(true);
  const emailInputRef = useRef(null);
  const passwordInputRef = useRef(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const principal = colors.brand || colors.primary || "#65C556";
  const text = colors.text || (dark ? "#f3f4f6" : "#1f2933");
  const muted = colors.muted || (dark ? "#9ca3af" : "#737373");
  const line = colors.soft || (dark ? "#222422" : "#e9ebef");
  const bg = colors.background || (dark ? "#121212" : "#f4f5f7");
  const inputBg = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const altBg = colors.card || (dark ? "#191a19" : "#ffffff");
  const textOnPrimary = dark ? colors.background : "#ffffff";

  const [mode, setMode] = useState("entrar"); // "entrar" | "cadastrar"
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loadingAction, setLoadingAction] = useState(null); // "email" | "google" | "qr" | "reset" | null
  const [qrReaderOpen, setQrReaderOpen] = useState(false);

  const busy = Boolean(loadingAction);

  function toggleMode() {
    if (busy) return;
    setMode((prev) => (prev === "entrar" ? "cadastrar" : "entrar"));
    setShowPassword(false);
  }

  async function handleEmailAuth() {
    if (busy) return;

    const cleanEmail = String(email || "").trim();
    const passwordValue = String(password || "");
    const cleanName = String(name || "").trim();

    if (mode === "cadastrar" && !cleanName) {
      showAlert({
        title: "Nome obrigatório",
        message: "Informe seu nome para criar a conta.",
      });
      return;
    }

    if (!cleanEmail) {
      showAlert({
        title: "E-mail obrigatório",
        message: "Digite seu endereço de e-mail.",
      });
      return;
    }

    if (!passwordValue) {
      showAlert({
        title: "Senha obrigatória",
        message: "Digite sua senha para continuar.",
      });
      return;
    }

    try {
      Keyboard.dismiss();
      setLoadingAction("email");
      if (mode === "cadastrar") {
        await signUpWithEmail(cleanEmail, passwordValue, cleanName);
      } else {
        await signInWithEmail(cleanEmail, passwordValue);
      }
    } catch (e) {
      if (!mountedRef.current) return;
      const code = e?.code || "";
      let msg = e?.message || "Não foi possível continuar.";

      if (code === "auth/email-already-in-use")
        msg = "Este e-mail já está em uso.";
      else if (code === "auth/invalid-email") msg = "E-mail inválido.";
      else if (code === "auth/weak-password")
        msg = "Senha fraca. Use pelo menos 6 caracteres.";
      else if (
        code === "auth/user-not-found" ||
        code === "auth/wrong-password" ||
        code === "auth/invalid-credential"
      )
        msg = "E-mail ou senha incorretos.";
      else if (code === "auth/too-many-requests")
        msg = "Muitas tentativas. Tente novamente em alguns minutos.";

      showAlert({ title: "Erro", message: msg });
    } finally {
      if (mountedRef.current) setLoadingAction(null);
    }
  }

  async function handleGoogleAuth() {
    if (busy) return;
    try {
      Keyboard.dismiss();
      setLoadingAction("google");
      await signInWithGoogle();
    } catch (e) {
      if (!mountedRef.current) return;
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível entrar com Google.",
      });
    } finally {
      if (mountedRef.current) setLoadingAction(null);
    }
  }

  async function handleQrScanned(qrValue) {
    setQrReaderOpen(false);
    if (!qrValue) return;
    try {
      setLoadingAction("qr");
      const session = await validateAndCreateQrSession(qrValue);
      await signInWithQrSession(session);
      onQrSessionCreated?.(session);
    } catch (e) {
      if (!mountedRef.current) return;
      showAlert({
        title: "QR Code inválido",
        message: e?.message || "Não foi possível validar o QR Code.",
      });
    } finally {
      if (mountedRef.current) setLoadingAction(null);
    }
  }

  async function handleForgotPassword() {
    if (busy) return;
    const cleanEmail = String(email || "").trim();
    if (!cleanEmail) {
      showAlert({
        title: "Atenção",
        message: "Digite seu e-mail no campo acima.",
      });
      emailInputRef.current?.focus();
      return;
    }
    try {
      Keyboard.dismiss();
      setLoadingAction("reset");
      await sendPasswordReset(cleanEmail);
      if (!mountedRef.current) return;
      showAlert({
        title: "E-mail enviado",
        message:
          "Se existir conta com esse e-mail, você receberá o link para redefinir a senha.",
      });
    } catch (e) {
      if (!mountedRef.current) return;
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível enviar o e-mail.",
      });
    } finally {
      if (mountedRef.current) setLoadingAction(null);
    }
  }

  return (
    <View style={[styles.root, { backgroundColor: bg }]}>
      <StatusBar barStyle={dark ? "light-content" : "dark-content"} />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingTop: Math.max(insets.top, 24) + 28,
              paddingBottom: Math.max(insets.bottom, 20) + 16,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.brandBlock}>
            <AppText
              variant="bold"
              style={[styles.brandName, { color: text }]}
            >
              Tesouraria Igrejas
            </AppText>
            <AppText
              variant="regular"
              style={[styles.brandHint, { color: muted }]}
            >
              Controle financeiro
            </AppText>
          </View>

          {mode === "cadastrar" && (
            <AppTextInput
              label="Nome"
              value={name}
              onChangeText={setName}
              placeholder="Como devemos te chamar"
              placeholderTextColor={muted}
              autoCapitalize="words"
              returnKeyType="next"
              onSubmitEditing={() => emailInputRef.current?.focus()}
              editable={!busy}
              containerStyle={[styles.field, { backgroundColor: inputBg }]}
            />
          )}

          <AppTextInput
            ref={emailInputRef}
            label="E-mail"
            value={email}
            onChangeText={setEmail}
            placeholder="seu@email.com"
            placeholderTextColor={muted}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="next"
            onSubmitEditing={() => passwordInputRef.current?.focus()}
            editable={!busy}
            containerStyle={[styles.field, { backgroundColor: inputBg }]}
          />

          <AppTextInput
            ref={passwordInputRef}
            label="Senha"
            value={password}
            onChangeText={setPassword}
            placeholder={
              mode === "cadastrar" ? "Mínimo 6 caracteres" : "••••••••"
            }
            placeholderTextColor={muted}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            textContentType={
              mode === "cadastrar" ? "newPassword" : "password"
            }
            returnKeyType="done"
            onSubmitEditing={handleEmailAuth}
            editable={!busy}
            containerStyle={[styles.field, { backgroundColor: inputBg }]}
            rightElement={
              <Pressable
                onPress={() => setShowPassword((v) => !v)}
                hitSlop={10}
                style={styles.eyeButton}
                disabled={busy}
              >
                {showPassword ? (
                  <EyeOff size={20} color={muted} strokeWidth={1.75} />
                ) : (
                  <Eye size={20} color={muted} strokeWidth={1.75} />
                )}
              </Pressable>
            }
          />

          {mode === "entrar" && (
            <Pressable
              onPress={handleForgotPassword}
              disabled={busy}
              style={styles.forgotRow}
              hitSlop={6}
            >
              <AppText
                variant="medium"
                style={[styles.forgot, { color: principal }]}
              >
                {loadingAction === "reset"
                  ? "Enviando link..."
                  : "Esqueci a senha"}
              </AppText>
            </Pressable>
          )}

          <Pressable
            onPress={handleEmailAuth}
            disabled={busy}
            style={[
              styles.btnPrimary,
              { backgroundColor: principal },
              mode === "cadastrar" && { marginTop: 8 },
              busy && loadingAction !== "email" && styles.btnDisabled,
            ]}
          >
            {loadingAction === "email" ? (
              <ActivityIndicator color={textOnPrimary} />
            ) : (
              <AppText
                variant="bold"
                style={[styles.btnPrimaryText, { color: textOnPrimary }]}
              >
                {mode === "cadastrar" ? "Criar conta" : "Entrar"}
              </AppText>
            )}
          </Pressable>

          <View style={styles.dividerRow}>
            <View style={[styles.dividerLine, { backgroundColor: line }]} />
            <AppText
              variant="regular"
              style={[styles.orText, { color: muted }]}
            >
              ou
            </AppText>
            <View style={[styles.dividerLine, { backgroundColor: line }]} />
          </View>

          <View style={styles.secondaryStack}>
            <View style={styles.altItem}>
              <Pressable
                onPress={handleGoogleAuth}
                disabled={busy}
                style={[
                  styles.btnAlt,
                  { backgroundColor: altBg },
                  busy && loadingAction !== "google" && styles.btnDisabled,
                ]}
              >
                {loadingAction === "google" ? (
                  <ActivityIndicator color={text} />
                ) : (
                  <>
                    <Image
                      source={require("../../assets/google-logo.png")}
                      style={styles.googleLogo}
                      resizeMode="contain"
                    />
                    <AppText
                      variant="medium"
                      style={[styles.altButtonTitle, { color: text }]}
                    >
                      Continuar com Google
                    </AppText>
                  </>
                )}
              </Pressable>
            </View>

            <View style={styles.altItem}>
              <Pressable
                onPress={() => setQrReaderOpen(true)}
                disabled={busy}
                style={[
                  styles.btnAlt,
                  { backgroundColor: altBg },
                  busy && loadingAction !== "qr" && styles.btnDisabled,
                ]}
              >
                {loadingAction === "qr" ? (
                  <ActivityIndicator color={text} />
                ) : (
                  <>
                    <QrCode size={20} color={text} strokeWidth={1.75} />
                    <AppText
                      variant="medium"
                      style={[styles.altButtonTitle, { color: text }]}
                    >
                      Entrar com QR Code
                    </AppText>
                  </>
                )}
              </Pressable>
            </View>
          </View>

          <View style={styles.footer}>
            <AppText
              variant="regular"
              style={[styles.footerMuted, { color: muted }]}
            >
              {mode === "entrar" ? "Não tem conta?" : "Já tem conta?"}
            </AppText>
            <Pressable onPress={toggleMode} disabled={busy} hitSlop={8}>
              <AppText
                variant="medium"
                style={[styles.footerLink, { color: principal }]}
              >
                {mode === "entrar" ? " Cadastre-se" : " Entrar"}
              </AppText>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <QrReaderModal
        visible={qrReaderOpen}
        onClose={() => setQrReaderOpen(false)}
        onQrScanned={handleQrScanned}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 21,
    justifyContent: "center",
  },
  brandBlock: {
    marginBottom: 28,
    alignItems: "center",
  },
  brandName: {
    fontSize: 26,
    letterSpacing: -0.4,
  },
  brandHint: {
    marginTop: 5,
    fontSize: 14,
  },
  field: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 10,
  },
  eyeButton: {
    paddingLeft: 8,
  },
  forgotRow: {
    alignSelf: "flex-end",
    marginBottom: 14,
    marginTop: 2,
    paddingVertical: 2,
  },
  forgot: {
    fontSize: 13,
  },
  btnPrimary: {
    height: 52,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  btnPrimaryText: {
    fontSize: 16,
  },
  btnDisabled: {
    opacity: 0.55,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 20,
    gap: 12,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  orText: {
    fontSize: 12,
  },
  secondaryStack: {
    gap: 12,
  },
  altItem: {
    gap: 4,
  },
  btnAlt: {
    height: 52,
    paddingHorizontal: 14,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  googleLogo: {
    width: 19,
    height: 19,
  },
  altButtonTitle: {
    fontSize: 15,
    textAlign: "center",
  },
  footer: {
    marginTop: 24,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    flexWrap: "wrap",
  },
  footerMuted: {
    fontSize: 14,
  },
  footerLink: {
    fontSize: 14,
  },
});