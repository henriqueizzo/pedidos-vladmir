(function(){
"use strict";
var PDFJS_CDN = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
var EMP = { krona:{ nome:"Krona", longo:"Krona Tubos e Conexões" }, condor:{ nome:"Condor", longo:"Condor Pincéis" },
            viqua:{ nome:"Viqua", longo:"Viqua (Grupo Krona)" } };
var EMPS = ["krona","condor","viqua"];
var TIPO = { orcamento:"Orçamento", pedido:"Pedido" };
var PROD = !!window.APP_AUTH; // site próprio (login com usuário e senha); sem isso, roda dentro do Artifact
var PDFJS = PROD ? "vendor/" : PDFJS_CDN; // no site próprio o leitor de PDF vem junto com o site
var MSG_ENTRAR = PROD ? "Entre com seu usuário e senha para continuar." : "Abra o sistema conectado na conta Claude para continuar.";
var S = { docs:[], cfg:{}, carregando:true, semBanco:false, lento:false, db:null, assets:null, downloads:null, sujo:false, confirmaExcluir:false,
          busca:"", empresa:"todas", periodo:"tudo", de:"", ate:"", ordem:"recentes", dia:"", parado:0, rasc:{}, rascCom:{}, confirmaEm:0 };
try { var g = JSON.parse(localStorage.getItem("filtros") || "{}");
  if (g.empresa === "todas" || EMP[g.empresa]) S.empresa = g.empresa;
  if (typeof g.ordem === "string") S.ordem = g.ordem; } catch(e){}
function guardar(){ try { localStorage.setItem("filtros", JSON.stringify({ empresa:S.empresa, ordem:S.ordem })); } catch(e){} }

/* ---------- utilidades ---------- */
function el(tag, props){
  var e = document.createElement(tag), k, v;
  if (props) for (k in props){ v = props[k];
    if (v == null || v === false) continue;
    if (k === "class") e.className = v; else if (k === "text") e.textContent = v;
    else if (k.slice(0,2) === "on") e.addEventListener(k.slice(2), v);
    else if (k === "value") e.value = v; else e.setAttribute(k, v === true ? "" : v); }
  for (var i = 2; i < arguments.length; i++) junta(e, arguments[i]);
  return e;
}
function junta(e, c){ if (c == null || c === false) return; if (Array.isArray(c)) { c.forEach(function(x){ junta(e,x); }); return; }
  e.appendChild(c.nodeType ? c : document.createTextNode(String(c))); }
var fBRL = new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});
var fNum = new Intl.NumberFormat("pt-BR",{maximumFractionDigits:2});
function brl(n){ return fBRL.format(n || 0); }
function brlCurto(n){ n = n || 0; if (n >= 1e6) return "R$ " + fNum.format(Math.round(n/1e4)/100) + " mi"; if (n >= 1000) return "R$ " + fNum.format(Math.round(n/100)/10) + " mil"; return "R$ " + fNum.format(Math.round(n)); }
function dec(n, c){ return (n || 0).toLocaleString("pt-BR",{minimumFractionDigits:c,maximumFractionDigits:c}); }
function pct(n){ return (n || 0).toLocaleString("pt-BR",{maximumFractionDigits:1}) + "%"; }
function p2(n){ return String(n).padStart(2,"0"); }
function isoDe(d){ return d.getFullYear() + "-" + p2(d.getMonth()+1) + "-" + p2(d.getDate()); }
function hojeISO(){ return isoDe(new Date()); }
function diasDesde(iso){ if (!iso) return 0; var q = String(iso).slice(0,10).split("-"), h = new Date(); var n = Math.round((new Date(h.getFullYear(), h.getMonth(), h.getDate()) - new Date(+q[0], +q[1]-1, +q[2])) / 864e5); return isFinite(n) ? n : 0; }
function dataBR(iso){ if (!iso) return "—"; var p = String(iso).slice(0,10).split("-"); return p.length === 3 ? p[2]+"/"+p[1]+"/"+p[0] : String(iso); }
function idDe(s){ return String(s).replace(/[^A-Za-z0-9-]/g,"-"); }
function sem(s){ return String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase(); }
var MESES = ["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];
var MESES_L = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
function mesRot(ym){ var p = ym.split("-"); return MESES[+p[1]-1] + "/" + p[0].slice(2); }
function mesLongo(ym){ var p = ym.split("-"); return MESES_L[+p[1]-1] + " de " + p[0]; }
function maiuscula(t){ return t.charAt(0).toUpperCase() + t.slice(1); }
function plural(n, um, varios){ return n + " " + (n === 1 ? um : varios); }
var tToast;
function toast(msg){ var t = document.getElementById("toast"); t.textContent = msg; t.hidden = false; clearTimeout(tToast); tToast = setTimeout(function(){ t.hidden = true; }, 3800); }
function etiqueta(emp){ return el("span",{class:"emp e-"+emp, text:EMP[emp].nome}); }
function ponto(emp){ return el("i",{class:"ponto e-"+emp}); }
function soma(lista, campo){ return lista.reduce(function(t,o){ return t + (+o[campo] || 0); }, 0); }
function chaveCliente(o){ var d = String(o.clienteCnpj||"").replace(/\D/g,""); return d || idDe(sem(o.clienteNome || "sem-nome")); }
function norm(d, id){ var o = Object.assign({}, d); o.id = id; if (!EMP[o.empresa]) o.empresa = "krona"; if (!TIPO[o.tipo]) o.tipo = "orcamento"; return o; }

/* ---------- período ---------- */
function fimMes(y, m){ return y + "-" + p2(m) + "-" + p2(new Date(y, m, 0).getDate()); }
function intervalo(){
  var h = hojeISO(), p = S.periodo, y = +h.slice(0,4), m = +h.slice(5,7), q;
  if (p === "hoje") return [h, h];
  if (p === "ontem"){ var on = new Date(); on.setDate(on.getDate() - 1); return [isoDe(on), isoDe(on)]; }
  if (p === "dia") return S.dia ? [S.dia, S.dia] : ["", ""];
  if (p === "mes") return [h.slice(0,8) + "01", fimMes(y, m)];
  if (p === "mesPassado"){ var d = new Date(y, m-2, 1); return [isoDe(d), fimMes(d.getFullYear(), d.getMonth()+1)]; }
  if (p === "90") return [isoDe(new Date(Date.now() - 90*864e5)), ""];
  if (p === "ano") return [y + "-01-01", y + "-12-31"];
  if (p.indexOf("a-") === 0) return [p.slice(2) + "-01-01", p.slice(2) + "-12-31"];
  if (p.indexOf("m-") === 0){ q = p.slice(2).split("-"); return [p.slice(2) + "-01", fimMes(+q[0], +q[1])]; }
  if (p === "datas") return [S.de || "", S.ate || ""];
  return ["",""];
}
function rotuloPeriodo(){
  var p = S.periodo, i = intervalo();
  if (p === "hoje") return "hoje, " + dataBR(i[0]); if (p === "ontem") return "ontem, " + dataBR(i[0]);
  if (p === "dia") return S.dia ? "dia " + dataBR(S.dia) : "escolha o dia";
  if (p === "tudo") return "todo o período"; if (p === "mes") return "este mês"; if (p === "mesPassado") return "mês passado";
  if (p === "90") return "últimos 90 dias"; if (p === "ano") return "este ano"; if (p.indexOf("a-") === 0) return p.slice(2);
  if (p.indexOf("m-") === 0) return mesLongo(p.slice(2));
  return i[0] && i[1] ? dataBR(i[0]) + " a " + dataBR(i[1]) : i[0] ? "desde " + dataBR(i[0]) : i[1] ? "até " + dataBR(i[1]) : "todo o período";
}
function diasNoPeriodo(){ var i = intervalo(); if (!i[0] || !i[1]) return 9999; return Math.round((new Date(i[1]) - new Date(i[0])) / 864e5) + 1; }
var SEMANA = ["domingo","segunda-feira","terça-feira","quarta-feira","quinta-feira","sexta-feira","sábado"];
function diaLongo(iso){ var q = iso.split("-"), d = new Date(+q[0], +q[1]-1, +q[2]); return dataBR(iso) + " · " + SEMANA[d.getDay()]; }
function filtra(comBusca){
  var i = intervalo(), q = comBusca ? sem(S.busca).trim() : "";
  return S.docs.filter(function(o){
    if (S.empresa !== "todas" && o.empresa !== S.empresa) return false;
    var e = String(o.emissao || "");
    if ((i[0] || i[1]) && !e) return false;
    if (i[0] && e < i[0]) return false; if (i[1] && e > i[1]) return false;
    if (!q) return true;
    if (sem([o.numero,String(o.numero||"").replace(/[^A-Za-z0-9]/g,""),o.clienteNome,o.clienteCodigo,o.clienteCnpj,o.cidade,o.uf,EMP[o.empresa].nome].join(" ")).indexOf(q) >= 0) return true;
    return (o.itens||[]).some(function(it){ return sem(it.cod+" "+it.desc).indexOf(q) >= 0; });
  });
}
function ordena(l){
  var o = S.ordem;
  return l.slice().sort(function(a,b){
    if (o === "valor") return (b.valorTotal||0) - (a.valorTotal||0);
    if (o === "cliente") return String(a.clienteNome||"").localeCompare(String(b.clienteNome||""), "pt-BR");
    var c = String(b.emissao||"").localeCompare(String(a.emissao||"")) || String(b.numero).localeCompare(String(a.numero));
    return o === "antigos" ? -c : c;
  });
}

/* ---------- banco ---------- */
function erroSalvar(e){ console.error(e);
  toast(e && e.code === "invalid_argument" ? "Não consegui salvar: esta conta só pode ver, ou o documento foi excluído em outro aparelho." : e && e.code === "quota_exceeded" ? "O espaço do sistema está cheio. Avise o Henrique." : "Não consegui salvar agora. Tente de novo."); }
function salvar(id, campos){
  if (!S.db) { toast(MSG_ENTRAR); return Promise.resolve(false); }
  campos.atualizadoEm = new Date().toISOString();
  return S.db.doc("documentos/"+id).update(campos).then(function(){ return true; }, function(e){ erroSalvar(e); return false; });
}
function iniciar(){
  var esperar = setTimeout(function(){ if (S.carregando){ S.lento = true; render(); } }, 10000);
  function semBanco(){ clearTimeout(esperar); S.carregando = false; S.semBanco = true; render(); }
  if (!window.claude || !window.claude.use){ semBanco(); return; }
  window.claude.use("assets").then(function(a){ S.assets = a; }, function(){});
  window.claude.use("downloads").then(function(d){ S.downloads = d; if (rota().nome === "indicadores") pedirRender(); }, function(){});
  window.claude.use("db").then(function(db){
    if (!db){ semBanco(); return; }
    S.db = db;
    db.collection("documentos").onSnapshot(function(snap){
      S.docs = snap.docs.map(function(d){ return norm(d.data(), d.id); });
      if (!snap.metadata.fromCache){ clearTimeout(esperar); S.lento = false; S.carregando = false; }
      else if (snap.docs.length) S.carregando = false;
      pedirRender();
    }, function(e){ console.error(e); semBanco(); });
    db.doc("config/geral").onSnapshot(function(d){ S.cfg = d.exists ? Object.assign({}, d.data()) : {}; pedirRender(); }, function(){});
  }, semBanco);
}
function editando(){ var a = document.activeElement; return !!a && document.getElementById("app").contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.getAttribute("data-livre") !== "1"; }
function pedirRender(){ if (editando()) S.sujo = true; else render(); }
document.addEventListener("focusout", function(){ if (S.sujo) setTimeout(function(){ if (S.sujo && !editando()){ S.sujo = false; render(); } }, 300); });

/* ---------- rotas ---------- */
function rota(){ var h = (location.hash || "#inicio").slice(1);
  if (h.indexOf("d-") === 0) return { nome:"detalhe", id:h.slice(2) };
  if (h.indexOf("c-") === 0) return { nome:"cliente", id:h.slice(2) };
  if (h === "orcamentos") h = "pedidos";
  return { nome: ["inicio","pedidos","clientes","indicadores"].indexOf(h) >= 0 ? h : "inicio" }; }
window.addEventListener("hashchange", function(){ S.confirmaExcluir = false; S.sujo = false; render(); window.scrollTo(0,0); });

function render(){
  var r = rota(), app = document.getElementById("app"), aba = r.nome;
  if (r.nome === "detalhe") aba = "pedidos";
  if (r.nome === "cliente") aba = "clientes";
  document.querySelectorAll("[data-aba]").forEach(function(a){ if (a.getAttribute("data-aba") === aba) a.setAttribute("aria-current","page"); else a.removeAttribute("aria-current"); });
  var foco = document.activeElement && document.activeElement.id === "busca";
  app.textContent = "";
  if (S.semBanco) junta(app, el("div",{class:"faixa-aviso", text: PROD ? "Não consegui conectar ao banco de dados. Confira a internet e recarregue a página." : "Para ver e salvar os pedidos, abra este link conectado na conta Claude que tem acesso ao sistema."}));
  if (S.lento) junta(app, el("div",{class:"faixa-aviso", text:"A internet está lenta. Os dados podem demorar a aparecer ou estar desatualizados."}));
  if (S.carregando){ junta(app, el("p",{class:"nota", text:"Carregando pedidos…"})); return; }
  junta(app, r.nome === "detalhe" ? telaDetalhe(r.id) : r.nome === "cliente" ? telaCliente(r.id) : r.nome === "pedidos" ? telaLista()
    : r.nome === "clientes" ? telaClientes() : r.nome === "indicadores" ? telaIndicadores() : telaInicio());
  if (PROD) junta(app, el("div",{class:"rodape-conta"}, el("span",{class:"nota"}, "Conectado como ", el("strong",{text:window.APP_AUTH.email() || "usuário"})),
    el("span",{class:"chips"}, el("button",{class:"chip", type:"button", text:"Trocar senha", onclick:function(){ window.APP_AUTH.trocarSenha(); }}),
      el("button",{class:"chip", type:"button", text:"Sair", onclick:function(){ window.APP_AUTH.sair(); }}))));
  if (foco){ var b = document.getElementById("busca"); if (b){ b.focus(); try { b.setSelectionRange(b.value.length, b.value.length); } catch(e){} } }
}

function vazio(){ return el("div",{class:"vazio"},
  el("strong",{text:"Nenhum pedido guardado ainda"}),
  el("span",{text:"Envie aqui os PDFs de pedidos e orçamentos da Krona, da Condor e da Viqua. Pode escolher vários arquivos de uma vez: o sistema lê cada um, separa por empresa e deixa tudo guardado por data."}),
  el("button",{class:"btn", type:"button", onclick:abrirImportar, text:"Importar PDFs"})); }

function cartao(o){
  return el("a",{class:"cartao", href:"#d-"+o.id},
    el("span",{class:"l1"}, etiqueta(o.empresa), el("span",{class:"numero num", text:"Nº " + (o.numero || "—")})),
    el("span",{class:"total num", text:brl(o.valorTotal)}),
    el("span",{class:"cliente", text:o.clienteNome || "Cliente não identificado"}),
    el("span",{class:"meta num"}, el("b",{text:dataBR(o.emissao)}), [o.cidade && (o.cidade + (o.uf ? "/"+o.uf : "")), plural(o.qtdItens||0, "item", "itens")].filter(Boolean).map(function(t){ return " · " + t; }).join("")));
}
function kpi(rot, valor, apoio, partes){
  return el("div",{class:"kpi"}, el("div",{class:"rotulo", text:rot}), el("div",{class:"valor num", text:valor}), apoio ? el("div",{class:"apoio", text:apoio}) : null,
    partes ? el("div",{class:"partes"}, partes.map(function(p){ return el("div",null, el("span",null, ponto(p.emp), EMP[p.emp].nome), el("strong",{class:"num", text:p.texto})); })) : null);
}
function partesEmp(lista, campo){ return S.empresa !== "todas" || !lista.length ? null : EMPS.map(function(e){ return { emp:e, texto:brlCurto(soma(lista.filter(function(o){ return o.empresa === e; }), campo || "valorTotal")) }; }); }
function partesEmpTodas(lista){ return EMPS.map(function(e){ return { emp:e, texto:brlCurto(soma(lista.filter(function(o){ return o.empresa === e; }), "valorTotal")) }; }); }

/* ---------- filtros (empresa, período, busca) ---------- */
function mudaDia(passo){ var q = (S.dia || hojeISO()).split("-"), d = new Date(+q[0], +q[1]-1, +q[2]); d.setDate(d.getDate() + passo); S.dia = isoDe(d); render(); }
function barraFiltros(op){
  op = op || {};
  function chipEmp(v, t){ return el("button",{class:"chip", type:"button", "aria-pressed":String(S.empresa===v), onclick:function(){ S.empresa = v; guardar(); render(); }}, EMP[v] ? ponto(v) : null, t); }
  var anos = {}, mesesD = {};
  S.docs.forEach(function(o){ var e = String(o.emissao||""); if (e.length >= 7){ anos[e.slice(0,4)] = 1; mesesD[e.slice(0,7)] = 1; } });
  function opt(v, t){ return el("option",{value:v, selected: S.periodo === v ? true : null, text:t}); }
  var selP = el("select",{class:"sel", id:"periodo", "aria-label":"Período", onchange:function(e){ S.periodo = e.target.value; if (S.periodo === "dia" && !S.dia) S.dia = hojeISO(); render(); }},
    opt("tudo","Todo o período"), opt("hoje","Hoje"), opt("ontem","Ontem"), opt("dia","Escolher um dia…"), opt("mes","Este mês"), opt("mesPassado","Mês passado"), opt("90","Últimos 90 dias"), opt("ano","Este ano"),
    el("optgroup",{label:"Por ano"}, Object.keys(anos).sort().reverse().map(function(a){ return opt("a-"+a, a); })),
    el("optgroup",{label:"Por mês"}, Object.keys(mesesD).sort().reverse().slice(0,36).map(function(m){ return opt("m-"+m, maiuscula(mesLongo(m))); })),
    opt("datas","Entre duas datas…"));
  selP.value = S.periodo;
  var datas = S.periodo === "dia" ? el("div",{class:"linha"},
    el("label",{class:"rot-campo", for:"dataDia", text:"Dia"}), el("input",{class:"data", id:"dataDia", type:"date", "data-livre":"1", value:S.dia, onchange:function(e){ S.dia = e.target.value; render(); }}),
    el("button",{class:"chip", type:"button", text:"‹ Dia anterior", onclick:function(){ mudaDia(-1); }}), el("button",{class:"chip", type:"button", text:"Dia seguinte ›", onclick:function(){ mudaDia(1); }}))
    : S.periodo === "datas" ? el("div",{class:"linha"},
    el("label",{class:"rot-campo", for:"dataDe", text:"De"}), el("input",{class:"data", id:"dataDe", type:"date", "data-livre":"1", value:S.de, onchange:function(e){ S.de = e.target.value; render(); }}),
    el("label",{class:"rot-campo", for:"dataAte", text:"Até"}), el("input",{class:"data", id:"dataAte", type:"date", "data-livre":"1", value:S.ate, onchange:function(e){ S.ate = e.target.value; render(); }})) : null;
  var busca = op.busca ? el("div",{class:"linha"},
    el("input",{class:"busca", id:"busca", type:"search", "data-livre":"1", placeholder:"Buscar cliente, número, cidade ou produto", "aria-label":"Buscar", value:S.busca,
      oninput:function(e){ S.busca = e.target.value; var a = document.getElementById("lista"); if (a) a.replaceWith(op.lista()); }}),
    el("select",{class:"sel", id:"ordem", "aria-label":"Ordenar por", onchange:function(e){ S.ordem = e.target.value; guardar(); render(); }},
      [["recentes","Mais recentes primeiro"],["antigos","Mais antigos primeiro"],["valor","Maior valor"],["cliente","Cliente (A–Z)"]].map(function(x){ return el("option",{value:x[0], selected: S.ordem === x[0] ? true : null, text:x[1]}); }))) : null;
  return el("div",{class:"filtros"},
    el("div",{class:"linha"}, el("div",{class:"chips", role:"group", "aria-label":"Empresa"}, chipEmp("todas","Todas"), EMPS.map(function(e){ return chipEmp(e, EMP[e].nome); })), selP),
    datas, busca);
}

/* ---------- Início ---------- */
function telaInicio(){
  if (!S.docs.length) return [vazio()];
  var h = hojeISO(), mes = h.slice(0,7), ano = h.slice(0,4);
  function em(pre){ return S.docs.filter(function(o){ return String(o.emissao||"").indexOf(pre) === 0; }); }
  function tile(rot, l){ return kpi(rot, brl(soma(l,"valorTotal")), plural(l.length,"pedido","pedidos"), l.length ? partesEmpTodas(l) : null); }
  var anos = {}; S.docs.forEach(function(o){ var a = String(o.emissao||"").slice(0,4); if (a.length === 4) anos[a] = 1; });
  var linhasAno = Object.keys(anos).sort().reverse().map(function(a){
    var l = em(a);
    function vai(ev){ ev.preventDefault(); S.periodo = "a-" + a; S.empresa = "todas"; guardar(); if (location.hash === "#pedidos") render(); else location.hash = "#pedidos"; }
    return el("tr",null, el("td",{class:"forte", text:a}),
      el("td",{class:"forte"}, el("a",{href:"#pedidos", onclick:vai, text:brlCurto(soma(l,"valorTotal"))})),
      EMPS.map(function(e){ return el("td",{text:brlCurto(soma(l.filter(function(x){ return x.empresa===e; }),"valorTotal"))}); }),
      el("td",{text:String(l.length)}));
  });
  var ult = S.docs.slice().sort(function(a,b){ return String(b.emissao||"").localeCompare(String(a.emissao||"")); }).slice(0,6);
  var parados = porCliente(S.docs).filter(function(c){ return c.ultimo && c.dias >= 60; }); // já vem do maior valor para o menor
  return [
    el("div",{class:"kpis"},
      tile("Hoje · " + dataBR(h).slice(0,5), em(h)),
      tile(maiuscula(MESES_L[+mes.slice(5)-1]) + " de " + ano, em(mes)),
      tile("Ano de " + ano, em(ano)),
      kpi("Guardados no sistema", String(S.docs.length), "pedidos e orçamentos", partesEmpTodas(S.docs))),
    el("div",{class:"acoes"}, el("button",{class:"btn", type:"button", onclick:abrirImportar, text:"Importar PDFs"}),
      el("a",{class:"btn vazado", href:"#indicadores", text:"Ver indicadores"})),
    el("section",{class:"painel"}, el("h3",{text:"Resumo por ano"}),
      el("div",{class:"rolagem"}, el("table",{class:"tab"},
        el("thead",null, el("tr",null, el("th",{text:"Ano"}), el("th",{text:"Total"}), EMPS.map(function(e){ return el("th",{text:EMP[e].nome}); }), el("th",{text:"Qtde"}))),
        el("tbody",null, linhasAno))),
      el("p",{class:"nota", style:"margin-top:8px", text:"Toque no total em vermelho para abrir os pedidos daquele ano."})),
    parados.length ? el("section",{class:"painel"}, el("h3",{text:"Clientes sem pedido há 60 dias ou mais"}),
      el("div",{class:"rolagem"}, el("table",{class:"tab"},
        el("thead",null, el("tr",null, el("th",{text:"Cliente"}), el("th",{text:"Já comprou"}), el("th",{text:"Parado há"}))),
        el("tbody",null, parados.slice(0,5).map(function(c){ return el("tr",null,
          el("td",{style:"white-space:normal"}, el("a",{href:"#c-"+c.chave, text:c.nome || "Cliente não identificado"})), el("td",{text:brlCurto(c.total)}), el("td",{class:"forte", text:plural(c.dias,"dia","dias")})); })))),
      el("p",{class:"nota", style:"margin-top:8px", text:"Os cinco de maior valor já comprado."}),
      el("div",{class:"acoes", style:"margin-top:12px"}, el("a",{class:"btn vazado pequeno", href:"#clientes", onclick:function(){ S.parado = 60; S.empresa = "todas"; guardar(); }, text:"Ver os " + parados.length + " clientes parados"}))) : null,
    el("div",{class:"sec-titulo"}, el("h2",{text:"Últimos pedidos"}), el("a",{href:"#pedidos", text:"Ver todos"})),
    el("div",{class:"pilha duas"}, ult.map(cartao))
  ];
}

/* ---------- Pedidos (pedidos e orçamentos juntos) ---------- */
function telaLista(){
  if (!S.docs.length) return [vazio()];
  function lista(){
    var l = ordena(filtra(true)), filhos = [], porDia = diasNoPeriodo() <= 31;
    filhos.push(el("p",{class:"nota num", text: plural(l.length,"pedido","pedidos") + " · " + brl(soma(l,"valorTotal")) + " · " + rotuloPeriodo()}));
    if (!l.length) filhos.push(el("p",{class:"nota", text: S.periodo === "dia" || S.periodo === "hoje" || S.periodo === "ontem" ? "Nenhum pedido emitido nesse dia. Use os botões de dia anterior e seguinte ou escolha outro período." : "Nenhum pedido com esse filtro. Tente outra empresa ou outro período."}));
    else if (S.ordem === "recentes" || S.ordem === "antigos"){
      var grupos = [], ult = null;
      l.forEach(function(o){ var e = String(o.emissao||""), k = (porDia ? e.slice(0,10) : e.slice(0,7)) || "sem-data"; if (!ult || ult.k !== k){ ult = { k:k, itens:[] }; grupos.push(ult); } ult.itens.push(o); });
      grupos.forEach(function(g){
        filhos.push(el("div",{class:"mes-cab"}, el("strong",{text: g.k === "sem-data" ? "Sem data" : porDia ? diaLongo(g.k) : maiuscula(mesLongo(g.k))}), el("span",{class:"num", text: g.itens.length + " · " + brl(soma(g.itens,"valorTotal"))})));
        g.itens.forEach(function(o){ filhos.push(cartao(o)); });
      });
    } else l.forEach(function(o){ filhos.push(cartao(o)); });
    return el("div",{class:"pilha duas", id:"lista"}, filhos);
  }
  return [
    el("div",{class:"sec-titulo"}, el("h2",{text:"Pedidos"}), el("button",{class:"btn pequeno", type:"button", onclick:abrirImportar, text:"Importar PDFs"})),
    barraFiltros({ busca:true, lista:lista }),
    lista()
  ];
}

/* ---------- Detalhe ---------- */
function dado(rot, valor, larga){ return el("div",{class: larga ? "larga" : null}, el("dt",{text:rot}), el("dd",{class:"num", text: valor || "—"})); }
function tabelaItens(o){
  var k = o.empresa === "condor", vq = o.empresa === "viqua", itens = o.itens || [];
  var cols = k ? [["Produto"],["Qtde"],["UN"],["Pr. unit. líq.",1],["Total líq.",1],["CFOP",1],["Alíq. IPI",1],["IPI",1],["ICMS-ST",1],["Total c/ imp."],["ST em",1]]
           : vq ? [["Produto"],["Qtde"],["Preço un.",1],["Preço total",1],["% IPI",1],["% ST",1],["Preço final"],["Total c/ imp."]]
               : [["Produto"],["Emb.",1],["Qtde"],["Unitário",1],["Total",1],["IPI",1],["ICMS ret.",1],["Unit. c/ imp."],["Total c/ imp."]];
  function td(t, extra, forte){ return el("td",{class: [extra ? "extra" : "", forte ? "forte" : ""].join(" ").trim() || null, text:t}); }
  return el("table",{class:"tab itens"},
    el("thead",null, el("tr",null, cols.map(function(c){ return el("th",{class: c[1] ? "extra" : null, text:c[0]}); }))),
    el("tbody",null, itens.map(function(i){
      var prod = el("td",null, el("span",{class:"cod", text:i.cod}), i.desc, el("span",{class:"lin", text:i.linha || ""}));
      return k ? el("tr",null, prod, td(fNum.format(i.qtde)), td(i.un || ""), td(dec(i.unit,4),1), td(dec(i.total,2),1), td(i.cfop || "",1), td(pct(i.aliqIpi),1), td(dec(i.ipi,2),1), td(dec(i.icmsRet,2),1), td(dec(i.totalImp,2),0,1), td(i.stEm || "",1))
           : vq ? el("tr",null, prod, td(fNum.format(i.qtde)), td(dec(i.unit,2),1), td(dec(i.total,2),1), td(pct(i.aliqIpi),1), td(pct(i.aliqSt),1), td(dec(i.unitImp,2)), td(dec(i.totalImp,2),0,1))
               : el("tr",null, prod, td(String(i.emb),1), td(fNum.format(i.qtde)), td(dec(i.unit,3),1), td(dec(i.total,2),1), td(dec(i.ipi,2),1), td(dec(i.icmsRet,2),1), td(dec(i.unitImp,3)), td(dec(i.totalImp,2),0,1));
    })));
}
function linkPdf(o){
  if (!/^[\w-]+$/.test(o.pdfId || "")) return null;
  if (!PROD) return el("a",{class:"btn escuro", href:"/_blob/"+o.pdfId, target:"_blank", rel:"noopener", text:"Ver PDF original"});
  if (!S.assets || !S.assets.urlDe) return null;
  var a = el("a",{class:"btn escuro", href:"#d-"+o.id, text:"Preparando PDF…"});
  S.assets.urlDe(o.pdfId).then(function(u){
    if (/^https:\/\//.test(u || "")){ a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Ver PDF original"; } else a.textContent = "PDF indisponível";
  }, function(){ a.textContent = "PDF indisponível"; });
  return a;
}
function telaDetalhe(id){
  var o = S.docs.find(function(x){ return x.id === id; });
  if (!o) return [el("a",{class:"voltar", href:"#pedidos", text:"‹ Voltar"}), el("p",{class:"nota", text:"Este pedido não foi encontrado. Ele pode ter sido excluído."})];
  var itens = o.itens || [], k = o.empresa === "condor", vq = o.empresa === "viqua", volta = "#pedidos";
  var imp = (o.valorIpi||0) + (o.valorIcmsRet||0), carga = o.valorMercadoria ? imp / o.valorMercadoria * 100 : 0;

  var obs = el("textarea",{id:"obs-"+o.id, placeholder:"Ex.: cliente pediu prazo maior, entrega combinada para sexta…", value: S.rasc[o.id] != null ? S.rasc[o.id] : (o.obs || ""),
    oninput:function(e){ S.rasc[o.id] = e.target.value; }});
  function salvarNotas(){ var texto = obs.value.trim(); salvar(o.id, { obs:texto }).then(function(ok){ if (ok){ if (S.rasc[o.id] != null && S.rasc[o.id].trim() === texto) delete S.rasc[o.id]; toast("Anotações salvas"); } }); }
  var valores = el("section",{class:"painel"}, el("h3",{text:"Valores"}),
    el("dl",{class:"dados"},
      dado(k ? "Total líquido" : "Mercadoria", brl(o.valorMercadoria)), dado("Total com impostos", brl(o.valorTotal)),
      dado("IPI", brl(o.valorIpi)), dado(k ? "ICMS-ST" : "ICMS retido (ST)", brl(o.valorIcmsRet)),
      dado("Impostos sobre a mercadoria", pct(carga)), k || vq ? null : dado("Acréscimo cond. pagamento", brl(o.acrescimoCondPagamento)),
      vq ? [dado("Frete", o.frete), dado("Lista de preço", o.listaPreco, true)] // o PDF da Viqua não traz peso nem volume
         : [dado(k ? "Peso bruto" : "Peso", dec(o.pesoKg,2) + " kg"), dado(k ? "Volume" : "Cubagem", dec(o.cubagemM3,3) + " m³")],
      dado("Itens", String(o.qtdItens || itens.length)), dado(k ? "Volumes (caixas)" : "Peças", fNum.format(o.qtdPecas || 0)),
      dado("Condição de pagamento", o.condicaoPagamento, true)),
    o.conferido === false ? el("p",{class:"faixa-aviso", style:"margin-top:12px", text:"Atenção: a soma dos itens ("+brl(o.somaItensComImposto)+") não bate com o total do PDF. Confira com o arquivo original."}) : null);

  var cliente = el("section",{class:"painel"}, el("h3",{text:"Cliente"}),
    el("dl",{class:"dados"},
      dado("Razão social", o.clienteNome, true), dado("Código na " + EMP[o.empresa].nome, o.clienteCodigo), dado("CNPJ/CPF", o.clienteCnpj),
      vq ? dado("Bairro", o.bairro) : dado("Inscrição estadual", o.clienteIe), k ? dado("Bairro", o.bairro) : dado("Telefone", o.fone),
      k || vq ? null : dado("E-mail", o.email, true),
      dado("Endereço", [o.endereco, o.cidade && (o.cidade+(o.uf?"/"+o.uf:"")), o.cep && ("CEP "+o.cep)].filter(Boolean).join(" · "), true),
      dado("Representante no documento", [o.representanteCodigo, o.representanteNome].filter(Boolean).join(" - "), true)),
    el("div",{class:"acoes", style:"margin-top:12px"}, el("a",{class:"btn vazado pequeno", href:"#c-"+chaveCliente(o), text:"Ver tudo deste cliente"})));

  var doc = el("section",{class:"painel pilha"}, el("h3",{text:"Documento"}),
    el("dl",{class:"dados"},
      dado("Empresa", EMP[o.empresa].longo), dado("Número", o.numero), dado("Emissão", dataBR(o.emissao)),
      k || vq ? dado(vq ? "Previsão de entrega" : "Entrega", dataBR(o.entrega)) : dado("Arquivo", o.arquivoNome),
      dado("Título no PDF", TIPO[o.tipoLido || o.tipo]), k || vq ? dado(vq ? "Operação fiscal" : "Natureza da operação", o.natOperacao) : null, k || vq ? dado("Ordem de compra", o.ordemCompra) : null,
      k && o.observacoesPdf ? dado("Observações do pedido", o.observacoesPdf, true) : null),
    el("div",{class:"campo"}, el("label",{for:"obs-"+o.id, text:"Minhas anotações"}), obs),
    S.rasc[o.id] != null && S.rasc[o.id].trim() !== (o.obs || "") ? el("p",{class:"nota", text:"Há anotações digitadas que ainda não foram salvas."}) : null,
    el("div",{class:"acoes"}, el("button",{class:"btn", type:"button", onclick:salvarNotas, text:"Salvar anotações"})));

  function copiar(){
    var t = ["Pedido " + EMP[o.empresa].nome + " " + o.numero, "Cliente: " + o.clienteNome, "Emissão: " + dataBR(o.emissao), "Pagamento: " + (o.condicaoPagamento||"—"),
      plural(o.qtdItens||itens.length,"item","itens") + (vq ? "" : " · " + dec(o.pesoKg,2) + " kg"),
      (k ? "Líquido: " : "Mercadoria: ") + brl(o.valorMercadoria), "IPI: " + brl(o.valorIpi) + " · ICMS-ST: " + brl(o.valorIcmsRet), "Total: " + brl(o.valorTotal)].join("\n");
    try { navigator.clipboard.writeText(t).then(function(){ toast("Resumo copiado"); }, function(){ toast("Não foi possível copiar neste aparelho."); }); } catch(e){ toast("Não foi possível copiar neste aparelho."); }
  }
  function excluir(){
    if (!S.confirmaExcluir){ S.confirmaExcluir = true; S.confirmaEm = Date.now(); render(); return; }
    if (Date.now() - S.confirmaEm < 900) return; // toque duplo sem querer não confirma
    if (!S.db) return;
    S.db.doc("documentos/"+o.id).delete().then(function(){
      delete S.rasc[o.id];
      toast("Pedido " + o.numero + " excluído"); location.hash = volta;
      if (o.pdfId && S.assets) S.assets.delete(o.pdfId).catch(function(){ toast("O pedido foi excluído, mas não consegui apagar o PDF guardado. Avise o administrador."); });
    }, erroSalvar);
  }

  return [
    el("a",{class:"voltar", href:volta, text:"‹ Pedidos"}),
    el("div",{class:"cab-det"},
      el("div",{class:"linha1"}, etiqueta(o.empresa), el("span",{class:"rotulo", text:"Nº " + o.numero + " · " + dataBR(o.emissao)})),
      el("h1",{text:o.clienteNome || "Cliente não identificado"}),
      el("div",{class:"total-grande num", text:brl(o.valorTotal)})),
    el("div",{class:"grade2"}, el("div",{class:"pilha", style:"gap:16px"}, valores, doc), cliente),
    el("section",{class:"painel"}, el("h3",{text: plural(o.qtdItens || itens.length, "item", "itens")}),
      el("div",{class:"rolagem"}, tabelaItens(o)),
      el("p",{class:"nota", style:"margin-top:8px", text:"No celular a tabela mostra as colunas principais. Vire o aparelho ou use o tablet para ver todas."})),
    el("div",{class:"acoes"},
      linkPdf(o),
      el("button",{class:"btn vazado", type:"button", onclick:copiar, text:"Copiar resumo"}),
      el("button",{class:"btn vazado", type:"button", onclick:excluir, text: S.confirmaExcluir ? "Confirmar exclusão" : "Excluir"}),
      S.confirmaExcluir ? el("button",{class:"btn escuro", type:"button", onclick:function(){ S.confirmaExcluir = false; render(); }, text:"Cancelar"}) : null),
    S.confirmaExcluir ? el("p",{class:"faixa-aviso", text:"Excluir apaga o pedido, as anotações e o PDF guardado. Não dá para desfazer."}) : null,
    o.pdfId ? null : el("p",{class:"nota", text:"O PDF original deste pedido não está guardado aqui. Importe o arquivo de novo para anexá-lo."})
  ];
}

/* ---------- Clientes ---------- */
function porCliente(lista){
  var m = {};
  lista.forEach(function(o){ var k = chaveCliente(o);
    var c = m[k] || (m[k] = { chave:k, nome:o.clienteNome, cidade:o.cidade, uf:o.uf, n:0, total:0, ultimo:"", emp:{} });
    c.n++; c.total += o.valorTotal || 0; c.emp[o.empresa] = (c.emp[o.empresa] || 0) + (o.valorTotal || 0);
    if (String(o.emissao||"") >= c.ultimo){ c.ultimo = String(o.emissao||""); c.nome = o.clienteNome || c.nome; c.cidade = o.cidade || c.cidade; c.uf = o.uf || c.uf; } });
  return Object.keys(m).map(function(k){ var c = m[k]; c.dias = c.ultimo ? diasDesde(c.ultimo) : 0; return c; }).sort(function(a,b){ return b.total - a.total; });
}
function telaClientes(){
  if (!S.docs.length) return [vazio()];
  function chipP(v, t){ return el("button",{class:"chip", type:"button", "aria-pressed":String(S.parado===v), text:t, onclick:function(){ S.parado = v; render(); }}); }
  // "Parados" olha o histórico inteiro (o período não entra): interessa quando foi o último pedido, não o que houve no período.
  var base = S.parado ? S.docs.filter(function(o){ return S.empresa === "todas" || o.empresa === S.empresa; }) : filtra();
  var cs = porCliente(base);
  if (S.parado) cs = cs.filter(function(c){ return c.ultimo && c.dias >= S.parado; }).sort(function(a,b){ return b.dias - a.dias; });
  return [
    el("div",{class:"sec-titulo"}, el("h2",{text:"Clientes"}), el("span",{class:"nota", text:plural(cs.length,"cliente","clientes") + " · " + (S.parado ? "sem pedido há " + S.parado + " dias ou mais" : rotuloPeriodo())})),
    barraFiltros(),
    el("div",{class:"chips", role:"group", "aria-label":"Clientes parados"}, chipP(0,"Todos"), chipP(60,"Parados há 60 dias"), chipP(90,"90 dias"), chipP(180,"180 dias")),
    S.parado ? el("p",{class:"nota", text:"Clientes que já compraram e estão sem pedido há " + S.parado + " dias ou mais, do mais parado para o mais recente. Este filtro olha o histórico inteiro e não usa o período escolhido acima."}) : null,
    cs.length ? el("div",{class:"pilha duas"}, cs.map(function(c){
      return el("a",{class:"cartao", href:"#c-"+c.chave},
        el("span",{class:"l1"}, EMPS.filter(function(e){ return c.emp[e] != null; }).map(etiqueta)),
        el("span",{class:"total num", text: S.parado ? "há " + plural(c.dias,"dia","dias") : brl(c.total)}),
        el("span",{class:"cliente", text:c.nome || "Cliente não identificado"}),
        el("span",{class:"meta num", text:[c.cidade && (c.cidade+(c.uf?"/"+c.uf:"")), S.parado ? "comprou " + brl(c.total) : null, plural(c.n,"pedido","pedidos"), "último em " + dataBR(c.ultimo)].filter(Boolean).join(" · ")}));
    })) : el("p",{class:"nota", text: S.parado ? "Nenhum cliente parado há " + S.parado + " dias ou mais. Todos compraram recentemente." : "Nenhum cliente com esse filtro."})
  ];
}
function telaCliente(chave){
  var l = S.docs.filter(function(o){ return chaveCliente(o) === chave; });
  if (!l.length) return [el("a",{class:"voltar", href:"#clientes", text:"‹ Clientes"}), el("p",{class:"nota", text:"Cliente não encontrado."})];
  var c = porCliente(l)[0];
  var datas = l.map(function(o){ return String(o.emissao||""); }).filter(Boolean).sort();
  var anos = {}; l.forEach(function(o){ var a = String(o.emissao||"").slice(0,4) || "s/ data"; anos[a] = anos[a] || { v:0, n:0, partes:{} }; anos[a].v += o.valorTotal||0; anos[a].n++; anos[a].partes[o.empresa] = (anos[a].partes[o.empresa]||0) + (o.valorTotal||0); });
  var ordenada = l.slice().sort(function(a,b){ return String(b.emissao||"").localeCompare(String(a.emissao||"")); });

  // O que este cliente compra: produtos e linhas somando todos os pedidos dele.
  var prod = {}, lin = {}, totItens = 0;
  l.forEach(function(o){ var e = String(o.emissao||""); (o.itens||[]).forEach(function(i){
    var k = o.empresa + "|" + i.cod, q = prod[k] || (prod[k] = { emp:o.empresa, cod:i.cod, nome:i.cod + " " + i.desc, v:0, q:0, n:0, un:i.un || "un", ultimo:"", peds:{} });
    q.v += i.totalImp||0; q.q += i.qtde||0; if (!q.peds[o.id]){ q.peds[o.id] = 1; q.n++; } if (e > q.ultimo) q.ultimo = e;
    var kl = o.empresa + "|" + (i.linha || "Outros"), a = lin[kl] || (lin[kl] = { emp:o.empresa, nome:i.linha || "Outros", v:0 }); a.v += i.totalImp||0; totItens += i.totalImp||0; }); });
  totItens = totItens || 1;
  var lista = Object.keys(prod).map(function(k){ return prod[k]; });
  var maisComprados = lista.slice().sort(function(a,b){ return b.v - a.v; }).slice(0,10).map(function(q){
    return { nome:q.nome, etq:q.emp, emp:q.emp, v:q.v, sub:fNum.format(q.q) + " " + String(q.un).toLowerCase() + " · " + plural(q.n,"vez","vezes"),
      dica:q.nome + "\n" + brl(q.v) + "\n" + fNum.format(q.q) + " " + String(q.un).toLowerCase() + " em " + plural(q.n,"pedido","pedidos") + "\nÚltima vez: " + dataBR(q.ultimo) }; });
  var linhas = Object.keys(lin).map(function(k){ var a = lin[k]; return { nome:a.nome, etq:a.emp, emp:a.emp, v:a.v, sub:pct(a.v/totItens*100) }; }).sort(function(a,b){ return b.v - a.v; });

  // Deixou de pedir: produto que já comprou naquela empresa e que não veio em nenhum pedido dos 30 dias
  // anteriores ao pedido mais recente dela (um pedido pequeno de complemento não transforma tudo em "parou").
  var deixou = [], podeComparar = false;
  EMPS.forEach(function(e){
    var de = l.filter(function(o){ return o.empresa === e && o.emissao; });
    var diasE = {}; de.forEach(function(o){ diasE[o.emissao] = 1; });
    if (Object.keys(diasE).length < 2) return;
    podeComparar = true;
    var ultimaData = Object.keys(diasE).sort().pop(), u = ultimaData.split("-"), corte = isoDe(new Date(+u[0], +u[1]-1, +u[2] - 30));
    lista.forEach(function(q){ if (q.emp === e && q.ultimo && q.ultimo < corte) deixou.push(q); });
  });
  deixou.sort(function(a,b){ return b.v - a.v; });

  return [
    el("a",{class:"voltar", href:"#clientes", text:"‹ Clientes"}),
    el("div",{class:"cab-det"}, el("div",{class:"linha1"}, EMPS.filter(function(e){ return c.emp[e] != null; }).map(etiqueta), el("span",{class:"rotulo", text:[c.cidade && (c.cidade+(c.uf?"/"+c.uf:"")), l[0].clienteCnpj].filter(Boolean).join(" · ")})),
      el("h1",{text:c.nome || "Cliente não identificado"})),
    el("div",{class:"kpis"},
      kpi("Total", brl(soma(l,"valorTotal")), plural(l.length,"pedido","pedidos"), partesEmpTodas(l)),
      kpi("Valor médio", brl(soma(l,"valorTotal") / l.length), "por pedido"),
      kpi("Primeiro pedido", dataBR(datas[0])),
      kpi("Último pedido", dataBR(datas[datas.length-1]), datas.length ? (c.dias <= 0 ? "hoje" : "há " + plural(c.dias,"dia","dias")) : null)),
    el("div",{class:"grade2"},
      el("section",{class:"painel"}, el("h3",{text:"O que este cliente mais compra"}), maisComprados.length ? barras(maisComprados) : el("p",{class:"nota", text:"Sem itens lidos nos pedidos deste cliente."})),
      el("div",{class:"pilha", style:"gap:16px"},
        el("section",{class:"painel"}, el("h3",{text:"Linhas de produto"}), linhas.length ? barras(linhas) : el("p",{class:"nota", text:"Sem itens lidos."})),
        el("section",{class:"painel"}, el("h3",{text:"Valor por ano"}), legenda(),
          barras(Object.keys(anos).sort().reverse().map(function(a){ return { nome:a, v:anos[a].v, sub:plural(anos[a].n,"pedido","pedidos"), partes:EMPS.map(function(e){ return { emp:e, v:anos[a].partes[e]||0 }; }) }; }))))),
    el("section",{class:"painel"}, el("h3",{text:"Deixou de pedir"}),
      !podeComparar ? el("p",{class:"nota", text:"Aparece quando o cliente tiver pedidos em pelo menos duas datas na mesma empresa. Aí o sistema mostra o que ele comprava e não veio nos pedidos mais recentes."})
      : !deixou.length ? el("p",{class:"nota", text:"Tudo o que este cliente já comprou veio também nos pedidos recentes."})
      : [ el("div",{class:"rolagem"}, el("table",{class:"tab itens"},
            el("thead",null, el("tr",null, el("th",{text:"Produto"}), el("th",{text:"Última vez"}), el("th",{class:"extra", text:"Vezes"}), el("th",{class:"extra", text:"Quantidade"}), el("th",{text:"Já comprou"}))),
            el("tbody",null, deixou.slice(0,20).map(function(q){ return el("tr",null,
              el("td",null, etiqueta(q.emp), " ", el("span",{class:"cod", text:q.cod}), q.nome.slice(q.cod.length + 1)),
              el("td",{text:dataBR(q.ultimo)}), el("td",{class:"extra", text:String(q.n)}), el("td",{class:"extra", text:fNum.format(q.q) + " " + String(q.un).toLowerCase()}), el("td",{class:"forte", text:brl(q.v)})); })))),
          el("p",{class:"nota", style:"margin-top:8px", text:"Produtos que este cliente já comprou e que não vieram nos pedidos dos últimos 30 dias da mesma empresa (contados a partir do pedido mais recente)" + (deixou.length > 20 ? " (os 20 de maior valor, de " + deixou.length + ")." : ".") + " Boa lista para oferecer na próxima visita."}) ]),
    el("div",{class:"sec-titulo"}, el("h2",{text:"Pedidos deste cliente"})),
    el("div",{class:"pilha duas"}, ordenada.map(cartao))
  ];
}

/* ---------- Indicadores ---------- */
function legenda(){ return el("div",{class:"legenda", style:"margin-bottom:12px"}, EMPS.map(function(e){ return el("span",null, ponto(e), EMP[e].nome); })); }
function dicaPartes(l){ return l.partes ? "\n" + l.partes.filter(function(p){ return p.v; }).map(function(p){ return EMP[p.emp].nome + ": " + brl(p.v); }).join("\n") : ""; }
function barras(linhas){
  var max = Math.max.apply(null, linhas.map(function(l){ return l.v; }).concat([1]));
  return el("div",{class:"barras"}, linhas.map(function(l){
    var segs = l.partes ? l.partes.filter(function(p){ return p.v > 0; }).map(function(p){ return el("i",{class:"e-"+p.emp, style:"width:" + (p.v / max * 100).toFixed(1) + "%"}); })
      : [el("i",{class: l.emp ? "e-"+l.emp : null, style:"width:" + (l.v / max * 100).toFixed(1) + "%"})];
    return el("div",{class:"barra", "data-dica": (l.dica || l.nome + "\n" + brl(l.v)) + dicaPartes(l), tabindex:"0"},
      el("span",{class:"nome"}, l.etq ? etiqueta(l.etq) : null, l.nome),
      el("span",{class:"val num"}, brl(l.v), l.sub ? el("small",{text:" · " + l.sub}) : null),
      el("span",{class:"trilho"}, segs));
  }));
}
function colunas(chaves, dados, rot){
  var max = Math.max.apply(null, chaves.map(function(k){ return dados[k].v; }).concat([1]));
  return [ el("div",{class:"colunas"}, chaves.map(function(k){ var d = dados[k];
      return el("div",{class:"coluna", tabindex:"0", "data-dica": rot(k, true) + "\n" + brl(d.v) + "\n" + plural(d.n,"pedido","pedidos") + (S.empresa === "todas" ? "\n" + EMPS.map(function(e){ return EMP[e].nome + ": " + brl(d.partes[e]||0); }).join("\n") : "")},
        el("span",{class:"v num", text:brlCurto(d.v).replace("R$ ","")}),
        el("span",{class:"pilha-col", style:"height:" + Math.max(1, d.v / max * 86).toFixed(1) + "%"},
          EMPS.filter(function(e){ return (d.partes[e]||0) > 0; }).map(function(e){ return el("i",{class:"e-"+e, style:"flex:" + (d.partes[e] / (d.v || 1)).toFixed(4) + " 1 0"}); }))); })),
    el("div",{class:"eixo"}, chaves.map(function(k){ return el("span",{text:rot(k)}); })) ];
}
function agrupa(L, chaveDe){ var m = {}; L.forEach(function(o){ var k = chaveDe(o); if (!k) return; var g = m[k] || (m[k] = { v:0, n:0, partes:{} }); g.v += o.valorTotal||0; g.n++; g.partes[o.empresa] = (g.partes[o.empresa]||0) + (o.valorTotal||0); }); return m; }
function comissaoDe(emp){ var c = S.cfg.comissao || {}; var v = parseFloat(c[emp]); if (!isFinite(v) && emp === "krona") v = parseFloat(S.cfg.comissaoPct); return isFinite(v) && v > 0 ? v : 0; }

function telaIndicadores(){
  if (!S.docs.length) return [vazio()];
  var todas = S.empresa === "todas", estreito = window.innerWidth < 600;
  var cab = [
    el("div",{class:"sec-titulo"}, el("h2",{text: todas ? "Indicadores · Consolidado" : "Indicadores · " + EMP[S.empresa].nome}), el("span",{class:"nota", text:rotuloPeriodo()})),
    barraFiltros() ];
  var L = filtra();
  if (!L.length) return cab.concat([el("p",{class:"nota", text:"Nenhum pedido neste filtro. Tente outro período ou outra empresa."})]);

  var total = soma(L,"valorTotal"), merc = soma(L,"valorMercadoria"), ipi = soma(L,"valorIpi"), st = soma(L,"valorIcmsRet");
  var comTotal = EMPS.reduce(function(t,e){ return t + soma(L.filter(function(o){ return o.empresa === e; }),"valorMercadoria") * comissaoDe(e) / 100; }, 0);
  var temCom = EMPS.some(function(e){ return comissaoDe(e) > 0 && (todas || S.empresa === e); });
  var kp = el("div",{class:"kpis tres"},
    kpi("Total de pedidos", brl(total), plural(L.length,"pedido","pedidos"), partesEmp(L)),
    kpi("Valor médio", brl(total / L.length), "por pedido"),
    kpi("Clientes atendidos", String(porCliente(L).length), "no período"),
    kpi("Mercadoria (sem impostos)", brl(merc), partesEmp(L) ? null : "base da comissão", partesEmp(L, "valorMercadoria")),
    kpi("Impostos (IPI + ICMS-ST)", brl(ipi + st), merc ? pct((ipi + st) / merc * 100) + " sobre a mercadoria" : ""),
    kpi("Comissão estimada", temCom ? brl(comTotal) : "—", temCom ? "sobre a mercadoria" : "informe o percentual no fim da página"));

  // período de até 31 dias: gráfico por dia; senão, por mês
  var porDia = diasNoPeriodo() <= 31, limite = porDia ? (estreito ? 7 : 16) : (estreito ? 6 : 12);
  var pt = agrupa(L, function(o){ var e = String(o.emissao||""), k = porDia ? e.slice(0,10) : e.slice(0,7); return k.length === (porDia ? 10 : 7) ? k : ""; });
  var chaves = Object.keys(pt).sort().slice(-limite);
  var pa = agrupa(L, function(o){ var k = String(o.emissao||"").slice(0,4); return k.length === 4 ? k : ""; });
  var grafTempo = el("section",{class:"painel"}, el("h3",{text: porDia ? "Valor por dia" : "Valor por mês"}), todas ? legenda() : null,
    colunas(chaves, pt, porDia ? function(k, longo){ return longo ? diaLongo(k) : k.slice(8,10) + "/" + k.slice(5,7); } : function(k, longo){ return longo ? maiuscula(mesLongo(k)) : mesRot(k); }),
    el("p",{class:"nota", style:"margin-top:8px", text:"Em reais, com impostos, pela data de emissão. Mostra até " + limite + (porDia ? " dias" : " meses") + " com movimento" + (estreito ? " (mais no tablet)." : ".")}));
  var grafAno = el("section",{class:"painel"}, el("h3",{text:"Valor por ano"}), todas ? legenda() : null,
    barras(Object.keys(pa).sort().reverse().map(function(a){ return { nome:a, v:pa[a].v, sub:plural(pa[a].n,"pedido","pedidos"), partes:EMPS.map(function(e){ return { emp:e, v:pa[a].partes[e]||0 }; }) }; })));

  var grafEmp = todas ? el("section",{class:"painel"}, el("h3",{text:"Valor por empresa"}),
    barras(EMPS.map(function(e){ var l = L.filter(function(o){ return o.empresa === e; }), v = soma(l,"valorTotal");
      return { nome:EMP[e].longo, emp:e, v:v, sub:pct(v/(total||1)*100) + " · " + plural(l.length,"pedido","pedidos"), dica:EMP[e].longo + "\n" + brl(v) + "\n" + pct(v/(total||1)*100) + " do total" }; })),
    el("p",{class:"nota", style:"margin-top:10px", text:"Participação de cada empresa no valor do período."})) : null;

  var pl = {}, pp = {}, totItens = 0;
  L.forEach(function(o){ (o.itens||[]).forEach(function(i){ var kl = o.empresa + "|" + (i.linha || "Outros");
    var a = pl[kl] || (pl[kl] = { emp:o.empresa, nome:i.linha || "Outros", v:0 }); a.v += i.totalImp||0; totItens += i.totalImp||0;
    var kp2 = o.empresa + "|" + i.cod, q = pp[kp2] || (pp[kp2] = { emp:o.empresa, nome:i.cod + " " + i.desc, v:0, q:0, n:0, un:i.un || "un" }); q.v += i.totalImp||0; q.q += i.qtde||0; q.n++; }); });
  totItens = totItens || 1;
  var linhas = Object.keys(pl).map(function(k){ var a = pl[k]; return { nome:a.nome, etq: todas ? a.emp : null, emp:a.emp, v:a.v, sub:pct(a.v/totItens*100), dica:EMP[a.emp].nome + " · " + a.nome + "\n" + brl(a.v) + "\n" + pct(a.v/totItens*100) + " do valor" }; }).sort(function(a,b){ return b.v - a.v; });
  var prods = Object.keys(pp).map(function(k){ var q = pp[k]; return { nome:q.nome, etq: todas ? q.emp : null, emp:q.emp, v:q.v, sub:fNum.format(q.q) + " " + String(q.un).toLowerCase(), dica:q.nome + "\n" + brl(q.v) + "\n" + fNum.format(q.q) + " " + String(q.un).toLowerCase() + " em " + plural(q.n,"pedido","pedidos") }; }).sort(function(a,b){ return b.v - a.v; }).slice(0,10);
  var clis = porCliente(L).slice(0,10).map(function(c){ return { nome:c.nome, v:c.total, sub:plural(c.n,"pedido","pedidos"), partes:EMPS.map(function(e){ return { emp:e, v:c.emp[e]||0 }; }) }; });
  var pc = agrupa(L, function(o){ return o.cidade ? o.cidade + (o.uf ? "/" + o.uf : "") : "Sem cidade"; });
  var cids = Object.keys(pc).map(function(k){ return { nome:k, v:pc[k].v, sub:plural(pc[k].n,"pedido","pedidos"), partes:EMPS.map(function(e){ return { emp:e, v:pc[k].partes[e]||0 }; }) }; }).sort(function(a,b){ return b.v - a.v; }).slice(0,8);

  var campos = EMPS.map(function(e){ return el("input",{id:"com-"+e, type:"number", inputmode:"decimal", min:"0", max:"100", step:"0.1", placeholder:"Ex.: 3", value: S.rascCom[e] != null ? S.rascCom[e] : (comissaoDe(e) ? String(comissaoDe(e)) : ""), oninput:function(ev){ S.rascCom[e] = ev.target.value; }}); });
  function salvarCom(){ if (!S.db){ toast(MSG_ENTRAR); return; } var c = {};
    EMPS.forEach(function(e, i){ var v = parseFloat(String(campos[i].value).replace(",", ".")); c[e] = isFinite(v) && v > 0 ? v : null; });
    S.db.doc("config/geral").set({ comissao:c, atualizadoEm:new Date().toISOString() }).then(function(){ S.rascCom = {}; toast("Comissão salva"); }, erroSalvar); }

  return cab.concat([ kp,
    el("div",{class:"grade2"}, grafTempo, grafEmp || grafAno),
    el("div",{class:"grade2"}, grafEmp ? grafAno : null,
      el("section",{class:"painel"}, el("h3",{text:"Clientes com maior valor"}), todas ? legenda() : null, barras(clis))),
    el("div",{class:"grade2"},
      el("section",{class:"painel"}, el("h3",{text:"Linhas de produto"}), barras(linhas)),
      el("section",{class:"painel"}, el("h3",{text:"Cidades"}), todas ? legenda() : null, barras(cids))),
    el("section",{class:"painel"}, el("h3",{text:"10 produtos com maior valor"}), barras(prods)),
    el("div",{class:"grade2"},
      el("section",{class:"painel pilha"}, el("h3",{text:"Carga e impostos"}),
        el("dl",{class:"dados"}, dado("Mercadoria (sem impostos)", brl(merc)), dado("Total com impostos", brl(total)),
          dado("IPI", brl(ipi)), dado("ICMS-ST", brl(st)), dado("Peso total", dec(soma(L,"pesoKg"),2) + " kg"), dado("Volume total", dec(soma(L,"cubagemM3"),3) + " m³"),
          dado("Itens", fNum.format(soma(L,"qtdItens"))), dado("Pedidos", String(L.length)))),
      el("section",{class:"painel pilha"}, el("h3",{text:"Minha comissão (% sobre a mercadoria)"}),
        EMPS.map(function(e, i){ return el("div",{class:"campo"}, el("label",{for:"com-"+e, text:EMP[e].nome + " (%)"}), campos[i]); }),
        el("div",{class:"acoes"}, el("button",{class:"btn pequeno", type:"button", onclick:salvarCom, text:"Salvar"})),
        S.downloads ? el("div",{class:"pilha"}, el("h3",{style:"margin:8px 0 0", text:"Levar para o Excel"}),
          el("div",{class:"acoes"}, el("button",{class:"btn escuro pequeno", type:"button", onclick:function(){ exportar(L,false); }, text:"Planilha de pedidos"}),
            el("button",{class:"btn escuro pequeno", type:"button", onclick:function(){ exportar(L,true); }, text:"Planilha de itens"})),
          el("p",{class:"nota", text:"A planilha leva o que está no filtro acima."})) : null))
  ]);
}
function csv(linhas){ return "﻿" + linhas.map(function(l){ return l.map(function(c){ var s = typeof c === "number" ? String(c).replace(".", ",") : String(c == null ? "" : c);
  if (typeof c !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g,'""') + '"' : s; }).join(";"); }).join("\r\n"); }
function exportar(L, itens){
  var linhas = itens ? [["Empresa","Tipo","Número","Emissão","Cliente","Código","Produto","Linha","Emb","Qtde","UN","Unitário","Total","IPI","ICMS-ST","Total c/ imp","CFOP"]]
    : [["Empresa","Tipo","Número","Emissão","Entrega","Cliente","Código cliente","CNPJ","Cidade","UF","Cond. pagamento","Itens","Quantidade","Peso kg","Volume m3","Mercadoria","IPI","ICMS-ST","Acréscimo","Total","Anotações"]];
  ordena(L).forEach(function(o){
    if (itens) (o.itens||[]).forEach(function(i){ linhas.push([EMP[o.empresa].nome, TIPO[o.tipo], o.numero, dataBR(o.emissao), o.clienteNome, i.cod, i.desc, i.linha, i.emb, i.qtde, i.un || "", i.unit, i.total, i.ipi, i.icmsRet, i.totalImp, i.cfop || ""]); });
    else linhas.push([EMP[o.empresa].nome, TIPO[o.tipo], o.numero, dataBR(o.emissao), o.entrega ? dataBR(o.entrega) : "", o.clienteNome, o.clienteCodigo, o.clienteCnpj, o.cidade, o.uf, o.condicaoPagamento, o.qtdItens, o.qtdPecas, o.pesoKg, o.cubagemM3, o.valorMercadoria, o.valorIpi, o.valorIcmsRet, o.acrescimoCondPagamento, o.valorTotal, o.obs || ""]);
  });
  S.downloads.save({ filename:(itens ? "itens-" : "pedidos-") + (S.empresa === "todas" ? "todas-as-empresas" : S.empresa) + "-" + hojeISO() + ".csv", data:csv(linhas) })
    .then(function(){ toast("Planilha salva"); }, function(e){ if (!e || e.code !== "declined") toast("Não consegui gerar a planilha neste aparelho."); });
}

/* ---------- dica dos gráficos ---------- */
var dica = document.getElementById("dica");
function mostraDica(alvo, x, y){ dica.textContent = alvo.getAttribute("data-dica"); dica.hidden = false;
  var w = dica.offsetWidth, h = dica.offsetHeight; dica.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x + 12)) + "px"; dica.style.top = Math.max(8, y - h - 12) + "px"; }
