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
import Ionicons from "react-native-vector-icons/Ionicons";

// 👈 Importando o novo hook especializado da Igreja
import { useIgreja } from "../context/IgrejaContext";

// Rótulos dos papéis (o valor cru nunca é exibido: "fiscal"
// apareceria como texto técnico na lista).
const LABELS_PAPEL = {
  admin: "Administrador",
  tesoureiro: "Tesoureiro",
  fiscal: "Conselheiro Fiscal",
};

export default function TrocarIgreja() {
  // 👈 Consumindo do IgrejaContext
  const { igrejasDoUsuario, igrejaAtiva, selecionarIgreja } = useIgreja();

  const navigation = useNavigation();
  const { colors, dark } = useTheme();
  const insets = useSafeAreaInsets();

  const principal = colors.principal || colors.primary;
  const text = colors.text;
  const muted = colors.muted || (dark ? "#9aa0a6" : "#888");
  const card = colors.card;
  const bg = colors.background;

  async function handleSelecionar(igrejaId) {
    if (igrejaId === igrejaAtiva?.id) {
      navigation.goBack();
      return;
    }

    try {
      if (typeof selecionarIgreja === "function") {
        await selecionarIgreja(igrejaId);
      }
      navigation.navigate("Tabs");
    } catch (error) {
      console.log("Erro ao selecionar igreja:", error);
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: bg }]}>
      <FlatList
        data={igrejasDoUsuario || []}
        keyExtractor={(item) => String(item.igrejaId || item.id)}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: insets.bottom + 20 },
        ]}
        renderItem={({ item }) => {
          const ativa = (item.igrejaId || item.id) === igrejaAtiva?.id;

          return (
            <TouchableOpacity
              style={[
                styles.itemCard,
                {
                  backgroundColor: card,
                  borderColor: ativa ? principal : dark ? "#262626" : "#E5E7EB",
                },
              ]}
              onPress={() => handleSelecionar(item.igrejaId || item.id)}
              activeOpacity={0.75}
            >
              <View style={styles.infoBox}>
                <Text
                  style={[styles.nomeIgreja, { color: text }]}
                  numberOfLines={1}
                >
                  {item.nome}
                </Text>
                <Text
                  style={[styles.papelIgreja, { color: muted }]}
                  numberOfLines={1}
                >
                  {LABELS_PAPEL[item.papel] || item.papel || "Membro"}
                </Text>
              </View>

              {ativa ? (
                <View
                  style={[
                    styles.badgeAtiva,
                    { backgroundColor: principal + "15" },
                  ]}
                >
                  <Ionicons name="checkmark" size={14} color={principal} />
                </View>
              ) : (
                <Ionicons
                  name="chevron-forward"
                  size={14}
                  color={muted}
                  style={{ opacity: 0.4 }}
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
  nomeIgreja: {
    fontSize: 14,
    fontFamily: "Roboto-Medium",
    marginBottom: 1,
  },
  papelIgreja: {
    fontSize: 12,
    fontFamily: "Roboto-Regular",
    textTransform: "capitalize",
  },
  badgeAtiva: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
});