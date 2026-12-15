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

- `server.js`: o servidor. Guarda os textos no banco `data/nossoano.db` (SQLite) e as fotos, vídeos e músicas em `data/uploads/<id do presente>/`.
- `public/index.html`: o editor, onde se monta o presente.
- `public/gift.html`: a página que quem recebe abre pelo link ou QR code.
- `public/player.js`: desenha as telas do presente (tipo stories) e toca a música, por arquivo ou por link do YouTube. É usado pelas duas páginas.
- `public/style.css`: o visual.

## Privacidade

- Cada presente tem um código aleatório de 22 caracteres no link. Não dá pra adivinhar e não existe lista pública de presentes.
- As mídias ficam num endereço secreto do próprio presente e só são entregues se o presente existir.
- Senha opcional: com senha, nem os textos nem as fotos aparecem antes de digitar a senha.
- Quem cria recebe um link de edição separado (a chave fica depois do `#`). O servidor guarda só um resumo (hash) dessa chave e da senha.
- As páginas avisam o Google para não indexar e não mandam o link para outros sites.

## Para colocar no ar

Precisa de uma hospedagem que rode Node.js e tenha um disco que não se apaga (Railway, Render com disco, uma VPS etc.). Configure:

- `PORT`: porta (a hospedagem costuma definir sozinha).
- `DATA_DIR`: pasta do disco permanente, onde ficam o banco e as mídias.
- `BASE_URL`: endereço do site, por exemplo `https://nossoano.com.br`, para os links e o QR code saírem certos.

Use sempre HTTPS em produção.

## Publicar no Render

O arquivo `render.yaml` já deixa tudo configurado (Node 22, disco permanente em `/var/data`, `DATA_DIR` e `COOKIE_SECRET`).

1. Entre em https://dashboard.render.com e conecte sua conta do GitHub.
2. Clique em **New > Blueprint** e escolha o repositório `nossoano`.
3. Confirme. O Render cria o serviço com o disco de 1 GB no plano Starter (o disco não funciona no plano grátis).
4. Quando terminar, abra o endereço `https://nossoano-xxxx.onrender.com` que aparece no painel.
5. Opcional: em **Environment**, crie `BASE_URL` com esse endereço (ou com seu domínio próprio).

Cada vez que algo for enviado para a branch `main` no GitHub, o Render publica a nova versão sozinho.
