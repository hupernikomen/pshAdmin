module.exports = {
  presets: ['module:@react-native/babel-preset'],
  // Plugin do Reanimated (obrigatório — tem que ser o último da lista).
  // Sem ele o Drawer (que usa Reanimated + Gesture Handler) não anima.
  plugins: ['react-native-reanimated/plugin'],
};
