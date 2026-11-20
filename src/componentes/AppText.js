import { Text } from "react-native";
import { FONTES } from "../constants/fontes";

export default function AppText({ variant = "regular", style, ...props }) {
  const fontFamily = FONTES[variant] || FONTES.regular;

  return <Text {...props} style={[{ fontFamily }, style]} />;
}