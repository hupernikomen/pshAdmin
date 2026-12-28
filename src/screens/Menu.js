/**
 * RESPONSABILIDADE DESTE ARQUIVO (Screen):
 * Tela de Menu Lateral / Gaveta de Opções do App.
 * - Exibe informações da conta do usuário logado (foto, nome, papel na igreja).
 * - Organiza atalhos por hierarquia: financeiro/vendas, gestão da igreja/acessos e conta.
 * - "Retirar Anúncios" (só quando a igreja ativa tem anúncios): abre o fluxo
 *   de pagamento único (rota Paywall) para remover os anúncios da igreja.
 * - Gerencia o encerramento da sessão do usuário.
 * - A exclusão da igreja voltou para Configurações (decisão do Wilson,
 *   28 Dez 2026) — não há mais nada de exclusão aqui.
 */
import { useEffect } from "react";
import {
  View,
  StyleSheet,
  Image,
  TouchableOpacity,
  ScrollView,
} from "react-native";
import { useTheme, useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronRight, User, X } from "lucide-react-native";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import AppText from "../componentes/AppText";
import { useChurch } from "../context/ChurchContext";
import { APP_CONFIG } from "../constants/appConfig";

const ROLE_LABELS = {
  admin: "Administrador",
  tesoureiro: "Tesoureiro",
  fiscal: "Conselheiro Fiscal",
};

