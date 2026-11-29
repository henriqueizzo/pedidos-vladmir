"""Gera o site de produção na pasta docs/ a partir de orcamentos.html (a mesma página do Artifact).

Uso:  python build.py
Separa o CSS e o JavaScript em arquivos próprios para o site poder usar uma política de segurança (CSP)
que só aceita scripts do próprio site, e junta a ligação com o Supabase (backend-supabase.js + config.js)
e as bibliotecas guardadas em vendor/.
"""
import base64, hashlib, re, shutil, sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

RAIZ = Path(__file__).parent
SAIDA = RAIZ / "docs"
FONTES = "https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap"
# Bibliotecas de terceiros ficam dentro do projeto (nada de script vindo de outro site).
# As impressões digitais abaixo são dos arquivos oficiais; se alguém trocar um arquivo de vendor/, o build recusa.
VENDOR = {
    "supabase.min.js":   "sha384-GFr3yTh5lJznCbZfpTtXnwboFsxqtTQoeTZCRHhE0579KrRmlCzen5AA8ohaB5ug",  # @supabase/supabase-js 2.45.4 (MIT)
    "pdf.min.js":        "sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e",  # pdf.js 3.11.174 (Apache-2.0)
    "pdf.worker.min.js": "sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2",  # pdf.js 3.11.174 (Apache-2.0)
}

def sri(caminho: Path) -> str:
    return "sha384-" + base64.b64encode(hashlib.sha384(caminho.read_bytes()).digest()).decode()

for nome, esperado in VENDOR.items():
    achado = sri(RAIZ / "vendor" / nome)
    assert achado == esperado, f"vendor/{nome} não é o arquivo oficial (esperado {esperado}, achado {achado})"

fonte = (RAIZ / "orcamentos.html").read_text(encoding="utf-8")
css = re.search(r"<style>\n?(.*?)</style>", fonte, re.S)
js_ini = fonte.rindex("<script>")
js_fim = fonte.rindex("</script>")
assert css and js_ini > 0, "não achei o <style> ou o <script> da página"
app_css = css.group(1)
app_js = fonte[js_ini + len("<script>"):js_fim].lstrip("\n")
corpo = fonte[css.end():js_ini].replace('<script src="parser.js"></script>', "").strip()
assert "<script" not in corpo and "<style" not in corpo, "sobrou script ou style embutido no corpo"

# Mesma base que o Artifact aplica sozinho ao publicar.
base_css = """:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);color-scheme:light}
body{margin:0}
img{max-width:100%}
[hidden]{display:none!important}
"""

config = (RAIZ / "config.js").read_text(encoding="utf-8")
m = re.search(r'supabaseUrl:\s*"(https://[a-z0-9-]+\.supabase\.co)/?"', config)
host = m.group(1) if m else ""
ligar = f"{host} {host.replace('https://', 'wss://')}" if host else "https://*.supabase.co"

csp = "; ".join([
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    "style-src-attr 'unsafe-inline'",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    f"connect-src 'self' {ligar}",
    "worker-src 'self' blob:",
    "form-action 'none'",
    "base-uri 'none'",
    "object-src 'none'",
])

# Guarda o CNAME (domínio próprio), se existir, antes de refazer a pasta.
cname = (SAIDA / "CNAME").read_text(encoding="utf-8") if (SAIDA / "CNAME").exists() else None
if SAIDA.exists():
    shutil.rmtree(SAIDA)
(SAIDA / "vendor").mkdir(parents=True)
if cname:
    (SAIDA / "CNAME").write_text(cname, encoding="utf-8")
(SAIDA / "app.css").write_text(base_css + app_css, encoding="utf-8")
(SAIDA / "app.js").write_text(app_js, encoding="utf-8")
for nome in ("parser.js", "backend-supabase.js", "config.js", "vladimir.jpg"):
    shutil.copy2(RAIZ / nome, SAIDA / nome)
for nome in VENDOR:
    shutil.copy2(RAIZ / "vendor" / nome, SAIDA / "vendor" / nome)
(SAIDA / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
(SAIDA / ".nojekyll").write_text("", encoding="utf-8")

def v(nome: str) -> str:
    """Endereço com um código que muda quando o arquivo muda (o navegador não fica com versão velha)."""
    return f"{nome}?v={hashlib.sha256((SAIDA / nome).read_bytes()).hexdigest()[:10]}"

index = f"""<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="{csp}">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#1f1f22">
<title>Pedidos Vladmir Garcia</title>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="{FONTES}">
<link rel="stylesheet" href="{v('app.css')}">
<link rel="icon" href="vladimir.jpg">
</head>
<body>
{corpo}
<script src="{v('config.js')}"></script>
<script src="vendor/supabase.min.js" integrity="{VENDOR['supabase.min.js']}"></script>
<script src="{v('backend-supabase.js')}"></script>
<script src="{v('parser.js')}"></script>
<script src="{v('app.js')}"></script>
</body>
</html>
"""
(SAIDA / "index.html").write_text(index, encoding="utf-8")
print("Site gerado em", SAIDA)
print("Supabase:", host or "AINDA NÃO CONFIGURADO (preencha config.js e rode de novo)")
