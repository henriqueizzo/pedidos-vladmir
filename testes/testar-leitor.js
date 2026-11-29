// Lê PDFs com o mesmo leitor da página e grava o resultado em JSON.
// Uso: node testar-leitor.js "<pdf>" [saida.json]
const fs = require("fs"), path = require("path");
const pdfjs = require("pdfjs-dist/legacy/build/pdf.js");
const P = require("../parser.js");
(async () => {
  const arq = process.argv[2];
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(arq)) }).promise;
  const itens = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    tc.items.forEach((i) => itens.push({ str: i.str, x: i.transform[4], y: i.transform[5], page: p }));
  }
  const o = P.parseDocumento(P.agruparLinhas(itens));
  const { itens: its, ...cab } = o;
  console.log(JSON.stringify(cab));
  console.log("primeiro:", JSON.stringify(its[0]), "\nultimo:", JSON.stringify(its[its.length - 1]));
  const porLinha = {};
  its.forEach((i) => (porLinha[i.linha] = Math.round(((porLinha[i.linha] || 0) + i.totalImp) * 100) / 100));
  console.log(JSON.stringify(porLinha));
  if (process.argv[3]) { o.arquivoNome = path.basename(arq); fs.writeFileSync(process.argv[3], JSON.stringify(o)); }
})();
