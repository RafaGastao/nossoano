// Nosso Ano: servidor da retrospectiva de presente.
// Guarda os textos num banco SQLite e as mídias numa pasta, e só entrega
// um presente para quem tem o link secreto dele.
const express = require('express');
const multer = require('multer');
const QRCode = require('qrcode');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./storage');

const PORT = process.env.PORT || 3000;
const SECRET = store.secret;
const MAX_MOMENTS = 10;
const MAX_FILE = store.maxFile;
const MAX_MB = Math.round(MAX_FILE / 1024 / 1024);

// ---------- utilidades ----------
const token = (bytes) => crypto.randomBytes(bytes).toString('base64url');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const FILE_RE = /^[A-Za-z0-9_-]{16}\.(jpg|jpeg|png|gif|webp|mp4|webm|mov|mp3|m4a|ogg|wav|aac)$/;

function hashPass(pass) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(pass, salt, 32).toString('hex');
}
function checkPass(pass, stored) {
  const [salt, hash] = stored.split(':');
  const got = crypto.scryptSync(String(pass), Buffer.from(salt, 'hex'), 32);
  return crypto.timingSafeEqual(got, Buffer.from(hash, 'hex'));
}
function sameHash(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
// O valor do cookie depende da senha atual: trocar a senha (ou atualizar o site) invalida acessos antigos.
const unlockValue = (gift) => crypto.createHmac('sha256', SECRET).update('view2:' + gift.id + ':' + (gift.pass_hash || '')).digest('base64url');
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function isUnlocked(req, gift) {
  if (!gift.pass_hash) return true;
  const c = cookies(req)['u_' + gift.id];
  return !!c && sameHash(c, unlockValue(gift));
}
function setCookie(req, res, name, value) {
  res.cookie(name, value, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 864e5, path: '/' });
}
const setUnlock = (req, res, gift) => setCookie(req, res, 'u_' + gift.id, unlockValue(gift));
const editorValue = (id) => crypto.createHmac('sha256', SECRET).update('edit:' + id).digest('base64url');
function isEditor(req, gift) {
  const c = cookies(req)['e_' + gift.id];
  return !!c && sameHash(c, editorValue(gift.id));
}
function baseUrl(req) {
  return (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}
const clean = (s, max) => String(s ?? '').slice(0, max);

// ---------- upload ----------
const ALLOWED = /^(image\/(jpeg|png|gif|webp)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp3|mp4|x-m4a|ogg|wav|x-wav|aac))$/;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/aac': 'aac' };
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = store.stagingDir(req.giftId);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, token(12) + '.' + EXT[file.mimetype]),
  }),
  limits: { fileSize: MAX_FILE, files: MAX_MOMENTS + 1, fields: 5 },
  fileFilter: (req, file, cb) => cb(null, ALLOWED.test(file.mimetype)),
});

// Monta os dados do presente a partir do formulário e dos arquivos enviados.
// Mídias já existentes (numa edição) chegam como {keep: "nome.jpg"}.
function buildData(body, files, old) {
  let input;
  try { input = JSON.parse(body.data || '{}'); } catch { throw new Error('Dados inválidos'); }
  const byField = Object.fromEntries((files || []).map((f) => [f.fieldname, f]));
  const oldFiles = new Set(old ? listFiles(old) : []);
  const pick = (field, keep, kind) => {
    const f = byField[field];
    if (f) return { file: f.filename, type: f.mimetype.split('/')[0] };
    if (keep && oldFiles.has(keep.file) && FILE_RE.test(keep.file)) return { file: keep.file, type: keep.type === 'video' ? 'video' : kind };
    return null;
  };
  const moments = (Array.isArray(input.moments) ? input.moments : []).slice(0, MAX_MOMENTS).map((m, i) => {
    const media = pick('media_' + i, m.keep, 'image');
    return { month: clean(m.month, 20), text: clean(m.text, 400), ...(media || {}) };
  });
  const youtube = /^[A-Za-z0-9_-]{11}$/.test(input.youtube || '') ? input.youtube : null;
  const music = youtube ? null : pick('music', input.keepMusic ? { file: input.keepMusic } : null, 'audio');
  return {
    from: clean(input.from, 60), to: clean(input.to, 60), title: clean(input.title, 80),
    year: clean(input.year, 8), color: Math.max(0, Math.min(9, +input.color || 0)),
    message: clean(input.message, 1000), moments, music: music ? music.file : null, youtube,
  };
}
function listFiles(data) {
  return [...data.moments.map((m) => m.file), data.music].filter(Boolean);
}
const removeUnused = (id, data) => store.removeUnused(id, new Set(listFiles(data)));
const getGift = async (id) => (ID_RE.test(id) ? store.get(id) : null);
// Repassa erros de funções async para o tratador de erros do Express.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
async function links(req, id, editKey) {
  const view = `${baseUrl(req)}/p/${id}`;
  return {
    id, viewUrl: view,
    editUrl: editKey ? `${baseUrl(req)}/e/${id}#${editKey}` : undefined,
    qrSvg: await QRCode.toString(view, { type: 'svg', margin: 1, color: { dark: '#7a0f35', light: '#ffffff' } }),
  };
}
function authEdit(req, gift) {
  const key = req.get('x-edit-key') || '';
  return gift && key && sameHash(sha(key), gift.edit_hash);
}

// ---------- app ----------
const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use((req, res, next) => {
  // Presentes não aparecem no Google e o link não vaza para outros sites.
  res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' });
  next();
});
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));

