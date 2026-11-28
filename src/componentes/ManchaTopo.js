// src/componentes/ManchaTopo.js
import { View, StyleSheet } from "react-native";

export default function ManchaTopo({
  cor,
  altura = 200,
  intensidade = 1,
}) {


  return (
    <View
      pointerEvents="none"
      style={[styles.wrap, { height: altura }]}
    >
      <View
        style={[
          styles.base,
          {
            backgroundColor: cor,
          },
        ]}
      />
     
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    overflow: "hidden",
  },
  base: {
    position: "absolute",
    top: -100,
    left: -55,
    right: -50,
    height: 295,
    borderBottomLeftRadius: 110,
    borderBottomRightRadius: 190,
    transform: [{ rotate: "-3.5deg" }],
  },

});