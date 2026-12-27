import { Text } from "react-native";
import { FONTS } from "../constants/fonts";

export default function AppText({ variant = "regular", style, ...props }) {
  const fontFamily = FONTS[variant] || FONTS.regular;

  return <Text {...props} style={[{ fontFamily }, style]} />;
}