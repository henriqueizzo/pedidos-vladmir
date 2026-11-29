/* Leitor dos PDFs de orçamento e pedido das representadas.
   - Krona: "Imagem do Orçamento" e "Imagem do Pedido" (relatório Gamatec).
   - Condor: "PEDIDO NR." / "ORÇAMENTO NR." (portal web da Condor).
   Recebe os pedaços de texto do PDF (com posição) e devolve o documento estruturado, no mesmo formato
   para as duas empresas. Usado pela página (window.KronaParser) e pelos testes em Node (module.exports). */
(function (root) {
  function num(s) {
    if (s == null) return 0;
    var n = parseFloat(String(s).replace(/\./g, "").replace(",", "."));
    return isFinite(n) ? n : 0;
  }
  function r2(n) { return Math.round(n * 100) / 100; }
  function dataISO(s) { var m = String(s || "").match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? m[3] + "-" + m[2] + "-" + m[1] : ""; }
  function cepLimpo(s) { var d = String(s || "").replace(/\D/g, ""); return d.length === 8 ? d.slice(0, 5) + "-" + d.slice(5) : String(s || "").trim(); }

  // Junta os pedaços de texto em linhas (mesma página, mesma altura), da esquerda para a direita.
  function agruparLinhas(itens) {
    var ord = itens.filter(function (i) { return i.str && i.str.trim(); }).slice().sort(function (a, b) {
      return a.page - b.page || b.y - a.y || a.x - b.x;
    });
    var linhas = [], atual = null;
    ord.forEach(function (i) {
      if (!atual || atual.page !== i.page || Math.abs(atual.y - i.y) > 2.5) {
        atual = { page: i.page, y: i.y, partes: [] };
        linhas.push(atual);
      }
      atual.partes.push(i);
    });
    return linhas.map(function (l) {
      l.partes.sort(function (a, b) { return a.x - b.x; });
      return l.partes.map(function (p) { return p.str.trim(); }).join(" ").replace(/\s+/g, " ").trim();
    });
  }

  function pega(texto, re, i) {
    var m = texto.match(re), v = m && m[i || 1] != null ? String(m[i || 1]).trim() : "";
    return /:$/.test(v) ? "" : v; // campo vazio no PDF: o que veio foi o rótulo do campo vizinho
  }
  var DEC = "(\\d[\\d.]*,\\d+)";                  // valor com vírgula decimal (aceita ponto de milhar)
  var QT = "(\\d{1,3}(?:\\.\\d{3})+|\\d+)";       // quantidade inteira, com ou sem ponto de milhar
  var QTD = "(\\d[\\d.]*(?:,\\d+)?)";             // quantidade que pode ter decimais

  /* ---------------- Krona ---------------- */
  function linhaKrona(desc) {
    var d = String(desc).toUpperCase();
    if (/ELETRODUTO|ELETR|QUADRO|CONDULETE|CAIXA DE LUZ/.test(d)) return "Elétrica";
    if (/ADESIVO|LIMPADORA|LUBRIF|FITA VEDA/.test(d)) return "Adesivos e vedação";
    if (/ESGOTO|ESG\b|CX\.?\s?SIF|SIFONAD|GRELHA|RALO|ANEL DE VEDACAO|SIFAO/.test(d)) return "Esgoto";
    if (/ROSCAVEL/.test(d)) return "Roscável";
    if (/SOLD/.test(d)) return "Soldável (água fria)";
    if (/CPVC|ULTRATERM|PEX|PPR/.test(d)) return "Água quente";
    if (/ENGATE|ESGUICHO|TORNEIRA|REGISTRO|BOIA|VALVULA|ASSENTO|MANG/.test(d)) return "Acessórios";
    return "Outros";
  }
  var RE_KRONA = new RegExp("^(\\d{3,6})\\s+(.+)\\s+" + QT + "\\s+" + QT + "\\s+" + [DEC, DEC, DEC, DEC, DEC, DEC].join("\\s+") + "$");

  function parseKrona(linhas, texto) {
    var o = { empresa: "krona", itens: [] };
    o.tipo = /Imagem do Pedido|N[º°o]\s*Pedido:/i.test(texto) ? "pedido" : "orcamento";
    var rep = texto.match(/Representante:[ \t]*(\d+)\s*-\s*(.+)/);
    o.representanteCodigo = rep ? rep[1] : "";
    o.representanteNome = rep ? rep[2].trim() : "";
    var cli = texto.match(/Cliente:[ \t]*([\d\/]+)\s*-\s*(.+?)(?:\s+N[º°o]\s*(?:Orçamento|Pedido):|\n|$)/);
    o.clienteCodigo = cli ? cli[1] : "";
    o.clienteNome = cli ? cli[2].trim() : "";
    o.numero = pega(texto, /N[º°o]\s*(?:Orçamento|Pedido):[ \t]*(\S*)/);
    o.clienteCnpj = pega(texto, /CNPJ\/CPF:[ \t]*([\d.\/-]*)/);
    o.clienteIe = pega(texto, /I\.E\.:[ \t]*(\S*)/);
    o.emissao = dataISO(pega(texto, /Emissão:[ \t]*(\d{2}\/\d{2}\/\d{4})/));
    o.endereco = pega(texto, /Endereço:[ \t]*(.*)/);
    o.cidade = pega(texto, /Cidade:[ \t]*(.*?)\s*(?:UF:|\n|$)/);
    o.uf = pega(texto, /UF:[ \t]*([A-Z]{2})\b/);
    o.cep = cepLimpo(pega(texto, /CEP:[ \t]*([\d.-]*)/));
    o.fone = pega(texto, /Fone:[ \t]*(.*?)\s*(?:Email:|\n|$)/);
    o.email = pega(texto, /Email:[ \t]*(\S*)/);
    o.condicaoPagamento = pega(texto, /Condição de Pagamento:[ \t]*(.*)/);

    o.pesoKg = num(pega(texto, /Peso:\s*([\d.,]+)/));
    o.cubagemM3 = num(pega(texto, /Cubagem:\s*([\d.,]+)/));
    o.acrescimoCondPagamento = num(pega(texto, /Acr[ée]sc\.?\s*Cond\.?\s*Pagamento:\s*R\$\s*([\d.,]+)/));
    o.valorMercadoria = num(pega(texto, /Valor Merc:\s*R\$\s*([\d.,]+)/));
    o.descontoSuframa = num(pega(texto, /Desc\.?\s*Suframa:\s*R\$\s*([\d.,]+)/));
    o.valorIpi = num(pega(texto, /Valor IPI:\s*R\$\s*([\d.,]+)/));
    o.valorIcmsRet = num(pega(texto, /Valor ICMS Ret\.?:\s*R\$\s*([\d.,]+)/));
    o.valorTotal = num(pega(texto, /Valor Total:\s*R\$\s*([\d.,]+)/));

    linhas.forEach(function (l) {
      var m = l.match(RE_KRONA);
      if (!m) return;
      o.itens.push({
        cod: m[1], desc: m[2].trim(), linha: linhaKrona(m[2]), un: "UN",
        emb: num(m[3]), qtde: num(m[4]),
        unit: num(m[5]), total: num(m[6]), ipi: num(m[7]), icmsRet: num(m[8]),
        unitImp: num(m[9]), totalImp: num(m[10])
      });
    });
    return o;
  }

  /* ---------------- Condor ---------------- */
  function linhaCondor(desc) {
    var d = String(desc).toUpperCase();
    if (/KIT/.test(d)) return "Kits de pintura";
    if (/ROLO/.test(d) && !/SUPORTE|GARFO|CABO P/.test(d)) return "Rolos";
    if (/TRINCHA|PINCEL|BROXA|BROCHA/.test(d)) return "Trinchas e pincéis";
    if (/DESEMPENADEIRA|ESPATULA|ESPÁTULA|COLHER|LIXA|RASPADOR/.test(d)) return "Ferramentas";
    if (/SUPORTE|CACAMBA|CAÇAMBA|BANDEJA|GARFO|EXTENSOR|PROLONGADOR|FITA/.test(d)) return "Acessórios de pintura";
    if (/ESCOVA|PENTE|DENTAL|CREME|FIO/.test(d)) return "Higiene e beleza";
    return "Outros";
  }
  // cod | descrição | pr. unit. líq. | quant. | UN | total líq. | CFOP | alíq. IPI | IPI | ICMS-ST | total c/ impostos | [ST em]
  var RE_CONDOR = new RegExp("^(\\d{5,8})\\s+(.+?)\\s+" + DEC + "\\s+" + QTD + "\\s+([A-Za-z]{1,5})\\s+" + DEC + "\\s+(\\d{4})\\s+" + [DEC, DEC, DEC, DEC].join("\\s+") + "(?:\\s+([A-Za-z]\\S*))?$");
  var RE_CONDOR_TOTAL = new RegExp("^" + QTD + "\\s+" + [DEC, DEC, DEC, DEC].join("\\s+") + "$");

  function parseCondor(linhas, texto) {
    var o = { empresa: "condor", itens: [] };
    var cab = texto.match(/(PEDIDO|OR[ÇC]AMENTO|COTA[ÇC][ÃA]O)\s+N[R°ºo]\.?\s*:?\s*(\d\S*)/i);
    o.tipo = cab && !/^PEDIDO/i.test(cab[1]) ? "orcamento" : "pedido";
    o.numero = cab ? cab[2] : "";
    var com = texto.match(/Comercial:[ \t]*(.*?)(?:\s+Fone:[ \t]*(.*))?(?:\n|$)/);
    o.representanteCodigo = "";
    o.representanteNome = com ? com[1].trim() : "";
    o.representanteFone = com && com[2] ? com[2].trim() : "";
    var rs = texto.match(/R\. ?Social:[ \t]*(.*?)(?:\s+CNPJ:[ \t]*(\S*).*)?(?:\n|$)/);
    var nome = rs ? rs[1].trim() : "", cod = nome.match(/\((\d+)\)\s*$/);
    o.clienteCodigo = cod ? cod[1] : "";
    o.clienteNome = cod ? nome.slice(0, cod.index).trim() : nome;
    o.clienteCnpj = rs && rs[2] ? rs[2] : pega(texto, /Informações do Cliente[\s\S]*?CNPJ:[ \t]*(\S*)/);
    o.clienteIe = pega(texto, /I\.E\.:[ \t]*(\S*)/);
    o.endereco = pega(texto, /Endere[cç]o:[ \t]*(.*?)\s*(?:I\.E\.:|\n|$)/);
    o.bairro = pega(texto, /Bairro:[ \t]*(.*?)\s*(?:CEP:|\n|$)/);
    o.cep = cepLimpo(pega(texto, /Bairro:.*?CEP:[ \t]*(\S*)/));
    o.cidade = pega(texto, /Cidade:[ \t]*(.*?)\s*(?:UF:|\n|$)/);
    o.uf = pega(texto, /UF:[ \t]*([A-Z]{2})\b/);
    o.fone = ""; o.email = "";
    o.condicaoPagamento = pega(texto, /Cond\.? ?Pagamento:[ \t]*(.*?)\s*(?:Data de Entrega:|\n|$)/);
    o.entrega = dataISO(pega(texto, /Data de Entrega:[ \t]*(\S*)/));
    o.natOperacao = pega(texto, /Nat\.? ?Opera[cç][aã]o:[ \t]*(.*?)\s*(?:Data de Emiss[aã]o:|\n|$)/).replace(/^#/, "");
    o.emissao = dataISO(pega(texto, /Data de Emiss[aã]o:[ \t]*(\S*)/));
    o.ordemCompra = pega(texto, /Ordem de Compra:[ \t]*(.*)/);
    o.observacoesPdf = pega(texto, /Observações:[ \t]*(.*)/);

    var tot = null;
    linhas.forEach(function (l) {
      var m = l.match(RE_CONDOR);
      if (m) {
        var desc = m[2].trim(), emb = desc.match(/(\d+)\s*x\s*1$/i), q = num(m[4]), ti = num(m[11]);
        o.itens.push({
          cod: m[1], desc: desc, linha: linhaCondor(desc), un: m[5].toUpperCase(),
          emb: emb ? parseInt(emb[1], 10) : 1, qtde: q,
          unit: num(m[3]), total: num(m[6]), cfop: m[7], aliqIpi: num(m[8]), ipi: num(m[9]), icmsRet: num(m[10]),
          unitImp: q ? Math.round(ti / q * 10000) / 10000 : 0, totalImp: ti, stEm: m[12] || ""
        });
        return;
      }
      var t = l.match(RE_CONDOR_TOTAL);
      if (t && o.itens.length) tot = t;
    });
    // Sem a linha de totais do rodapé, usa a soma dos itens (melhor do que guardar o documento com valor zero).
    function somaItens(c) { return r2(o.itens.reduce(function (t, i) { return t + (i[c] || 0); }, 0)); }
    o.valorMercadoria = tot ? num(tot[2]) : somaItens("total");
    o.valorIpi = tot ? num(tot[3]) : somaItens("ipi");
    o.valorIcmsRet = tot ? num(tot[4]) : somaItens("icmsRet");
    o.valorTotal = tot ? num(tot[5]) : somaItens("totalImp");
    o.totalDoRodape = !!tot;
    o.acrescimoCondPagamento = 0; o.descontoSuframa = 0;
    o.pesoKg = num(pega(texto, /Peso Bruto:\s*([\d.,]+)/));
    o.cubagemM3 = num(pega(texto, /Volume\(m.\):\s*([\d.,]+)/));
    return o;
  }

  /* ---------------- comum ---------------- */
  function qualEmpresa(texto) {
    if (/Gamatec|Krona Tubos/i.test(texto)) return "krona";
    if (/CONDOR/i.test(texto) && /Cod\s*\n?\s*Condor|Informações do Fornecedor|N[R°ºo]\.?\s*:/i.test(texto)) return "condor";
    return "";
  }
  function parseDocumento(linhas) {
    var texto = linhas.join("\n"), emp = qualEmpresa(texto);
    if (!emp) return { empresa: "", tipo: "", numero: "", itens: [] };
    var o = emp === "krona" ? parseKrona(linhas, texto) : parseCondor(linhas, texto);
    var somaMerc = 0, somaImp = 0, qt = 0;
    o.itens.forEach(function (i) { somaMerc += i.total; somaImp += i.totalImp; qt += i.qtde; });
    o.qtdItens = o.itens.length;
    o.qtdPecas = r2(qt);
    o.somaItensMercadoria = r2(somaMerc);
    o.somaItensComImposto = r2(somaImp);
    // Conferência: a soma dos itens precisa bater com o total do rodapé (tolerância de centavos por arredondamento).
    o.conferido = o.totalDoRodape !== false && o.valorTotal > 0 && Math.abs(somaImp - o.valorTotal) <= Math.max(0.5, o.itens.length * 0.01);
    return o;
  }

  var api = { num: num, agruparLinhas: agruparLinhas, parseDocumento: parseDocumento, parseOrcamento: parseDocumento,
              linhaDeProduto: linhaKrona, linhaKrona: linhaKrona, linhaCondor: linhaCondor };
  root.KronaParser = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
