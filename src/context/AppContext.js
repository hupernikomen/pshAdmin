// /**
//  * RESPONSABILIDADE DESTE CONTEXTO:
//  * Atua como uma fachada (Provedor Unificado) que encadeia os contextos especializados:
//  * - PreferenciasProvider (privacidade e configurações locais)
//  * - IgrejaProvider (igreja ativa, membros, papéis e assinatura)
//  * - FinanceiroProvider (movimentações, saldos, caixinhas e lixeira)
//  * Mantém a compatibilidade com todas as pages que ainda usam useContext(AppContext),
//  * permitindo migrar as telas gradualmente para usePreferencias(), useIgreja() e useFinanceiro().
//  */
// import React, { createContext, useContext } from "react";
// import {
//   PreferenciasProvider,
//   PreferenciasContext,
// } from "./PreferenciasContext";
// import { IgrejaProvider, IgrejaContext } from "./IgrejaContext";
// import { FinanceiroProvider, FinanceiroContext } from "./FinanceiroContext";

// export const AppContext = createContext({});

// function AppContextBridge({ children }) {
//   const preferencias = useContext(PreferenciasContext);
//   const igreja = useContext(IgrejaContext);
//   const financeiro = useContext(FinanceiroContext);

//   return (
//     <AppContext.Provider
//       value={{
//         ...preferencias,
//         ...igreja,
//         ...financeiro,
//       }}
//     >
//       {children}
//     </AppContext.Provider>
//   );
// }

// export function AppProvider({ children }) {
//   return (
//     <PreferenciasProvider>
//       <IgrejaProvider>
//         <FinanceiroProvider>
//           <AppContextBridge>{children}</AppContextBridge>
//         </FinanceiroProvider>
//       </IgrejaProvider>
//     </PreferenciasProvider>
//   );
// }

// export default AppProvider;