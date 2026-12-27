// CORREÇÃO 31 — `salesService.js` (1345 linhas) foi quebrado em módulos
// por responsabilidade dentro de `src/services/sales/`:
//   - `pix.js` — payload Pix (BR Code) e CRC16;
//   - `salesFormatting.js` — formatação BRL e parser de preço;
//   - `cashRegisterEntries.js` — funções puras sobre lançamentos do caixa
//     (normalizar, somar, resumir, remover item);
//   - `qrCashRegister.js` — ciclo de vida do caixa QR (abrir, vender, fechar,
//     encerrar, cache local, config e chaves de escopo);
//   - `qrCashRegisterApproval.js` — aprovação/rejeição do caixa (transação
//     idempotente, correção 7);
//   - `qrCashRegisterConstants.js` — chaves de AsyncStorage e status do caixa.
// Este arquivo continua existindo só como reexportação, para os
// importadores atuais (`Sales.js`, `Home.js`)
// não precisarem mudar. Código novo deve importar do módulo direto.
//
// NOTA (correção 28): fachadas só-reexportação foram apagadas em outros
// lugares; esta é a exceção pedida na correção 31, documentada aqui, e
// some quando os dois importadores passarem a importar de `sales/`.

export * from "./sales/pix";
export * from "./sales/salesFormatting";
export * from "./sales/cashRegisterEntries";
export * from "./sales/qrCashRegister";
export * from "./sales/qrCashRegisterApproval";
