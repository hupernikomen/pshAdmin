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
import Ionicons from "react-native-vector-icons/Ionicons";
import { useAppAlert } from "../context/AlertContext";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import LeitorQrModal from "../componentes/LeitorQrModal";
import { validarECriarSessaoQr } from "../services/qrAcessoService";

export default function Login({ onSessaoQrCriada }) {
  const { showAlert } = useAppAlert();
  const {
    loginComGoogle,
    loginComEmail,
    registrarComEmail,
    enviarRedefinicaoSenha,
    entrarComSessaoQr,
  } = useAuth();
  const insets = useSafeAreaInsets();
  const { colors, dark } = useTheme();

  const mountedRef = useRef(true);
  const emailInputRef = useRef(null);
  const senhaInputRef = useRef(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text || (dark ? "#f3f4f6" : "#1f2933");
  const muted = colors.muted || (dark ? "#9ca3af" : "#737373");
  const line = colors.suave || (dark ? "#222422" : "#e9ebef");
  const bg = colors.background || (dark ? "#121212" : "#f4f5f7");
  const inputBg = colors.card || (dark ? "#1e1e1e" : "#ffffff");
  const altBg = colors.card || (dark ? "#191a19" : "#ffffff");
  const textoSobrePrincipal = dark ? colors.background : "#ffffff";

  const [modo, setModo] = useState("entrar"); // "entrar" | "cadastrar"
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [loadingAcao, setLoadingAcao] = useState(null); // "email" | "google" | "qr" | "reset" | null
  const [leitorQrAberto, setLeitorQrAberto] = useState(false);

  const ocupado = Boolean(loadingAcao);

  function alternarModo() {
    if (ocupado) return;
    setModo((prev) => (prev === "entrar" ? "cadastrar" : "entrar"));
    setMostrarSenha(false);
  }

  async function handleEmail() {
    if (ocupado) return;

    const emailLimpo = String(email || "").trim();
    const senhaVal = String(senha || "");
    const nomeLimpo = String(nome || "").trim();

    if (modo === "cadastrar" && !nomeLimpo) {
      showAlert({
        title: "Nome obrigatório",
        message: "Informe seu nome para criar a conta.",
      });
      return;
    }

    if (!emailLimpo) {
      showAlert({
        title: "E-mail obrigatório",
        message: "Digite seu endereço de e-mail.",
      });
      return;
    }

    if (!senhaVal) {
      showAlert({
        title: "Senha obrigatória",
        message: "Digite sua senha para continuar.",
      });
      return;
    }

    try {
      Keyboard.dismiss();
      setLoadingAcao("email");
      if (modo === "cadastrar") {
        await registrarComEmail(emailLimpo, senhaVal, nomeLimpo);
      } else {
        await loginComEmail(emailLimpo, senhaVal);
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
      if (mountedRef.current) setLoadingAcao(null);
    }
  }

  async function handleGoogle() {
    if (ocupado) return;
    try {
      Keyboard.dismiss();
      setLoadingAcao("google");
      await loginComGoogle();
    } catch (e) {
      if (!mountedRef.current) return;
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível entrar com Google.",
      });
    } finally {
      if (mountedRef.current) setLoadingAcao(null);
    }
  }

  async function handleQrLido(valorQr) {
    setLeitorQrAberto(false);
    if (!valorQr) return;
    try {
      setLoadingAcao("qr");
      const sessao = await validarECriarSessaoQr(valorQr);
      await entrarComSessaoQr(sessao);
      onSessaoQrCriada?.(sessao);
    } catch (e) {
      if (!mountedRef.current) return;
      showAlert({
        title: "QR Code inválido",
        message: e?.message || "Não foi possível validar o QR Code.",
      });
    } finally {
      if (mountedRef.current) setLoadingAcao(null);
    }
  }

  async function handleEsqueciSenha() {
    if (ocupado) return;
    const emailLimpo = String(email || "").trim();
    if (!emailLimpo) {
      showAlert({
        title: "Atenção",
        message: "Digite seu e-mail no campo acima.",
      });
      emailInputRef.current?.focus();
      return;
    }
    try {
      Keyboard.dismiss();
      setLoadingAcao("reset");
      await enviarRedefinicaoSenha(emailLimpo);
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
      if (mountedRef.current) setLoadingAcao(null);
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

          {modo === "cadastrar" && (
            <AppTextInput
              label="Nome"
              value={nome}
              onChangeText={setNome}
              placeholder="Como devemos te chamar"
              placeholderTextColor={muted}
              autoCapitalize="words"
              returnKeyType="next"
              onSubmitEditing={() => emailInputRef.current?.focus()}
              editable={!ocupado}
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
            onSubmitEditing={() => senhaInputRef.current?.focus()}
            editable={!ocupado}
            containerStyle={[styles.field, { backgroundColor: inputBg }]}
          />

          <AppTextInput
            ref={senhaInputRef}
            label="Senha"
            value={senha}
            onChangeText={setSenha}
            placeholder={
              modo === "cadastrar" ? "Mínimo 6 caracteres" : "••••••••"
            }
            placeholderTextColor={muted}
            secureTextEntry={!mostrarSenha}
            autoCapitalize="none"
            autoCorrect={false}
            textContentType={
              modo === "cadastrar" ? "newPassword" : "password"
            }
            returnKeyType="done"
            onSubmitEditing={handleEmail}
            editable={!ocupado}
            containerStyle={[styles.field, { backgroundColor: inputBg }]}
            rightElement={
              <Pressable
                onPress={() => setMostrarSenha((v) => !v)}
                hitSlop={10}
                style={styles.eyeBtn}
                disabled={ocupado}
              >
                <Ionicons
                  name={mostrarSenha ? "eye-off-outline" : "eye-outline"}
                  size={20}
                  color={muted}
                />
              </Pressable>
            }
          />

          {modo === "entrar" && (
            <Pressable
              onPress={handleEsqueciSenha}
              disabled={ocupado}
              style={styles.forgotRow}
              hitSlop={6}
            >
              <AppText
                variant="medium"
                style={[styles.forgot, { color: principal }]}
              >
                {loadingAcao === "reset"
                  ? "Enviando link..."
                  : "Esqueci a senha"}
              </AppText>
            </Pressable>
          )}

          <Pressable
            onPress={handleEmail}
            disabled={ocupado}
            style={[
              styles.btnPrimary,
              { backgroundColor: principal },
              modo === "cadastrar" && { marginTop: 8 },
              ocupado && loadingAcao !== "email" && styles.btnDisabled,
            ]}
          >
            {loadingAcao === "email" ? (
              <ActivityIndicator color={textoSobrePrincipal} />
            ) : (
              <AppText
                variant="bold"
                style={[styles.btnPrimaryText, { color: textoSobrePrincipal }]}
              >
                {modo === "cadastrar" ? "Criar conta" : "Entrar"}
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
                onPress={handleGoogle}
                disabled={ocupado}
                style={[
                  styles.btnAlt,
                  { backgroundColor: altBg },
                  ocupado && loadingAcao !== "google" && styles.btnDisabled,
                ]}
              >
                {loadingAcao === "google" ? (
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
                      style={[styles.btnAltTitulo, { color: text }]}
                    >
                      Continuar com Google
                    </AppText>
                  </>
                )}
              </Pressable>
            </View>

            <View style={styles.altItem}>
              <Pressable
                onPress={() => setLeitorQrAberto(true)}
                disabled={ocupado}
                style={[
                  styles.btnAlt,
                  { backgroundColor: altBg },
                  ocupado && loadingAcao !== "qr" && styles.btnDisabled,
                ]}
              >
                {loadingAcao === "qr" ? (
                  <ActivityIndicator color={text} />
                ) : (
                  <>
                    <Ionicons name="qr-code-outline" size={20} color={text} />
                    <AppText
                      variant="medium"
                      style={[styles.btnAltTitulo, { color: text }]}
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
              {modo === "entrar" ? "Não tem conta?" : "Já tem conta?"}
            </AppText>
            <Pressable onPress={alternarModo} disabled={ocupado} hitSlop={8}>
              <AppText
                variant="medium"
                style={[styles.footerLink, { color: principal }]}
              >
                {modo === "entrar" ? " Cadastre-se" : " Entrar"}
              </AppText>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <LeitorQrModal
        visible={leitorQrAberto}
        onClose={() => setLeitorQrAberto(false)}
        onQrLido={handleQrLido}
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
  sectionTitle: {
    fontSize: 18,
    marginBottom: 14,
  },
  field: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 10,
  },
  eyeBtn: {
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
  btnAltTitulo: {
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