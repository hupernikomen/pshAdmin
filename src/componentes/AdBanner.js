// AdBanner — banner do AdMob reutilizável.
//
// - Lê o ID da unidade do `adsConfig.js` (onde o Wilson preenche o
//   ID real do AdMob). Enquanto o ID estiver vazio ou placeholder,
//   retorna null: o app NUNCA quebra antes dele configurar.
// - Se o carregamento do anúncio falhar (sem internet, sem inventário,
//   ID inválido), o componente some sozinho (não deixa buraco vazio).
// - Tamanho adaptativo ancorado: ocupa a largura da tela e ajusta a
//   altura sozinho.
import { useState } from "react";
import { BannerAd, BannerAdSize } from "react-native-google-mobile-ads";
import { ADS_CONFIG, isAdUnitConfigured } from "../constants/adsConfig";

export default function AdBanner() {
  const [failed, setFailed] = useState(false);

  if (!isAdUnitConfigured() || failed) return null;

  return (
    <BannerAd
      unitId={ADS_CONFIG.BANNER_UNIT_ID}
      size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
      requestOptions={{ requestNonPersonalizedAdsOnly: true }}
      onAdFailedToLoad={() => setFailed(true)}
    />
  );
}