document.addEventListener("pointermove", function(e){ var a = e.target.closest && e.target.closest("[data-dica]"); if (a) mostraDica(a, e.clientX, e.clientY); else dica.hidden = true; });
document.addEventListener("focusin", function(e){ var a = e.target.closest && e.target.closest("[data-dica]"); if (a){ var r = a.getBoundingClientRect(); mostraDica(a, r.left, r.top); } });
document.addEventListener("focusout", function(){ dica.hidden = true; });
window.addEventListener("scroll", function(){ dica.hidden = true; }, { passive:true });

/* ---------- importar PDF ---------- */
function carregaScript(src){ return new Promise(function(ok, falha){ var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = function(){ falha(new Error("leitor")); }; document.head.appendChild(s); }); }
var pronto;
function leitorPdf(){ return pronto || (pronto = carregaScript(PDFJS + "pdf.min.js").then(function(){ return carregaScript(PDFJS + "pdf.worker.min.js"); })
  .then(function(){ window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js"; }).catch(function(e){ pronto = null; throw e; })); }
function lerPdf(arquivo){
  return leitorPdf().then(function(){ return arquivo.arrayBuffer(); }).then(function(buf){ return window.pdfjsLib.getDocument({ data:new Uint8Array(buf) }).promise; })
    .then(function(doc){ var pags = []; for (var p = 1; p <= doc.numPages; p++) pags.push(p);
      return pags.reduce(function(prom, p){ return prom.then(function(ac){ return doc.getPage(p).then(function(pg){ return pg.getTextContent(); }).then(function(tc){
        tc.items.forEach(function(i){ ac.push({ str:i.str, x:i.transform[4], y:i.transform[5], page:p }); }); return ac; }); }); }, Promise.resolve([])); })
    .then(function(itens){ return window.KronaParser.parseDocumento(window.KronaParser.agruparLinhas(itens)); });
}
function abrirImportar(){ if (!S.db && !S.carregando){ toast(MSG_ENTRAR); return; }
  if (S.carregando){ toast("Espere os documentos terminarem de carregar."); return; } document.getElementById("arquivoPdf").click(); }
document.getElementById("btnImportarTopo").addEventListener("click", abrirImportar);
var importando = false;
function importarVarios(arqs){
  arqs = arqs.filter(function(a){ return /pdf$/i.test(a.type) || /\.pdf$/i.test(a.name); });
  if (!arqs.length){ toast("Escolha arquivos PDF."); return; }
  if (importando){ toast("Espere a importação atual terminar."); return; }
  if (S.carregando){ toast("Espere os documentos terminarem de carregar."); return; }
  if (!S.db){ toast(MSG_ENTRAR); return; }
  importando = true;
  var res = []; janelaImportacao(res, arqs.length, false);
  // Um arquivo por vez: cada gravação termina antes da próxima começar.
  arqs.reduce(function(prom, arq){ return prom.then(function(){ return importarUm(arq).then(function(r){ res.push(r); janelaImportacao(res, arqs.length, false); }); }); }, Promise.resolve())
    .then(function(){ importando = false; janelaImportacao(res, arqs.length, true); });
}
document.getElementById("arquivoPdf").addEventListener("change", function(e){
  var arqs = Array.prototype.slice.call(e.target.files || []); e.target.value = ""; if (arqs.length) importarVarios(arqs);
});
// No tablet ou computador também dá para arrastar vários PDFs para cima da página.
document.addEventListener("dragover", function(e){ if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") >= 0) e.preventDefault(); });
document.addEventListener("drop", function(e){ if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return; e.preventDefault(); importarVarios(Array.prototype.slice.call(e.dataTransfer.files)); });
function importarUm(arq){
  return lerPdf(arq).then(function(o){
    if (!o.empresa || !o.numero || !o.itens.length) return { tipo:"erro", titulo:arq.name, texto:"Não reconheci este arquivo como pedido da Krona, da Condor ou da Viqua." };
    var id = o.empresa + "-" + idDe(o.numero), agora = new Date().toISOString();
    // Pedido e orçamento são a mesma coisa: mesmo número na mesma empresa atualiza o que já está guardado.
    var antigo = S.docs.find(function(x){ return x.id === id; }) || S.docs.find(function(x){ return x.empresa === o.empresa && String(x.numero) === String(o.numero); });
    if (antigo) id = antigo.id;
    var pdfAntigo = antigo && antigo.pdfId || "";
    var sobe = S.assets ? S.assets.upload(arq, { type:"application/pdf" }).then(function(r){ return r.id; }, function(){ return ""; }) : Promise.resolve("");
    return sobe.then(function(novo){
      var pdfId = novo || pdfAntigo;
      o.tipoLido = o.tipo;
      o.arquivoNome = arq.name; o.pdfId = pdfId || ""; o.obs = antigo && antigo.obs || "";
      o.criadoEm = antigo && antigo.criadoEm || agora; o.atualizadoEm = agora;
      return S.db.doc("documentos/" + id).set(o).then(null, function(e){
        if (novo && S.assets) S.assets.delete(novo).catch(function(){}); // não deixa o PDF guardado sem pedido
        throw e;
      }).then(function(){
        if (novo && pdfAntigo && pdfAntigo !== novo && S.assets) S.assets.delete(pdfAntigo).catch(function(){});
        return { tipo: o.conferido ? "ok" : "atencao", id:id, titulo:EMP[o.empresa].nome + " · Nº " + o.numero,
          texto: o.clienteNome + " · " + brl(o.valorTotal) + " · " + plural(o.qtdItens,"item","itens") + " · emitido em " + dataBR(o.emissao) + (antigo ? " · já estava guardado, foi atualizado" : "") + (o.conferido ? " · valores conferidos" : " · a soma dos itens não bate com o total, confira") + (pdfId ? "" : " · PDF original não foi anexado") };
      });
    });
  }).catch(function(e){ console.error(e);
    return { tipo:"erro", titulo:arq.name, texto: e && e.message === "leitor" ? "Sem internet para abrir o leitor de PDF. Tente de novo." : e && e.code === "unavailable" ? "Sem conexão na hora de salvar. Tente importar de novo." : e && e.code ? "Não consegui salvar. Verifique se esta conta pode editar." : "Não consegui ler este PDF." }; });
}
function janelaImportacao(res, total, fim){
  var j = document.getElementById("janelas"); j.textContent = "";
  var bons = res.filter(function(r){ return r.id; });
  function fechar(){ j.textContent = ""; }
  junta(j, el("div",{class:"veu", role:"dialog", "aria-modal":"true", "aria-label":"Importação de documentos"}, el("div",{class:"janela"},
    el("h2",{text: fim ? "Importação concluída" : "Lendo " + Math.min(res.length + 1, total) + " de " + total + "…"}),
    fim ? el("p",{class:"nota", text: plural(bons.length, "pedido guardado", "pedidos guardados") + (res.length - bons.length ? " · " + plural(res.length - bons.length, "arquivo não foi lido", "arquivos não foram lidos") : "")})
        : el("p",{class:"nota", text:"Pode deixar a tela aberta. Cada arquivo é lido e guardado em sequência."}),
    el("div",null, res.map(function(r){ return el("div",{class:"res " + (r.tipo === "ok" ? "" : r.tipo)}, el("span",{class:"ic", text: r.tipo === "erro" ? "×" : r.tipo === "atencao" ? "!" : "✓"}),
      el("div",null, el("strong",{text:r.titulo}), el("div",{class:"nota", text:r.texto}))); })),
    fim ? el("div",{class:"acoes"},
      bons.length === 1 ? el("button",{class:"btn", type:"button", text:"Abrir pedido", onclick:function(){ fechar(); location.hash = "#d-" + bons[0].id; }}) : null,
      el("button",{class:"btn " + (bons.length === 1 ? "vazado" : ""), type:"button", text:"Fechar", onclick:fechar})) : null)));
}

render();
iniciar();
})();
