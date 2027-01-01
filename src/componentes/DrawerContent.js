/**
 * RESPONSABILIDADE DESTE ARQUIVO (conteúdo do Drawer):
 * Conteúdo do Menu Lateral do app (o painel que desliza da esquerda).
 * - Exibe informações da conta do usuário logado (foto, nome, papel na igreja).
 * - Organiza atalhos por hierarquia: financeiro/vendas, gestão da igreja/acessos e conta.
 * - "Retirar Anúncios" (só quando a igreja ativa tem anúncios): abre o fluxo
 *   de pagamento único (rota Paywall) para remover os anúncios da igreja.
 * - Gerencia o encerramento da sessão do usuário.
 * - A exclusão da igreja fica em Configurações (decisão do Wilson,
 *   28 Dez 2026) — não há nada de exclusão aqui.
 * - Ao tocar num item o Drawer fecha e a rota abre no Stack (as telas
 *   continuam no Stack, o Drawer só envolve as abas).
 */
import {
  View,
  StyleSheet,
  Image,
  TouchableOpacity,
  ScrollView,
} from "react-native";
import { useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ArrowLeftRight,
  Ban,
  ChevronRight,
  LogOut,
  Settings,
  ShoppingCart,
  TrendingUp,
  User,
  Users,
  X,
} from "lucide-react-native";
import { useAuth } from "../context/AuthContext";
import { useAppAlert } from "../context/AlertContext";
import AppText from "./AppText";
import { useChurch } from "../context/ChurchContext";
import { APP_CONFIG } from "../constants/appConfig";

const ROLE_LABELS = {
  admin: "Administrador",
  tesoureiro: "Tesoureiro",
  fiscal: "Conselheiro Fiscal",
};

// Cores dos ícones — a mesma paleta já usada no Caixa e no Histórico
// (violeta do Pix, laranja do "Depois", âmbar e vermelho). Só um toque
// de cor para o menu não ficar todo preto e branco; Configurações fica
// neutra para não virar arco-íris.
const ICON_VIOLET = "#7C3AED";
const ICON_ORANGE = "#EA580C";
const ICON_AMBER = "#F59E0B";
const ICON_RED = "#EF4444";

export default function DrawerContent({ navigation }) {
  const { colors } = useTheme();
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

  const principal = colors.brand;
  const text = colors.text;
  const muted = colors.muted;
  const placeholder = colors.muted;
  // Fundo branco (card), sem o cinza do fundo geral do app.
  const bg = colors.card;
  const border = colors.border;

  // Fecha o Drawer e abre a rota no Stack. Fechar antes de navegar
  // garante que, ao voltar da tela, o menu já esteja fechado.
  function navigateFromMenu(rota, params) {
    navigation.closeDrawer();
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
              onPress={() => navigation.closeDrawer()}
              style={[styles.closeButton, { borderColor: border }]}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <X size={20} color={muted} strokeWidth={1.75} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.listContainer}>
          <View style={styles.card}>
            <TouchableOpacity
              style={styles.row}
              onPress={() => navigateFromMenu("Projecao")}
              activeOpacity={0.6}
            >
              <TrendingUp size={20} color={colors.brand} strokeWidth={1.75} />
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
                  <ShoppingCart size={20} color={colors.income} strokeWidth={1.75} />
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

          <View style={styles.card}>
            {multipleChurches && (
              <TouchableOpacity
                style={styles.row}
                onPress={() => navigateFromMenu("TrocarIgreja")}
                activeOpacity={0.6}
              >
                <ArrowLeftRight size={20} color={ICON_VIOLET} strokeWidth={1.75} />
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
                <Users size={20} color={ICON_ORANGE} strokeWidth={1.75} />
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
              <Settings size={20} color={text} strokeWidth={1.75} />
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
            <View style={styles.card}>
              <TouchableOpacity
                style={styles.row}
                onPress={() => navigateFromMenu("Paywall")}
                activeOpacity={0.6}
              >
                <Ban size={20} color={ICON_AMBER} strokeWidth={1.75} />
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

          <View style={styles.card}>
            <TouchableOpacity
              style={styles.row}
              onPress={handleLogout}
              activeOpacity={0.6}
            >
              <LogOut size={20} color={ICON_RED} strokeWidth={1.75} />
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
  // Sem o fundo cinza o grupo não é mais um bloco: sem recuo interno
  // e com uma margem pequena, o espaço entre os grupos fica parecido
  // com o espaço entre as linhas. O listContainer dá os 16px da lateral.
  card: {
    marginBottom: 8,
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
