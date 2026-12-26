# Documentação do app Tig — Tesouraria Igrejas

**Versão do documento:** 26 de dezembro de 2026
**Base do código:** `main` em `856c52fa` — versão 1.5.7 / versionCode 77 (`android/app/build.gradle:86-87`). Inclui o merge da correção de abertura do app, feito por você em 26 de dezembro de 2026.
**Repositório:** https://github.com/hupernikomen/pshAdmin
**Projeto Firebase:** `psh-admin-8c0f7`

> **Como ler este documento.** Cada regra traz, entre parênteses, o arquivo e a linha onde ela vive no código, para você conferir. O que está escrito aqui como **em vigor** é o comportamento da `main` `856c52fa` — o código que está publicado hoje. O que está marcado como **decidido, aguardando merge** já foi decidido por você e o código já foi escrito e verificado numa branch, mas **ainda não entrou na `main`** — ou seja, ainda não vale no app que está no seu celular. Nada aqui foi inventado: o que não deu para verificar no código está marcado como **a confirmar com o Wilson**.

## Branches pendentes (entregues e verificadas, fora da `main`)

| Branch | O que muda | Estado |
|---|---|---|
| `corrigir-abertura-app` | Devolve o `react-native-device-info` — sem ele o app não abria | **Mergeada por você em 26 de dezembro de 2026 — já está na `main` (`856c52fa`)** |
| `renomear-leitura-conselheiro-fiscal` | Papel "leitura" passa a ser gravado `"fiscal"` e exibido "Conselheiro Fiscal" | **Mergeada por você em 26 de dezembro de 2026 — já está na `main`. Deploy de rules ainda pendente (ver abaixo)** |
| `reports-3-botoes` | Relatórios ganha o botão Visualizar e o fiscal passa a ver os 3 botões | 2 commits à frente |
| `exclusao-inatividade-pagamento-vitalicio` | Nova regra de exclusão por inatividade (seção 2.3) | 1 commit à frente. Deploy de functions obrigatório depois do merge |
| `novo-formato-3-telas` | Novo formato das telas Home, Histórico e Relatórios | 1 à frente, 1 atrás da `main` — o merge precisa de cuidado no Reports.js |
| `tema-escuro-novas-cores` | Recolorir só o tema escuro | 2 à frente, 8 atrás da `main` |

---

## 1. Visão geral

O Tig é o aplicativo de tesouraria de igrejas: ele substitui as planilhas de Excel. O tesoureiro registra entradas (dízimos, ofertas, vendas) e saídas (contas, despesas), acompanha os saldos da igreja, separa dinheiro em caixinhas (reservas), gera relatórios financeiros em PDF e compartilha esses relatórios por link ou QR Code. Cada igreja tem seus próprios membros, com três papéis: **administrador**, **tesoureiro** e **fiscal** (Conselheiro Fiscal). O aplicativo é multi-igreja: uma mesma pessoa pode participar de várias igrejas e trocar entre elas. Os dados ficam no Firebase (Firestore + Storage) e as cobranças Pix passam por funções no servidor. A versão publicada na Play Store ainda mostra a 1.5.1; o código está na 1.5.7.

---

## 2. Igrejas

### 2.1 Criação de igreja

- Não existe uma tela separada de "criar igreja". Quando o usuário entra e não tem nenhuma igreja, a tela de **Configurações** vira a tela de criação, com o título "Criação de Igreja", pedindo só o nome e o saldo inicial (`src/screens/Settings.js:170,188,487,529`).
- Ao criar, o app grava três coisas: a igreja (com `createdBy` = quem criou, `isPremium: false` e `relatorioExpiraEm` = criação + 90 dias), o criador como membro `admin`, e uma caixinha "Reserva de emergência" (`src/context/IgrejaContext.js:394-430`; `src/domain/planoRegras.js:206-213`).
- **Saldo inicial:** é um lançamento em `registros` com a descrição "Saldo inicial". Se a gravação do saldo inicial falhar na criação, a igreja já existe sem saldo e não há nova tentativa automática (mapa do app, fluxo 1).
- **Atenção:** editar o saldo inicial depois, em Configurações, reescreve o documento em `registros` e muda todos os saldos calculados retroativamente, sem aviso (mapa do app, §f item 16). **A confirmar com o Wilson** se esse é o comportamento desejado ou se o saldo inicial deveria ser travado após a criação.

### 2.2 Trocar de igreja e quem vê o quê

- A troca é feita pela tela Trocar Igreja, que lista as igrejas do usuário (`src/screens/TrocarIgreja.js`). A igreja ativa fica guardada no aparelho (`@igreja_ativa_id`).
- A igreja ativa é observada em tempo real: quando o servidor muda algo nela (por exemplo, libera os relatórios depois de um pagamento), a tela atualiza sozinha (`src/context/IgrejaContext.js` — `onSnapshot` da igreja ativa).

### 2.3 Exclusão por inatividade — a regra vigente DECIDIDA

> **Decidido, aguardando merge + deploy.** A regra abaixo foi decidida por você em 26 de dezembro de 2026 e já está escrita e verificada na branch `exclusao-inatividade-pagamento-vitalicio`. Ela **ainda não vale**: a função publicada hoje exclui qualquer igreja inativa há mais de 30 dias, **sem exceções**. A regra nova só passa a valer depois do merge da branch **e** de `firebase deploy --only functions` — é a função publicada que roda às 03:00, não o código do repositório.

