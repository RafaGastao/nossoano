# Nosso Ano

Site onde a pessoa monta uma retrospectiva do ano (fotos, vídeos, música e textos) e manda de presente por link ou QR code.

## Como rodar no seu computador

1. Instale o Node.js 22 ou mais novo (https://nodejs.org), se ainda não tiver.
2. Abra um terminal nesta pasta e rode:

   ```
   npm install
   npm start
   ```

3. Abra http://localhost:3000 no navegador.

## Como funciona

- `server.js`: o servidor.
- `storage.js`: onde os presentes ficam guardados. Com as variáveis do Supabase configuradas, os textos vão para a tabela `gifts` do Supabase e as fotos, vídeos e músicas para um bucket privado (`presentes`) do Supabase Storage. Sem elas (no seu computador), tudo fica na pasta `data/` (banco SQLite e mídias em `data/uploads/<id do presente>/`).
- `public/index.html`: o editor, onde se monta o presente.
- `public/gift.html`: a página que quem recebe abre pelo link ou QR code.
- `public/player.js`: desenha as telas do presente (tipo stories) e toca a música, por arquivo ou por link do YouTube. É usado pelas duas páginas.
- `public/style.css`: o visual.

Cada arquivo pode ter até 50 MB (limite do plano grátis do Supabase).

## Privacidade

- Cada presente tem um código aleatório de 22 caracteres no link. Não dá pra adivinhar e não existe lista pública de presentes.
- As mídias ficam num endereço secreto do próprio presente e só são entregues se o presente existir.
- Senha opcional: com senha, nem os textos nem as fotos aparecem antes de digitar a senha.
- Quem cria recebe um link de edição separado (a chave fica depois do `#`). O servidor guarda só um resumo (hash) dessa chave e da senha.
- As páginas avisam o Google para não indexar e não mandam o link para outros sites.

## Para colocar no ar (Render grátis + Supabase grátis)

### 1. Supabase (onde ficam os presentes)

1. Crie uma conta em https://supabase.com e clique em **New project**. Escolha um nome, uma senha do banco (anote, mas o site não usa) e a região **South America (São Paulo)**.
2. No menu da esquerda, abra **SQL Editor**, cole o texto abaixo e clique em **Run**:

   ```sql
   create table if not exists public.gifts (
     id text primary key,
     edit_hash text not null,
     pass_hash text,
     data text not null,
     created_at text not null,
     updated_at text not null
   );
   alter table public.gifts enable row level security;
   grant all on public.gifts to service_role;
   ```

   A tabela fica trancada para o público. Só o servidor, com a chave secreta, consegue ler e gravar.
3. O bucket `presentes` (privado) para as fotos é criado sozinho na primeira vez que o site liga.
4. Em **Project Settings > API Keys**, copie a **Secret key** (começa com `sb_secret_`). Se o seu projeto só mostrar as chaves antigas, use a `service_role`. Em **Project Settings > Data API** (ou na página inicial do projeto), copie a **Project URL** (`https://xxxx.supabase.co`).

Nunca coloque a chave secreta no código nem no GitHub: ela vai só nas variáveis do Render.

### 2. Render (onde o site roda)

No Web Service, plano **Free**:

- **Build Command:** `npm ci`
- **Start Command:** `npm start`
- Variáveis de ambiente:
  - `NODE_VERSION` = `22`
  - `SUPABASE_URL` = a Project URL
  - `SUPABASE_SECRET_KEY` = a Secret key
  - `BASE_URL` = o endereço do site (opcional, para os links e o QR code saírem certos)
- Não precisa de `DATA_DIR` nem de disco.

No plano grátis o site "dorme" quando ninguém usa, e a primeira visita depois disso demora uns 30 segundos para abrir.

Use sempre HTTPS em produção.
