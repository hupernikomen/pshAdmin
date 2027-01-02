// src/screens/ChurchOnboarding.js
// Entrada de criação de igreja em 4 telas (primeiro acesso, sem igreja):
// 1) Boas-vindas -> 2) Nome da igreja -> 3) Saldo inicial ->
// 4) Criando (load de 3 segundos) -> botão "Ver Igreja".
// "Próximo" desliza a tela para a esquerda; "voltar" desliza para a
// direita. "Desistir" (telas 1, 2 e 3) sai da conta e volta para o login.
// A criação usa a mesma lógica da tela de Configurações sem igreja:
// `createChurch(nome)` + `saveInitialBalanceConfig` para o saldo inicial.
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@react-navigation/native";
import { ArrowRight, Check, ChevronLeft } from "lucide-react-native";
import AppText from "../componentes/AppText";
import AppTextInput from "../componentes/AppTextInput";
import { useAuth } from "../context/AuthContext";
import { useChurch } from "../context/ChurchContext";
import { useFinancial } from "../context/FinancialContext";
import { useAppAlert } from "../context/AlertContext";
import { parseNumber, roundCurrency } from "../utils/financial";
import { saveInitialBalanceConfig } from "../services/settingsService";

// O load da tela 4 dura 3 segundos (mesmo que a criação seja mais rápida).
const LOAD_MIN_MS = 3000;
const NOME_MAX_LENGTH = 25;

