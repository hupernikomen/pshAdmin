/**
 * Testes de `src/domain/mesclarPdfs.js` — mesclagem dos PDFs mensais de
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
import { mesclarPdfs } from "../mesclarPdfs";

async function criarPdfDeUmaPagina(texto) {
  const doc = await PDFDocument.create();
  const fonte = await doc.embedFont(StandardFonts.Helvetica);
  const pagina = doc.addPage([200, 200]);
  pagina.drawText(texto, {
    x: 10,
    y: 100,
    size: 12,
    font: fonte,
    color: rgb(0, 0, 0),
  });
  return doc.save();
}

function textoEmHex(texto) {
  return Buffer.from(texto, "latin1").toString("hex").toUpperCase();
}

function textoDaPagina(doc, indicePagina) {
  const pagina = doc.getPage(indicePagina);
  const conteudos = pagina.node.Contents();
  const refs =
    conteudos && typeof conteudos.size === "function"
      ? Array.from({ length: conteudos.size() }, (_, i) => conteudos.get(i))
      : [conteudos];
  let decodificado = "";
  refs.forEach((ref) => {
    const stream = doc.context.lookup(ref);
    const bruto = Buffer.from(stream.getContents());
    try {
      decodificado += inflateSync(bruto).toString("latin1");
    } catch (e) {
      decodificado += bruto.toString("latin1");
    }
  });
  return decodificado.toUpperCase();
}

describe("mesclarPdfs", () => {
  it("mescla 2 PDFs de 1 página em 1 PDF de 2 páginas, na ordem", async () => {
    const pdfJaneiro = await criarPdfDeUmaPagina("JANEIRO");
    const pdfFevereiro = await criarPdfDeUmaPagina("FEVEREIRO");

    const mesclado = await mesclarPdfs([pdfJaneiro, pdfFevereiro]);

    expect(mesclado).toBeInstanceOf(Uint8Array);
    const doc = await PDFDocument.load(mesclado);
    expect(doc.getPageCount()).toBe(2);
    expect(textoDaPagina(doc, 0)).toContain(textoEmHex("JANEIRO"));
    expect(textoDaPagina(doc, 0)).not.toContain(textoEmHex("FEVEREIRO"));
    expect(textoDaPagina(doc, 1)).toContain(textoEmHex("FEVEREIRO"));
    expect(textoDaPagina(doc, 1)).not.toContain(textoEmHex("JANEIRO"));
  });

  it("mesclar 1 PDF devolve 1 PDF de 1 página com o mesmo conteúdo", async () => {
    const pdfMarço = await criarPdfDeUmaPagina("MARCO");

    const mesclado = await mesclarPdfs([pdfMarço]);

    const doc = await PDFDocument.load(mesclado);
    expect(doc.getPageCount()).toBe(1);
    expect(textoDaPagina(doc, 0)).toContain(textoEmHex("MARCO"));
  });

  it("lista vazia lança erro", async () => {
    await expect(mesclarPdfs([])).rejects.toThrow(
      "Nenhum PDF para mesclar: a lista de PDFs está vazia."
    );
  });

  it("PDF inválido deixa o erro do pdf-lib subir", async () => {
    const invalido = new Uint8Array([1, 2, 3, 4]);
    await expect(mesclarPdfs([invalido])).rejects.toThrow();
  });
});
