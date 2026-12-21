import { isDizimo } from "./dizimosService";
import {
  arred,
  dataDoItem,
  fimDoDiaTs,
  paraTs,
  valorRealizadoEntradaAte,
  valorRealizadoSaidaAte,
} from "../utils/financeiro";

export function selecionarSaldoInicial(lista) {
  const candidatos = (lista || []).filter(
    (i) => i?.tipo === "Saldo inicial"
  );
  if (candidatos.length === 0) return null;
  // Correção 17: com dois documentos "Saldo inicial", a leitura não pode
  // depender da ordem da lista (o FinanceiroContext ordena por `reg` desc,
  // então `find` pegava o mais recente). O canônico é o MAIS ANTIGO, pela
  // data do documento (`data`/`createdAt`/`reg`, via `dataDoItem`); o
  // desempate por `reg` e por `id` só garante determinismo quando as datas
  // são iguais. É a mesma função usada pela tela de configurações, então
  // relatório e tela sempre leem o mesmo documento.
  return candidatos.reduce((maisAntigo, item) => {
    const tsItem = dataDoItem(item);
    const tsAntigo = dataDoItem(maisAntigo);
    if (tsItem !== tsAntigo) return tsItem < tsAntigo ? item : maisAntigo;
    const regItem = Number(item?.reg || 0) || 0;
    const regAntigo = Number(maisAntigo?.reg || 0) || 0;
    if (regItem !== regAntigo) return regItem < regAntigo ? item : maisAntigo;
    return String(item?.id || "") < String(maisAntigo?.id || "")
      ? item
      : maisAntigo;
  });
}

export function seedSaldoInicial(lista, igreja) {
  const item = selecionarSaldoInicial(lista);
  if (item) {
    return arred(
      Number(item.valorTotal) || Number(item.valorRecebidoTotal) || 0
    );
  }
  return arred(Number(igreja?.saldoInicial) || 0);
}

function nomeMinisterio(item) {
  const m = String(item?.ministerio || "").trim();
  return m || "Sem ministério";
}

function valorNoIntervalo(item, iniTs, teto, fnAte) {
  if (teto < iniTs) return 0;
  const ateFim = fnAte(item, teto);
  const ateAntes = iniTs > 0 ? fnAte(item, iniTs - 1) : 0;
  return Math.max(0, ateFim - ateAntes);
}

