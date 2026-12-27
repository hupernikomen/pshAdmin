/**
 * Tipos do domínio Tig (correção 32) — JSDoc, sem migração para .ts.
 *
 * O projeto usa Metro/Babel para `.js` e a migração para TypeScript
 * exigiria mudar a configuração de build, fora do escopo seguro desta
 * correção. As formas abaixo são, portanto, `@typedef` JSDoc: servem
 * como documentação viva e como base para um futuro `checkJs` (ver
 * `paginacaoHistorico.md` — o `tsconfig.json` hoje só inclui
 * `**\/*.ts`, `**\/*.tsx` e `App.js`, então estes tipos ainda NÃO são
 * verificados pelo `tsc`).
 *
 * COMO USAR nos outros arquivos:
 *   /** @typedef {import("./types").Registro} FinancialRecord *\/
 *   /** @param {FinancialRecord} item *\/
 *
 * CONVENÇÕES DE CAMPO (sinônimos encontrados no código — grep
 * confirmado em 21/12/2026; nenhum campo aqui foi inventado):
 *
 * - Data do lançamento: `data` (canônico na criação), `reg` e
 *   `createdAt` (todos em ms, gravados juntos na criação — ver
 *   `FinanceiroContext.registrarMovimentoCaixinhaHistorico` e
 *   `FinancialRecord.salvar`). Leitores devem usar `toTs`/`itemDate`
 *   (`utils/dates.js`), nunca `Number()` direto (correção 19) —
 *   exceto as variantes documentadas como divergentes de propósito
 *   (`titheItemDate`, `expenseItemDate`, `toTsCashBox`).
 * - Valor do lançamento: `valor` (usado nos movimentos de caixinha
 *   e como fallback de itens antigos), `valorTotal` (total do
 *   lançamento), `valorRecebidoTotal` (soma recebida de uma entrada),
 *   `valorPagoTotal` (soma paga de uma saída). Os arrays
 *   `valoresRecebidos` / `valoresPagos` são a fonte detalhada; os
 *   totais são resumos (correção 8: `valorPagoTotal` deve ser a soma
 *   real dos pagamentos).
 * - CashBox do lançamento: `caixinhaId` + `caixinhaNome` (canônicos
 *   na criação, em `FinancialRecord.js`) e `nomeCaixinha` (sinônimo gravado
 *   junto nos movimentos de caixinha). Leitores de relatório devem
 *   aceitar os dois nomes (ver `calculateCashBoxesUntilDate`).
 * - Descrição/tipo: `descricao` é o texto livre do lançamento;
 *   `tipo` é a categoria curta ("Dízimo", "Oferta", "Parcelado",
 *   "Caixinha", ...). Não são sinônimos — `descricao`/`tipo` só se
 *   confundem em leituras antigas que usavam um como fallback do
 *   outro (ex.: `groupInstallmentsByMonths` usa
 *   `descricao || tipo` como rótulo).
 * - Data de um recebimento/pagamento/parcela: `data` em cada item de
 *   `valoresRecebidos`/`valoresPagos`; parcelas usam `vencimento`,
 *   `data`, `dataPagamento`/`pagoEm` (quando pagas).
 *
 * CAMPOS DE DATA: aceitam número (ms), `Date` ou Timestamp do
 * Firestore — ver `TimestampLike`. NUNCA string "DD/MM/AAAA" em
 * documento novo; strings só aparecem em leituras legadas tratadas
 * por `toTs`.
 */

/**
 * Timestamp do Firestore (ou objeto compatível).
 * @typedef {Object} TimestampLike
 * @property {function(): number} [toMillis] - ms desde epoch.
 * @property {number} [seconds] - segundos desde epoch.
 * @property {number} [nanoseconds] - fração de segundo.
 */

/** Data como o app grava/lê: ms, Date ou Timestamp do Firestore. */
/// @typedef {number | Date | TimestampLike | string} AppDate

/**
 * Um recebimento parcial de uma entrada.
 * @typedef {Object} PartialPayment
 * @property {number} valor - Valor recebido/pago neste item.
 * @property {AppDate} [data] - Data do recebimento/pagamento.
 * @property {string} [id] - Id local (`Date.now().toString()` na criação).
 * @property {string} [formaRecebimento] - Só em recebimentos ("Pix", "Dinheiro", ...).
 * @property {string} [origemPagamento] - Só em pagamentos ("geral" | "caixinha").
 * @property {string} [caixinhaId] - CashBox de origem do pagamento, se houver.
 * @property {string} [caixinhaNome] - Nome da caixinha de origem (sinônimo de `nomeCaixinha`).
 */

