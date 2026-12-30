// CORREÇÃO 31 — este arquivo nasceu da quebra de
// `src/services/salesService.js` (1345 linhas) em módulos por
// responsabilidade. Nenhuma função mudou de comportamento nem de
// assinatura; `salesService.js` continua existindo como reexportação
// fina para os importadores atuais não precisarem mudar.

import { roundCurrency } from "../../utils/money";
import { CASH_REGISTER_STATUS_OPEN } from "./qrCashRegisterConstants";
import { parsePriceInput } from "./salesFormatting";

export function extractRecordTimestamp(record) {
  const raw =
    record?.criadoEm ||
    record?.createdAt ||
    record?.dataHora ||
    record?.data ||
    record?.timestamp ||
    null;
  if (!raw) return 0;
  if (typeof raw === "number") return raw;
  if (typeof raw?.toMillis === "function") return raw.toMillis();
  if (typeof raw?.seconds === "number") return raw.seconds * 1000;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatRecordDateTime(record) {
  const ts = extractRecordTimestamp(record);
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function normalizeEntryCollection(collection) {
  if (!collection) return [];
  if (Array.isArray(collection)) {
    return collection.filter((item) => item && typeof item === "object");
  }
  if (typeof collection === "object") {
    return Object.entries(collection)
      .map(([id, item]) =>
        item && typeof item === "object" ? { id, ...item } : null
      )
      .filter(Boolean);
  }
  return [];
}

export function extractRecordAmount(record) {
  const candidate =
    record?.total ?? record?.valor ?? record?.valorTotal ?? record?.quantia ?? record?.preco;
  if (typeof candidate === "number") return candidate;
  if (typeof candidate === "string") {
    return Number(parsePriceInput(candidate).toFixed(2));
  }
  return 0;
}

export function sumEntryList(collection) {
  const list = normalizeEntryCollection(collection);
  const sum = list.reduce(
    (acc, item) => acc + (extractRecordAmount(item) || 0),
    0
  );
  return Number(Math.max(0, sum).toFixed(2));
}

export function cashRegisterHasEntries(cashRegisterDoc) {
  if (
    !cashRegisterDoc ||
    typeof cashRegisterDoc !== "object" ||
    cashRegisterDoc.status !== CASH_REGISTER_STATUS_OPEN
  ) {
    return false;
  }
  const cashItems = normalizeEntryCollection(cashRegisterDoc?.lancamentosEspecie);
  const pixItems = normalizeEntryCollection(cashRegisterDoc?.lancamentosPix);
  const laterItems = normalizeEntryCollection(cashRegisterDoc?.lancamentosDepois);

  if (
    cashItems.length === 0 &&
    pixItems.length === 0 &&
    laterItems.length === 0
  ) {
    return false;
  }

  const totalSum =
    sumEntryList(cashItems) +
    sumEntryList(pixItems) +
    sumEntryList(laterItems);

  return totalSum > 0;
}

export function cashRegisterHasEntriesForApproval(cashRegisterDoc) {
  if (!cashRegisterDoc || typeof cashRegisterDoc !== "object") return false;
  const cashItems = normalizeEntryCollection(cashRegisterDoc?.lancamentosEspecie);
  const pixItems = normalizeEntryCollection(cashRegisterDoc?.lancamentosPix);
  const laterItems = normalizeEntryCollection(cashRegisterDoc?.lancamentosDepois);

  const itemsSum =
    sumEntryList(cashItems) +
    sumEntryList(pixItems) +
    sumEntryList(laterItems);
  const totalField = roundCurrency(cashRegisterDoc?.totalGeral);

  return Math.max(itemsSum, totalField) > 0;
}

export function summarizeRecordItems(record, method) {
  if (Array.isArray(record?.itens) && record.itens.length > 0) {
    return record.itens
      .map((entry) => {
        const name = entry?.produto?.nome || entry?.nome || "Item";
        const quantity = Number(entry?.quantidade || entry?.quantity || 1);
        return quantity > 1 ? `${quantity}x ${name}` : name;
      })
      .join(", ");
  }
  if (record?.descricao) return String(record.descricao);
  if (record?.observacao) return String(record.observacao);
  if (record?.nome) return String(record.nome);
  if (method === "pix") return "Recebimento via PIX";
  if (method === "depois") return "Conta marcada para Depois";
  return "Recebimento em espécie";
}

export function extractCashRegisterEntryFields(cashRegisterDoc) {
  if (!cashRegisterHasEntries(cashRegisterDoc)) {
    return [];
  }
  const sources = [
    { field: "lancamentosEspecie", method: "especie" },
    { field: "lancamentosPix", method: "pix" },
    { field: "lancamentosDepois", method: "depois" },
  ];

  const combined = [];
  for (const { field, method } of sources) {
    const list = normalizeEntryCollection(cashRegisterDoc?.[field]);
    list.forEach((item, idx) => {
      const amount = extractRecordAmount(item);
      const historyId = String(
        item?.id || item?.vendaId || item?.codigo || `${field}_${idx}`
      );
      combined.push({
        ...item,
        __rawItem: item,
        __sourceField: field,
        __sourceIndex: idx,
        __method: method,
        __amount: amount,
        __timestamp: extractRecordTimestamp(item),
        __historyId: historyId,
        // Nomes que as telas leem: sem eles o histórico mostrava
        // R$ 0,00 e o método errado, e o pagamento de Depois pelo
        // histórico nunca abria.
        __forma: method,
        __valor: amount,
        __idHistorico: historyId,
      });
    });
  }

  return combined.sort((a, b) => b.__timestamp - a.__timestamp);
}

export function removeItemFromCollection(collection, targetItem) {
  const currentList = normalizeEntryCollection(collection);
  let newList = [];
  let removedItem = targetItem?.__rawItem || null;

  if (Array.isArray(collection)) {
    // Primeiro pelo id (estável): o índice da cópia pode estar velho
    // se outro vendedor mexeu na lista, e usar ele direto apagaria
    // o item errado. O índice só vale como último recurso, para
    // lançamentos antigos sem id.
    let targetIndex = -1;
    if (targetItem?.id) {
      targetIndex = collection.findIndex(
        (entry) => entry?.id && String(entry.id) === String(targetItem.id)
      );
    }
    if (targetIndex < 0 && targetItem?.__rawItem) {
      targetIndex = collection.findIndex(
        (entry) => entry === targetItem.__rawItem
      );
    }
    if (targetIndex < 0) {
      targetIndex =
        targetItem?.__sourceIndex != null &&
        targetItem.__sourceIndex >= 0 &&
        targetItem.__sourceIndex < collection.length
          ? targetItem.__sourceIndex
          : -1;
    }

    if (targetIndex >= 0) {
      removedItem = collection[targetIndex];
      newList = collection.filter((_, i) => i !== targetIndex);
    } else {
      newList = collection.filter(
        (entry) =>
          !(
            entry?.id &&
            targetItem?.id &&
            String(entry.id) === String(targetItem.id)
          )
      );
    }
  } else if (collection && typeof collection === "object") {
    const currentMap = { ...collection };
    const objectKey = Object.keys(currentMap).find(
      (k) =>
        k === String(targetItem?.id || "") ||
        currentMap[k] === targetItem?.__rawItem ||
        (currentMap[k]?.id &&
          targetItem?.id &&
          String(currentMap[k].id) === String(targetItem.id))
    );
    if (objectKey) {
      removedItem = currentMap[objectKey];
      delete currentMap[objectKey];
    }
    newList = currentMap;
  } else {
    newList = currentList.filter(
      (entry) =>
        !(
          entry?.id &&
          targetItem?.id &&
          String(entry.id) === String(targetItem.id)
        )
    );
  }

  return { newList, removedItem };
}
