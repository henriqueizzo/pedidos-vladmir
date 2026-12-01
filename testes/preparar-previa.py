"""Monta em _previa/ uma cópia do site de produção ligada a um Supabase de mentira (testes/mock-supabase.js),
para conferir as telas no computador sem precisar de um projeto real.

Uso:  python build.py && python testes/preparar-previa.py
      cd _previa && python -m http.server 8799      (abrir http://localhost:8799/)
Entrar com qualquer e-mail e a senha senha1234. Endereços úteis: ?logado (já entra) e ?logado&semacesso.
"""
import json, re, shutil
from pathlib import Path

R = Path(__file__).parent.parent
P = R / "_previa"
if P.exists():
    shutil.rmtree(P)
shutil.copytree(R / "docs", P)

docs = {}
def add(arquivo, **campos):
    o = json.load(open(R / "testes" / arquivo, encoding="utf-8"))
    o.update(obs="", pdfId="0123456789abcdef0123456789abcdef", tipoLido=o["tipo"])
    o.update(campos)
    docs[o["empresa"] + "-" + re.sub(r"[^A-Za-z0-9-]", "-", o["numero"])] = o  # mesmo id que a página monta

# Os três documentos reais lidos pelo testar-leitor.js, mais variações inventadas só para a prévia.
add("krona-P33613.json"); add("krona-P33875.json"); add("condor-730120443754.json"); add("viqua-33720162.json")
base = json.load(open(R / "testes" / "condor-730120443754.json", encoding="utf-8"))
add("condor-730120443754.json", numero="730120449001", emissao="2026-11-20", valorTotal=3310.4, valorMercadoria=3190.0, itens=base["itens"][:9], qtdItens=9)
add("krona-P33875.json", numero="P30001", emissao="2026-06-02", valorTotal=6120.5, valorMercadoria=5030.1)
add("krona-P33613.json", numero="P29001", emissao="2025-08-14", valorTotal=12990.0, valorMercadoria=10720.0)

(P / "dados.js").write_text("window.MOCK_DADOS=" + json.dumps({"documentos": docs, "config": {"geral": {"comissao": {"krona": 3, "condor": 5, "viqua": 3}}}}) + ";", encoding="utf-8")
shutil.copy2(R / "testes" / "mock-supabase.js", P / "mock-supabase.js")
(P / "config.js").write_text('window.APP_CONFIG={supabaseUrl:"https://exemplo.supabase.co",supabaseAnonKey:"chave-publica-de-teste"};', encoding="utf-8")

h = (P / "index.html").read_text(encoding="utf-8")
h2 = re.sub(r'<script src="vendor/supabase\.min\.js"[^>]*></script>', '<script src="dados.js"></script>\n<script src="mock-supabase.js"></script>', h)
assert h2 != h, "não achei o script do Supabase no index.html"
(P / "index.html").write_text(h2, encoding="utf-8")

cliente = "c-" + re.sub(r"\D", "", base["clienteCnpj"])  # ficha de um cliente que existe nos dados locais
# O site se recusa a abrir dentro de moldura (iframe), então a conferência é abrindo cada endereço direto.
print("Abra: http://localhost:8799/index.html  |  ?logado#inicio  |  ?logado#clientes  |  ?logado#" + cliente + "  |  ?logado&semacesso")
print("Prévia pronta em", P)
