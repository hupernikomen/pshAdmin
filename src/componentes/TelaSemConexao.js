import {
  View,
  ActivityIndicator,
  Text,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "react-native-vector-icons/Ionicons";
import { PRINCIPAL } from "../theme";

export default function TelaSemConexao({ colors, onRetry, carregando = false }) {
  const principal = colors?.principal || PRINCIPAL;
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
        <Ionicons name="cloud-offline-outline" size={36} color={muted} />
      </View>

      <Text style={[styles.title, { color: text }]}>
        Sem conexão com a internet
      </Text>

      <Text style={[styles.sub, { color: muted }]}>
        Não foi possível carregar os dados da igreja. Verifique sua conexão e
        tente novamente.
      </Text>

      <TouchableOpacity
        style={[styles.btn, { backgroundColor: principal }]}
        onPress={onRetry}
        activeOpacity={0.85}
        disabled={carregando}
      >
        {carregando ? (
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