// Onde os presentes ficam guardados.
// - Com SUPABASE_URL e SUPABASE_SECRET_KEY: textos na tabela "gifts" do Supabase
//   e fotos/vídeos/músicas num bucket privado do Supabase Storage. Serve para
//   hospedagens sem disco permanente (como o plano grátis do Render).
// - Sem essas variáveis: banco SQLite e mídias na pasta DATA_DIR (padrão: ./data).
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET = process.env.SUPABASE_BUCKET || 'presentes';

module.exports = SB_URL && SB_KEY ? supabaseStore() : localStore();

function localStore() {
  const { DatabaseSync } = require('node:sqlite');
  const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
  const UPLOADS = path.join(DATA, 'uploads');
  fs.mkdirSync(UPLOADS, { recursive: true });

  const secretFile = path.join(DATA, '.secret');
  if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'));

  const db = new DatabaseSync(path.join(DATA, 'nossoano.db'));
  db.exec(`CREATE TABLE IF NOT EXISTS gifts (
    id TEXT PRIMARY KEY,
    edit_hash TEXT NOT NULL,
    pass_hash TEXT,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  const q = {
    get: db.prepare('SELECT * FROM gifts WHERE id = ?'),
    insert: db.prepare('INSERT INTO gifts (id, edit_hash, pass_hash, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'),
    update: db.prepare('UPDATE gifts SET pass_hash = ?, data = ?, updated_at = ? WHERE id = ?'),
  };
  const dir = (id) => path.join(UPLOADS, id);
  const removeUnused = async (id, keep) => {
    for (const f of fs.existsSync(dir(id)) ? fs.readdirSync(dir(id)) : []) if (!keep.has(f)) fs.rmSync(path.join(dir(id), f), { force: true });
  };

  return {
    name: 'local (' + DATA + ')',
    maxFile: 50 * 1024 * 1024,
    secret: fs.readFileSync(secretFile, 'utf8'),
    async init() {},
    async get(id) { return q.get.get(id) || null; },
    async insert(g) { q.insert.run(g.id, g.edit_hash, g.pass_hash, g.data, g.created_at, g.updated_at); },
    async update(g) { q.update.run(g.pass_hash, g.data, g.updated_at, g.id); },
    // Pasta onde o multer grava os arquivos recebidos.
    stagingDir: dir,
    // Os arquivos já estão no lugar certo.
    async commitFiles() {},
    // Apaga os arquivos que chegaram numa tentativa que deu erro.
    async discardStaged(id, keep) { await removeUnused(id, keep); },
    removeUnused,
    async removeAll(id) { fs.rmSync(dir(id), { recursive: true, force: true }); },
    async sendMedia(req, res, id, file) {
      res.set('Cache-Control', 'private, max-age=86400');
      res.sendFile(path.join(dir(id), file));
    },
  };
}

function supabaseStore() {
  const { createClient } = require('@supabase/supabase-js');
  const sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const storage = () => sb.storage.from(BUCKET);
  const TMP = path.join(os.tmpdir(), 'nossoano-uploads');
  const dir = (id) => path.join(TMP, id);
  const fail = (what, error) => { throw new Error(`Supabase (${what}): ${error.message || error}`); };

  const removeUnused = async (id, keep) => {
    const { data, error } = await storage().list(id, { limit: 1000 });
    if (error) fail('listar arquivos', error);
    const drop = (data || []).map((f) => f.name).filter((n) => !keep.has(n)).map((n) => `${id}/${n}`);
    if (drop.length) {
      const { error: e } = await storage().remove(drop);
      if (e) fail('apagar arquivos', e);
    }
  };

  return {
    name: 'Supabase (bucket "' + BUCKET + '")',
    // O plano grátis do Supabase aceita arquivos de até 50 MB.
    maxFile: 50 * 1024 * 1024,
    // Sem disco para guardar a chave dos cookies: usa COOKIE_SECRET ou uma derivada da chave do Supabase.
    secret: process.env.COOKIE_SECRET || crypto.createHmac('sha256', SB_KEY).update('nossoano-cookies').digest('hex'),
    async init() {
      const { error } = await sb.from('gifts').select('id').limit(1);
      if (error) {
        console.error('\n*** A tabela "gifts" não foi encontrada no Supabase. Rode o SQL do LEIAME.md no SQL Editor do Supabase. ***');
        console.error('Detalhe:', error.message, '\n');
      }
      const { data: bucket } = await sb.storage.getBucket(BUCKET);
      if (!bucket) {
        const { error: e } = await sb.storage.createBucket(BUCKET, { public: false });
        if (e) console.error(`*** Não consegui criar o bucket "${BUCKET}" no Supabase Storage: ${e.message}`);
        else console.log(`Bucket "${BUCKET}" criado no Supabase Storage.`);
      }
    },
    async get(id) {
      const { data, error } = await sb.from('gifts').select('*').eq('id', id).maybeSingle();
      if (error) fail('ler presente', error);
      return data;
    },
    async insert(g) {
      const { error } = await sb.from('gifts').insert(g);
      if (error) fail('salvar presente', error);
    },
    async update(g) {
      const { error } = await sb.from('gifts').update({ pass_hash: g.pass_hash, data: g.data, updated_at: g.updated_at }).eq('id', g.id);
      if (error) fail('atualizar presente', error);
    },
    stagingDir: dir,
    // Manda para o Supabase os arquivos que o multer gravou na pasta temporária.
    async commitFiles(id, files) {
      try {
        for (const f of files || []) {
          const body = await fs.openAsBlob(f.path, { type: f.mimetype });
          const { error } = await storage().upload(`${id}/${f.filename}`, body, { contentType: f.mimetype, upsert: false });
          if (error) fail('enviar arquivo', error);
        }
      } finally {
        for (const f of files || []) fs.rmSync(f.path, { force: true });
      }
    },
    async discardStaged(id) { fs.rmSync(dir(id), { recursive: true, force: true }); },
    removeUnused,
    async removeAll(id) {
      fs.rmSync(dir(id), { recursive: true, force: true });
      await removeUnused(id, new Set()).catch(() => {});
    },
    // Só chega aqui quem já passou pela senha: manda para um link temporário do arquivo.
    async sendMedia(req, res, id, file) {
      const { data, error } = await storage().createSignedUrl(`${id}/${file}`, 3600);
      if (error || !data?.signedUrl) return res.sendStatus(404);
      res.set('Cache-Control', 'no-store');
      res.redirect(302, data.signedUrl);
    },
  };
}
