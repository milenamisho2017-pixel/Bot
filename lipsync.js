/* AI Lip-Sync Studio add-on for Бот. Requires lipsync_server.py on the same origin. */
(() => {
  'use strict';
  const MODEL = 'fal-ai/sync-lipsync/v3/image-to-video';
  const API = '';
  const $ = (s, r = document) => r.querySelector(s);
  const make = (tag, attrs = {}, html = '') => {
    const e = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else e.setAttribute(k, v);
    });
    if (html) e.innerHTML = html;
    return e;
  };

  const tabBar = $('.tabs');
  const studio = $('#stu');
  const clipPanel = $('#p-clip');
  if (!tabBar || !studio || !clipPanel) return;

  const css = make('style');
  css.textContent = `
    #stu.lipsync-mode #tray,#stu.lipsync-mode>.bar{display:none!important}
    #p-lipsync{gap:12px}
    #p-lipsync .ls-card{background:#292929;border:1px solid #3b3b3b;border-radius:14px;padding:13px;display:flex;flex-direction:column;gap:9px}
    #p-lipsync .ls-title{font-size:15px;font-weight:650}
    #p-lipsync .ls-muted{font-size:13px;color:#aaa;line-height:1.45}
    #p-lipsync .ls-file{display:block;width:100%;padding:12px;border-radius:10px;background:#353535;color:#fff;border:1px dashed #666;font:inherit}
    #p-lipsync .ls-preview{width:100%;max-height:300px;object-fit:contain;background:#111;border-radius:10px;display:none}
    #p-lipsync audio{width:100%;display:none}
    #p-lipsync .ls-consent{display:flex;align-items:flex-start;gap:9px;font-size:13px;color:#ddd}
    #p-lipsync .ls-consent input{margin-top:4px;flex-shrink:0}
    #p-lipsync .ls-action{width:100%;border:0;border-radius:11px;padding:13px;background:#fff;color:#111;font:inherit;font-weight:700}
    #p-lipsync .ls-action:disabled{opacity:.45}
    #p-lipsync .ls-status{font-size:14px;color:#ddd;min-height:22px;text-align:center;white-space:pre-wrap}
    #p-lipsync .ls-result{display:none;flex-direction:column;gap:10px}
    #p-lipsync video{width:100%;max-height:65dvh;background:#000;border-radius:12px}
    #p-lipsync .ls-download{display:block;text-align:center;text-decoration:none;background:#333;color:#fff;border-radius:10px;padding:12px}
    #p-lipsync .ls-cost{font-size:12px;color:#999}
  `;
  document.head.appendChild(css);

  const tab = make('button', { type: 'button', 'data-t': 'lipsync', text: '🎤 Lip-Sync' });
  tabBar.appendChild(tab);
  const panel = make('div', { id: 'p-lipsync', class: 'pn' });
  panel.innerHTML = `
    <div class="ls-card">
      <div class="ls-title">1. Снимка на лицето</div>
      <div class="ls-muted">Качи ясна снимка, на която лицето е фронтално и добре осветено. За вертикално видео снимката се кадрира автоматично във формат 9:16.</div>
      <input class="ls-file" id="ls-image" type="file" accept="image/jpeg,image/png,image/webp">
      <img class="ls-preview" id="ls-image-preview" alt="Преглед на снимката за Lip-Sync">
    </div>
    <div class="ls-card">
      <div class="ls-title">2. Твоята песен</div>
      <div class="ls-muted">Качи MP3, WAV, M4A, AAC или OGG. Готовото видео ще следва продължителността на аудиото.</div>
      <input class="ls-file" id="ls-audio" type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg">
      <audio id="ls-audio-preview" controls></audio>
      <div class="ls-muted" id="ls-audio-name"></div>
    </div>
    <div class="ls-card">
      <div class="ls-title">3. Генериране</div>
      <label class="ls-consent"><input id="ls-consent" type="checkbox"><span>Потвърждавам, че имам право да използвам тази снимка и този аудиозапис, и давам съгласие файловете да бъдат изпратени към AI услугата за създаване на видеото.</span></label>
      <button class="ls-action" id="ls-generate" type="button" disabled>✨ Създай реалистично Lip-Sync видео</button>
      <div class="ls-status" id="ls-status" aria-live="polite">Първо избери снимка и песен.</div>
      <div class="ls-cost">AI генерирането е платена услуга на fal.ai. Цената се начислява според дължината на видеото.</div>
    </div>
    <div class="ls-card ls-result" id="ls-result">
      <div class="ls-title">Готово видео · 9:16</div>
      <video id="ls-video" controls playsinline></video>
      <a class="ls-download" id="ls-download" href="#" target="_blank" rel="noopener">⬇️ Изтегли готовото видео</a>
    </div>
  `;
  clipPanel.insertAdjacentElement('afterend', panel);

  const imageInput = $('#ls-image');
  const audioInput = $('#ls-audio');
  const imagePreview = $('#ls-image-preview');
  const audioPreview = $('#ls-audio-preview');
  const audioName = $('#ls-audio-name');
  const consent = $('#ls-consent');
  const generate = $('#ls-generate');
  const status = $('#ls-status');
  const resultBox = $('#ls-result');
  const video = $('#ls-video');
  const download = $('#ls-download');
  let imageData = null;
  let audioData = null;
  let audioObjectUrl = null;
  let busy = false;
  let pollAbort = false;

  function setStatus(s) { status.textContent = s; }
  function updateButton() { generate.disabled = busy || !imageData || !audioData || !consent.checked; }
  function dataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  function portraitJpeg(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const W = 720, H = 1280;
          const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
          const sw = W / scale, sh = H / scale;
          const sx = (img.naturalWidth - sw) / 2;
          const sy = (img.naturalHeight - sh) / 2;
          const canvas = document.createElement('canvas');
          canvas.width = W; canvas.height = H;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
          URL.revokeObjectURL(url);
          resolve(canvas.toDataURL('image/jpeg', 0.9));
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Неуспешно зареждане на снимката.')); };
      img.src = url;
    });
  }
  function delay(ms) { return new Promise(r => setTimeout(r, ms)); }
  async function api(path, options = {}) {
    const response = await fetch(API + path, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Сървърна грешка (${response.status})`);
    return data;
  }

  imageInput.addEventListener('change', async () => {
    imageData = null;
    const f = imageInput.files && imageInput.files[0];
    if (!f) { imagePreview.style.display = 'none'; updateButton(); return; }
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) {
      setStatus('Използвай JPG, PNG или WebP снимка.'); imageInput.value = ''; updateButton(); return;
    }
    if (f.size > 10 * 1024 * 1024) {
      setStatus('Снимката трябва да е до 10 MB.'); imageInput.value = ''; updateButton(); return;
    }
    try {
      imageData = await portraitJpeg(f);
      imagePreview.src = imageData;
      imagePreview.style.display = 'block';
      setStatus('Снимката е готова.');
    } catch (e) { setStatus(e.message); }
    updateButton();
  });

  audioInput.addEventListener('change', async () => {
    audioData = null;
    const f = audioInput.files && audioInput.files[0];
    if (!f) { audioPreview.style.display = 'none'; audioName.textContent = ''; updateButton(); return; }
    if (f.size > 18 * 1024 * 1024) {
      setStatus('Аудиофайлът трябва да е до 18 MB.'); audioInput.value = ''; updateButton(); return;
    }
    if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl);
    audioObjectUrl = URL.createObjectURL(f);
    audioPreview.src = audioObjectUrl;
    audioPreview.style.display = 'block';
    audioName.textContent = `${f.name} · ${(f.size / 1024 / 1024).toFixed(1)} MB`;
    try {
      audioData = await dataUrl(f);
      setStatus('Песента е готова.');
    } catch { setStatus('Не успях да прочета аудиофайла.'); }
    updateButton();
  });
  consent.addEventListener('change', updateButton);

  async function poll(requestId) {
    const started = Date.now();
    while (!pollAbort && Date.now() - started < 25 * 60 * 1000) {
      const s = await api(`/api/lipsync/status?id=${encodeURIComponent(requestId)}`);
      const st = String(s.status || '').toUpperCase();
      if (st === 'COMPLETED') {
        setStatus('Генерирането приключи. Подготвям видеото…');
        const r = await api(`/api/lipsync/result?id=${encodeURIComponent(requestId)}`);
        if (!r.video_url) throw new Error('Услугата не върна видео файл.');
        video.src = r.video_url;
        download.href = `/api/lipsync/download?id=${encodeURIComponent(requestId)}`;
        resultBox.style.display = 'flex';
        setStatus('Готово! Можеш да гледаш и изтеглиш видеото.');
        return;
      }
      if (st === 'FAILED') throw new Error(s.error || 'AI генерирането не успя. Опитай с друга снимка или песен.');
      setStatus(st === 'IN_PROGRESS' ? 'AI обработва снимката и песента…' : 'Заявката е в опашката. Изчаквам свободен AI ресурс…');
      await delay(4000);
    }
    if (pollAbort) throw new Error('Генерирането е прекъснато.');
    throw new Error('Обработката отне твърде дълго. Провери отново след малко.');
  }

  generate.addEventListener('click', async () => {
    if (busy || !imageData || !audioData || !consent.checked) return;
    busy = true; pollAbort = false; updateButton();
    resultBox.style.display = 'none'; video.removeAttribute('src');
    setStatus('Изпращам снимката и песента към AI услугата…');
    try {
      const submitted = await api('/api/lipsync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_data: imageData, audio_data: audioData })
      });
      if (!submitted.request_id) throw new Error('Не получих номер на заявката от AI услугата.');
      setStatus('Заявката е приета. Стартира AI генерирането…');
      await poll(submitted.request_id);
    } catch (e) {
      setStatus(`Неуспешно генериране: ${e.message}`);
    } finally { busy = false; updateButton(); }
  });

  tab.addEventListener('click', () => {
    tabBar.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === tab));
    studio.querySelectorAll('.pn').forEach(p => p.classList.toggle('on', p === panel));
    studio.classList.add('lipsync-mode');
    $('#cv').style.display = 'none'; $('#vd').style.display = 'none';
    setStatus('Избери снимка и песен, за да започнеш.');
  });
  tabBar.addEventListener('click', e => {
    if (e.target !== tab) studio.classList.remove('lipsync-mode');
  });

  api('/api/health').then(h => {
    if (!h.fal_configured) setStatus('Сървърът е открит, но липсва FAL_KEY. Настрой ключа на сървъра, за да генерираш видео.');
  }).catch(() => setStatus('Не откривам Lip-Sync сървъра. Стартирай lipsync_server.py и отвори приложението през него.'));
})();
