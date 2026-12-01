/* Ligação do site próprio com o Supabase (banco Postgres + login + arquivos).
   Entrega para a página a mesma interface que ela usa dentro do Artifact (claude.use("db" | "assets" | "downloads")),
   então a página é uma só nos dois lugares. Aqui ficam: tela de login, troca de senha, leitura e gravação. */
(function () {
  "use strict";
  // O site não funciona embutido dentro de outra página (proteção contra cliques induzidos).
  if (window.top !== window.self) { document.documentElement.hidden = true; return; }
  var cfg = window.APP_CONFIG || {};
  var BALDE = "pdfs", TAM_MAX = 20 * 1024 * 1024;
  var sb = null, usuario = null, liberado = false, liberar;
  var pronto = new Promise(function (r) { liberar = r; });
  // O link de "esqueci minha senha" volta para o site com type=recovery no endereço.
  // O link de convite (primeiro acesso) volta com type=invite: a pessoa também precisa criar a senha antes de entrar.
  var recuperando = /type=(recovery|invite)/.test(location.hash) || /type=(recovery|invite)/.test(location.search);
  var linkRuim = /error_code=|error=access_denied/.test(location.hash + location.search);

  /* ---------- pequenos utilitários de tela (sempre textContent, nunca HTML) ---------- */
  function el(tag, props) {
    var e = document.createElement(tag), k;
    for (k in props || {}) {
      if (props[k] == null || props[k] === false) continue;
      if (k === "class") e.className = props[k]; else if (k === "text") e.textContent = props[k];
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), props[k]);
      else e.setAttribute(k, props[k] === true ? "" : props[k]);
    }
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) e.appendChild(arguments[i].nodeType ? arguments[i] : document.createTextNode(String(arguments[i])));
    return e;
  }
  var veu = null;
  function fechar() { if (veu) { veu.remove(); veu = null; } }
  function abrir(titulo, conteudo) {
    fechar();
    veu = el("div", { class: "login-veu", role: "dialog", "aria-modal": "true", "aria-label": titulo },
      el("div", { class: "login-caixa" },
        el("div", { class: "login-topo" }, el("img", { src: "vladimir.jpg", alt: "", width: "64", height: "64" }),
          el("div", null, el("div", { class: "login-papel", text: "Representante comercial · Krona, Condor e Viqua" }), el("div", { class: "login-nome", text: "Vladmir Garcia" }))),
        el("h1", { class: "login-titulo", text: titulo }), conteudo));
    document.body.appendChild(veu);
    var primeiro = veu.querySelector("input"); if (primeiro) primeiro.focus();
  }
  function campo(id, rotulo, tipo, auto) {
    var inp = el("input", { id: id, type: tipo, autocomplete: auto, required: true, autocapitalize: "none", spellcheck: "false" });
    return { caixa: el("div", { class: "campo" }, el("label", { for: id, text: rotulo }), inp), input: inp };
  }
  function aviso() { return el("p", { class: "login-aviso", role: "alert", hidden: true }); }
  function mostra(p, texto, bom) { p.textContent = texto; p.hidden = !texto; p.className = "login-aviso" + (bom ? " bom" : ""); }

  /* ---------- sem configuração ---------- */
  window.APP_AUTH = { email: function () { return usuario && usuario.email || ""; }, sair: function () {}, trocarSenha: function () {} };
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) {
    abrir("Sistema ainda não configurado", el("p", { class: "nota", text: "Falta informar o endereço e a chave pública do Supabase no arquivo config.js (veja o LEIA-ME do projeto)." }));
    return;
  }
  sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });

  /* ---------- telas de acesso ---------- */
  function telaLogin(mensagem) {
    var em = campo("loginEmail", "E-mail", "email", "username"), se = campo("loginSenha", "Senha", "password", "current-password"), av = aviso();
    var botao = el("button", { class: "btn", type: "submit", text: "Entrar" });
    var form = el("form", { class: "login-form", novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      var email = em.input.value.trim(), senha = se.input.value;
      if (!email || !senha) { mostra(av, "Preencha o e-mail e a senha."); return; }
      botao.disabled = true; botao.textContent = "Entrando…"; mostra(av, "");
      sb.auth.signInWithPassword({ email: email, password: senha }).then(function (r) {
        if (r.error || !r.data || !r.data.session) {
          botao.disabled = false; botao.textContent = "Entrar";
          mostra(av, r.error && /network|fetch/i.test(r.error.message || "") ? "Sem conexão. Confira a internet e tente de novo." : "E-mail ou senha incorretos.");
          se.input.value = ""; se.input.focus(); return;
        }
        conferirAcesso(r.data.session);
      });
    } }, em.caixa, se.caixa, av, botao,
      el("button", { class: "login-link", type: "button", text: "Esqueci minha senha", onclick: function () {
        var email = em.input.value.trim();
        if (!email) { mostra(av, "Digite o seu e-mail acima e toque de novo em \"Esqueci minha senha\"."); em.input.focus(); return; }
        sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }).then(function (r) {
          if (r && r.error && (r.error.status === 429 || /network|fetch|rate/i.test(r.error.message || ""))) { mostra(av, "Não consegui enviar agora. Espere alguns minutos e tente de novo."); return; }
          // Mesma resposta exista ou não o e-mail, para não revelar quem tem cadastro.
          mostra(av, "Se este e-mail tiver cadastro, enviamos um link para criar uma nova senha. Confira a caixa de entrada.", true);
        });
      } }));
    abrir("Entrar", form);
    if (mensagem) mostra(av, mensagem);
  }
  function telaNovaSenha(podeCancelar) {
    // Com a pessoa já conectada (rodapé > Trocar senha) pede a senha atual; pelo link do e-mail, não.
    var s0 = podeCancelar ? campo("senhaAtual", "Senha atual", "password", "current-password") : null;
    var s1 = campo("novaSenha1", "Nova senha (mínimo de 8 caracteres)", "password", "new-password"), s2 = campo("novaSenha2", "Repita a nova senha", "password", "new-password"), av = aviso();
    var botao = el("button", { class: "btn", type: "submit", text: "Salvar nova senha" });
    abrir(podeCancelar ? "Trocar senha" : "Criar nova senha", el("form", { class: "login-form", novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      if (s0 && !s0.input.value) { mostra(av, "Digite a senha atual."); return; }
      if (s1.input.value.length < 8) { mostra(av, "A senha precisa ter pelo menos 8 caracteres."); return; }
      if (s1.input.value !== s2.input.value) { mostra(av, "As duas senhas não estão iguais."); return; }
      botao.disabled = true; mostra(av, "");
      var confere = s0 ? sb.auth.signInWithPassword({ email: usuario.email, password: s0.input.value }) : Promise.resolve({ error: null });
      confere.then(function (c) {
        if (c.error) { botao.disabled = false; mostra(av, "A senha atual não confere."); return null; }
        return sb.auth.updateUser({ password: s1.input.value });
      }).then(function (r) {
        if (!r) return;
        if (r.error) {
          var cod = r.error.code || "";
          botao.disabled = false;
          mostra(av, cod === "same_password" ? "Escolha uma senha diferente da atual." : cod === "weak_password" ? "Essa senha é fraca demais. Use uma senha mais longa, com letras e números."
            : podeCancelar ? "Não consegui trocar a senha agora. Tente de novo." : "Não consegui trocar a senha. O link pode ter vencido: peça um novo em \"Esqueci minha senha\".");
          return;
        }
        recuperando = false;
        try { history.replaceState(null, "", location.pathname); } catch (e) {}
        if (podeCancelar) { fechar(); return; }
        sb.auth.getSession().then(function (g) { if (g.data && g.data.session) conferirAcesso(g.data.session); else telaLogin("Senha trocada. Entre com a nova senha."); });
      });
    } }, s0 ? s0.caixa : null, s1.caixa, s2.caixa, av, botao, podeCancelar ? el("button", { class: "login-link", type: "button", text: "Cancelar", onclick: fechar }) : null));
  }
  function telaSemAcesso() {
    abrir("Acesso não liberado", el("div", { class: "login-form" },
      el("p", { class: "nota", text: "O usuário " + (usuario && usuario.email || "") + " entrou, mas ainda não foi liberado para ver os pedidos. Peça a liberação ao administrador do sistema." }),
      el("button", { class: "btn escuro", type: "button", text: "Sair", onclick: function () { window.APP_AUTH.sair(); } })));
  }
  // Só quem está na tabela "membros" enxerga os dados (a regra de verdade está no banco; isto é só a mensagem amigável).
  function conferirAcesso(sessao) {
    usuario = sessao.user;
    sb.from("membros").select("user_id").eq("user_id", usuario.id).maybeSingle().then(function (r) {
      if (r.error) { telaLogin("Não consegui conferir o seu acesso. Tente de novo em instantes."); return; }
      if (!r.data) { telaSemAcesso(); return; }
      fechar();
      if (!liberado) { liberado = true; ligarReleitura(); liberar(); }
    });
  }
  window.APP_AUTH.sair = function () {
    function fim() {
      // Sem internet a biblioteca não apaga a sessão guardada; apagamos aqui para "Sair" sempre sair.
      try { Object.keys(localStorage).forEach(function (k) { if (/^sb-.+-auth-token/.test(k)) localStorage.removeItem(k); }); } catch (e) {}
      location.reload();
    }
    sb.auth.signOut().then(fim, fim);
  };
  window.APP_AUTH.trocarSenha = function () { telaNovaSenha(true); };

  sb.auth.onAuthStateChange(function (evento) {
    // Nada de chamadas ao Supabase direto aqui dentro (a biblioteca pede para adiar).
    if (evento === "PASSWORD_RECOVERY") setTimeout(function () { recuperando = true; telaNovaSenha(false); }, 0);
    if (evento === "SIGNED_OUT" && liberado) setTimeout(function () { location.reload(); }, 0);
  });
  sb.auth.getSession().then(function (r) {
    if (linkRuim) { try { history.replaceState(null, "", location.pathname); } catch (e) {} telaLogin("O link de nova senha venceu ou já foi usado. Peça outro em \"Esqueci minha senha\"."); return; }
    if (recuperando) { if (r.data && r.data.session) telaNovaSenha(false); else telaLogin("O link de nova senha venceu. Peça outro em \"Esqueci minha senha\"."); return; }
    if (r.data && r.data.session) conferirAcesso(r.data.session); else telaLogin();
  }, function () { telaLogin(); });

  /* ---------- banco: tabelas "documentos" e "config", cada linha = { id, dados } ---------- */
  var TABELAS = { documentos: 1, config: 1 };
  var cache = {}, ouvintes = { documentos: [], config: [] }, carregando = {}, denovo = {}, ultimaCarga = {};
  function erroDb(e) {
    var negado = e && (e.code === "42501" || e.status === 401 || e.status === 403 || /row-level security|permission denied/i.test(e.message || ""));
    return { code: negado ? "invalid_argument" : "unavailable", message: e && e.message || "" };
  }
  function copia(o) { return JSON.parse(JSON.stringify(o)); }
  function fotoDoc(id, dados) { return { id: id, exists: dados != null, data: function () { return dados == null ? undefined : dados; }, metadata: { fromCache: false, hasPendingWrites: false } }; }
  function fotoColecao(tab) {
    var m = cache[tab] || {}, docs = Object.keys(m).sort().map(function (id) { return fotoDoc(id, m[id]); });
    return { docs: docs, size: docs.length, empty: !docs.length, docChanges: function () { return []; }, metadata: { fromCache: false, hasPendingWrites: false } };
  }
  function avisa(tab) { ouvintes[tab].slice().forEach(function (o) { try { o.next(); } catch (e) { console.error(e); } }); }
  // Lê a tabela inteira em páginas, sempre "a partir do último id lido" (não pula linha se alguém gravar no meio).
  // Se chegar um pedido de releitura (ou uma gravação local) enquanto uma leitura está no ar, relê de novo no final:
  // a leitura em andamento pode ter passado pela linha antes da mudança.
  function carrega(tab) {
    if (carregando[tab]) { denovo[tab] = true; return carregando[tab]; }
    var novo = {};
    function pagina(depois) {
      var q = sb.from(tab).select("id,dados").order("id").limit(500);
      if (depois != null) q = q.gt("id", depois);
      return q.then(function (r) {
        if (r.error) throw erroDb(r.error);
        r.data.forEach(function (x) { novo[x.id] = x.dados; });
        return r.data.length ? pagina(r.data[r.data.length - 1].id) : null;
      });
    }
    carregando[tab] = pagina(null).then(function () {
      carregando[tab] = null;
      if (denovo[tab]) { denovo[tab] = false; return carrega(tab); } // descarta a leitura que pode estar velha
      cache[tab] = novo; ultimaCarga[tab] = Date.now(); avisa(tab);
    }, function (e) { carregando[tab] = null; denovo[tab] = false; throw e; });
    return carregando[tab];
  }
  function mexeu(tab) { if (carregando[tab]) denovo[tab] = true; avisa(tab); }
  function recarrega(tab) { return carrega(tab).catch(function (e) { console.error(e); }); }
  function assina(tab, next, erro) {
    var o = { next: next };
    ouvintes[tab].push(o);
    if (cache[tab]) setTimeout(function () { if (ouvintes[tab].indexOf(o) >= 0) next(); }, 0);
    else carrega(tab).catch(function (e) { var i = ouvintes[tab].indexOf(o); if (i >= 0) ouvintes[tab].splice(i, 1); if (erro) erro(e); });
    return function () { var i = ouvintes[tab].indexOf(o); if (i >= 0) ouvintes[tab].splice(i, 1); };
  }
  function partes(caminho) {
    var p = String(caminho).split("/");
    if (!TABELAS[p[0]] || !/^[A-Za-z0-9_.~:@+-]{1,200}$/.test(p[1] || "") || p.length !== 2) throw new TypeError("Caminho inválido: " + caminho);
    return p;
  }
  function falhou(tab, e) { return recarrega(tab).then(function () { throw erroDb(e); }); }
  var db = {
    collection: function (tab) {
      if (!TABELAS[tab]) throw new TypeError("Coleção desconhecida: " + tab);
      return {
        path: tab,
        onSnapshot: function (next, erro) { return assina(tab, function () { next(fotoColecao(tab)); }, erro); },
        get: function () { return carrega(tab).then(function () { return fotoColecao(tab); }); },
        doc: function (id) { return db.doc(tab + "/" + id); }
      };
    },
    doc: function (caminho) {
      var p = partes(caminho), tab = p[0], id = p[1];
      function atual() { return cache[tab] ? cache[tab][id] : undefined; }
      function garante() { return cache[tab] ? Promise.resolve() : carrega(tab); }
      return {
        id: id, path: caminho,
        onSnapshot: function (next, erro) { return assina(tab, function () { next(fotoDoc(id, atual())); }, erro); },
        get: function () { return garante().then(function () { return fotoDoc(id, atual()); }); },
        // Grava o documento inteiro (cria se não existir).
        set: function (dados) {
          return garante().then(function () {
            var limpo = copia(dados);
            cache[tab][id] = limpo; mexeu(tab);
            return sb.from(tab).upsert({ id: id, dados: limpo, atualizado_em: new Date().toISOString() }).then(function (r) { if (r.error) return falhou(tab, r.error); });
          });
        },
        // Junta campos em um documento que precisa existir. A junção é feita DENTRO do banco (função juntar_documento),
        // então só os campos enviados mudam: uma tela com dados antigos não sobrescreve o que outro aparelho gravou.
        update: function (campos) {
          return garante().then(function () {
            if (atual() == null) return Promise.reject({ code: "invalid_argument", message: "Documento não existe." });
            var so = copia(campos);
            cache[tab][id] = Object.assign({}, atual(), so); mexeu(tab);
            return sb.rpc("juntar_" + (tab === "documentos" ? "documento" : "config"), { p_id: id, p_campos: so }).then(function (r) {
              if (r.error) return falhou(tab, r.error);
              if (!r.data || !r.data.length) return falhou(tab, { code: "42501", message: "Nada foi gravado." });
            });
          });
        },
        delete: function () {
          return garante().then(function () {
            delete cache[tab][id]; mexeu(tab);
            return sb.from(tab).delete().eq("id", id).then(function (r) { if (r.error) return falhou(tab, r.error); });
          });
        }
      };
    }
  };
  // Mudanças feitas em outro aparelho aparecem quando a pessoa volta para o sistema (ou a cada 2 minutos com ele aberto).
  // De propósito não há canal de tempo real: menos dados trafegando e nenhuma informação sai por esse caminho.
  function ligarReleitura() {
    function conferir(minimo) {
      if (document.visibilityState !== "visible") return;
      Object.keys(TABELAS).forEach(function (tab) { if (ouvintes[tab].length && Date.now() - (ultimaCarga[tab] || 0) > minimo) recarrega(tab); });
    }
    document.addEventListener("visibilitychange", function () { conferir(15000); });
    window.addEventListener("focus", function () { conferir(15000); });
    setInterval(function () { conferir(120000); }, 30000);
  }

  /* ---------- arquivos: PDFs originais em armazenamento privado ---------- */
  var links = {};
  function idNovo() {
    var b = new Uint8Array(16); crypto.getRandomValues(b);
    return Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
  }
  function idValido(id) { return /^[a-f0-9]{32}$/.test(String(id || "")); }
  var assets = {
    upload: function (blob) {
      if (!(blob instanceof Blob) || !blob.size) return Promise.reject({ code: "invalid_request", message: "Arquivo vazio." });
      if (blob.size > TAM_MAX) return Promise.reject({ code: "too_large", message: "Arquivo acima de 20 MB." });
      var id = idNovo();
      return sb.storage.from(BALDE).upload(id, blob, { contentType: "application/pdf", upsert: false }).then(function (r) {
        if (r.error) throw { code: "upstream_error", message: r.error.message || "" };
        return { id: id, url: "", sizeBytes: blob.size, contentType: "application/pdf" };
      });
    },
    delete: function (id) {
      if (!idValido(id)) return Promise.resolve({ deleted: false });
      delete links[id];
      return sb.storage.from(BALDE).remove([id]).then(function (r) { if (r.error) throw { code: "upstream_error", message: r.error.message || "" }; return { deleted: true }; });
    },
    // Link temporário (1 hora) para abrir o PDF; guardado por 50 minutos para não pedir de novo a cada tela.
    urlDe: function (id) {
      if (!idValido(id)) return Promise.resolve("");
      var g = links[id]; if (g && Date.now() - g.em < 50 * 60000) return Promise.resolve(g.url);
      return sb.storage.from(BALDE).createSignedUrl(id, 3600).then(function (r) {
        if (r.error || !r.data || !r.data.signedUrl) return "";
        links[id] = { url: r.data.signedUrl, em: Date.now() }; return r.data.signedUrl;
      });
    }
  };

  /* ---------- baixar planilha ---------- */
  var downloads = {
    save: function (pedido) {
      try {
        var nome = String(pedido.filename || "arquivo.csv").replace(/[\\/:*?"<>|]/g, "-");
        var blob = pedido.data instanceof Blob ? pedido.data : new Blob([pedido.data], { type: /\.csv$/i.test(nome) ? "text/csv;charset=utf-8" : "application/octet-stream" });
        var url = URL.createObjectURL(blob), a = el("a", { href: url, download: nome });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
        return Promise.resolve({ status: "saved" });
      } catch (e) { return Promise.reject({ code: "unavailable", message: String(e) }); }
    }
  };

  var api = { db: db, assets: assets, downloads: downloads };
  // A página só recebe o banco depois do login e da conferência de acesso.
  window.claude = { use: function (nome) { return pronto.then(function () { return api[nome] || null; }); } };
})();
