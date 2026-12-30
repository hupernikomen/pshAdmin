// Arial de verdade é da Microsoft e não pode ser embutida no app.
// Os arquivos Arial-*.ttf são a Liberation Sans, fonte livre feita
// para ser idêntica à Arial (mesmo desenho e mesmo espaçamento).
const ACTIVE_FAMILY = "Arial";

export const FONTS = {
  regular: `${ACTIVE_FAMILY}-Regular`,
  // Só Regular e Bold estão nos assets — os demais pesos usam o mais próximo.
  medium: `${ACTIVE_FAMILY}-Regular`,
  bold: `${ACTIVE_FAMILY}-Bold`,
  extrabold: `${ACTIVE_FAMILY}-Bold`,
  semibold: `${ACTIVE_FAMILY}-Bold`,
  light: `${ACTIVE_FAMILY}-Regular`,
};