- **A exclusão por inatividade é de 30 dias, sempre.** Toda noite, às 03:00 (horário de Brasília), o servidor varre as igrejas e exclui as que estão sem nenhuma movimentação há **mais de** 30 dias — exatamente 30 dias ainda não exclui, precisa passar de 30 (`functions/index.js:192,808,883-884`, constante `DIAS_INATIVIDADE_EXCLUSAO = 30`).
- **"Movimentação" é o lançamento mais recente** da igreja em `registros` (o maior valor entre `createdAt`, `data` e `reg`). Se a igreja não tem nenhum lançamento, vale a data de criação dela — ou seja, uma igreja recém-criada tem 30 dias de carência (`functions/index.js:808` e arredores).
- **Os 90 dias grátis de relatórios NÃO têm nada a ver com a exclusão.** Uma igreja inativa dentro dos 90 dias grátis é excluída mesmo assim. O prazo de 90 dias é só o relógio da liberação de relatórios (seção 7.3), não o relógio da exclusão.
- **A única exceção é pagamento com os dias contando.** Se a igreja pagou e o prazo pago ainda está correndo, a exclusão espera só até o fim do pagamento — depois disso, ela é excluída na próxima varredura, porque a inatividade já passa de 30 dias. Pagamento, aqui, é um dos dois: liberação de relatórios paga (o `relatorioExpiraEm` está no futuro **e** existe o registro do pagamento, `ultimoPagamentoRelatorioEm` ou `valorUltimoPagamentoRelatorio`) ou premium ativo (`isPremium` com `dataExpiracaoPremium` no futuro).
- **Acesso vitalício nunca é excluído.** Uma igreja vitalícia — marcada com `acessoVitalicio`, `vitalicio` ou `relatorioVitalicio`, ou com `relatorioExpiraEm` explicitamente `null` — nunca entra na exclusão por inatividade, não importa há quanto tempo esteja parada.
- **Proteções que continuam valendo:** igreja com exclusão já agendada (seção 2.4) segue o caminho da exclusão agendada e não passa pela regra de inatividade; igreja cuja data de última atividade não dá para determinar é **mantida** (nunca excluída por falta de informação); se der erro ao excluir uma igreja, as outras continuam sendo verificadas e ela fica para a próxima noite.
- **A exclusão é irreversível.** Não há lixeira de igrejas. O que fica é um registro de auditoria na coleção `auditoriaExclusoes` (motivo `inatividade_30_dias`), que só o servidor pode escrever (`functions/index.js:275`, `firestore.rules` — `auditoriaExclusoes` com leitura e escrita negadas a clientes).
- **O painel de administração mostra a mesma regra:** o alerta de "sem movimento" só marca as igrejas que a limpeza vai excluir de fato, e o detalhe de cada igreja mostra o que vai acontecer com ela ("Nunca — acesso vitalício", "Após <data> (fim do pagamento)", "Na próxima varredura (03:00)" ou "Não — dentro do prazo de 30 dias").

### 2.4 Exclusão agendada (pedido do administrador)

- A exclusão de uma igreja **não fica em Configurações** — fica como a **última opção do Menu**, só para o administrador (`src/screens/Menu.js:7,86,141`).
- Agendar a exclusão grava `exclusaoPrevistaEm` = agora + **7 dias** (`PLAN_CONFIG.DIAS_EXCLUSAO_IGREJA = 7`, `src/constants/appConfig.js:70`; `src/screens/Menu.js:44-47`). A varredura das 03:00 apaga a igreja quando esse prazo vence.
- Enquanto a exclusão está agendada, o Menu mostra **"Cancelar exclusão"** no lugar, com a data, e o botão "Criar nova igreja" (`src/screens/Menu.js:192`).
- A exclusão imediata pelo botão não existe na tela: a função de servidor `excluirIgreja` (POST, só admin) existe, mas nenhum botão a chama (`src/utils/igreja.js` — `excluirIgrejaDefinitivo` tem zero chamadores). **Decisão em aberto:** apagar esse arquivo ou expor um botão "excluir agora".

---

## 3. Membros e papéis

### 3.1 Os três papéis

| Papel | Quem é | O que pode fazer no app |
|---|---|---|
| **Administrador** (`admin`) | Quem criou a igreja ou foi promovido a admin | Tudo: editar finanças, gerenciar membros, mudar o nome da igreja, agendar a exclusão, ver relatórios |
| **Tesoureiro** (`tesoureiro`) | Quem cuida do dinheiro no dia a dia | Editar finanças (lançamentos, caixinhas, despesas), ver relatórios. Não gerencia membros nem agenda exclusão |
| **Fiscal** (`fiscal`) | Conselheiro Fiscal | Só vê: pode olhar saldos, histórico e relatórios, mas não edita nada financeiro |

- A trava de "quem pode editar" é uma só função, `podeEditarFinanceiro()` — admin ou tesoureiro (`src/context/IgrejaContext.js:126-129`). No Menu, o papel aparece como "Administrador" (`src/screens/Menu.js:38-39`); na tela de Membros, o mesmo `admin` aparece como "Admin" — as duas telas usam mapas de rótulo diferentes.
- **Importante:** essa trava é só na tela do celular. A proteção real depende das regras do Firestore — e há uma limitação conhecida: hoje um membro "leitura" ainda consegue escrever dados financeiros pelas regras, e um admin que não é o criador da igreja não consegue convidar nem trocar papéis (seção 11).

### 3.2 Convidar, trocar de papel e remover

