# Pedidos Vladmir Garcia

Sistema do representante comercial Vladmir Garcia para guardar e analisar os pedidos da **Krona**, da **Condor** e da **Viqua**.
Ele importa os PDFs (vários de uma vez), lê os itens e os valores, organiza por dia, mês e ano e mostra indicadores
separados por empresa e consolidados. Funciona em celular e tablet.

## Como é montado

| Parte | Onde fica | Para que serve |
|---|---|---|
| Site | GitHub Pages (pasta `docs/`) | As telas. Só código, nenhum dado. |
| Banco de dados | Supabase (Postgres) | Pedidos e configurações. |
| Login | Supabase Auth | Usuário (e-mail) e senha. |
| PDFs originais | Supabase Storage, pasta privada `pdfs` | Os arquivos enviados. |

Quem protege os dados é o banco: sem login ninguém lê nada, e mesmo com login só entra quem está na tabela `membros`.

## Arquivos

- `orcamentos.html` — a página (telas, estilos e lógica). É a fonte única: serve ao Artifact e ao site.
- `parser.js` — leitor dos PDFs da Krona (Gamatec), da Condor e da Viqua (Mercanet).
- `backend-supabase.js` — login e ligação com o Supabase (só no site).
- `config.js` — endereço e chave pública do Supabase.
- `vendor/` — bibliotecas de terceiros guardadas no projeto: supabase-js 2.45.4 (MIT) e pdf.js 3.11.174 (Apache-2.0).
- `build.py` — gera a pasta `docs/` (o site publicado) e confere se os arquivos de `vendor/` são os oficiais.
- `supabase/schema.sql` — tabelas, regras de acesso e pasta de PDFs.
- `testes/` — testes do leitor de PDF.

## Colocar no ar (uma vez)

1. **Criar o projeto no Supabase** (supabase.com → New project). Região: São Paulo.
2. **Criar o banco**: SQL Editor → colar `supabase/schema.sql` inteiro → Run.
3. **Fechar o cadastro público**: Authentication → Sign In / Providers → desligar "Allow new users to sign up" e "Allow anonymous sign-ins".
   No provedor Email, colocar o tamanho mínimo da senha em 8 e ligar a proteção contra senhas vazadas, se disponível.
4. **Criar os usuários**: Authentication → Users → Add user (e-mail e senha, marcar "Auto Confirm User").
5. **Liberar cada usuário**: SQL Editor, uma vez por pessoa:
   ```sql
   insert into public.membros (user_id, nome)
     select id, 'Vladmir Garcia' from auth.users where email = 'EMAIL-DELE'
     on conflict (user_id) do nothing;
   ```
6. **Endereço do site no Supabase**: Authentication → URL Configuration → em "Site URL" e "Redirect URLs" colocar o
   endereço do site (necessário para o "Esqueci minha senha").
   Atenção: o envio de e-mail padrão do Supabase é limitado (poucos e-mails por hora e, em projetos novos, só para
   endereços da própria equipe). Para o "Esqueci minha senha" funcionar para todos, configure um SMTP próprio em
   Authentication → Emails. Sem isso, o administrador troca a senha pelo painel (Authentication → Users).
7. **Preencher `config.js`** com Project URL e a chave pública (Settings → API Keys → anon/publishable).
8. **Gerar e publicar**:
   ```
   python build.py
   git add -A && git commit -m "Configura Supabase" && git push
   ```

## Atualizar o sistema depois

Altere `orcamentos.html` (ou `parser.js`), rode `python build.py`, faça commit e push. O site atualiza em 1 a 2 minutos.

## Testes do leitor de PDF

```
cd testes
npm install
node testar-bordas.js
node testar-leitor.js "caminho/do/arquivo.pdf"
```

## Segurança, em resumo

- A chave em `config.js` é a **pública**. A chave `service_role` nunca entra no projeto.
- Os PDFs de clientes e os dados de teste estão no `.gitignore` e não vão para o Git.
- O site só executa scripts dele mesmo (as bibliotecas ficam em `vendor/`, com impressão digital conferida no build).
- Depois de mudar `config.js`, rode sempre `python build.py`: é o build que escreve o endereço do Supabase na política de segurança.
- Não há canal de tempo real: o site relê os dados quando a pessoa volta para ele (ou a cada 2 minutos aberto).
- Anotações e comissão são gravadas campo a campo dentro do banco, então dois aparelhos não se sobrescrevem.
- O site não abre dentro de outra página (moldura).
- Consultas em SQL para BI: visões `vw_pedidos` e `vw_itens`.
