// AdBanner — banner do AdMob reutilizável.
//
// - Lê o ID da unidade do `adsConfig.js` (onde o Wilson preenche o
//   ID real do AdMob). Enquanto o ID estiver vazio ou placeholder,
//   retorna null e o SDK nem é iniciado: o app abre normal, sem
//   anúncios. (O SDK só é iniciado quando há um ID real — iniciar
//   com o placeholder faz o app fechar na abertura.)
// - Se o carregamento do anúncio falhar (sem internet, sem inventário,
//   ID inválido), o componente some sozinho (não deixa buraco vazio).
// - Tamanho adaptativo ancorado: ocupa a largura da tela e ajusta a
//   altura sozinho.
import { useEffect, useState } from "react";
import {
  BannerAd,
  BannerAdSize,
  MobileAds,
} from "react-native-google-mobile-ads";
import { ADS_CONFIG, isAdUnitConfigured } from "../constants/adsConfig";

export default function AdBanner() {
  const [failed, setFailed] = useState(false);

  // Inicia o SDK do AdMob SÓ quando há um ID real configurado.
  // A inicialização automática na abertura do app está desligada no
  // AndroidManifest (MobileAdsInitProvider removido), justamente para
  // o app abrir normal enquanto o ID ainda é placeholder.
  useEffect(() => {
    if (isAdUnitConfigured()) {
      MobileAds().initialize();
    }
  }, []);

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