- Só o administrador gerencia membros (`src/screens/Membros.js:78,124,319`). O cadastro é por e-mail: o admin digita o e-mail e escolhe o papel (o padrão é tesoureiro). **Não há convite enviado** — o vínculo acontece quando a pessoa entra no app com aquele e-mail; nesse login o app vincula o `uid` dela ao documento do membro (`src/services/membrosService.js`; `src/context/IgrejaContext.js`).
- Trocar o papel ou remover um membro também é só o administrador. Não dá para remover a si mesmo (a tela trava).
- O app grava o último acesso de cada membro a cada abertura da Home, e mostra quem acessou por último (`src/services/membrosService.js` — `sincronizarUltimoAcessoMembro`).
- **Limite de membros:** hoje não há limite efetivo — `FREE_LIMITES.MAX_USUARIOS` é `Infinity` (`src/constants/appConfig.js:82-87`). A contagem inclui o próprio administrador.

> **Mergeado em 26 de dezembro de 2026** (branch `renomear-leitura-conselheiro-fiscal`, já na `main`): o papel hoje gravado como `"leitura"` passa a ser gravado como `"fiscal"` e exibido como **"Conselheiro Fiscal"** em todo o app (tela de Membros, Menu, avisos de "Somente leitura"). Membros antigos com `"leitura"` continuam funcionando — o app converte o valor antigo ao ler e ao gravar. **Falta publicar as regras:** `firebase deploy --only firestore:rules`. Sem isso, o app novo não consegue criar membros fiscais (a regra publicada ainda nega `"fiscal"`).

### 3.3 Privacidade (o que cada um pode esconder)

- Três interruptores em Configurações: ocultar nomes de doadores, ocultar nomes no app e ocultar nomes para leitores. Eles valem para os dízimos e para os nomes que aparecem nos relatórios (`src/screens/Settings.js`; `src/context/PreferenciasContext.js` — chaves `@ocultar_*` guardadas no aparelho).
- O padrão é ocultar os nomes dos doadores (`ocultarNomesDoadores` começa ligado).

---

## 4. Lançamentos (receitas e despesas)

### 4.1 Criar um lançamento

- A tela Registro cria entradas e saídas, com tipo, condição de pagamento (à vista, parcelado etc.), natureza da despesa, ministério, data, valor, parcelas, foto do recibo e caixinha de origem (`src/screens/Registro.js`).
- **Parcelas:** um lançamento parcelado gera as parcelas; pagar uma parcela é registrar o recebimento/pagamento dela (seção 4.3 e 4.4).
- **Recibo com foto:** a foto sobe para o Storage em `recibos/<igrejaId>_<ts>.jpg` antes de salvar o lançamento. Se o salvamento do lançamento falhar depois, a imagem fica órfã no Storage.
- **Débito de caixinha:** quando o lançamento sai de uma caixinha, a criação é feita numa transação só (cria o lançamento e debita a caixinha juntos), para não ficar pela metade (`src/services/registroService.js`).
- **Classificação da despesa:** a regra é única e central — consumo, durável ou fixa; uma saída sem natureza é tratada como "consumo" (`src/domain/categoriaDespesaRegras.js`). **A confirmar com o Wilson:** o texto unificado de "Durável" ainda aguarda a confirmação dele.

### 4.2 Editar e excluir — a regra dos últimos 3 e das 72 horas

- Um lançamento só pode ser editado se cumprir **as duas** condições juntas (`src/utils/registroEdit.js`):
  1. **Tempo:** ter sido criado há no máximo **72 horas** (o valor efetivo é `TEMPO_EDICAO_RG = 72h` em `src/constants/appConfig.js:75`). O prazo conta da **data de criação** do lançamento, não da data do lançamento em si.
  2. **Posição:** estar entre os **3 registros não-caixinha mais recentes** (`ULTIMOS_REGISTROS_EDITAVEIS = 3`, `src/constants/appConfig.js:80`).
- A trava é verificada três vezes na tela de edição (ao carregar, ao salvar e ao confirmar a exclusão). Exceção documentada: se a lista recarregada vier vazia por falha de leitura, só a trava de tempo é aplicada.
- **Divergência registrada (decisão pendente):** todos os comentários do código dizem **48h** (`src/utils/registroEdit.js:8,33,112` e vários outros arquivos), mas o valor que realmente vale é **72h**. As mensagens que o usuário vê mostram 72h. Falta você decidir qual dos dois é o certo.
- **Editar tem limites de segurança:** o total novo nunca fica abaixo do que já foi pago ou recebido; parcelas já pagas mantêm valor e data; uma edição que deixaria o saldo livre negativo é bloqueada.
- **Excluir um lançamento:** o app primeiro copia o lançamento para a `lixeira` (backup) e depois apaga o original, devolvendo o valor para a caixinha quando for o caso (`src/services/editarRegistroService.js` — `excluirRegistroComLixeira`).
- **Defeito conhecido (não é regra, é bug):** se a cópia para a lixeira falhar, o app só registra o erro no log e **apaga o lançamento mesmo assim**, mostrando mensagem de sucesso. Acontece em três lugares: na edição de registro, em A Receber e em A Pagar. A correção sugerida (usar um lote único de escrita) foi feita na revisão diária de 25 de dezembro de 2026 e aguarda a sua decisão.

### 4.3 A Receber

- A tela A Receber lista as entradas pendentes — **todas, inclusive as vencidas** (`src/domain/contasRegras.js:185` — `montarItensAReceber`). **A confirmar com o Wilson:** se a tela deveria mostrar só o futuro.
- Dá para registrar recebimento parcial ou total, e excluir (vai para a lixeira).
- **Defeito conhecido:** confirmar um recebimento escreve fora de transação — dois recebimentos ao mesmo tempo podem se sobrescrever (mapa do app, §f item 6).

### 4.4 A Pagar

