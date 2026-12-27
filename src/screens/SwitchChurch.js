/**
 * RESPONSABILIDADE DESTE ARQUIVO (Page):
 * Tela de Alternância entre Igrejas/Congregações.
 * - Lista todas as igrejas vinculadas ao usuário logado.
 * - Permite alternar a igreja ativa atual e redireciona de volta para o fluxo principal do aplicativo.
 */
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
} from "react-native";
import { useNavigation, useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check, ChevronRight } from "lucide-react-native";

// 👈 Importando o novo hook especializado da Igreja
import { useChurch } from "../context/ChurchContext";

// Rótulos dos papéis (o valor cru nunca é exibido: "fiscal"
// apareceria como texto técnico na lista).
const ROLE_LABELS = {
  admin: "Administrador",
  tesoureiro: "Tesoureiro",
  fiscal: "Conselheiro Fiscal",
};

export default function SwitchChurch() {
  // 👈 Consumindo do IgrejaContext
  const { userChurches, activeChurch, selectChurch } = useChurch();

  const navigation = useNavigation();
  const { colors, dark } = useTheme();
  const insets = useSafeAreaInsets();

  const brand = colors.brand || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;

  async function handleSelect(churchId) {
    if (churchId === activeChurch?.id) {
      navigation.goBack();
      return;
    }

    try {
      if (typeof selectChurch === "function") {
        await selectChurch(churchId);
      }
      navigation.navigate("Tabs");
    } catch (error) {
      console.log("Erro ao selecionar igreja:", error);
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={userChurches || []}
        keyExtractor={(item) => String(item.igrejaId || item.id)}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: insets.bottom + 20 },
        ]}
        renderItem={({ item }) => {
          const active = (item.igrejaId || item.id) === activeChurch?.id;

          return (
            <TouchableOpacity
              style={[
                styles.itemCard,
                {
                  backgroundColor: card,
                  borderColor: active ? brand : dark ? "#262626" : "#E5E7EB",
                },
              ]}
              onPress={() => handleSelect(item.igrejaId || item.id)}
              activeOpacity={0.75}
            >
              <View style={styles.infoBox}>
                <Text
                  style={[styles.churchName, { color: text }]}
                  numberOfLines={1}
                >
                  {item.nome}
                </Text>
                <Text
                  style={[styles.churchRole, { color: muted }]}
                  numberOfLines={1}
                >
                  {ROLE_LABELS[item.papel] || item.papel || "Membro"}
                </Text>
              </View>

              {active ? (
                <View
                  style={[
                    styles.activeBadge,
                    { backgroundColor: brand + "15" },
                  ]}
                >
                  <Check size={14} color={brand} strokeWidth={1.75} />
                </View>
              ) : (
                <ChevronRight
                  size={14}
                  color={muted}
                  style={{ opacity: 0.4 }}
                 strokeWidth={1.75}
                />
              )}
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listContent: {
    padding: 16,
    gap: 8,
  },
  itemCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  infoBox: {
    flex: 1,
    marginRight: 10,
  },
  churchName: {
    fontSize: 14,
    fontFamily: "Roboto-Medium",
    marginBottom: 1,
  },
  churchRole: {
    fontSize: 12,
    fontFamily: "Roboto-Regular",
    textTransform: "capitalize",
  },
  activeBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
});