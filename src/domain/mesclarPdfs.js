// Mescla os PDFs mensais de uma partilha por QR em um único documento.
// Recebe os PDFs de cada mês (Uint8Array, em ordem cronológica) e devolve
// um único Uint8Array com todas as páginas copiadas na mesma ordem.
import { PDFDocument } from "pdf-lib";

export async function mesclarPdfs(listaDePdfs) {
  if (!Array.isArray(listaDePdfs) || listaDePdfs.length === 0) {
    throw new Error("Nenhum PDF para mesclar: a lista de PDFs está vazia.");
  }

  const pdfFinal = await PDFDocument.create();

  for (const pdfBytes of listaDePdfs) {
    // PDF inválido: o erro do pdf-lib sobe sem ser engolido.
    const pdfOrigem = await PDFDocument.load(pdfBytes);
    const paginas = await pdfFinal.copyPages(
      pdfOrigem,
      pdfOrigem.getPageIndices()
    );
    paginas.forEach((pagina) => pdfFinal.addPage(pagina));
  }

  return pdfFinal.save();
}
