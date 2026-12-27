// src/componentes/TopSplash.js
import { View, StyleSheet } from "react-native";

export default function TopSplash({
  color,
  height = 200,
  intensity = 1,
}) {


  return (
    <View
      pointerEvents="none"
      style={[styles.wrap, { height: height }]}
    >
      <View
        style={[
          styles.base,
          {
            backgroundColor: color,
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