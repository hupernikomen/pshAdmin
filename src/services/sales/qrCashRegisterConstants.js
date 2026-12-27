// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/salesService.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `salesService.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.
export const ACTIVE_CASH_REGISTER_KEY = "@tig_caixa_ativa";
export const CASH_REGISTER_CACHE_KEY = "@tig_caixa_aberto_cache";
export const QR_CASH_REGISTER_CONFIG_KEY = "@tig_config_caixa_qr";
export const DAYS_AFTER_DEADLINE = 30;
export const CASH_REGISTER_STATUS_OPEN = "aberto";
export const CASH_REGISTER_STATUS_AWAITING_APPROVAL = "aguardando_aprovacao";
