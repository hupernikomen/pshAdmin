# Paginação do histórico — por que NÃO foi feita na correção 32 (follow-up)

## Decisão

`HistoricoMovimentos` (`src/context/FinanceiroContext.js`) continua baixando
TODOS os `registros` da igreja. Um `limit()` na query, sem mais nada,
**deixaria os totais errados** — foi verificado que os seguintes cálculos
consomem a lista completa (`dadosFinancas`):

| Consumidor | O que quebra com `limit()` |
|---|---|
| `saldo` (`calcularSaldoRealizado`) | Saldo da Home vira o saldo parcial da página |
| `totalAReceber` / `totalAPagar` / `saldoProjetado` (`totaisPendentesDespesas`) | Projeção da Home subestima as pendências |
| `Reports.js` / `relatorioPdf.js` (via `dadosFinancas`) | Relatório do mês perde lançamentos fora da página |
| `calcularCaixinhasAteData` | Saldo acumulado da caixinha no relatório usa os movimentos; sem os antigos, o acumulado fica errado |
| `CarregarDespesasFixas` / `enriquecerDespesaFixa` | "Já paga neste ciclo?" é decidido varrendo o histórico |
| `AReceber.js`, `Dizimos.js`, `Transactions.js`, `ProjecaoGastos.js`, `DespesasFixas.js` | Listas e totais das telas |
| `EditarRegistro.js` (trava de edição: "só os 3 mais recentes") | Depende da ordem completa; uma página cortada muda quais são "os 3 mais recentes" |

Paginar por paginar foi, portanto, explicitamente descartado nesta correção.

## Mapa das leituras sem limite (levantado na correção 32)

1. `FinanceiroContext.HistoricoMovimentos` — `registros` sem `limit` (ver tabela acima).
2. `FinanceiroContext.CarregarCaixinhas` — `caixinhas` sem `limit` (poucos docs por igreja; aceitável, mas sem teto).
3. `FinanceiroContext.BuscarLixeira` — `lixeira` sem `limit`, ordenada por `dataexclusao` desc (hoje sem consumidor de tela localizado em `src/screens` — confirmar antes de limitar).
4. Recarregamentos após escrita — cada depósito/retirada (`DepositarNaCaixinha` / `RetirarDaCaixinha`) e cada criação de caixinha com valor (`CriarCaixinha`) recarregam `registros` + `caixinhas` inteiros; cada `salvar()` de `Registro.js` / `EditarRegistro.js` recarrega histórico + despesas fixas + caixinhas.
5. `IgrejaContext.carregarIgrejasDoUsuario` — **resolvido na correção 32**: o loop de `getDoc` por igreja virou 1 query `where(documentId(), "in", ids)` por lote de 30.
6. `membrosService.sincronizarUltimoAcessoMembro` — **resolvido na correção 32**: baixava todos os membros da igreja; agora busca dirigida por `uid` e, se preciso, por `email` (1 campo por query, sem índice composto).
7. `membrosService.buscarInfoUltimoAcesso` — **resolvido na correção 32**: removidas as consultas à coleção `usuarios` (sem nenhum escritor no repositório — ver comentário no arquivo).

## Desenho seguro para o follow-up (não implementado)

Separar **totais** de **lista exibida**, em duas leituras:

1. **Totais no servidor**: uma Cloud Function (ou `getAggregateFromServer`
   com `sum`/`count` por `igrejaId`, quando o índice permitir) que devolve
   `saldoRealizado`, `totalAReceber`, `totalAPagar` e os totais por mês — ou
   um documento agregado `igrejas/{id}/resumo` mantido por triggers de
   escrita em `registros`. A Home, o relatório e a projeção passam a ler
   esse agregado, não a lista.
2. **Lista exibida paginada**: `HistoricoMovimentos` passa a aceitar
   `{ limite, cursor }` e a query usa `orderBy("reg", "desc")` + `limit(n)` +
   `startAfter(ultimoDoc)`; `Transactions.js` carrega mais páginas sob
   demanda (scroll infinito). A ordenação por `reg` desc já existe; o
   fallback sem índice continua válido.
3. **Regras que precisam do histórico completo** (`enriquecerDespesaFixa`,
   `calcularCaixinhasAteData`, trava de edição) passam a receber só o
   recorte que usam (ex.: registros do ciclo da despesa fixa; movimentos
   de caixinha do mês do relatório) via queries com `where` de data, em
   vez da lista inteira.
4. **Recarregamento após depósito/retirada**: em vez de
   `HistoricoMovimentos()` inteiro, buscar só o movimento criado
   (`limit(1)` por `reg` desc) e anexá-lo ao estado local; o saldo
   realizado não muda com movimento de caixinha (ignorado por
   `calcularSaldoRealizado`), só a lista exibida precisa do item novo.

Pré-requisitos antes de implementar: confirmar o volume real (quantos
`registros` tem a maior igreja em produção) para dimensionar o `limit` da
lista e o custo do agregado; e decidir com o Wilson se o agregado vive em
Cloud Function (custo de escrita por trigger) ou em agregação sob demanda
(`getAggregateFromServer`, sem custo de escrita, mas com leitura agregada
a cada abertura da Home).

## Tipagem — follow-up

Os tipos da correção 32 são JSDoc em `src/domain/tipos.js` porque o
projeto usa Metro/Babel para `.js`. Para o `tsc` passar a verificá-los:
incluir `src/**/*.js` no `tsconfig.json` (hoje só `**/*.ts`, `**/*.tsx` e
`App.js`) e/ou ligar `checkJs`. Isso é mudança de build — validar com o
Wilson antes, fora desta correção.
