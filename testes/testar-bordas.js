// Casos de borda do leitor (linhas montadas à mão, sem PDF).
const P = require("../parser.js");
let falhas = 0;
function confere(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log((ok ? "ok   " : "FALHA") + " " + nome + (ok ? "" : " -> " + JSON.stringify(obtido) + " (esperado " + JSON.stringify(esperado) + ")"));
}
const k = ["Krona Tubos e Conexões LTDA.", "Imagem do Pedido", "Cliente: 1/01-ACME LTDA Nº Pedido: P1",
  "CNPJ/CPF: 11.222.333/0001-81 I.E.: Emissão: 28/10/2026", "Cidade: UF: SP", "Fone: Email:", "Condição de Pagamento:",
  "0455 TE SOLD - 25MM 50 1.000 0,688 688,00 0,00 14,60 0,834 702,60", "Valor Total: R$ 702,60"];
let o = P.parseDocumento(k);
confere("krona: quantidade 1.000", [o.itens.length, o.itens[0] && o.itens[0].qtde], [1, 1000]);
confere("krona: campos vazios não pegam o rótulo vizinho", [o.clienteIe, o.cidade, o.email, o.fone, o.condicaoPagamento], ["", "", "", "", ""]);
confere("krona: emissão, UF, tipo, número", [o.emissao, o.uf, o.tipo, o.numero], ["2026-10-28", "SP", "pedido", "P1"]);
confere("krona: conferido", o.conferido, true);

const c = ["ORÇAMENTO NR. 123", "Informações do Fornecedor", "CONDOR PINCEIS FILIAL SBS 09.217.430/0003-04",
  "R. Social: EMPRESA TESTE LTDA (000001) CNPJ: 11.222.333/0001-81 Fone 1", "Cidade: UF: SP",
  "Nat.Operacao: #VENDA Data de Emissao: 19/10/2026",
  "973697 2070 DESEMPENADEIRA 0,3MM 2x1 199,7243 1.000 CART 399,45 6102 5,20 20,77 0,00 420,22",
  "973393 962 ROLO DE LA 12x1 155,2396 1,5 Pc 155,24 6102 0,00 0,00 0,00 155,24 GNRE"];
o = P.parseDocumento(c);
confere("condor: orçamento sem dois-pontos", [o.empresa, o.tipo, o.numero], ["condor", "orcamento", "123"]);
confere("condor: razão social com texto depois do CNPJ", [o.clienteNome, o.clienteCodigo, o.clienteCnpj], ["EMPRESA TESTE LTDA", "000001", "11.222.333/0001-81"]);
confere("condor: cidade vazia", o.cidade, "");
confere("condor: itens com milhar, unidade longa, decimal e sem 'ST em'", o.itens.map((i) => [i.qtde, i.un, i.stEm]), [[1000, "CART", ""], [1.5, "PC", "GNRE"]]);
confere("condor: sem rodapé usa a soma dos itens e marca para conferir", [o.valorTotal, o.conferido], [575.46, false]);
c.push("1.046 5.577,77 79,30 125,52 5.782,59");
o = P.parseDocumento(c);
confere("condor: rodapé com quantidade 1.046", [o.valorMercadoria, o.valorTotal], [5577.77, 5782.59]);
confere("arquivo de outra origem é recusado", P.parseDocumento(["Nota fiscal qualquer", "Total 10,00"]).empresa, "");
process.exit(falhas ? 1 : 0);