/**
 * Uma parcela de uma saída parcelada.
 * @typedef {Object} Installment
 * @property {number} numero - Número da parcela (1-based).
 * @property {number} valor - Valor da parcela.
 * @property {AppDate} [vencimento] - Vencimento da parcela.
 * @property {AppDate} [data] - Fallback de data quando não há `vencimento`.
 * @property {string} [status] - "aberta" | "paga" | "quitada" (ausente = aberta, ver `isInstallmentOpen`).
 * @property {boolean} [pago] - Marcador legado de parcela paga.
 * @property {AppDate} [dataPagamento] - Data do pagamento (marca como paga).
 * @property {AppDate} [pagoEm] - Sinônimo de `dataPagamento`.
 */

/**
 * FinancialRecord financeiro da coleção `registros` — a forma central do app.
 * Nem todo documento tem todos os campos: os opcionais dependem do
 * `tipoMovimento` e do caminho que criou o registro.
 *
 * @typedef {Object} FinancialRecord
 * @property {string} [id] - Id do documento (não gravado no doc; vem do snapshot).
 * @property {string} igrejaId - Church dona do registro.
 * @property {string} [idUsuario] - Uid de quem criou.
 * @property {string} [usuarioNome] - Nome de quem criou (exibição; ver Transactions.js).
 * @property {("entrada" | "saida" | "caixinha")} tipoMovimento - Direção do movimento.
 * @property {string} [tipoRegistro] - "caixinha" nos movimentos de caixinha.
 * @property {string} tipo - Categoria curta ("Dízimo", "Oferta", "Parcelado", "Caixinha", "Saldo inicial", ...).
 * @property {string} [descricao] - Texto livre do lançamento.
 * @property {AppDate} [data] - Data do lançamento (canônico; início do dia na criação).
 * @property {number} [reg] - Sinônimo de `data` (ms da criação; usado na ordenação do histórico).
 * @property {number} [createdAt] - Sinônimo de `data`/`reg` (ms da criação).
 * @property {number} [valor] - Valor (movimentos de caixinha; fallback de itens antigos).
 * @property {number} [valorTotal] - Valor total do lançamento.
 * @property {number} [valorRecebidoTotal] - Soma recebida (entradas).
 * @property {number} [valorPagoTotal] - Soma paga (saídas).
 * @property {PartialPayment[]} [valoresRecebidos] - Recebimentos parciais (entradas).
 * @property {PartialPayment[]} [valoresPagos] - Pagamentos parciais (saídas).
 * @property {Installment[]} [parcelas] - Parcelas (saídas parceladas).
 * @property {number} [quantidadeParcelas] - Total de parcelas (1 em saídas à vista).
 * @property {AppDate} [dataPrimeiraParcela] - Data da 1ª parcela.
 * @property {AppDate} [vencimento] - Vencimento (saída à vista sem parcelas).
 * @property {string} [status] - "aberta" | "quitada".
 * @property {string} [condicaoPagamento] - "À vista" | "Parcelado".
 * @property {string} [categoriaBem] - Natureza da despesa ("consumo" | "duravel" | "fixa").
 * @property {boolean} [despesaFixa] - Verdadeiro quando a despesa é fixa.
 * @property {string} [despesaFixaId] - Id da despesa fixa vinculada, se houver.
 * @property {string} [origemPagamento] - "geral" | "caixinha" (saídas).
 * @property {string} [origemContaId] - Conta de origem, quando não é o caixa geral.
 * @property {string} [caixinhaId] - CashBox vinculada (origem da saída ou destino do movimento).
 * @property {string} [caixinhaNome] - Nome da caixinha vinculada.
 * @property {string} [nomeCaixinha] - Sinônimo de `caixinhaNome` (movimentos de caixinha).
 * @property {boolean} [isCaixinha] - Verdadeiro nos movimentos de caixinha.
 * @property {string} [acaoCaixinha] - "guardar" | "retirar" (movimentos de caixinha).
 * @property {string} [formaRecebimento] - Forma do recebimento ("Pix", "Dinheiro", ...).
 * @property {string} [ministerio] - Ministério vinculado, se houver.
 * @property {string} [observacao] - Observação livre.
 * @property {string} [reciboUrl] - URL da foto do recibo no Storage.
 * @property {number} [saldoAposRegistro] - Saldo realizado logo após este lançamento.
 * @property {boolean} [veioDaProjecao] - Criado a partir de um gasto projetado.
 * @property {string} [projecaoId] - Id do gasto projetado de origem.
 */

