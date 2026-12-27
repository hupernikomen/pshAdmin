import {
  View,
  ActivityIndicator,
  Text,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CloudOff } from "lucide-react-native";
import { BRAND } from "../theme";

export default function OfflineScreen({ colors, onRetry, loading = false }) {
  const brand = colors?.brand || BRAND;
  const text = colors?.text || "#1f2933";
  const muted = colors?.muted || "#888";
  const bg = colors?.background || "#f4f5f7";
  const card = colors?.card || "#fff";

  return (
    <SafeAreaView
      style={[styles.root, { backgroundColor: bg }]}
      edges={["top", "bottom"]}
    >
      <View style={[styles.iconWrap, { backgroundColor: card }]}>
        <CloudOff size={36} color={muted} strokeWidth={1.75} />
      </View>

      <Text style={[styles.title, { color: text }]}>
        Sem conexão com a internet
      </Text>

      <Text style={[styles.sub, { color: muted }]}>
        Não foi possível carregar os dados da igreja. Verifique sua conexão e
        tente novamente.
      </Text>

      <TouchableOpacity
        style={[styles.btn, { backgroundColor: brand }]}
        onPress={onRetry}
        activeOpacity={0.85}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.btnText}>Tentar novamente</Text>
        )}
      </TouchableOpacity>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  title: {
    fontSize: 18,
    fontFamily: "Roboto-Bold",
    textAlign: "center",
    marginBottom: 10,
  },
  sub: {
    fontSize: 14,
    fontFamily: "Roboto-Regular",
    textAlign: "center",
    lineHeight: 21,
    marginBottom: 28,
  },
  btn: {
    height: 48,
    minWidth: 200,
    paddingHorizontal: 24,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: {
    color: "#fff",
    fontSize: 15,
    fontFamily: "Roboto-Bold",
  },
});