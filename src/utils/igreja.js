// src/utils/igreja.js
//
// CORREÇÃO 9 — Exclusão de igreja pede ao servidor; o app não apaga mais nada
// -----------------------------------------------------------------------------
// ANTES: `excluirIgrejaDefinitivo` apagava `registros`, `caixinhas` e
// `membros` com `deleteDoc` um a um, direto do app — sem batch, sem
// apagar as outras coleções da igreja, e era chamado automaticamente
// durante o carregamento das igrejas (IgrejaContext), quando
// `exclusaoPrevistaEm` já tinha passado. Uma igreja podia sumir no
// login, pela metade e sem volta.
//
// DEPOIS: o app NÃO apaga nenhum documento de igreja. Esta função só
// pede a exclusão ao servidor (Cloud Function `excluirIgreja`, em
// `functions/index.js`), que apaga todas as coleções da igreja em
// lotes, o documento da igreja por último e grava a auditoria. A
// exclusão agendada é executada pela função agendada diária
// (`limpezaIgrejasExcluidas`) — nenhuma leitura do app dispara
// exclusão. O agendamento e o cancelamento continuam em
// `configuracoesService.js` (só marcam/desmarcam a data).
//
// URL DA FUNÇÃO — preencher depois do deploy (passo a passo no topo
// de `functions/index.js`): publique as funções, copie a URL da
// função `excluirIgreja` no console do Firebase → Build → Functions
// e cole aqui, entre as aspas. Enquanto estiver vazia, pedir a
// exclusão imediata devolve erro claro; a limpeza agendada diária
// continua funcionando normalmente.
import { auth } from "../firebaseConnection";

const BACKEND_EXCLUSAO_URL = "https://excluirigreja-3k7ecdoztq-uc.a.run.app";

/**
 * Pede ao servidor a exclusão definitiva de uma igreja.
 * Só um admin da igreja consegue (o servidor valida o ID token e o
 * papel); qualquer outra pessoa recebe erro e nada é apagado.
 * Devolve o resultado do servidor ({ ok, jaExcluida, totalExcluidos,
 * contagemPorColecao }).
 */
export async function excluirIgrejaDefinitivo(igrejaId) {
  if (!igrejaId) {
    throw new Error("Igreja não identificada.");
  }

  if (!BACKEND_EXCLUSAO_URL) {
    throw new Error(
      "Serviço de exclusão não configurado no servidor."
    );
  }

  const usuario = auth?.currentUser || null;
  if (!usuario) {
    throw new Error("Faça login para excluir a igreja.");
  }

  const token = await usuario.getIdToken();

  const response = await fetch(BACKEND_EXCLUSAO_URL.replace(/\/+$/, ""), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ igrejaId: String(igrejaId) }),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      data?.erro || "Não foi possível excluir a igreja."
    );
  }

  return data;
}
