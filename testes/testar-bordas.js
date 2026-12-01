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

// Viqua: descrição em 1 linha (junto do código), em 2 (acima e abaixo) e em 3 (acima, junto e abaixo).
const v = ["Número orçamento 3372/0200", "DADOS DO PEDIDO", "Data de emissão 02/12/2026 Cidade COTIA",
  "Cliente 00000001 - ACME FERRAGENS LTDA Condição de pagto 20232 - 026 - 28/35/42 DD", "CNPJ 11.222.333/0001-81 Ordem de compra",
  "Endereco, Bairro AV BRASIL, 611, CENTRO Tipo pedido", "Telefone Lista de preço V92 - 2092 MATCON_VR_SP",
  "ITENS", "Preço Preço", "Imagem Produto Descrição Qtde Preço Total % IPI % ST Total", "Un. Final",
  "4070001 TORNEIRA JARDIM 1/2 10 5,00 50,00 0,00 0,00 5,00 50,00",
  "BOBINA MANGUEIRA ULTRAFORTE", "4070103 1.000 2,00 2.000,00 5,00 10,00 2,30 2.300,00", "AZUL 1/2 X 200M",
  "REGISTRO ESFERA", "4070200 SOLDAVEL COM UNIAO 2 10,00 20,00 0,00 0,00 10,00 20,00", "25MM BRANCO",
  "OBSERVAÇÕES", "Preços finais sujeitos a alteração em virtude da tributação vigente na data do faturamento.",
  "CEP 06727-185 Cidade-UF COTIA - SP Referência", "TRANSPORTE TOTAIS", "Tipo de frete CIF Valor Produtos 2.070,00",
  "Valor IPI 100,00", "Valor ST 200,00", "Valor Total 2.370,00", "Razão social Krona Matriz",
  "Representante 000001 - FULANA DE TAL", "Emitido em 02/12/2026, 09:47. FULANA DE TAL Página 1 de 1 Mercanet"];
// Alturas como no PDF real: cada produto ocupa uma faixa alta (tem foto) e a descrição fica a poucos pontos do código.
const alturas = { 11: 500, 12: 416, 13: 410, 14: 404, 15: 326, 16: 320, 17: 314 };
v.geo = v.map((_, i) => ({ page: 1, y: alturas[i] != null ? alturas[i] : 800 - i * 12 - (i > 17 ? 400 : 0) }));
o = P.parseDocumento(v);
confere("viqua: empresa, título de orçamento e número", [o.empresa, o.tipo, o.numero], ["viqua", "orcamento", "3372/0200"]);
confere("viqua: descrições em 1, 2 e 3 linhas", o.itens.map((i) => i.desc), ["TORNEIRA JARDIM 1/2", "BOBINA MANGUEIRA ULTRAFORTE AZUL 1/2 X 200M", "REGISTRO ESFERA SOLDAVEL COM UNIAO 25MM BRANCO"]);
confere("viqua: quantidade 1.000 e impostos pela diferença", [o.itens[1].qtde, o.itens[1].ipi, o.itens[1].icmsRet, o.itens[1].aliqSt], [1000, 100, 200, 10]);
confere("viqua: linhas de produto", o.itens.map((i) => i.linha), ["Torneiras", "Mangueiras e jardim", "Registros e válvulas"]);
confere("viqua: cliente, endereço com vírgula, bairro, telefone vazio", [o.clienteNome, o.clienteCodigo, o.endereco, o.bairro, o.fone, o.ordemCompra], ["ACME FERRAGENS LTDA", "00000001", "AV BRASIL, 611", "CENTRO", "", ""]);
confere("viqua: cidade, UF, CEP, frete, representante", [o.cidade, o.uf, o.cep, o.frete, o.representanteNome], ["COTIA", "SP", "06727-185", "CIF", "FULANA DE TAL"]);
confere("viqua: totais e conferido", [o.valorMercadoria, o.valorIpi, o.valorIcmsRet, o.valorTotal, o.conferido], [2070, 100, 200, 2370, true]);
confere("arquivo de outra origem é recusado", P.parseDocumento(["Nota fiscal qualquer", "Total 10,00"]).empresa, "");
process.exit(falhas ? 1 : 0);