export default function MenuScreen() {
  const { colors, dark } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const { showAlert } = useAppAlert();

  const {
    activeChurch,
    userChurches,
    canEditFinances,
    getChurchId,
  } = useChurch();

  const photo = user?.photoURL || null;
  const name = user?.displayName || "Conta";
  const isAdmin = activeChurch?.papel === "admin";
  const canEdit = canEditFinances
    ? canEditFinances()
    : isAdmin || activeChurch?.papel === "tesoureiro";
  const multipleChurches = (userChurches || []).length > 1;
  const formattedRole = activeChurch?.papel
    ? ROLE_LABELS[activeChurch.papel] || activeChurch.papel
    : "";

  const churchId = getChurchId?.() || activeChurch?.id || null;

  // O botão "Retirar Anúncios" só aparece quando a igreja ativa TEM
  // anúncios (`isPremium` false/ausente — a mesma checagem que a tela de
  // pagamento e o Histórico já usam). Igreja premium não vê nada aqui.
  // O `!!activeChurch` evita abrir o fluxo sem igreja ativa, caso em que
  // o Pix não teria a qual igreja atribuir o pagamento.
  const showRemoveAds =
    !!activeChurch && !APP_CONFIG.hasAdsRemoved(activeChurch);

  const principal = colors.brand || colors.primary || "#65C556";
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const placeholder = colors.muted || (dark ? "#666" : "#bbb");
  const bg = colors.background;
  const border = colors.border || (dark ? "#333" : "#ececec");

  useEffect(() => {
    navigation.setOptions({
      headerShown: false,
    });
  }, [navigation]);

  function navigateFromMenu(rota, params) {
    if (typeof navigation.replace === "function") {
      navigation.replace(rota, params);
      return;
    }
    navigation.navigate(rota, params);
  }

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

  function openCashRegister() {
    const currentChurchId = getChurchId?.() || activeChurch?.id || "";
    const currentChurchName = activeChurch?.nome || "Igreja";
    navigateFromMenu("Caixa", {
      igrejaId: currentChurchId,
      igrejaNome: currentChurchName,
    });
  }


  return (
    <>
      <View style={[styles.container, { backgroundColor: bg, paddingTop: insets.top }]}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 20 },
          ]}
        >
          <View style={[styles.userHeader, { borderBottomColor: border }]}>
            <View style={styles.headerTopRow}>
              <View style={styles.profileRow}>
                <View style={[styles.avatarRing, { borderColor: border }]}>
                  {photo ? (
                    <Image source={{ uri: photo }} style={styles.avatarInner} />
                  ) : (
                    <View
                      style={[
                        styles.avatarInner,
                        styles.avatarFallback,
                        { backgroundColor: principal },
                      ]}
                    >
                      <User size={22} color="#fff" strokeWidth={1.75} />
                    </View>
                  )}
                </View>
                <View style={styles.profileTexts}>
                  <AppText
                    variant="bold"
                    style={[styles.profileName, { color: text }]}
                    numberOfLines={1}
                  >
                    {name}
                  </AppText>
                  {!!formattedRole && (
                    <AppText
                      variant="regular"
                      style={[styles.profileRole, { color: muted }]}
                      numberOfLines={1}
                    >
                      {formattedRole}
                    </AppText>
                  )}
                </View>
              </View>

              <TouchableOpacity
                onPress={() => navigation.goBack()}
                style={[styles.closeButton, { borderColor: border }]}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <X size={20} color={muted} strokeWidth={1.75} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.listContainer}>
            <View style={[styles.card, { backgroundColor: colors.soft }]}>
              <TouchableOpacity
                style={styles.row}
                onPress={() => navigateFromMenu("Projecao")}
                activeOpacity={0.6}
              >
                <AppText
                  variant="medium"
                  style={[styles.rowTitle, { color: text }]}
                >
                  Projeção de Gastos
                </AppText>
                <ChevronRight size={18} color={muted} strokeWidth={1.75} />
              </TouchableOpacity>

              {canEdit && (
                <>
                  <View
                    style={[styles.separator, { backgroundColor: border }]}
                  />
                  <TouchableOpacity
                    style={styles.row}
                    onPress={openCashRegister}
                    activeOpacity={0.6}
                  >
                    <AppText
                      variant="medium"
                      style={[styles.rowTitle, { color: text }]}
                    >
                      Caixa Vendas
                    </AppText>
                    <ChevronRight size={18} color={muted} strokeWidth={1.75} />
                  </TouchableOpacity>
                </>
              )}
            </View>

            <View style={[styles.card, { backgroundColor: colors.soft }]}>
              {multipleChurches && (
                <TouchableOpacity
                  style={styles.row}
                  onPress={() => navigateFromMenu("TrocarIgreja")}
                  activeOpacity={0.6}
                >
                  <AppText
                    variant="medium"
                    style={[styles.rowTitle, { color: text }]}
                  >
                    Trocar de Igreja
                  </AppText>
                  <ChevronRight size={18} color={muted} strokeWidth={1.75} />
                </TouchableOpacity>
              )}

              {multipleChurches && isAdmin && (
                <View
                  style={[styles.separator, { backgroundColor: border }]}
                />
              )}

              {isAdmin && (
                <TouchableOpacity
                  style={styles.row}
                  onPress={() => navigateFromMenu("Membros")}
                  activeOpacity={0.6}
                >
                  <AppText
                    variant="medium"
                    style={[styles.rowTitle, { color: text }]}
                  >
                    Acessos
                  </AppText>
                  <ChevronRight size={18} color={muted} strokeWidth={1.75} />
                </TouchableOpacity>
              )}

              {(multipleChurches || isAdmin) && (
                <View
                  style={[styles.separator, { backgroundColor: border }]}
                />
              )}

              <TouchableOpacity
                style={styles.row}
                onPress={() => navigateFromMenu("Configuracoes")}
                activeOpacity={0.6}
              >
                <AppText
                  variant="medium"
                  style={[styles.rowTitle, { color: text }]}
                >
                  Configurações
                </AppText>
                <ChevronRight size={18} color={muted} strokeWidth={1.75} />
              </TouchableOpacity>
            </View>

            {showRemoveAds && (
              <View style={[styles.card, { backgroundColor: colors.soft }]}>
                <TouchableOpacity
                  style={styles.row}
                  onPress={() => navigateFromMenu("Paywall")}
                  activeOpacity={0.6}
                >
                  <AppText
                    variant="medium"
                    style={[styles.rowTitle, { color: text }]}
                  >
                    Retirar Anúncios
                  </AppText>
                  <ChevronRight size={18} color={muted} strokeWidth={1.75} />
                </TouchableOpacity>
              </View>
            )}

            <View style={[styles.card, { backgroundColor: colors.soft }]}>
              <TouchableOpacity
                style={styles.row}
                onPress={handleLogout}
                activeOpacity={0.6}
              >
                <AppText
                  variant="medium"
                  style={[styles.rowTitle, { color: text }]}
                >
                  Sair da conta
                </AppText>
              </TouchableOpacity>
            </View>

          </View>
        </ScrollView>
      </View>

    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { paddingBottom: 30 },
  userHeader: {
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
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  listContainer: {
    paddingHorizontal: 16,
  },
  card: {
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 6,
    marginBottom: 12,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 13,
    gap: 10,
  },
  rowTitle: {
    fontSize: 15,
    flex: 1,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
  },
});