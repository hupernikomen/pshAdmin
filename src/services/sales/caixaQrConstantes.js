// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/sales_srv.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `sales_srv.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.
export const CHAVE_CAIXA_ATIVA = "@tig_caixa_ativa";
export const CHAVE_CAIXA_CACHE = "@tig_caixa_aberto_cache";
export const CHAVE_CONFIG_CAIXA_QR = "@tig_config_caixa_qr";
export const PRAZO_DEPOIS_DIAS = 30;
export const STATUS_CAIXA_ABERTO = "aberto";
export const STATUS_CAIXA_AGUARDANDO_APROVACAO = "aguardando_aprovacao";
