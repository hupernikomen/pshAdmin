// AdBanner — banner do AdMob reutilizável.
//
// - Lê o ID da unidade do `adsConfig.js` (onde o Wilson preenche o
//   ID real do AdMob). Enquanto o ID estiver vazio ou placeholder,
//   retorna null e o SDK nem é iniciado: o app abre normal, sem
//   anúncios. (O SDK só é iniciado quando há um ID real — iniciar
//   com o placeholder faz o app fechar na abertura.)
// - Se o carregamento do anúncio falhar (sem internet, sem inventário,
//   ID inválido), o componente some sozinho (não deixa buraco vazio).
// - Banner INLINE adaptativo: feito para conteúdo com rolagem (o
//   Histórico é uma FlatList). A largura pedida ao AdMob é a largura
//   REAL medida da linha (onLayout), em dp — nunca a largura da
//   tela: a linha vive dentro do container com padding lateral, e
//   pedir a largura da tela cortava o anúncio dos dois lados
//   (28 Dez 2026: com a margem negativa o banner centralizou mas
//   continuou cortado um pouco de cada lado — o sangramento para fora
//   do container não sobrevive nesta hierarquia de Views, então a
//   largura agora é medida, não forçada).
// - Enquanto a largura não foi medida, o banner não é montado (só
//   um espaço reservado) — nunca se pede anúncio com largura 0 ou
//   chutada. A largura só muda se o layout mudar (ex.: rotação);
//   nesse caso o pedido é refeito uma única vez com a nova largura.
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { useTheme } from "@react-navigation/native";
import {
  BannerAd,
  BannerAdSize,
  MobileAds,
} from "react-native-google-mobile-ads";
import { ADS_CONFIG, isAdUnitConfigured } from "../constants/adsConfig";

// Altura mínima reservada para a linha do anúncio enquanto ele
// carrega. O banner inline tem altura variável e o componente nativo
// nasce com altura 0 — sem a reserva, a linha nasceria colapsada e
// a lista pularia quando o anúncio chegasse. É só um mínimo: o
// anúncio pode crescer acima dele, nunca é cortado por ele.
const AD_MIN_HEIGHT = 50;

// Altura máxima do banner inline (doc da biblioteca: sem maxHeight
// o banner pode ficar tão alto quanto a tela). 250 é o valor do
// exemplo da doc — folgado para um banner de lista e impede que um
// criativo alto tome a tela.
const AD_MAX_HEIGHT = 250;

export default function AdBanner() {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);
  // Largura real da linha, em dp, medida no primeiro layout.
  // 0 = ainda não medida.
  const [measuredWidth, setMeasuredWidth] = useState(0);

  // O anúncio vive num card com o mesmo formato dos cards de
  // movimento (SwipeCard): fundo do tema, cantos 21, respiro
  // interno. A largura do anúncio é medida NA VIEW INTERNA (depois
  // do padding do card), para o AdMob pedir exatamente a largura
  // que o anúncio tem — o card nunca corta o anúncio.
  const cardStyle = {
    backgroundColor: colors.card || "#ffffff",
    borderRadius: 21,
    paddingHorizontal: 12,
    paddingVertical: 14,
    overflow: "hidden",
  };

  // Inicia o SDK do AdMob SÓ quando há um ID real configurado.
  // A inicialização automática na abertura do app está desligada no
  // AndroidManifest (MobileAdsInitProvider removido), justamente para
  // o app abrir normal enquanto o ID ainda é placeholder.
  useEffect(() => {
    if (isAdUnitConfigured()) {
      MobileAds().initialize();
    }
  }, []);

  // Mede a largura disponível. Só guarda quando é > 0 e diferente
  // da anterior: re-renders e rolagens não disparam novo pedido —
  // o pedido acontece uma vez por largura medida.
  const handleLayout = useCallback((event) => {
    const nextWidth = Math.floor(event.nativeEvent.layout.width);
    if (nextWidth > 0) {
      setMeasuredWidth((current) =>
        current === nextWidth ? current : nextWidth,
      );
    }
  }, []);

  if (!isAdUnitConfigured() || failed) return null;

  // Sem largura medida ainda: o card já aparece com o espaço
  // reservado, sem BannerAd.
  if (measuredWidth <= 0) {
    return (
      <View style={cardStyle}>
        <View
          onLayout={handleLayout}
          style={{ minHeight: AD_MIN_HEIGHT }}
        />
      </View>
    );
  }

  return (
    <View style={cardStyle}>
      <View
        onLayout={handleLayout}
        style={{ minHeight: AD_MIN_HEIGHT }}
      >
        <BannerAd
          unitId={ADS_CONFIG.BANNER_UNIT_ID}
          size={BannerAdSize.INLINE_ADAPTIVE_BANNER}
          width={measuredWidth}
          maxHeight={AD_MAX_HEIGHT}
          requestOptions={{ requestNonPersonalizedAdsOnly: true }}
          onAdFailedToLoad={() => setFailed(true)}
        />
      </View>
    </View>
  );
}