export default function ChurchOnboarding({ navigation, route }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { uid, logout } = useAuth();
  const { createChurch, pendingOnboardingSuccess, clearPendingOnboardingSuccess } =
    useChurch();
  const { fetchMovementHistory, fetchFinancialSummary } = useFinancial();
  const { showAlert } = useAppAlert();

  // Modo sucesso: a Home redireciona para cá depois que a igreja é
  // criada (o App desmonta as rotas e volta para a Home quando a
  // igreja vira ativa, então a tela de sucesso não sobrevive à
  // criação). Nesse modo já começa na tela 4, com o load até
  // completar 3 segundos desde a criação, e depois "Igreja criada!".
  const sucessoInicial = route?.params?.sucesso === true;

  const brand = colors.brand || colors.primary;
  const text = colors.text;
  const muted = colors.muted;
  const card = colors.card;
  const border = colors.border;
  const soft = colors.soft;
  const income = colors.income;

  const [step, setStep] = useState(sucessoInicial ? 3 : 0);
  const [nome, setNome] = useState("");
  const [saldo, setSaldo] = useState("");
  const [criada, setCriada] = useState(false);
  const [criando, setCriando] = useState(false);
  const [pageWidth, setPageWidth] = useState(
    Dimensions.get("window").width
  );

  const scrollRef = useRef(null);
  const creatingRef = useRef(false);
  const createdIdRef = useRef(null);

  // Modo sucesso: já começa na tela 4 e garante o load de 3 segundos
  // desde a criação antes de mostrar "Igreja criada!".
  useEffect(() => {
    if (!sucessoInicial) return;
    scrollRef.current?.scrollTo({
      x: 3 * pageWidth,
      y: 0,
      animated: false,
    });
    const criadoEm = pendingOnboardingSuccess?.criadoEm || Date.now();
    const restante = LOAD_MIN_MS - (Date.now() - criadoEm);
    if (restante <= 0) {
      setCriada(true);
      return;
    }
    const t = setTimeout(() => setCriada(true), restante);
    return () => clearTimeout(t);
  }, [sucessoInicial, pageWidth, pendingOnboardingSuccess]);

  const nomeLimpo = String(nome || "").trim();
  const podeAvancarNome = nomeLimpo.length > 0;

  // Vai para o passo `destino` (0..3) com a animação de deslize.
  // Próximo -> desliza para a esquerda; voltar -> desliza para a direita.
  function irPara(destino) {
    const d = Math.max(0, Math.min(3, destino));
    setStep(d);
    scrollRef.current?.scrollTo({ x: d * pageWidth, y: 0, animated: true });
    if (d === 3) iniciarCriacao();
  }

  // Cria a igreja de verdade (só entra na tela 4 pelo "Finalizar").
  // Garante no mínimo 3 segundos de load antes de mostrar o sucesso.
  async function iniciarCriacao() {
    if (sucessoInicial) {
      // Modo sucesso: a igreja já foi criada, só mostra o sucesso.
      setCriada(true);
      return;
    }
    if (creatingRef.current) {
      // Já criou (ou está criando): só mostra o sucesso, sem criar de novo.
      if (createdIdRef.current) setCriada(true);
      return;
    }
    creatingRef.current = true;
    setCriando(true);
    const inicio = Date.now();
    try {
      const newChurchId = await createChurch(nomeLimpo, {
        fromOnboarding: true,
      });
      createdIdRef.current = newChurchId;

      const balanceText = String(saldo || "").trim();
      if (balanceText && uid && newChurchId) {
        try {
          await saveInitialBalanceConfig({
            targetChurchId: newChurchId,
            userId: uid,
            amountText: balanceText,
            currentBalanceId: null,
          });
          await Promise.all([
            fetchMovementHistory(),
            fetchFinancialSummary?.(),
          ]);
        } catch (balanceError) {
          showAlert({
            title: "Igreja criada com aviso",
            message:
              balanceError?.message ||
              "A igreja foi criada, mas não foi possível salvar o saldo inicial.",
          });
        }
      }

      const decorrido = Date.now() - inicio;
      if (decorrido < LOAD_MIN_MS) {
        await new Promise((r) => setTimeout(r, LOAD_MIN_MS - decorrido));
      }
      setCriada(true);
    } catch (e) {
      showAlert({
        title: "Erro",
        message: e?.message || "Não foi possível criar a igreja.",
      });
      creatingRef.current = false;
      setCriando(false);
      irPara(2);
      return;
    }
    setCriando(false);
  }

  function handleProximo() {
    if (step === 1 && !podeAvancarNome) {
      showAlert({ title: "Atenção", message: "Informe o nome da igreja." });
      return;
    }
    irPara(step + 1);
  }

  function handleFinalizar() {
    if (!podeAvancarNome) {
      showAlert({ title: "Atenção", message: "Informe o nome da igreja." });
      return;
    }
    const balanceText = String(saldo || "").trim();
    if (balanceText) {
      const amount = roundCurrency(parseNumber(balanceText));
      if (!Number.isFinite(amount) || amount < 0) {
        showAlert({
          title: "Valor inválido",
          message: "Informe um saldo inicial válido (zero ou maior).",
        });
        return;
      }
    }
    irPara(3);
  }

  function handleVoltar() {
    if (step <= 0 || step >= 3) return;
    irPara(step - 1);
  }

  function handleDot(destino) {
    if (sucessoInicial) return; // modo sucesso: a igreja já foi criada
    if (criada || criando) return;
    if (destino === step) return;
    if (destino === 3) return; // a tela 4 só entra pelo "Finalizar"
    if (destino > step + 1) return; // não pula telas
    if (destino === 2 && step === 1 && !podeAvancarNome) return;
    irPara(destino);
  }

  function handleDesistir() {
    showAlert({
      title: "Desistir da criação?",
      message: "Você vai voltar para a tela de login. Nenhum dado será salvo.",
      buttons: [
        { text: "Ficar", style: "cancel" },
        {
          text: "Desistir",
          style: "destructive",
          onPress: async () => {
            try {
              await logout();
            } catch (e) {
              showAlert({
                title: "Erro",
                message: "Não foi possível sair.",
              });
            }
          },
        },
      ],
    });
  }

  function handleVerIgreja() {
    clearPendingOnboardingSuccess?.();
    if (typeof navigation.replace === "function") {
      navigation.replace("Drawer");
    } else {
      navigation.navigate("Drawer");
    }
  }

  const acaoDesabilitada = step === 1 && !podeAvancarNome;
  const mostraVoltar = step === 1 || step === 2;
  const mostraDesistir = step !== 3;

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={[styles.topbar, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          onPress={handleVoltar}
          disabled={!mostraVoltar}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={[styles.backBtn, !mostraVoltar && styles.invisivel]}
          accessibilityLabel="Voltar"
        >
          <ChevronLeft size={24} color={text} strokeWidth={1.75} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleDesistir}
          disabled={!mostraDesistir}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={!mostraDesistir && styles.invisivel}
        >
          <AppText variant="regular" style={{ color: muted, fontSize: 14 }}>
            Desistir
          </AppText>
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentOffset={{
          x: sucessoInicial ? 3 * Dimensions.get("window").width : 0,
          y: 0,
        }}
        onLayout={(e) => setPageWidth(e.nativeEvent.layout.width)}
        style={styles.pager}
      >
        {/* Tela 1: Boas-vindas */}
        <View style={[styles.page, { width: pageWidth }]}>
          <View style={[styles.logo, { backgroundColor: brand }]}>
            <AppText variant="bold" style={styles.logoText}>
              T
            </AppText>
          </View>
          <AppText variant="bold" style={[styles.titulo, { color: text }]}>
            Bem-vindo ao Tig
          </AppText>
          <AppText
            variant="regular"
            style={[styles.descricao, { color: muted }]}
          >
            Primeiro, precisamos criar a sua igreja. É rapidinho: só o nome
            e o saldo inicial.
          </AppText>
        </View>

        {/* Tela 2: Nome da igreja */}
        <View style={[styles.page, { width: pageWidth }]}>
          <AppText
            variant="bold"
            style={[styles.titulo, styles.tituloComTopo, { color: text }]}
          >
            Qual é o nome da sua igreja?
          </AppText>
          <AppText
            variant="regular"
            style={[styles.descricao, { color: muted }]}
          >
            Esse é o nome que vai aparecer no app.
          </AppText>
          <AppTextInput
            value={nome}
            onChangeText={setNome}
            placeholder="Nome da igreja"
            autoCapitalize="words"
            returnKeyType="next"
            maxLength={NOME_MAX_LENGTH}
            onSubmitEditing={handleProximo}
            containerStyle={styles.campo}
          />
        </View>

        {/* Tela 3: Saldo inicial */}
        <View style={[styles.page, { width: pageWidth }]}>
          <AppText
            variant="bold"
            style={[styles.titulo, styles.tituloComTopo, { color: text }]}
          >
            Qual é o saldo inicial?
          </AppText>
          <AppText
            variant="regular"
            style={[styles.descricao, { color: muted }]}
          >
            Quanto a igreja tem em caixa agora?
          </AppText>
          <View style={[styles.campoSaldo, { backgroundColor: card }]}>
            <AppText
              variant="regular"
              style={[styles.prefixo, { color: muted }]}
            >
              R$
            </AppText>
            <TextInput
              style={[styles.inputSaldo, { color: text }]}
              value={saldo}
              onChangeText={(v) => setSaldo(v.replace(/[^0-9,.]/g, ""))}
              placeholder="0,00"
              placeholderTextColor="#b7babcff"
              keyboardType="decimal-pad"
              returnKeyType="done"
              onSubmitEditing={handleFinalizar}
            />
          </View>
          <AppText
            variant="regular"
            style={[styles.aviso, { color: muted }]}
          >
            Se preferir, deixe 0,00 e atualize em outro momento, quando
            quiser.
          </AppText>
        </View>

        {/* Tela 4: Criando / Igreja criada */}
        <View style={[styles.page, { width: pageWidth }]}>
          {criada ? (
            <>
              <View
                style={[styles.check, { backgroundColor: income }]}
              >
                <Check size={40} color="#fff" strokeWidth={2.5} />
              </View>
              <AppText
                variant="bold"
                style={[styles.titulo, { color: text }]}
              >
                Igreja criada!
              </AppText>
              <AppText
                variant="regular"
                style={[styles.descricao, { color: muted }]}
              >
                Tudo pronto. Bem-vindo ao Tig.
              </AppText>
            </>
          ) : (
            <>
              <ActivityIndicator
                size="large"
                color={brand}
                style={styles.spinner}
              />
              <AppText
                variant="bold"
                style={[styles.titulo, { color: text }]}
              >
                Criando sua igreja...
              </AppText>
              <AppText
                variant="regular"
                style={[styles.descricao, { color: muted }]}
              >
                Só um instante.
              </AppText>
            </>
          )}
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.dots}>
          {[0, 1, 2, 3].map((i) => (
            <Pressable
              key={i}
              onPress={() => handleDot(i)}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
              style={[
                styles.dot,
                { backgroundColor: i === step ? brand : border },
                i === step && styles.dotAtivo,
              ]}
              accessibilityLabel={`Ir para a tela ${i + 1}`}
            />
          ))}
        </View>

        {step !== 3 || criada ? (
          <TouchableOpacity
            style={[
              styles.botao,
              { backgroundColor: acaoDesabilitada ? soft : brand },
            ]}
            onPress={
              step === 3
                ? handleVerIgreja
                : step === 2
                  ? handleFinalizar
                  : handleProximo
            }
            disabled={acaoDesabilitada}
            activeOpacity={0.85}
          >
            <AppText
              variant="bold"
              style={[
                styles.botaoTexto,
                { color: acaoDesabilitada ? muted : "#fff" },
              ]}
            >
              {step === 3
                ? "Ver Igreja"
                : step === 2
                  ? "Finalizar"
                  : "Próximo"}
            </AppText>
            <ArrowRight
              size={18}
              color={acaoDesabilitada ? muted : "#fff"}
              strokeWidth={2}
            />
          </TouchableOpacity>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    minHeight: 44,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  invisivel: {
    opacity: 0,
  },
  pager: {
    flex: 1,
  },
  page: {
    paddingHorizontal: 28,
    alignItems: "center",
  },
  logo: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 34,
    marginBottom: 22,
  },
  logoText: {
    color: "#fff",
    fontSize: 38,
  },
  titulo: {
    fontSize: 22,
    lineHeight: 28,
    textAlign: "center",
    marginBottom: 12,
  },
  tituloComTopo: {
    marginTop: 44,
  },
  descricao: {
    fontSize: 15,
    lineHeight: 23,
    textAlign: "center",
  },
  campo: {
    width: "100%",
    marginTop: 26,
  },
  campoSaldo: {
    width: "100%",
    height: 56,
    borderRadius: 16,
    paddingHorizontal: 14,
    marginTop: 26,
    flexDirection: "row",
    alignItems: "center",
  },
  prefixo: {
    fontSize: 15,
    marginRight: 8,
  },
  inputSaldo: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    padding: 0,
  },
  aviso: {
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 12,
  },
  spinner: {
    marginTop: 64,
    marginBottom: 22,
  },
  check: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 48,
    marginBottom: 22,
  },
  footer: {
    paddingHorizontal: 28,
    paddingTop: 8,
  },
  dots: {
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    marginBottom: 18,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  dotAtivo: {
    width: 24,
  },
  botao: {
    width: "100%",
    height: 52,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  botaoTexto: {
    fontSize: 16,
  },
});
