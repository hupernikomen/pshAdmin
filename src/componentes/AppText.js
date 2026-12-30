import { createContext, useContext } from "react";
import { Text } from "react-native";
import { FONTS } from "../constants/fonts";

// Família de fonte de um trecho da tela (ex.: Poppins só no Caixa).
// Sem provedor, usa a família ativa do app (FONTS).
const FontFamilyContext = createContext(null);

export function FontFamilyProvider({ fonts, children }) {
  return (
    <FontFamilyContext.Provider value={fonts}>
      {children}
    </FontFamilyContext.Provider>
  );
}

export default function AppText({ variant = "regular", style, ...props }) {
  const overrideFonts = useContext(FontFamilyContext);
  const fonts = overrideFonts || FONTS;
  const fontFamily = fonts[variant] || fonts.regular;

  return <Text {...props} style={[{ fontFamily }, style]} />;
}