/**
 * CashBox / reserva da coleção `caixinhas`.
 * @typedef {Object} CashBox
 * @property {string} [id] - Id do documento.
 * @property {string} igrejaId - Church dona.
 * @property {string} [idUsuario] - Uid de quem criou.
 * @property {string} nome - Nome da caixinha ("Reserva de emergência" é a especial).
 * @property {number} valor - Saldo acumulado atual da caixinha.
 * @property {boolean} [editavel] - Falso na Reserva de emergência.
 * @property {boolean} [naoExcluir] - Verdadeiro na Reserva de emergência (ver `isEmergencyReserve`).
 * @property {number} [diaReservaEmergencia] - Dia do mês do aporte (1–31; só na reserva).
 * @property {number} [valorMensalEmergencia] - Valor mensal do aporte (só na reserva).
 * @property {string} [ultimoCicloReservaEmergencia] - Último ciclo mensal aportado, chave `AAAA-MM`.
 * @property {string} [ultimaAcaoReservaEmergencia] - Última decisão do ciclo ("reservado", ...).
 * @property {number} [reg] - Ms da criação.
 * @property {number} [createdAt] - Ms da criação.
 */

/**
 * Despesa fixa da coleção `despesasFixas`.
 * @typedef {Object} FixedExpense
 * @property {string} [id] - Id do documento.
 * @property {string} igrejaId - Church dona.
 * @property {string} descricao - Descrição da despesa.
 * @property {number} valorFixo - Valor mensal.
 * @property {number} [diaVencimento] - Dia do mês do vencimento (1–31).
 * @property {boolean} [ativo] - Falso desativa sem apagar.
 * @property {number} [reg] - Ms da criação.
 * @property {number} [createdAt] - Ms da criação.
 */

/**
 * Church — documento da coleção `igrejas` (campos lidos pelo app).
 * @typedef {Object} Church
 * @property {string} [id] - Id do documento.
 * @property {string} nome - Nome da igreja.
 * @property {number} [createdAt] - Ms da criação.
 * @property {string} [createdBy] - Uid de quem criou.
 * @property {boolean} [isPremium] - Plano premium ativo.
 * @property {number} [dataExpiracaoPremium] - Fim do premium (ms).
 * @property {number} [relatorioExpiraEm] - Fim da liberação de relatórios (ms).
 * @property {number} [exclusaoAgendadaEm] - Ms do agendamento da exclusão.
 * @property {number} [exclusaoPrevistaEm] - Ms previsto para a exclusão.
 * @property {Object} [privacidade] - `{ ocultarNomesDoadores, ocultarNomesApp, ocultarNomesLeitores }`.
 */

/**
 * Member — documento da coleção `membros`.
 * @typedef {Object} Member
 * @property {string} [id] - Id do documento.
 * @property {string} igrejaId - Church do membro.
 * @property {string} email - E-mail (normalizado, minúsculas).
 * @property {string} [uid] - Uid do Firebase Auth (null até o primeiro login com vínculo).
 * @property {("admin" | "tesoureiro" | "fiscal")} [papel] - Papel (padrão "fiscal").
 * @property {string} [nome] - Nome (nem sempre preenchido — ver `buscarInfoUltimoAcesso`).
 * @property {string} [displayName] - Sinônimo de `nome`.
 * @property {string} [usuarioNome] - Sinônimo de `nome`.
 * @property {number} [ultimoAcesso] - Ms do último acesso registrado.
 * @property {number} [createdAt] - Ms da criação.
 * @property {number} [updatedAt] - Ms da última atualização.
 */

/**
 * Linha da lista de igrejas do usuário (IgrejaContext).
 * @typedef {Object} UserChurch
 * @property {string} igrejaId - Id da igreja.
 * @property {string} nome - Nome da igreja.
 * @property {("admin" | "tesoureiro" | "fiscal")} papel - Papel do usuário nela.
 * @property {string} membroId - Id do doc em `membros`.
 * @property {number} [createdAt] - Ms da criação da igreja.
 * @property {number} [exclusaoAgendadaEm] - Ms do agendamento da exclusão.
 * @property {number} [exclusaoPrevistaEm] - Ms previsto para a exclusão.
 * @property {boolean} [isPremium] - Plano premium ativo.
 * @property {number} [dataExpiracaoPremium] - Fim do premium (ms).
 * @property {number} [relatorioExpiraEm] - Fim da liberação de relatórios (ms).
 * @property {Object} privacidade - `{ ocultarNomesDoadores, ocultarNomesApp, ocultarNomesLeitores }`.
 */

/**
 * Retorno de `buscarInfoUltimoAcesso` (quem acessou por último).
 * @typedef {Object} LastAccessInfo
 * @property {number} ts - Ms do último acesso.
 * @property {string} nome - Primeiro nome do membro (ou prefixo do e-mail, ou "Membro").
 */

// Este arquivo só define tipos JSDoc; não há exports em runtime.
// A linha abaixo existe para que o arquivo seja um módulo ES válido
// (e para que imports de tipo como `import("./types")` resolvam).
export {};
