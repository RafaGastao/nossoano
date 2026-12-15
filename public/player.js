// Desenha o presente (as telas tipo stories) dentro de um elemento .screen.
// Usado tanto na pré-visualização do editor quanto na página de quem recebe.
window.COLORS = [['#e8336b', '#ff9ebb'], ['#ff6b8b', '#ffb38a'], ['#b44fd8', '#ff9fd2'], ['#ff4d6d', '#ffc857'], ['#1fa99c', '#ff9ebb']];
window.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Lê o código do vídeo de qualquer formato de link do YouTube.
window.youtubeId = (url) => {
  url = String(url || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(url)) return url;
  const m = url.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
};
let ytApi;
function loadYouTube() {
  if (!ytApi) ytApi = new Promise((resolve) => {
    if (window.YT && YT.Player) return resolve();
    window.onYouTubeIframeAPIReady = resolve;
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  });
  return ytApi;
}

window.Player = function (screen, audio, onMusicError) {
  screen.innerHTML = '<div class="yt" aria-hidden="true"><div></div></div><div class="toast" hidden></div><button type="button" class="mbtn" hidden aria-label="Ligar ou desligar a música">♪ Música</button><div class="bars"></div><div class="track" tabindex="0" aria-label="Presente, arraste para o lado"></div><div class="nav"><button type="button" aria-label="Anterior">‹</button><button type="button" aria-label="Próximo">›</button></div>';
  const bars = screen.querySelector('.bars'), track = screen.querySelector('.track');
  const [prev, next] = screen.querySelectorAll('.nav button');
  const ytHost = screen.querySelector('.yt'), toast = screen.querySelector('.toast'), mbtn = screen.querySelector('.mbtn');
  let cur = 0, yt = null, ytId = null, ytOk = false, playing = false;
  const say = (t) => { toast.textContent = t; toast.hidden = false; clearTimeout(say.t); say.t = setTimeout(() => (toast.hidden = true), 6000); };
  function setYouTube(id) {
    if (id === ytId) return;
    ytId = id; ytOk = false;
    if (yt) { yt.destroy(); yt = null; }
    ytHost.innerHTML = '<div></div>';
    if (!id) return;
    loadYouTube().then(() => {
      if (ytId !== id) return;
      yt = new YT.Player(ytHost.firstChild, {
        width: 200, height: 200, videoId: id,
        playerVars: { playsinline: 1, controls: 0, loop: 1, playlist: id, rel: 0 },
        events: {
          onReady: () => { ytOk = true; },
          onError: (e) => {
            ytOk = false;
            const msg = e.data === 101 || e.data === 150 ? 'O dono dessa música no YouTube não deixa ela tocar fora do YouTube. Escolha outro vídeo.' : 'Não deu para tocar essa música do YouTube. Confira o link.';
            say(msg); if (onMusicError) onMusicError(msg);
          },
        },
      });
    });
  }
  const hasMusic = () => !!ytId || !!(audio && audio.getAttribute('src'));
  function play(on) {
    playing = on;
    if (ytId) { if (yt && ytOk) on ? yt.playVideo() : yt.pauseVideo(); else if (on) say('A música ainda está carregando. Toque em ♪ daqui a pouco.'); }
    else if (audio && audio.getAttribute('src')) on ? audio.play().catch(() => {}) : audio.pause();
    mbtn.textContent = on ? '♪ Pausar música' : '♪ Tocar música';
    mbtn.hidden = !hasMusic();
  }
  mbtn.onclick = () => play(!playing);
  const mark = () => [...bars.children].forEach((b, i) => b.classList.toggle('on', i <= cur));
  const go = (i) => {
    cur = Math.max(0, Math.min(track.children.length - 1, i));
    track.scrollTo({ left: cur * track.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    mark();
  };
  track.addEventListener('scroll', () => { const i = Math.round(track.scrollLeft / track.clientWidth); if (i !== cur) { cur = i; mark(); } });
  track.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') go(cur + 1); if (e.key === 'ArrowLeft') go(cur - 1); });
  prev.onclick = () => go(cur - 1);
  next.onclick = () => go(cur + 1);

  // g: {from,to,title,year,color,message,moments:[{month,text,url,type}],musicUrl,youtube}
  this.render = (g) => {
    const [c1, c2] = COLORS[g.color] || COLORS[0];
    const media = (m) => !m.url ? '' : m.type === 'video'
      ? `<video src="${esc(m.url)}" muted autoplay loop playsinline></video>`
      : `<img src="${esc(m.url)}" alt="">`;
    const slides = [
      `<div class="slide cover" style="background:linear-gradient(160deg,${c1},${c2})"><small>Um presente de ${esc(g.from || '...')} para ${esc(g.to || '...')}</small><h3>${esc(g.title || 'Nossa retrospectiva')}</h3><div class="big">${esc(g.year)}</div><button type="button" class="play">Abrir presente</button></div>`,
      ...g.moments.map((m) => `<div class="slide" style="background:linear-gradient(160deg,${c1},${c2})"><div class="bgm">${media(m)}</div><div class="shade"></div><span class="mon">${esc(m.month)}</span><p>${esc(m.text)}</p></div>`),
      `<div class="slide stats" style="background:${c1}"><div><b>${g.moments.length}</b>momentos que viraram história</div><div><b>${new Set(g.moments.map((m) => m.month)).size}</b>meses com lembranças guardadas</div><div><b>1</b>pessoa que fez tudo valer: ${esc(g.to)}</div></div>`,
      `<div class="slide final" style="background:linear-gradient(200deg,${c2},${c1})"><p>${esc(g.message)}</p><div class="sig">Com carinho, ${esc(g.from)}</div></div>`,
    ];
    const keep = cur;
    track.innerHTML = slides.join('');
    bars.innerHTML = slides.map(() => '<i></i>').join('');
    if (audio) { if (g.musicUrl && !g.youtube) { if (audio.getAttribute('src') !== g.musicUrl) audio.src = g.musicUrl; } else { audio.pause(); audio.removeAttribute('src'); } }
    if (ytId && ytId !== (g.youtube || null) && playing) playing = false;
    setYouTube(g.youtube || null);
    if (!hasMusic()) { mbtn.hidden = true; playing = false; }
    track.querySelector('.play').onclick = () => { if (hasMusic()) play(true); go(1); };
    cur = Math.min(keep, slides.length - 1);
    track.scrollLeft = cur * track.clientWidth;
    mark();
  };
};
