// CORREÇÃO 31 — `sales_srv.js` (1345 linhas) foi quebrado em módulos
// por responsabilidade dentro de `src/services/sales/`:
//   - `pix.js` — payload Pix (BR Code) e CRC16;
//   - `formatacaoVendas.js` — formatação BRL e parser de preço;
//   - `lancamentosCaixa.js` — funções puras sobre lançamentos do caixa
//     (normalizar, somar, resumir, remover item);
//   - `caixaQr.js` — ciclo de vida do caixa QR (abrir, vender, fechar,
//     encerrar, cache local, config e chaves de escopo);
//   - `produtosQr.js` — CRUD de produtos do caixa QR;
//   - `aprovacaoCaixaQr.js` — aprovação/rejeição do caixa (transação
//     idempotente, correção 7);
//   - `caixaQrConstantes.js` — chaves de AsyncStorage e status do caixa.
// Este arquivo continua existindo só como reexportação, para os
// importadores atuais (`Sales.js`, `CriarProdutosVenda.js`, `Home.js`)
// não precisarem mudar. Código novo deve importar do módulo direto.
//
// NOTA (correção 28): fachadas só-reexportação foram apagadas em outros
// lugares; esta é a exceção pedida na correção 31, documentada aqui, e
// some quando os três importadores passarem a importar de `sales/`.

export * from "./sales/pix";
export * from "./sales/formatacaoVendas";
export * from "./sales/lancamentosCaixa";
export * from "./sales/caixaQr";
export * from "./sales/produtosQr";
export * from "./sales/aprovacaoCaixaQr";
