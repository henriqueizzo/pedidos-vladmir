// Mostra as linhas de texto de um PDF como o leitor as enxerga.
const fs=require("fs");const pdfjs=require("pdfjs-dist/legacy/build/pdf.js");const P=require("../parser.js");
(async()=>{const doc=await pdfjs.getDocument({data:new Uint8Array(fs.readFileSync(process.argv[2]))}).promise;const it=[];
for(let p=1;p<=doc.numPages;p++){const tc=await (await doc.getPage(p)).getTextContent();tc.items.forEach(i=>it.push({str:i.str,x:i.transform[4],y:i.transform[5],page:p}));}
console.log("PAGINAS",doc.numPages);P.agruparLinhas(it).forEach(l=>console.log(l));})();
