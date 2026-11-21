/**
 * RESPONSABILIDADE DESTE ARQUIVO (Screen):
 * Tela de Menu Lateral / Gaveta de Opções do App.
 * - Exibe informações da conta do usuário logado (foto, nome, papel na igreja).
 * - Mostra a igreja ativa atual e atalhos para gestão de membros, projeção de gastos, troca de igrejas e configurações.
 * - Exibe o status dinâmico dos Recursos Liberados (Trial, Ativo, Vitalício ou Bloqueado) e o botão de logout.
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
  const { igrejaAtiva, igrejasDoUsuario } = useIgreja();

  const foto = user?.photoURL || null;
  const nome = user?.displayName || "Conta";
  const isAdmin = igrejaAtiva?.papel === "admin";
  const variasIgrejas = (igrejasDoUsuario || []).length > 1;
  const papelFormatado = igrejaAtiva?.papel
    ? LABELS_PAPEL[igrejaAtiva.papel] || igrejaAtiva.papel
    : "";

  const principal = colors.principal || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const bg = colors.background;
  const border = colors.border || (dark ? "#333" : "#ececec");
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

  const statusPlano = PLAN_CONFIG.verificarStatus(igrejaAtiva);
  let menuPremiumTitulo = "Recursos Liberados";
  let menuPremiumSub = "Relatórios e recibos · Demais recursos grátis";
  let menuPremiumColor = "#10b981";

  if (statusPlano.tipo === "VITALICIO") {
    menuPremiumTitulo = "Premium Vitalício";
    menuPremiumSub = "Seu acesso é ilimitado e definitivo";
    menuPremiumColor = "#f59e0b";
  } else if (statusPlano.tipo === "PAGO") {
    menuPremiumTitulo = "Recursos Liberados";
    menuPremiumSub = `Ativo · Restam ${statusPlano.diasRestantes} ${
      statusPlano.diasRestantes === 1 ? "dia" : "dias"
    }`;
    menuPremiumColor = "#3b82f6";
  } else if (statusPlano.tipo === "TRIAL") {
    menuPremiumTitulo = "Período de Teste";
    menuPremiumSub = `Restam ${statusPlano.diasRestantes} ${
      statusPlano.diasRestantes === 1 ? "dia" : "dias"
    }`;
    menuPremiumColor = "#8b5cf6";
  } else if (statusPlano.tipo === "EXPIRADO") {
    menuPremiumTitulo = "Recursos Liberados";
    menuPremiumSub = "Relatórios e recibos bloqueados · Demais grátis";
    menuPremiumColor = "#ef4444";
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
                    <Ionicons name="person" size={22} color="#fff" />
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
              <Ionicons name="close" size={20} color={text} />
            </TouchableOpacity>
          </View>

          
        </View>

        <View style={styles.listaContainer}>
          <AppText variant="bold" style={[styles.sectionTitle, { color: muted }]}>
            GESTÃO
          </AppText>

          {isAdmin && (
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => navigation.navigate("Membros")}
              activeOpacity={0.6}
            >
              <View style={[styles.iconBox, { backgroundColor: "#3b82f615" }]}>
                <Ionicons name="people" size={20} color="#3b82f6" />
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

          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => navigation.navigate("Projecao")}
            activeOpacity={0.6}
          >
            <View style={[styles.iconBox, { backgroundColor: "#f59e0b15" }]}>
              <Ionicons name="trending-up" size={20} color="#f59e0b" />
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
              <View style={[styles.iconBox, { backgroundColor: "#8b5cf615" }]}>
                <Ionicons name="swap-horizontal" size={20} color="#8b5cf6" />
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

          <AppText
            variant="bold"
            style={[styles.sectionTitle, { color: muted, marginTop: 18 }]}
          >
            CONTA E AJUSTES
          </AppText>

          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => navigation.navigate("Configuracoes")}
            activeOpacity={0.6}
          >
            <View style={[styles.iconBox, { backgroundColor: principal + "15" }]}>
              <Ionicons name="settings" size={20} color={principal} />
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
            onPress={() => navigation.navigate("Paywall")}
            activeOpacity={0.6}
          >
            <View style={[styles.iconBox, { backgroundColor: menuPremiumColor + "15" }]}>
              <Ionicons name={lockConfig.icon || "sparkles"} size={20} color={menuPremiumColor} />
            </View>
            <View style={styles.menuItemTextos}>
              <AppText variant="medium" style={[styles.menuItemTitulo, { color: text }]}>
                {menuPremiumTitulo}
              </AppText>
              <AppText variant="regular" style={[styles.menuItemSub, { color: muted }]}>
                {menuPremiumSub}
              </AppText>
            </View>
            <Ionicons name="chevron-forward" size={18} color={muted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuItem}
            onPress={handleLogout}
            activeOpacity={0.6}
          >
            <View style={[styles.iconBox, { backgroundColor: muted + "15" }]}>
              <Ionicons name="log-out-outline" size={20} color={text} />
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
  igrejaInfoRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 14,
    padding: 8,
    borderRadius: 10,
    gap: 8,
    justifyContent: "flex-end",
  },
  igrejaNomeText: {
    flex: 1,
    fontSize: 13,
  },
  igrejaPapelBadge: {
    fontSize: 11,
    textTransform: "uppercase",
  },
  listaContainer: {
    paddingHorizontal: 16,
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