- A tela A Pagar lista as despesas a pagar: parcelas abertas (cada uma vira uma linha), despesas futuras e à vista (`src/domain/contasRegras.js` — `montarItensAPagar`). Pagar pode sair do caixa livre ou de uma caixinha.
- **Defeito conhecido:** ao pagar, o app registra o pagamento **antes** de debitar a caixinha — se a retirada falhar, o pagamento fica sem o débito. E ao excluir, devolve o valor **antes** de apagar — se a exclusão falhar, o dinheiro volta duas vezes (mapa do app, §f item 6).

### 4.5 Despesas fixas

- Despesas fixas têm nome, valor (fixo ou variável), dia de vencimento (1 a 31) e ministério (`src/screens/DespesasFixas.js:88,155`). O botão "Registrar" abre a tela de Registro já preenchida com aquela despesa.
- O app sabe se a fixa já foi paga no ciclo: casa pelo vínculo direto ou, sem ele, pela **descrição exata** — duas despesas fixas com o mesmo nome podem se confundir (`src/services/despesasFixasService.js`).

### 4.6 Projeção de gastos

- A tela Projeção planeja os gastos do mês: mostra o caixa livre, os gastos previstos e um diagnóstico de viabilidade — **Saudável, Apertado ou Inviável** (`src/services/projecaoService.js:353,359`). Gastos duráveis não entram nas contas, e a margem de segurança é o maior entre R$ 50,00 e 20% da média de entradas restantes.
- Dá para criar um gasto (fixo, avulso ou parcelado) e registrá-lo — ao registrar, a projeção é removida. Se a análise for "inviável", salvar exige confirmação explícita.

### 4.7 Dízimos

- A tela Dízimos mostra os dízimos do mês (com seletor de mês e ano), o total do mês e a média dos meses fechados (`src/domain/dizimosRegras.js`). Os nomes dos dizimistas podem ser ocultados por privacidade.
- O início da média é o primeiro dia do mês seguinte à criação da igreja.

---

## 5. Saldos

### 5.1 Saldo Atual e Saldo Livre

- A Home mostra dois saldos no cartão principal (`src/componentes/Saldo.js:104,147,150`):
  - **Livre** — o dinheiro que pode ser gasto (saldo atual menos o que está reservado nas caixinhas).
  - **Livre + Caixinhas** — o total, incluindo as reservas.
- O saldo é calculado a partir do **histórico completo** de lançamentos da igreja: o app carrega todos os `registros` sempre que abre a Home, sem limite (`src/services/financeiroDataService.js:38` — `buscarRegistrosIgreja`, sem `limit()`). Por isso nunca se deve colocar `limit()` nessa leitura sem antes criar um saldo agregado separado — os saldos, os totais e a trava de edição dependem da lista completa (`src/domain/paginacaoHistorico.md`).
- **Atenção:** o histórico completo carrega tudo de uma vez. A revisão diária de 26 de dezembro de 2026 sugeriu guardar um saldo corrente no documento da igreja e só depois paginar o histórico. Aguarda a sua decisão.

### 5.2 Caixinhas (reservas)

- Caixinhas são reservas com nome e valor: dá para criar, depositar, retirar e excluir (`src/screens/Caixinhas.js`).
- **Reserva de emergência:** é criada automaticamente quando as caixinhas carregam (se quem está usando pode editar) e **não pode ser excluída** (`naoExcluir: true`, `src/services/financeiroDataService.js:149`; `src/domain/caixinhasRegras.js:44,93`). Dá para agendar uma reserva mensal para ela (dia + valor), e a Home mostra um lembrete quando chega o dia e o ciclo ainda não foi registrado.
- Depósito e retirada são feitos numa transação só (o valor da caixinha e o movimento no histórico andam juntos), e a retirada valida o saldo dentro da transação (`src/context/FinanceiroContext.js`).
- **Atenção:** excluir uma caixinha com saldo "devolve" o valor ao caixa livre **sem deixar rastro** no histórico — depósito e retirada geram movimento, a exclusão não (mapa do app, §f item 16).
- No PDF do relatório, as caixinhas aparecem com o saldo acumulado até o fim do mês (`src/domain/caixinhasRegras.js` — `calcularCaixinhasAteData`), e o "Saldo atual" do PDF é o total, **sem subtrair** as caixinhas (`src/utils/relatorioPdf.js`).

### 5.3 Caixa QR — receber por QR Code

- O caixa QR é o recebimento por QR Code: um QR é gerado para a igreja, quem escaneia paga via Pix, e o valor vai para um caixa que precisa ser aprovado (`src/services/sales/caixaQr.js`).
- **Defeito conhecido (não é regra, é bug):** aprovar um caixa QR fechado **sempre falha** — o arquivo `src/services/sales/aprovacaoCaixaQr.js:69` usa `PRAZO_DEPOIS_DIAS` sem importar (a constante existe em `caixaQrConstantes.js`, mas o import da linha 16 traz só o status). O erro acontece antes da transação, então nenhum caixa fechado pode ser aprovado. A rejeição não é afetada. É o item 8 da segunda auditoria, o mais urgente dela, e aguarda a sua escolha de quais itens corrigir.

---

## 6. Vendas — Caixa Vendas