export function realizadoNoIntervalo(lista, iniTs, fimTs) {
  const teto = Math.min(fimTs, fimDoDiaTs());
  let entradas = 0;
  let saidas = 0;
  let dizimos = 0;
  const porTipoEntrada = {};
  const porTipoSaida = {};
  const porMinisterioSaida = {};
  let quantidade = 0;

  (lista || []).forEach((item) => {
    if (item.tipo === "Saldo inicial") return;
    const tipo = item.tipo || "Outros";

    if (item.tipoMovimento === "entrada") {
      const vEntrada = valorNoIntervalo(
        item,
        iniTs,
        teto,
        valorRealizadoEntradaAte
      );
      if (vEntrada > 0) {
        entradas += vEntrada;
        porTipoEntrada[tipo] = (porTipoEntrada[tipo] || 0) + vEntrada;
        if (isDizimo(item)) dizimos += vEntrada;
      }

      const recebidos = Array.isArray(item.valoresRecebidos)
        ? item.valoresRecebidos
        : [];
      if (recebidos.length > 0) {
        recebidos.forEach((r) => {
          const ts = paraTs(r.data);
          if (ts && ts >= iniTs && ts <= teto) quantidade += 1;
        });
        return;
      }

      const ts = paraTs(item.data) || dataDoItem(item);
      if (ts && ts >= iniTs && ts <= teto) quantidade += 1;
      return;
    }

    if (item.tipoMovimento !== "saida") return;

    const vSaida = valorNoIntervalo(
      item,
      iniTs,
      teto,
      valorRealizadoSaidaAte
    );
    if (vSaida > 0) {
      saidas += vSaida;
      porTipoSaida[tipo] = (porTipoSaida[tipo] || 0) + vSaida;
      const min = nomeMinisterio(item);
      porMinisterioSaida[min] = (porMinisterioSaida[min] || 0) + vSaida;
    }

    const pagos = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
    if (pagos.length > 0) {
      pagos.forEach((p) => {
        const ts = paraTs(p.data);
        if (ts && ts >= iniTs && ts <= teto) quantidade += 1;
      });
      return;
    }

    const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
    const pagas = parcelas.filter(
      (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
    );
    if (pagas.length > 0) {
      pagas.forEach((p) => {
        const ts = paraTs(p.dataPagamento || p.pagoEm || p.data);
        if (ts && ts >= iniTs && ts <= teto) quantidade += 1;
      });
      return;
    }

    const ts = paraTs(item.data) || dataDoItem(item);
    if (ts && ts >= iniTs && ts <= teto) quantidade += 1;
  });

  return {
    entradas: arred(entradas),
    saidas: arred(saidas),
    dizimos: arred(dizimos),
    porTipoEntrada,
    porTipoSaida,
    porMinisterioSaida,
    quantidade,
  };
}

export function acumuladoAte(lista, seed, ateTs) {
  if (ateTs < 0) return arred(seed);
  const mov = realizadoNoIntervalo(lista, 0, ateTs);
  return arred(seed + mov.entradas - mov.saidas);
}

export function montarHistoricoPeriodo(lista, iniTs, fimTs) {
  const teto = Math.min(fimTs, fimDoDiaTs());
  const rows = [];

  (lista || []).forEach((item) => {
    if (item.tipo === "Saldo inicial") return;
    const baseDesc = item.descricao || item.tipo || "Movimento";
    const tipo = item.tipo || "Outros";
    const categoriaBem = item.categoriaBem || "";
    const despesaFixa = Boolean(item.despesaFixa);
    const valorTotal = Number(item.valorTotal) || 0;
    const status = item.status || "";
    const parcelasOriginais = Array.isArray(item.parcelas) ? item.parcelas : [];

    if (item.tipoMovimento === "entrada") {
      const recebidos = Array.isArray(item.valoresRecebidos)
        ? item.valoresRecebidos
        : [];
      if (recebidos.length > 0) {
        recebidos.forEach((r, idx) => {
          const ts = paraTs(r.data);
          if (!ts || ts < iniTs || ts > teto) return;
          rows.push({
            id: `${item.id}_r_${idx}`,
            tipoMovimento: "entrada",
            tipo,
            categoriaBem,
            despesaFixa: false,
            descricao: baseDesc,
            data: ts,
            valorTotal,
            valorRecebidoTotal: Number(r.valor) || 0,
            valorPagoTotal: 0,
          });
        });
        return;
      }
      const ts = paraTs(item.data) || dataDoItem(item);
      if (!ts || ts < iniTs || ts > teto) return;
      rows.push({
        id: item.id,
        tipoMovimento: "entrada",
        tipo,
        categoriaBem,
        despesaFixa: false,
        descricao: baseDesc,
        data: ts,
        valorTotal,
        valorRecebidoTotal: Number(item.valorRecebidoTotal) || 0,
        valorPagoTotal: 0,
      });
      return;
    }

    if (item.tipoMovimento !== "saida") return;

    const pagos = Array.isArray(item.valoresPagos) ? item.valoresPagos : [];
    if (pagos.length > 0) {
      pagos.forEach((p, idx) => {
        const ts = paraTs(p.data);
        if (!ts || ts < iniTs || ts > teto) return;
        const parc =
          p.parcelaNumero != null ? ` (${p.parcelaNumero}ª parc.)` : "";
        rows.push({
          id: `${item.id}_p_${idx}`,
          tipoMovimento: "saida",
          tipo,
          categoriaBem,
          despesaFixa,
          descricao: `${baseDesc}${parc}`,
          data: ts,
          valorTotal,
          status,
          parcelas: parcelasOriginais,
          valorRecebidoTotal: 0,
          valorPagoTotal: Number(p.valor) || 0,
        });
      });
      return;
    }

    const parcelas = Array.isArray(item.parcelas) ? item.parcelas : [];
    const pagas = parcelas.filter(
      (p) => p.status === "paga" || p.status === "quitada" || !!p.pago
    );
    if (pagas.length > 0) {
      pagas.forEach((p, idx) => {
        const ts = paraTs(p.dataPagamento || p.pagoEm || p.data);
        if (!ts || ts < iniTs || ts > teto) return;
        rows.push({
          id: `${item.id}_parc_${p.numero || idx}`,
          tipoMovimento: "saida",
          tipo,
          categoriaBem,
          despesaFixa,
          descricao: `${baseDesc} (${p.numero || "?"}ª parc.)`,
          data: ts,
          valorTotal,
          status,
          parcelas: parcelasOriginais,
          valorRecebidoTotal: 0,
          valorPagoTotal: Number(p.valor) || 0,
        });
      });
      return;
    }

    const ts = paraTs(item.data) || dataDoItem(item);
    if (!ts || ts < iniTs || ts > teto) return;
    rows.push({
      id: item.id,
      tipoMovimento: "saida",
      tipo,
      categoriaBem,
      despesaFixa,
      descricao: baseDesc,
      data: ts,
      valorTotal,
      status,
      parcelas: parcelasOriginais,
      valorRecebidoTotal: 0,
      valorPagoTotal: Number(item.valorPagoTotal) || 0,
    });
  });

  return rows.sort((a, b) => (a.data || 0) - (b.data || 0));
}

export function formatarMensagemStatusRelatorio(statusRelatorio) {
  if (!statusRelatorio) return "";
  if (statusRelatorio.modo === "VITALICIO") return "Acesso vitalício";
  if (statusRelatorio.liberado) {
    const dias = Number(statusRelatorio.diasRestantes || 0);
    return `${dias} ${dias === 1 ? "dia restante" : "dias restantes"} de liberação de relatórios.`;
  }
  return "Prazo encerrado. Toque em Liberar Relatório para liberar 15 dias por R$ 1,00 via Pix.";
}