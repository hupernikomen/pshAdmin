// Configuração do AdMob (Google Mobile Ads).
// ---------------------------------------------------------------
// ESTE É O ARQUIVO ONDE O WILSON ENCAIXA AS INFORMAÇÕES DOS
// ANÚNCIOS. Nada aqui é lido de outro lugar: preencha os dois IDs
// abaixo com os valores reais do AdMob e os anúncios passam a
// aparecer no Histórico. Enquanto os IDs estiverem como placeholder
// (abaixo), o app NÃO quebra e nenhum anúncio é exibido — o
// componente AdBanner retorna null sozinho.
//
// ONDE PEGAR OS IDS (conta do AdMob — admob.google.com):
// 1. ID DO APLICATIVO (APP_ID): na conta do AdMob, em
//    "Aplicativos" > selecione o app Tig > o ID aparece como
//    `ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY` (repare no TIL `~`
//    no meio). Esse ID vai também no AndroidManifest.xml, no
//    meta-data `com.google.android.gms.ads.APPLICATION_ID`.
// 2. ID DA UNIDADE DE ANÚNCIO (BANNER_UNIT_ID): em "Aplicativos" >
//    app Tig > "Unidades de anúncio" > crie uma unidade do tipo
//    Banner > o ID aparece como
//    `ca-app-pub-XXXXXXXXXXXXXXXX/YYYYYYYYYY` (repare na BARRA `/`
//    no meio). É esse ID que o BannerAd usa para pedir o anúncio.
//
// REGRA DE EXIBIÇÃO (não mude sem combinar):
// - Anúncios SÓ no Histórico.
// - Primeiro anúncio após o 3º item da lista, depois a cada 7 itens
//   (após os itens 3, 10, 17, 24...).
// - Anúncios NÃO aparecem para quem pagou os R$ 1,00 (pagamento
//   ativo = anúncios removidos por 15 dias) nem para acesso vitalício.

export const ADS_CONFIG = {
  // ID do aplicativo AdMob (Android) — PREENCHER com o ID real
  // (`ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY`, com TIL `~`).
  // Usado no AndroidManifest.xml (meta-data APPLICATION_ID).
  APP_ID: "ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY",

  // ID da unidade de anúncio do tipo Banner — PREENCHER com o ID
  // real (`ca-app-pub-XXXXXXXXXXXXXXXX/YYYYYYYYYY`, com BARRA `/`).
  BANNER_UNIT_ID: "ca-app-pub-XXXXXXXXXXXXXXXX/YYYYYYYYYY",

  // Liga/desliga geral dos anúncios. Mesmo com os IDs preenchidos,
  // colocar false aqui esconde todos os anúncios.
  ADS_ENABLED: true,

  // Posicionamento no Histórico: primeiro anúncio após este item
  // (3º item da lista) e depois a cada AD_INTERVAL itens.
  FIRST_AD_AFTER_ITEM: 3,
  AD_INTERVAL: 7,
};

// Verdadeiro só quando o Wilson já preencheu um ID de banner real.
// O placeholder acima contém "XX" de propósito: enquanto ele estiver
// lá, `AdBanner` retorna null e o app funciona como se não houvesse
// anúncios — nunca quebra por falta de configuração.
export function isAdUnitConfigured() {
  const id = String(ADS_CONFIG.BANNER_UNIT_ID || "");
  return (
    Boolean(ADS_CONFIG.ADS_ENABLED) &&
    id.startsWith("ca-app-pub-") &&
    !id.includes("X")
  );
}