- O Caixa Vendas hoje é **só calculadora**: não há mais cadastro de produtos nem catálogo. O operador digita valores avulsos, monta a cesta e fecha a venda (`src/screens/Sales.js`).
- **"Pagar Agora" fica sempre visível enquanto houver valor no total** e some só quando o total é zerado (`src/screens/Sales.js:1920,1986`).
- Formas de pagamento: **Espécie**, **Pix** (com o QR gerado na hora) ou **"Depois"** (com o nome do comprador — vira um "A receber" com vencimento em 30 dias quando o caixa é aprovado).
- O caixa é aberto, vende, e é fechado para aprovação — o fechamento exige total maior que zero. Enquanto um caixa aguarda aprovação, não dá para abrir outro.
- **Convidado por QR:** dá para convidar um operador por QR Code. O passe vale **12 horas** e é reutilizável (`src/services/qrAcessoService.js:40` — `DURACAO_ACESSO_MS = 12h`). Quem escaneia entra sem login e vê só a tela do Caixa (`src/rotas/index.js`).
- A aprovação do caixa cria o lançamento "Vendas" (à vista/Pix) e os "A receber" dos "Depois" — mas hoje ela sempre falha pelo defeito da seção 5.3.

---

## 7. Relatórios

### 7.1 O PDF

- O relatório é um PDF gerado no celular com `pdf-lib` (`src/utils/relatorioPdf.js` — `gerarRelatorioPDFBytes`). O conteúdo: cabeçalho, 4 cards (Saldo anterior, Entradas, Saídas e Saldo atual), Reservas (valor acumulado), Top 3 entradas, Dízimos dos últimos 6 meses, Consumo/Duráveis, Fixas, Por ministérios, Parcelamentos dos próximos 3 meses e as movimentações do período.
- Os dízimos são omitidos das movimentações quando a ocultação de nomes está ligada.
- **Atenção:** o mês das tabelas de dízimos e parcelamentos é extraído do texto do rótulo do período — se o texto não casar, o app usa silenciosamente o mês atual (mapa do app, §f item 20).

### 7.2 Seleção de meses e compartilhamento — como está hoje na `main`

- A tela Relatórios deixa selecionar **um ou mais meses** (chaves `AAAA-MM`, a seleção persiste ao trocar de ano). Sem mês selecionado, o app mostra o alerta "Selecione um mês" (`src/screens/Reports.js:234-241`).
- **Só existe 1 compartilhamento ativo por vez.** Se já houver um link ativo, o app avisa "Você já tem um link ativo" e não cria outro — é preciso excluir o atual para criar um novo (`src/screens/Reports.js:245-252`). Essa trava é só no app; as regras do Firestore ainda permitiriam criar mais de um.
- Os botões de hoje são **Link** e **QR Code**, lado a lado (`src/screens/Reports.js:436-462`). O WhatsApp foi removido em 23 de dezembro de 2026. Cada clique cria uma partilha nova — sem dedup, a mesma seleção feita duas vezes gera dois links diferentes.
- Como funciona por dentro: o app gera o PDF de cada mês, junta tudo num só (`mesclarPdfs`), sobe para o Storage em `relatorios/<shareId>.pdf` e grava o documento em `relatoriosCompartilhados` com `igrejaId`, `criadoPor`, `criadoEm`, `meses` e `arquivoPath` (`src/services/relatorioCompartilhadoService.js:54-111`). O link público é `BACKEND_VISUALIZACAO_URL/<shareId>`.
- A visualização é pública e sem login, pela função `verRelatorio`: ela consulta o documento da partilha **a cada acesso** — se a partilha foi excluída, o link mostra "não está mais disponível". A página não tem botão de download (`functions/index.js` — `verRelatorio`, linhas 1081 e seguintes na base do mapa).
- A lista "Exibições ativas" mostra as partilhas ativas; tocar reabre o QR, e excluir apaga o documento primeiro (é isso que mata o link) e depois o arquivo no Storage. Se a gravação do documento falhar depois do upload, o PDF fica órfão no Storage.
- **Quem vê os botões hoje:** só quem pode editar as finanças — administrador e tesoureiro (`podeCompartilhar = podeEditarFinanceiro()`, `src/screens/Reports.js:91`). O fiscal vê só o calendário e o texto "Somente o administrador e o tesoureiro da igreja podem compartilhar relatórios" (`src/screens/Reports.js:394-399`).

> **Decidido, aguardando merge** (branch `reports-3-botoes`): a tela passa a ter **3 botões — Link, QR Code e Visualizar** — e o fiscal passa a ver os três. O Visualizar abre o PDF direto no aparelho, sem criar partilha e sem gastar o único link. Sem visualizador de PDF instalado, o app abre o PDF no navegador. **A confirmar com o Wilson:** o teste no celular dele (o primeiro Visualizar falhou por falta de visualizador; a correção com abertura no navegador ainda não foi confirmada).

### 7.3 Liberação de relatórios — o relógio dos 90 dias, o Pix e o vitalício

- **90 dias grátis a partir da criação.** Toda igreja nova nasce com os relatórios liberados por 90 dias (`DIAS_GRATIS_INICIAIS = 90`, `src/domain/planoRegras.js:38`; `src/context/IgrejaContext.js:406-410`). Depois disso, precisa pagar.
- **Pagamento: R$ 1,00 por 15 dias de relatórios.** A tela de pagamento mostra o Pix copia-e-cola de R$ 1,00 e verifica o status a cada 3 segundos; quando a liberação chega, a tela volta sozinha ao relatório (`src/screens/PagamentoPixScreen.js:149,187,192-193,222`; `src/services/paywallService.js:3`).
- **O status de liberação é uma só regra** (`src/domain/planoRegras.js:119` — `avaliarStatusRelatorioIgreja`): vitalício → liberação paga ativa → período grátis de 90 dias → bloqueado. A mensagem que aparece para o usuário vem de `formatarMensagemStatusRelatorio` (ex.: "N dias restantes de liberação de relatórios." ou "Prazo encerrado. Toque em Liberar Relatório para liberar 15 dias por R$ 1,00 via Pix.").
- **Vitalício:** uma igreja vitalícia tem os relatórios liberados para sempre. É vitalícia quando tem uma das flags (`acessoVitalicio`, `vitalicio` ou `relatorioVitalicio`) ou quando `relatorioExpiraEm` está explicitamente `null` (`src/domain/planoRegras.js:74`). **Atenção:** se algum código gravar `null` por acidente, a igreja fica liberada para sempre.
- **Os 90 dias grátis não têm nada a ver com a exclusão por inatividade** (seção 2.3): uma igreja pode ter 86 dias de relatórios restantes e mesmo assim ser excluída por 30 dias sem movimento.
- **Renovação do relatório pago estende o prazo:** pagar de novo soma 15 dias à expiração ativa (não recomeça do zero) — no app (`calcularNovaExpiracaoRelatorio`, `src/domain/planoRegras.js:191`) e no servidor.

