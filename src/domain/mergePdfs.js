// Mescla os PDFs mensais de uma partilha por QR em um único documento.
// Recebe os PDFs de cada mês (Uint8Array, em ordem cronológica) e devolve
// um único Uint8Array com todas as páginas copiadas na mesma ordem.
import { PDFDocument } from "pdf-lib";

export async function mergePdfs(pdfList) {
  if (!Array.isArray(pdfList) || pdfList.length === 0) {
    throw new Error("Nenhum PDF para mesclar: a lista de PDFs está vazia.");
  }

  const finalPdf = await PDFDocument.create();

  for (const pdfBytes of pdfList) {
    // PDF inválido: o erro do pdf-lib sobe sem ser engolido.
    const sourcePdf = await PDFDocument.load(pdfBytes);
    const pages = await finalPdf.copyPages(
      sourcePdf,
      sourcePdf.getPageIndices()
    );
    pages.forEach((page) => finalPdf.addPage(page));
  }

  return finalPdf.save();
}
