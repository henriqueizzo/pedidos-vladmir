/* Supabase de mentira, só para testar as telas no computador sem um projeto real.
   Uso: testes/preparar-previa.py monta uma cópia do site apontando para este arquivo. */
(function () {
  var dados = window.MOCK_DADOS || { documentos: {}, config: {} };
  var logado = /logado/.test(location.search), ouvinte = null;
  var user = { id: "u1", email: "vladmir@exemplo.com" };
  function resposta(v) { return Promise.resolve(v); }
  function consulta(tab) {
    var q = { _f: null, _op: "select", _v: null };
    q.select = function () { return q; }; q.order = function () { return q; };
    q.limit = function (n) { q._lim = n; return q; }; q.gt = function (c, v) { q._gt = v; return q; };
    q.eq = function (c, v) { q._f = v; return q; };
    q.range = function (a, b) { q._r = [a, b]; return q; };
    q.maybeSingle = function () { return resposta({ data: tab === "membros" && !/semacesso/.test(location.search) ? { user_id: user.id } : null, error: null }); };
    q.upsert = function (l) { dados[tab][l.id] = l.dados; return resposta({ error: null }); };
    q.update = function (l) { q._op = "update"; q._v = l; return q; };
    q.delete = function () { q._op = "delete"; return q; };
    q.then = function (ok, falha) {
      var r;
      if (q._op === "update") { if (dados[tab][q._f]) { dados[tab][q._f] = q._v.dados; r = { data: [{ id: q._f }], error: null }; } else r = { data: [], error: null }; }
      else if (q._op === "delete") { delete dados[tab][q._f]; r = { error: null }; }
      else { var ids = Object.keys(dados[tab] || {}).sort().filter(function (id) { return q._gt == null || id > q._gt; }).slice(0, q._lim || undefined); r = { data: ids.map(function (id) { return { id: id, dados: dados[tab][id] }; }), error: null }; }
      return Promise.resolve(r).then(ok, falha);
    };
    return q;
  }
  window.supabase = { createClient: function () { return {
    auth: {
      getSession: function () { return resposta({ data: { session: logado ? { user: user } : null } }); },
      onAuthStateChange: function (f) { ouvinte = f; return { data: { subscription: { unsubscribe: function () {} } } }; },
      signInWithPassword: function (c) { return resposta(c.password === "senha1234" ? { data: { session: { user: user } }, error: null } : { data: {}, error: { message: "Invalid login credentials" } }); },
      resetPasswordForEmail: function () { return resposta({ error: null }); },
      updateUser: function () { return resposta({ error: null }); },
      signOut: function () { return resposta({ error: null }); }
    },
    from: consulta,
    rpc: function (nome, p) { var tab = nome === "juntar_documento" ? "documentos" : "config"; if (!dados[tab][p.p_id]) return resposta({ data: [], error: null }); dados[tab][p.p_id] = Object.assign({}, dados[tab][p.p_id], p.p_campos); return resposta({ data: [p.p_id], error: null }); },
    channel: function () { var c = { on: function () { return c; }, subscribe: function () { return c; } }; return c; },
    storage: { from: function () { return {
      upload: function () { return resposta({ data: {}, error: null }); }, remove: function () { return resposta({ error: null }); },
      createSignedUrl: function (id) { return resposta({ data: { signedUrl: "https://exemplo.supabase.co/storage/v1/object/sign/pdfs/" + id }, error: null }); } }; } }
  }; } };
})();