---

## 8. Pagamentos e Premium

### 8.1 Os planos

| Plano | Preço | Duração | O que libera |
|---|---|---|---|
| Relatórios | R$ 1,00 | 15 dias | Gerar e compartilhar relatórios |
| Premium mensal | (valor no Mercado Pago) | 30 dias | `isPremium` + `dataExpiracaoPremium` |
| Premium anual | (valor no Mercado Pago) | 365 dias | `isPremium` + `dataExpiracaoPremium` |

- Os valores e prazos do pacote de relatórios são fixos **no servidor** (`VALOR_RELATORIO_PIX = 1.0`, `DIAS_LIBERACAO_RELATORIO = 15`, `functions/index.js`); o que o app envia é ignorado. As constantes do app (`src/domain/planoRegras.js:37-46`) têm que ser iguais às do servidor.
- **Renovação do premium recomeça do zero:** renovar um premium ativo não estende o prazo — conta 30 ou 365 dias a partir de agora (`src/domain/planoRegras.js:237-242` — `calcularNovaExpiracaoPremium`). **Decisão pendente:** o correto seria estender, como o relatório faz? Mudar isso exige mudar o webhook também.

### 8.2 Como o pagamento acontece (Pix via Mercado Pago)

1. O app pede a cobrança ao servidor (`POST /criar-pix` na função `mercadoPagoPagamentos`) e mostra o Pix copia-e-cola (`src/services/mercadoPagoService.js`).
2. O Mercado Pago avisa o servidor pelo webhook (`mercadoPagoWebhook`): ele valida a assinatura do aviso (HMAC-SHA256 com o segredo `MP_WEBHOOK_SECRET` — sem assinatura válida, responde 401), busca o pagamento de novo, confere se está aprovado, em reais, com valor maior que zero e com a igreja certa, e só então libera (`functions/index.js:368-406`).
3. A liberação grava `relatorioExpiraEm` (estendendo a expiração ativa) mais `ultimoPagamentoRelatorioEm` e `valorUltimoPagamentoRelatorio`; o premium grava `isPremium: true` e `dataExpiracaoPremium` (`functions/index.js:701-703,723-724`).
4. **Idempotência:** se o mesmo aviso chegar duas vezes, o servidor não libera duas vezes — ele confere o `ultimoPagamentoId`. Mas a chave de idempotência enviada ao criar o Pix é um `randomUUID()` novo a cada chamada: se a criação for repetida por falha de rede, pode gerar um **segundo Pix de R$ 1,00** em vez de devolver o primeiro. Você pediu para pular esse item por enquanto e ser lembrado depois — o lembrete foi entregue em 26 de dezembro de 2026 e aguarda a sua resposta.
5. **Segredos:** o token do Mercado Pago (`MP_ACCESS_TOKEN`) e o segredo do webhook (`MP_WEBHOOK_SECRET`) vivem no Secret Manager do Firebase (`defineSecret`, `functions/index.js`). Nunca vão para o chat nem para o código. A única prova de que os valores estão certos é um pagamento real — um teste de webhook sem assinatura só prova que a rejeição funciona.
6. **Atenção:** os endereços públicos das funções estão preenchidos no repositório público (`BACKEND_PAGAMENTO_URL` em `src/constants/appConfig.js:59`, `BACKEND_EXCLUSAO_URL` em `src/utils/igreja.js`, `BACKEND_VISUALIZACAO_URL` em `src/services/relatorioCompartilhadoService.js:36`). São URLs públicas de função, não credenciais — mas o desenho original mantinha esses campos vazios no repositório.

---

## 9. Atualização e abertura do app

- Ao abrir, o app verifica se há atualização na Play Store (`App.js:34` → `verificarAtualizacaoApp()` → `src/services/atualizacaoSvc.js:10`). Só no Android; se der erro, ele é engolido e o app abre normalmente.
- **O app não abria na `main` até 26 de dezembro de 2026.** A biblioteca de atualização (`sp-react-native-in-app-updates`, `package.json`) importa internamente o `react-native-device-info`, que foi removido na limpeza de código de 22 de dezembro de 2026 — e o app quebrava na abertura com `NativeModule.RNDeviceInfo is null`. A lição registrada: uma dependência nativa usada por outra biblioteca precisa continuar como dependência direta, mesmo sem nenhum import no código do app.
- **Corrigido e mergeado por você em 26 de dezembro de 2026** (branch `corrigir-abertura-app`, `main` em `856c52fa`): o `react-native-device-info` (`^15.0.2`) voltou como dependência direta — só `package.json` e `package-lock.json`. Depois de puxar, `npm install` é obrigatório, e é preciso reconstruir o app (`npx react-native run-android`) — só recarregar no Metro não instala o módulo nativo.

---

## 10. Servidor (Cloud Functions)

Funções no arquivo `functions/index.js` (1.142 linhas na `main`):