const send = (file) => (req, res) => res.sendFile(path.join(__dirname, 'public', file));
app.get('/p/:id', async (req, res, next) => {
  try {
    if (await getGift(req.params.id)) return send('gift.html')(req, res);
    res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
  } catch (e) { next(e); }
});
app.get('/e/:id', send('index.html'));

// Criar presente
app.post('/api/gifts', (req, res, next) => { req.giftId = token(16); next(); }, upload.any(), async (req, res) => {
  try {
    const data = buildData(req.body, req.files);
    const editKey = token(24);
    const pass = clean(req.body.password, 100);
    const now = new Date().toISOString();
    const used = new Set(listFiles(data));
    await store.commitFiles(req.giftId, (req.files || []).filter((f) => used.has(f.filename)));
    await store.insert({ id: req.giftId, edit_hash: sha(editKey), pass_hash: pass ? hashPass(pass) : null, data: JSON.stringify(data), created_at: now, updated_at: now });
    await store.discardStaged(req.giftId, used);
    res.status(201).json(await links(req, req.giftId, editKey));
  } catch (e) {
    console.error(e);
    await store.removeAll(req.giftId).catch(() => {});
    res.status(400).json({ error: e.message });
  }
});

// Editar presente (só com a chave de edição)
app.put('/api/gifts/:id', async (req, res, next) => {
  try {
    const gift = await getGift(req.params.id);
    if (!authEdit(req, gift)) return res.status(403).json({ error: 'Sem permissão para editar' });
    req.giftId = gift.id; req.gift = gift; next();
  } catch (e) { next(e); }
}, upload.any(), async (req, res) => {
  const old = JSON.parse(req.gift.data);
  const added = [];
  try {
    const data = buildData(req.body, req.files, old);
    let pass = req.gift.pass_hash;
    if (req.body.password === '-') pass = null;
    else if (req.body.password) pass = hashPass(clean(req.body.password, 100));
    const used = new Set(listFiles(data));
    const fresh = (req.files || []).filter((f) => used.has(f.filename));
    added.push(...fresh.map((f) => f.filename));
    await store.commitFiles(req.gift.id, fresh);
    await store.update({ id: req.gift.id, pass_hash: pass, data: JSON.stringify(data), updated_at: new Date().toISOString() });
    await store.discardStaged(req.gift.id, used);
    await removeUnused(req.gift.id, data);
    res.json(await links(req, req.gift.id));
  } catch (e) {
    console.error(e);
    await store.discardStaged(req.gift.id, new Set(listFiles(old))).catch(() => {});
    await removeUnused(req.gift.id, old).catch(() => {});
    res.status(400).json({ error: e.message });
  }
});

// Ler presente: quem tem o link vê; se tiver senha, precisa desbloquear antes.
app.get('/api/gifts/:id', wrap(async (req, res) => {
  const gift = await getGift(req.params.id);
  if (!gift) return res.status(404).json({ error: 'Presente não encontrado' });
  const editing = authEdit(req, gift);
  if (!editing && !isUnlocked(req, gift)) return res.status(401).json({ locked: true });
  const data = JSON.parse(gift.data);
  // Quem edita também precisa ver as próprias fotos quando o presente tem senha.
  // Usa um cookie separado, que só libera as mídias: assim a página do presente
  // continua pedindo a senha mesmo no navegador de quem criou.
  if (editing && gift.pass_hash) setCookie(req, res, 'e_' + gift.id, editorValue(gift.id));
  res.set('Cache-Control', 'no-store');
  res.json({ ...data, hasPassword: !!gift.pass_hash, ...(editing ? await links(req, gift.id) : {}) });
}));

app.post('/api/gifts/:id/unlock', express.json(), wrap(async (req, res) => {
  const gift = await getGift(req.params.id);
  if (!gift) return res.status(404).json({ error: 'Presente não encontrado' });
  if (gift.pass_hash && !checkPass(req.body?.password || '', gift.pass_hash)) return res.status(401).json({ error: 'Senha errada' });
  setUnlock(req, res, gift);
  res.json({ ok: true });
}));

// Mídias: só dentro do presente certo, com nome aleatório, e respeitando a senha.
app.get('/m/:id/:file', wrap(async (req, res) => {
  const { id, file } = req.params;
  const gift = FILE_RE.test(file) && await getGift(id);
  if (!gift || !listFiles(JSON.parse(gift.data)).includes(file)) return res.sendStatus(404);
  if (!isUnlocked(req, gift) && !isEditor(req, gift)) return res.sendStatus(401);
  await store.sendMedia(req, res, id, file);
}));

app.use(async (err, req, res, next) => {
  if (err.code !== 'LIMIT_FILE_SIZE') console.error(err);
  if (req.gift) await store.discardStaged(req.gift.id, new Set(listFiles(JSON.parse(req.gift.data)))).catch(() => {});
  else if (req.giftId) await store.removeAll(req.giftId).catch(() => {});
  const msg = err.code === 'LIMIT_FILE_SIZE' ? `Arquivo grande demais (máximo ${MAX_MB} MB)` : err.name === 'MulterError' ? 'Erro ao enviar' : 'Erro no servidor, tente de novo';
  if (!res.headersSent) res.status(err.name === 'MulterError' ? 400 : 500).json({ error: msg });
});

store.init().catch((e) => console.error('Erro ao preparar o armazenamento:', e.message)).finally(() => {
  app.listen(PORT, () => console.log(`Nosso Ano rodando em http://localhost:${PORT} (guardando em: ${store.name})`));
});
