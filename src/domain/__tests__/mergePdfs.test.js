/**
 * Testes de `src/domain/mergePdfs.js` — mesclagem dos PDFs mensais de
 * uma partilha por QR em um único documento.
 *
 * Os PDFs de entrada são gerados aqui mesmo com pdf-lib. A ordem das
 * páginas é conferida pelo texto de cada página: o pdf-lib grava o texto
 * desenhado como string hexadecimal (WinAnsi) dentro do stream de
 * conteúdo da página, comprimido com Flate — por isso o teste decodifica
 * o stream de cada página (zlib) e procura o hex do texto.
 */
import { inflateSync } from "zlib";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { mergePdfs } from "../mergePdfs";

async function createOnePagePdf(text) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([200, 200]);
  page.drawText(text, {
    x: 10,
    y: 100,
    size: 12,
    font: font,
    color: rgb(0, 0, 0),
  });
  return doc.save();
}

function textToHex(text) {
  return Buffer.from(text, "latin1").toString("hex").toUpperCase();
}

function pageText(doc, indicePagina) {
  const page = doc.getPage(indicePagina);
  const contents = page.node.Contents();
  const refs =
    contents && typeof contents.size === "function"
      ? Array.from({ length: contents.size() }, (_, i) => contents.get(i))
      : [contents];
  let decoded = "";
  refs.forEach((ref) => {
    const stream = doc.context.lookup(ref);
    const raw = Buffer.from(stream.getContents());
    try {
      decoded += inflateSync(raw).toString("latin1");
    } catch (e) {
      decoded += raw.toString("latin1");
    }
  });
  return decoded.toUpperCase();
}

describe("mergePdfs", () => {
  it("mescla 2 PDFs de 1 página em 1 PDF de 2 páginas, na ordem", async () => {
    const januaryPdf = await createOnePagePdf("JANEIRO");
    const februaryPdf = await createOnePagePdf("FEVEREIRO");

    const merged = await mergePdfs([januaryPdf, februaryPdf]);

    expect(merged).toBeInstanceOf(Uint8Array);
    const doc = await PDFDocument.load(merged);
    expect(doc.getPageCount()).toBe(2);
    expect(pageText(doc, 0)).toContain(textToHex("JANEIRO"));
    expect(pageText(doc, 0)).not.toContain(textToHex("FEVEREIRO"));
    expect(pageText(doc, 1)).toContain(textToHex("FEVEREIRO"));
    expect(pageText(doc, 1)).not.toContain(textToHex("JANEIRO"));
  });

  it("mesclar 1 PDF devolve 1 PDF de 1 página com o mesmo conteúdo", async () => {
    const marchPdf = await createOnePagePdf("MARCO");

    const merged = await mergePdfs([marchPdf]);

    const doc = await PDFDocument.load(merged);
    expect(doc.getPageCount()).toBe(1);
    expect(pageText(doc, 0)).toContain(textToHex("MARCO"));
  });

  it("lista vazia lança erro", async () => {
    await expect(mergePdfs([])).rejects.toThrow(
      "Nenhum PDF para mesclar: a lista de PDFs está vazia."
    );
  });

  it("PDF inválido deixa o erro do pdf-lib subir", async () => {
    const invalid = new Uint8Array([1, 2, 3, 4]);
    await expect(mergePdfs([invalid])).rejects.toThrow();
  });
});