| Função | O que faz |
|---|---|
| `mercadoPagoPagamentos` | Cria o Pix de R$ 1,00 (`POST /criar-pix`) e consulta o status do pagamento (`GET /status-pix/:paymentId`) |
| `mercadoPagoWebhook` | Recebe o aviso do Mercado Pago, valida a assinatura e libera relatórios ou premium |
| `limpezaIgrejasExcluidas` | Roda todo dia às 03:00 (horário de Brasília): apaga exclusões agendadas vencidas e igrejas inativas há mais de 30 dias |
| `excluirIgreja` | Exclusão imediata por POST — exige token do usuário e que ele seja admin da igreja |
| `verRelatorio` | Página pública do relatório por QR/link — consulta a partilha a cada acesso |

### 10.1 A limpeza das 03:00 em detalhe

- **Fase 1 — exclusões agendadas:** apaga as igrejas cujo `exclusaoPrevistaEm` venceu (seção 2.4).
- **Fase 2 — inatividade:** apaga as igrejas sem movimentação há mais de 30 dias, com as exceções da regra decidida (seção 2.3).
- **A exclusão completa** (`excluirIgrejaCompleta`, `functions/index.js:275`) apaga 10 coleções — `registros`, `caixinhas`, `membros`, `despesasFixas`, `caixasQr`, `produtosQr`, `lixeira`, `gastosProjetados`, `acessosQr` e `configuracoesCaixaQr` (esta última pelo id do documento) — em lotes de até 500 escritas (`LIMITE_ESCRITAS_BATCH = 500`), apaga a igreja por último e grava a auditoria em `auditoriaExclusoes`. É idempotente: excluir de novo uma igreja já excluída não dá erro.
- **Como conferir o que a limpeza fez:** `firebase functions:log --only limpezaIgrejasExcluidas` (PowerShell, na pasta do projeto) — a linha-resumo mostra quantas igrejas foram verificadas, quantas foram excluídas por inatividade e (depois do merge da branch nova) quantas foram protegidas.

---

## 11. Regras de acesso (Firestore e Storage)

- As regras vivem no repositório (`firestore.rules`, `storage.rules`) e são publicadas com `firebase deploy --only firestore:rules` / `--only storage:rules`.
- **O buraco do catch-all foi fechado** (correção 10): não há mais a regra genérica que permitia tudo; são 15 coleções com regras próprias. A coleção `auditoriaExclusoes` só o servidor escreve.
- **A regra de lista de igrejas é um remendo temporário:** o arquivo entregue na correção 10 tinha `allow list: if false` para `igrejas`, mas a tela de entrada lê as igrejas em lote (`where(documentId(), "in", ids)`, `src/context/IgrejaContext.js:282-330`) — e essa leitura foi negada, travando a entrada na igreja na versão 1.5.4. Você aplicou o remendo no mesmo dia: `allow list: if isAuthenticated()` (`firestore.rules:184`, commit `d2fb2fd`). É isso que está valendo hoje — e é isso que deixa qualquer usuário logado listar igrejas.
- **Correção definitiva pendente (aguarda a sua autorização):** trocar a leitura em lote por `getDoc` em paralelo no `IgrejaContext.js` e restaurar `allow list: if false` nas regras.
- **Limitações conhecidas das regras:** o membro fiscal ainda consegue escrever dados financeiros; o admin que não é o criador da igreja não consegue convidar nem trocar papéis; igrejas antigas podem não ter `createdBy`.
- **Storage:** só recibos (`recibos/*.jpg`, autenticado, menos de 10 MB) e relatórios (`relatorios/<shareId>.pdf`, só `.pdf`, menos de 10 MB).

---

## 12. Pendências e decisões em aberto

Lista curta do que ainda precisa da sua palavra. Nada aqui é trabalho feito — é o que está parado esperando você.

1. **Exclusão por inatividade (regra nova):** testar e mergear a branch `exclusao-inatividade-pagamento-vitalicio`, depois `firebase deploy --only functions`. Sem o deploy, a função publicada continua com a regra antiga.
2. **Correção da abertura do app:** resolvida — a branch `corrigir-abertura-app` foi mergeada por você em 26 de dezembro de 2026 (`main` em `856c52fa`).
3. **Renomear "leitura" para fiscal:** mergeado em 26 de dezembro de 2026, já está na `main`. Falta só publicar as regras: `firebase deploy --only firestore:rules`.
4. **Relatórios com 3 botões:** confirmar se o Visualizar funcionou no seu celular e mergear `reports-3-botoes`.
5. **Correção definitiva da regressão 1.5.4:** trocar a leitura em lote por `getDoc` em paralelo e restaurar `allow list: if false` — precisa da sua autorização.
6. **Segunda auditoria (58 itens):** você ainda não escolheu quais corrigir. O mais urgente é o item 8 — a aprovação de caixa QR que sempre falha (seção 5.3).
7. **Testes não confirmados por você:** correções 6+12 (edição dos últimos 3 em 72h), 7 (caixinha e QR), 8 (parcelas), 9 (exclusão de igreja) e 10 (membros e bloqueios). Pedir a próxima correção não confirma a anterior.
8. **Prazo de edição 72h ou 48h?** O valor que vale é 72h; os comentários dizem 48h (seção 4.2).
9. **Renovação do premium:** estender o prazo ativo ou recomeçar do zero? (seção 8.1).
10. **A Receber mostra tudo, inclusive vencido?** Ou só o futuro? (seção 4.3).
11. **Histórico sem limite:** carregar tudo de uma vez ou guardar um saldo corrente e paginar? (seção 5.1).
12. **Pix com cobrança duplicada em retry:** a chave de idempotência é nova a cada chamada (seção 8.2). O lembrete foi entregue em 26 de dezembro de 2026; você ainda não respondeu.
13. **Lixeira sem backup:** excluir sem backup quando a cópia falha (seção 4.2). A correção com lote único foi sugerida em 25 de dezembro de 2026; aguarda a sua decisão.
14. **Unificar os quatro formatadores de R$** num só em `src/utils/financeiro.js` — sugerido em 23 de dezembro de 2026; aguarda a sua decisão.
15. **Tokens do tema que o código lê e o tema não define** (`colors.saida`, `colors.neutro`, `colors.oculto`) — sugerido em 24 de dezembro de 2026; aguarda a sua decisão.
16. **Três itens da limpeza de código sem resposta:** (a) `excluirIgrejaDefinitivo` — apagar o arquivo ou expor o botão "excluir agora"? (b) `HomeEmptyState.js` — nunca é exibido: é uma tela planejada ou apaga? (c) `avaliar.js` — pedir avaliação na Play Store ou apagar?
17. **Itens sem resposta:** o botão do tema claro/escuro (`toggleLightDark` existe mas nenhum botão o chama); o texto unificado de "Durável"; a chave Pix de outra igreja em documentos pré-correção (`configuracoesCaixaQr`, `caixasQr`, `acessosQr` — precisam ser regravados/fechados); publicar a versão 1.5.7 na Play Store (o AAB precisa ser montado no seu computador, com a sua chave de assinatura).
18. **Formato novo das 3 telas** (`novo-formato-3-telas`) e **tema escuro novo** (`tema-escuro-novas-cores`): aguardam o seu teste e a sua decisão.
19. **Publicação na Play Store:** você ainda não escolheu o caminho — (a) você monta o AAB e o Muse envia pela tela de testes internos, ou (b) o Muse guia você passo a passo para enviar.

