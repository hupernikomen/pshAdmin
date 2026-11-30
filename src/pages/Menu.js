/**
 * RESPONSABILIDADE DESTE ARQUIVO (Screen):
 * Tela de Menu Lateral / Gaveta de Opções do App.
 * - Exibe informações da conta do usuário logado (foto, nome, papel na igreja).
 * - Mostra atalhos para gestão de membros, produtos do caixa QR, projeção de gastos, troca de igrejas e configurações.
 * - Exibe o status dinâmico dos Recursos Liberados / Planos (Trial, Ativo, Vitalício ou Expirado) e o botão de logout.
 */
import React, { useEffect } from "react";
import {
  View,
  StyleSheet,
  Image,
  TouchableOpacity,
  ScrollView,
} from "react-native";
import { useTheme, useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import { PLAN_CONFIG } from "../constants/appConfig";
import { verificarStatusAssinatura } from "../utils/assinatura";
import AppText from "../componentes/AppText";

// 👈 Importando o hook especializado da Igreja
import { useIgreja } from "../context/IgrejaContext";

const LABELS_PAPEL = {
  admin: "Administrador",
  tesoureiro: "Tesoureiro",
  leitura: "Leitura",
};

export default function MenuScreen() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const { showAlert } = useAppAlert();

  // 👈 Consumindo do IgrejaContext
  const { igrejaAtiva, igrejasDoUsuario, podeEditarFinanceiro, getIgrejaId } =
    useIgreja();

  const foto = user?.photoURL || null;
  const nome = user?.displayName || "Conta";
  const isAdmin = igrejaAtiva?.papel === "admin";
  const podeEditar = podeEditarFinanceiro
    ? podeEditarFinanceiro()
    : isAdmin || igrejaAtiva?.papel === "tesoureiro";
  const variasIgrejas = (igrejasDoUsuario || []).length > 1;
  const papelFormatado = igrejaAtiva?.papel
    ? LABELS_PAPEL[igrejaAtiva.papel] || igrejaAtiva.papel
    : "";

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const bg = colors.background;
  const border = colors.border || (dark ? "#333" : "#ececec");
  const surface = dark ? "#242629" : "#f4f5f7";
  const lockConfig = PLAN_CONFIG.PREMIUM_LOCK || {};

  useEffect(() => {
    navigation.setOptions({
      headerShown: false,
    });
  }, [navigation]);

  async function handleLogout() {
    try {
      await logout();
    } catch (e) {
      showAlert({
        title: "Erro",
        message: "Não foi possível sair.",
      });
    }
  }

  function abrirPaginaQr() {
    const igrejaIdAtual = getIgrejaId?.() || igrejaAtiva?.id || "";
    const igrejaNomeAtual = igrejaAtiva?.nome || "Igreja";
    navigation.navigate("PaginaQr", {
      igrejaId: igrejaIdAtual,
      igrejaNome: igrejaNomeAtual,
    });
  }

  const statusPlano = PLAN_CONFIG.verificarStatus(igrejaAtiva);
  const statusAssinatura = verificarStatusAssinatura(igrejaAtiva);
  const temTempoAtivo = Boolean(statusAssinatura.isPremium);

  const diasRestantes =
    typeof statusPlano?.diasRestantes === "number"
      ? Math.max(0, statusPlano.diasRestantes)
      : null;

  const textoTempo =
    statusAssinatura?.tempoRestanteTexto ||
    (diasRestantes !== null
      ? `${diasRestantes} ${diasRestantes === 1 ? "dia" : "dias"}`
      : null);

  let menuPremiumTitulo = "Planos e recursos";
  let menuPremiumSub = "Relatórios em PDF e recibos · Demais funções grátis";

  if (statusPlano.tipo === "VITALICIO") {
    menuPremiumTitulo = "Acesso vitalício";
    menuPremiumSub = "Acesso liberado por tempo indeterminado";
  } else if (statusPlano.tipo === "TRIAL" && temTempoAtivo) {
    menuPremiumTitulo = "Período de teste";
    menuPremiumSub = textoTempo
      ? `Resta ${textoTempo} · PDF e recibos liberados`
      : "PDF e recibos liberados no teste";
  } else if (temTempoAtivo) {
    menuPremiumTitulo = "Plano ativo";
    menuPremiumSub = textoTempo
      ? `Resta ${textoTempo} · PDF e recibos liberados`
      : "Assinatura ativa · PDF e recibos liberados";
  } else {
    menuPremiumTitulo = "Planos e recursos";
    menuPremiumSub = "PDF e recibos bloqueados · Restante gratuito";
  }

  function abrirPaywall() {
    navigation.navigate("Paywall", {
      emailUsuario: user?.email,
      nomeIgreja: igrejaAtiva?.nome,
    });
  }

  return (
    <View style={[styles.container, { backgroundColor: bg, paddingTop: insets.top }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 20) + 20 },
        ]}
      >
        <View style={[styles.headerUsuario, { borderBottomColor: border }]}>
          <View style={styles.headerTopRow}>
            <View style={styles.profileRow}>
              <View style={[styles.avatarRing, { borderColor: border }]}>
                {foto ? (
                  <Image source={{ uri: foto }} style={styles.avatarInner} />
                ) : (
                  <View
                    style={[
                      styles.avatarInner,
                      styles.avatarFallback,
                      { backgroundColor: principal },
                    ]}
                  >
                    <Ionicons name="person-outline" size={22} color="#fff" />
                  </View>
                )}
              </View>
              <View style={styles.profileTexts}>
                <AppText
                  variant="bold"
                  style={[styles.profileName, { color: text }]}
                  numberOfLines={1}
                >
                  {nome}
                </AppText>
                {!!papelFormatado && (
                  <AppText
                    variant="regular"
                    style={[styles.profileRole, { color: muted }]}
                    numberOfLines={1}
                  >
                    {papelFormatado}
                  </AppText>
                )}
              </View>
            </View>

            <TouchableOpacity
              onPress={() => navigation.goBack()}
              style={[styles.closeBtn, { borderColor: border }]}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="close-outline" size={20} color={muted} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.listaContainer}>
          {isAdmin && (
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => navigation.navigate("Membros")}
              activeOpacity={0.6}
            >
              <View style={[styles.iconBox, { backgroundColor: surface }]}>
                <Ionicons name="people-outline" size={20} color={muted} />
              </View>
              <View style={styles.menuItemTextos}>
                <AppText variant="medium" style={[styles.menuItemTitulo, { color: text }]}>
                  Acessos
                </AppText>
                <AppText variant="regular" style={[styles.menuItemSub, { color: muted }]}>
                  Gerencie acessos e permissões
                </AppText>
              </View>
              <Ionicons name="chevron-forward" size={18} color={muted} />
            </TouchableOpacity>
          )}

          {podeEditar && (
            <>
              <TouchableOpacity
                style={styles.menuItem}
                onPress={abrirPaginaQr}
                activeOpacity={0.6}
              >
                <View style={[styles.iconBox, { backgroundColor: surface }]}>
                  <Ionicons name="qr-code-outline" size={20} color={muted} />
                </View>
                <View style={styles.menuItemTextos}>
                  <AppText variant="medium" style={[styles.menuItemTitulo, { color: text }]}>
                    Abrir Caixa QR
                  </AppText>
                  <AppText variant="regular" style={[styles.menuItemSub, { color: muted }]}>
                    Operar vendas e registrar pagamentos
                  </AppText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={muted} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => navigation.navigate("ConfigurarCaixaQrPage")}
                activeOpacity={0.6}
              >
                <View style={[styles.iconBox, { backgroundColor: surface }]}>
                  <Ionicons name="cube-outline" size={20} color={muted} />
                </View>
                <View style={styles.menuItemTextos}>
                  <AppText variant="medium" style={[styles.menuItemTitulo, { color: text }]}>
                    Configurar Vendas
                  </AppText>
                  <AppText variant="regular" style={[styles.menuItemSub, { color: muted }]}>
                    Cadastre e gerencie itens de venda
                  </AppText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={muted} />
              </TouchableOpacity>
            </>
          )}

          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => navigation.navigate("Projecao")}
            activeOpacity={0.6}
          >
            <View style={[styles.iconBox, { backgroundColor: surface }]}>
              <Ionicons name="trending-up-outline" size={20} color={muted} />
            </View>
            <View style={styles.menuItemTextos}>
              <AppText variant="medium" style={[styles.menuItemTitulo, { color: text }]}>
                Projeção de Gastos
              </AppText>
              <AppText variant="regular" style={[styles.menuItemSub, { color: muted }]}>
                Planejamento financeiro futuro
              </AppText>
            </View>
            <Ionicons name="chevron-forward" size={18} color={muted} />
          </TouchableOpacity>

          {variasIgrejas && (
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => navigation.navigate("TrocarIgreja")}
              activeOpacity={0.6}
            >
              <View style={[styles.iconBox, { backgroundColor: surface }]}>
                <Ionicons name="swap-horizontal-outline" size={20} color={muted} />
              </View>
              <View style={styles.menuItemTextos}>
                <AppText variant="medium" style={[styles.menuItemTitulo, { color: text }]}>
                  Trocar de Igreja
                </AppText>
                <AppText variant="regular" style={[styles.menuItemSub, { color: muted }]}>
                  Alternar entre congregações
                </AppText>
              </View>
              <Ionicons name="chevron-forward" size={18} color={muted} />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => navigation.navigate("Configuracoes")}
            activeOpacity={0.6}
          >
            <View style={[styles.iconBox, { backgroundColor: surface }]}>
              <Ionicons name="settings-outline" size={20} color={muted} />
            </View>
            <View style={styles.menuItemTextos}>
              <AppText variant="medium" style={[styles.menuItemTitulo, { color: text }]}>
                Configurações
              </AppText>
              <AppText variant="regular" style={[styles.menuItemSub, { color: muted }]}>
                Ajustes gerais do aplicativo
              </AppText>
            </View>
            <Ionicons name="chevron-forward" size={18} color={muted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuItem}
            onPress={handleLogout}
            activeOpacity={0.6}
          >
            <View style={[styles.iconBox, { backgroundColor: surface }]}>
              <Ionicons name="log-out-outline" size={20} color={muted} />
            </View>
            <View style={styles.menuItemTextos}>
              <AppText variant="medium" style={[styles.menuItemTitulo, { color: text }]}>
                Sair da conta
              </AppText>
              <AppText variant="regular" style={[styles.menuItemSub, { color: muted }]}>
                Encerrar sessão atual
              </AppText>
            </View>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { paddingBottom: 30 },
  headerUsuario: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 8,
  },
  headerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    flex: 1,
    marginRight: 12,
  },
  avatarRing: {
    width: 59,
    height: 59,
    borderRadius: 30,
    borderWidth: 4,
    padding: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInner: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  profileTexts: {
    flex: 1,
  },
  profileName: {
    fontSize: 17,
  },
  profileRole: {
    fontSize: 13,
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  listaContainer: {
    paddingHorizontal: 16,
    gap: 7,
  },
  sectionTitle: {
    fontSize: 11,
    letterSpacing: 1,
    marginBottom: 6,
    marginTop: 10,
    marginLeft: 4,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    gap: 14,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  menuItemTextos: {
    flex: 1,
  },
  menuItemTitulo: {
    fontSize: 15,
  },
  menuItemSub: {
    fontSize: 12,
    marginTop: 1,
  },
});