---

## 13. Glossário

| Termo | O que é |
|---|---|
| **Caixinha** | Uma reserva de dinheiro dentro da igreja, com nome e valor (ex.: "Reserva de emergência", "Reforma do templo") |
| **Reserva de emergência** | A caixinha criada automaticamente em toda igreja; não pode ser excluída |
| **Fiscal / Conselheiro Fiscal** | O membro com papel de só-leitura: vê tudo, não edita nada. Hoje o valor gravado é `"leitura"`; depois do merge, `"fiscal"` |
| **Liberação de relatórios** | O direito de gerar e compartilhar relatórios em PDF. Dura 90 dias grátis desde a criação, ou 15 dias por R$ 1,00 via Pix |
| **Vitalício** | Acesso para sempre: relatórios liberados sem prazo, e a igreja nunca é excluída por inatividade |
| **Paywall** | A tela que cobra o Pix de R$ 1,00 quando os relatórios estão bloqueados |
| **A Receber / A Pagar** | As telas de entradas e despesas pendentes (parcelas e contas futuras) |
| **Projeção** | O planejamento de gastos do mês, com o diagnóstico Saudável / Apertado / Inviável |
| **Caixa Vendas** | A tela de vendas da igreja (só calculadora, sem produtos) |
| **Caixa QR** | O recebimento por QR Code: gera um QR, recebe por Pix e precisa de aprovação |
| **Partilha / Exibição ativa** | Um relatório compartilhado por link ou QR Code. Só pode haver 1 por vez |
| **Lixeira** | A coleção que guarda a cópia de um lançamento excluído, como backup |
| **Exclusão agendada** | A exclusão pedida pelo admin no Menu, que acontece 7 dias depois |
| **Exclusão por inatividade** | A exclusão automática de igrejas sem movimento há mais de 30 dias, feita pelo servidor às 03:00 |
| **Auditoria de exclusões** | A coleção `auditoriaExclusoes`, onde o servidor registra cada igreja excluída |
| **Saldo Livre** | O dinheiro que pode ser gasto: saldo atual menos o que está nas caixinhas |
| **Dízimo** | A entrada marcada como dízimo, com o nome do dizimista (que pode ser ocultado) |
| **Despesa fixa** | Uma conta que se repete todo mês (ex.: energia, aluguel), com dia de vencimento |
| **Ministério** | A área da igreja à qual um lançamento pertence (ex.: louvor, infantil). São 17 fixos na lista |

---

## Fontes e verificação

- Código da `main` `856c52fa`, verificado arquivo por arquivo em 26 de dezembro de 2026 (cópia local `~/workspace/pshAdmin`). As referências `arquivo:linha` são dessa base.
- Mapa técnico do app (`~/workspace/tig-correcao/mapa-do-app.md`, base `main` `d1839b8` de 22 de dezembro de 2026) — as seções de backend, regras e nativo dele foram reconferidas no código atual quando citadas aqui.
- Memória do projeto (`~/MEMORY.md` e `~/memory/topics/tig-*.md`) e o log da mudança de hoje (`~/workspace/tig-correcao/progresso-exclusao-inatividade.md`).
- **O que não pôde ser verificado no código e ficou marcado "a confirmar":** se o saldo inicial deve ser travado após a criação (seção 2.1); se A Receber deve mostrar só o futuro (seção 4.3). O resto das pendências da seção 12 são decisões suas já registradas, não dúvidas de leitura.
- **Divergências encontradas entre o código atual e a memória:** (1) o prazo de edição é 72h no valor efetivo e 48h nos comentários (seção 4.2); (2) o `Reports.js` da `main` atual tem 843 linhas — a reescrita do Wilson (commit `6571ddf`) foi maior do que o registrado.
- **Nada aqui foi testado no aplicativo de verdade** — o documento descreve o que o código diz, e só o teste no celular prova o comportamento.
