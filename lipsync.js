/* AI Lip-Sync Studio for Бот: Sync Labs ONLY */
(() => {
  'use strict';

  const API = '';
  const MAX_DURATION = 15;
  const DB_NAME = 'bot_media_db_v1';
  const DB_VERSION = 1;
  const STORE_NAME = 'videos';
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
  if ($('#p-lipsync') || tabBar.querySelector('[data-t="lipsync"]')) return;

  function openMediaDb() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB не се поддържа.'));
        return;
      }

      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, {
            keyPath: 'id',
            autoIncrement: true
          });
          store.createIndex('source', 'source', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };

      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Грешка при отваряне на базата.'));
    });
  }

  async function saveHistoryRecord(record) {
    const db = await openMediaDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.add(record);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  }

  async function listHistoryBySource(source) {
    const db = await openMediaDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const idx = store.index('source');
      const req = idx.getAll(source);
      req.onsuccess = () => {
        const rows = (req.result || []).sort((a, b) => b.createdAt - a.createdAt);
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  }

  async function deleteHistoryRecord(id) {
    const db = await openMediaDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  }

  async function clearHistoryBySource(source) {
    const rows = await listHistoryBySource(source);
    for (const row of rows) {
      await deleteHistoryRecord(row.id);
    }
  }

  window.BotMediaStore = {
    openMediaDb,
    saveHistoryRecord,
    listHistoryBySource,
    deleteHistoryRecord,
    clearHistoryBySource
  };

  const css = make('style');

  css.textContent = `
    #stu.lipsync-mode #tray,
    #stu.lipsync-mode>.bar {
      display:none!important
    }
    #p-lipsync {gap:12px}
    #p-lipsync .ls-card {
      background:#292929;
      border:1px solid #3b3b3b;
      border-radius:14px;
      padding:13px;
      display:flex;
      flex-direction:column;
      gap:9px
    }
    #p-lipsync .ls-title {
      font-size:15px;
      font-weight:650
    }
    #p-lipsync .ls-muted {
      font-size:13px;
      color:#aaa;
      line-height:1.45
    }
    #p-lipsync .ls-file {
      display:block;
      width:100%;
      padding:12px;
      border-radius:10px;
      background:#353535;
      color:#fff;
      border:1px dashed #555;
      font:inherit
    }
    #p-lipsync .ls-preview {
      width:100%;
      max-height:300px;
      object-fit:contain;
      background:#111;
      border-radius:10px;
      display:none
    }
    #p-lipsync audio {
      width:100%;
      display:none
    }
    #p-lipsync .ls-consent {
      display:flex;
      align-items:flex-start;
      gap:9px;
      font-size:13px;
      color:#ddd
    }
    #p-lipsync .ls-consent input {
      margin-top:4px;
      flex-shrink:0
    }
    #p-lipsync .ls-action {
      width:100%;
      border:0;
      border-radius:11px;
      padding:13px;
      background:#fff;
      color:#111;
      font:inherit;
      font-weight:700
    }
    #p-lipsync .ls-action:disabled {
      opacity:.45
    }
    #p-lipsync .ls-cancel {
      width:100%;
      border:1px solid #666;
      border-radius:11px;
      padding:11px;
      background:#383838;
      color:#fff;
      font:inherit
    }
    #p-lipsync .ls-status {
      font-size:14px;
      color:#ddd;
      min-height:22px;
      text-align:center;
      white-space:pre-wrap
    }
    #p-lipsync .ls-result {
      display:none;
      flex-direction:column;
      gap:10px
    }
    #p-lipsync video {
      width:100%;
      max-height:65dvh;
      background:#000;
      border-radius:12px
    }
    #p-lipsync .ls-download {
      display:block;
      text-align:center;
      text-decoration:none;
      background:#333;
      color:#fff;
      border-radius:10px;
      padding:12px
    }
    #p-lipsync .ls-cost {
      font-size:12px;
      color:#aaa;
      line-height:1.5
    }
    #p-lipsync .ls-quote {
      display:none;
      padding:12px;
      background:#202020;
      border:1px solid #666;
      border-radius:10px;
      font-size:14px;
      line-height:1.5;
      white-space:pre-wrap
    }
    #p-lipsync .ls-trim {
      display:none;
      gap:8px;
      padding:12px;
      background:#202020;
      border-radius:10px
    }
    #p-lipsync .ls-trim input[type=range] {
      width:100%;
      accent-color:#fff
    }
    #p-lipsync .ls-trim-label {
      display:flex;
      justify-content:space-between;
      gap:8px;
      font-size:13px;
      color:#ddd
    }
    #p-lipsync .ls-hist-head {
      display:flex;
      align-items:center;
      justify-content:space-between;
      gap:8px
    }
    #p-lipsync .ls-small-btn {
      border:1px solid #4d4d4d;
      background:#343434;
      color:#fff;
      border-radius:8px;
      padding:6px 10px;
      font:inherit;
      font-size:12px;
      cursor:pointer
    }
    #p-lipsync .ls-hist-list {
      display:flex;
      flex-direction:column;
      gap:8px
    }
    #p-lipsync .ls-hist-item {
      background:#202020;
      border:1px solid #363636;
      border-radius:10px;
      padding:10px;
      display:flex;
      flex-direction:column;
      gap:6px
    }
    #p-lipsync .ls-hist-meta {
      font-size:12px;
      color:#bbb
    }
    #p-lipsync .ls-hist-actions {
      display:flex;
      gap:8px;
      flex-wrap:wrap
    }
  `;

  document.head.appendChild(css);

  const tab = make('button', {
    type: 'button',
    'data-t': 'lipsync',
    text: '🎤 Lip-Sync'
  });

  tabBar.appendChild(tab);

  const panel = make('div', {
    id: 'p-lipsync',
    class: 'pn'
  });

  panel.innerHTML = `
    <div class="ls-card">
      <div class="ls-title">1. Снимка на лицето</div>
      <div class="ls-muted">
        Качи ясна снимка с фронтално и добре осветено лице.
        Снимката се кадрира автоматично във формат 9:16.
      </div>
      <input class="ls-file" id="ls-image"
        type="file" accept="image/jpeg,image/png,image/webp">
      <img class="ls-preview" id="ls-image-preview"
        alt="Преглед на снимката за Lip-Sync">
    </div>

    <div class="ls-card">
      <div class="ls-title">2. Твоята песен</div>
      <div class="ls-muted">
        Качи MP3, WAV, M4A, AAC или OGG.
        Можеш да избереш откъс от цялата песен.
        Sync Labs приема максимум 15 секунди.
      </div>

      <input class="ls-file" id="ls-audio"
        type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg">

      <audio id="ls-audio-preview" controls></audio>
      <div class="ls-muted" id="ls-audio-name"></div>

      <div class="ls-trim" id="ls-trim">
        <div class="ls-title">Избери откъс от песента</div>

        <div class="ls-muted">
          Премести плъзгача, за да избереш откъде да започнат
          15-те секунди.
        </div>

        <input id="ls-start" type="range"
          min="0" max="0" step="0.1" value="0">

        <div class="ls-trim-label">
          <span id="ls-start-label">Начало: 0.0 сек.</span>
          <span id="ls-end-label">Край: 15.0 сек.</span>
        </div>

        <div class="ls-muted" id="ls-trim-status">
          Подготвям откъса…
        </div>
      </div>
    </div>

    <div class="ls-card">
      <div class="ls-title">3. AI услуга</div>
      <div class="ls-muted">
        Sync Labs · максимум 15 секунди.
        fal.ai не се използва.
      </div>
      <div class="ls-muted" id="ls-provider-info">
        Проверявам връзката със Sync Labs…
      </div>
    </div>

    <div class="ls-card">
      <div class="ls-title">4. Потвърждение</div>

      <label class="ls-consent">
        <input id="ls-consent" type="checkbox">
        <span>
          Потвърждавам, че имам право да използвам тази снимка
          и този аудиозапис, и давам съгласие файловете да бъдат
          изпратени към Sync Labs.
        </span>
      </label>

      <button class="ls-action" id="ls-generate"
        type="button" disabled>
        Провери цена и кредити
      </button>

      <div class="ls-quote" id="ls-quote">
        <div id="ls-quote-text"></div>

        <label class="ls-consent" style="margin-top:12px">
          <input id="ls-cost-confirm" type="checkbox">
          <span>
            Прегледах оценката и изрично потвърждавам,
            че желая да изпратя заявката за генериране.
          </span>
        </label>

        <button class="ls-action" id="ls-confirm-generate"
          type="button" disabled style="margin-top:10px">
          Потвърждавам и стартирам
        </button>
      </div>

      <button class="ls-cancel" id="ls-cancel"
        type="button" hidden>
        Спри изчакването
      </button>

      <div class="ls-status" id="ls-status" aria-live="polite">
        Първо избери снимка и песен.
      </div>

      <div class="ls-cost" id="ls-cost">
        Няма да се изпраща заявка за видео без предварителна
        оценка и отделно потвърждение.
        Спирането на изчакването не отменя вече изпратена заявка.
      </div>
    </div>

    <div class="ls-card ls-result" id="ls-result">
      <div class="ls-title">Готово видео · 9:16</div>
      <video id="ls-video" controls playsinline></video>
      <a class="ls-download" id="ls-download"
        href="#" target="_blank" rel="noopener">
        ⬇️ Изтегли готовото видео
      </a>
    </div>

    <div class="ls-card" id="ls-history-card">
      <div class="ls-hist-head">
        <div class="ls-title">История на Lip-Sync клиповете</div>
        <button class="ls-small-btn" id="ls-clear-history" type="button">Изчисти</button>
      </div>
      <div class="ls-muted">Клиповете се пазят локално в браузъра за преглед и изтегляне.</div>
      <div class="ls-hist-list" id="ls-history-list"></div>
    </div>
  `;

  clipPanel.insertAdjacentElement('afterend', panel);

  const imageInput = $('#ls-image');
  const audioInput = $('#ls-audio');
  const imagePreview = $('#ls-image-preview');
  const audioPreview = $('#ls-audio-preview');
  const audioName = $('#ls-audio-name');
  const providerInfo = $('#ls-provider-info');
  const consent = $('#ls-consent');
  const generate = $('#ls-generate');
  const cancel = $('#ls-cancel');
  const status = $('#ls-status');
  const resultBox = $('#ls-result');
  const video = $('#ls-video');
  const download = $('#ls-download');
  const quoteBox = $('#ls-quote');
  const quoteText = $('#ls-quote-text');
  const costConfirm = $('#ls-cost-confirm');
  const confirmGenerate = $('#ls-confirm-generate');
  const costInfo = $('#ls-cost');
  const historyList = $('#ls-history-list');
  const clearHistoryBtn = $('#ls-clear-history');

  const trimBox = $('#ls-trim');
  const startSlider = $('#ls-start');
  const startLabel = $('#ls-start-label');
  const endLabel = $('#ls-end-label');
  const trimStatus = $('#ls-trim-status');

  let imageData = null;
  let audioData = null;
  let audioObjectUrl = null;
  let audioDuration = null;
  let originalDuration = null;
  let decodedAudio = null;
  let selectedStart = 0;
  let busy = false;
  let serverReady = false;
  let pollController = null;
  let estimateId = null;
  let idempotencyKey = null;
  let audioProcessing = false;
  let audioVersion = 0;
  let activeResultUrl = null;
  let activeHistoryUrls = [];

  function setStatus(message) {
    status.textContent = message;
  }

  function revokeHistoryUrls() {
    activeHistoryUrls.forEach(u => URL.revokeObjectURL(u));
    activeHistoryUrls = [];
  }

  async function renderLipsyncHistory() {
    revokeHistoryUrls();
    historyList.innerHTML = '';

    let items = [];
    try {
      items = await listHistoryBySource('lipsync');
    } catch {
      historyList.innerHTML = '<div class="ls-muted">Няма достъп до историята.</div>';
      return;
    }

    if (!items.length) {
      historyList.innerHTML = '<div class="ls-muted">Все още няма запазени Lip-Sync клипове.</div>';
      return;
    }

    items.forEach(item => {
      const row = make('div', { class: 'ls-hist-item' });
      const dateStr = new Date(item.createdAt).toLocaleString('bg-BG');
      const durStr = item.duration ? `${Number(item.duration).toFixed(1)} сек.` : '';
      const startStr = typeof item.start === 'number' ? `от ${item.start.toFixed(1)} сек.` : '';
      const metaText = [dateStr, durStr, startStr].filter(Boolean).join(' · ');

      const meta = make('div', { class: 'ls-hist-meta', text: metaText });
      const actions = make('div', { class: 'ls-hist-actions' });

      let playUrl = item.remoteUrl || '';
      if (item.blob instanceof Blob) {
        playUrl = URL.createObjectURL(item.blob);
        activeHistoryUrls.push(playUrl);
      }

      if (playUrl) {
        const playBtn = make('button', {
          type: 'button',
          class: 'ls-small-btn',
          text: '▶ Пусни'
        });
        playBtn.onclick = () => {
          video.src = playUrl;
          download.href = playUrl;
          download.download = `lipsync-${item.id}.mp4`;
          resultBox.style.display = 'flex';
          video.play().catch(() => {});
        };
        actions.appendChild(playBtn);

        const dlLink = make('a', {
          class: 'ls-small-btn',
          href: playUrl,
          download: `lipsync-${item.id}.mp4`,
          text: '⬇️ Свали'
        });
        dlLink.style.textDecoration = 'none';
        actions.appendChild(dlLink);
      }

      const delBtn = make('button', {
        type: 'button',
        class: 'ls-small-btn',
        text: '🗑️ Изтрий'
      });
      delBtn.onclick = async () => {
        await deleteHistoryRecord(item.id);
        renderLipsyncHistory();
      };
      actions.appendChild(delBtn);

      row.append(meta, actions);
      historyList.appendChild(row);
    });
  }

  clearHistoryBtn.addEventListener('click', async () => {
    if (!confirm('Да изтрия ли историята на Lip-Sync клиповете?')) return;
    await clearHistoryBySource('lipsync');
    renderLipsyncHistory();
  });

  async function saveLipsyncClip(videoUrl, downloadUrl) {
    let blob = null;
    const targets = [downloadUrl, videoUrl].filter(Boolean);

    for (const target of targets) {
      try {
        const res = await fetch(target);
        if (res.ok) {
          const b = await res.blob();
          if (b && b.size > 0) {
            blob = b;
            break;
          }
        }
      } catch {
        // Fallback to remote URL if CORS blocks blob fetch
      }
    }

    await saveHistoryRecord({
      source: 'lipsync',
      createdAt: Date.now(),
      duration: audioDuration,
      start: selectedStart,
      remoteUrl: videoUrl,
      blob
    });

    await renderLipsyncHistory();
    return blob;
  }

  function updateButton() {
    const durationOK =
      Number.isFinite(audioDuration) &&
      audioDuration > 0 &&
      audioDuration <= MAX_DURATION;

    const ready =
      serverReady &&
      !!imageData &&
      !!audioData &&
      durationOK &&
      !audioProcessing &&
      consent.checked;

    generate.disabled = busy || !ready;

    cancel.hidden = !busy;

    confirmGenerate.disabled =
      busy ||
      !costConfirm.checked ||
      !estimateId;
  }

  function resetQuote() {
    estimateId = null;
    idempotencyKey = null;

    quoteBox.style.display = 'none';
    costConfirm.checked = false;
    confirmGenerate.disabled = true;
  }

  function blobDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () => resolve(reader.result);

      reader.onerror = () => reject(
        new Error('Не успях да подготвя аудиооткъса.')
      );

      reader.readAsDataURL(blob);
    });
  }

  function portraitJpeg(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();

      img.onload = () => {
        try {
          const W = 720;
          const H = 1280;

          const scale = Math.max(
            W / img.naturalWidth,
            H / img.naturalHeight
          );

          const sw = W / scale;
          const sh = H / scale;
          const sx = (img.naturalWidth - sw) / 2;
          const sy = (img.naturalHeight - sh) / 2;

          const canvas = document.createElement('canvas');
          canvas.width = W;
          canvas.height = H;

          const ctx = canvas.getContext('2d');

          if (!ctx) {
            throw new Error(
              'Браузърът не поддържа обработка на снимки.'
            );
          }

          ctx.drawImage(
            img,
            sx, sy, sw, sh,
            0, 0, W, H
          );

          URL.revokeObjectURL(url);

          resolve(canvas.toDataURL('image/jpeg', 0.88));

        } catch (error) {
          URL.revokeObjectURL(url);
          reject(error);
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Неуспешно зареждане на снимката.'));
      };

      img.src = url;
    });
  }

  function encodeWav(buffer, startSeconds, durationSeconds) {
    const sampleRate = buffer.sampleRate;
    const start = Math.max(
      0,
      Math.floor(startSeconds * sampleRate)
    );

    const length = Math.min(
      Math.floor(durationSeconds * sampleRate),
      buffer.length - start
    );

    if (length <= 0) {
      throw new Error('Избраният аудиооткъс е невалиден.');
    }

    const channels = Math.min(buffer.numberOfChannels, 2);
    const bytesPerSample = 2;
    const blockAlign = channels * bytesPerSample;
    const dataSize = length * blockAlign;

    const arrayBuffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(arrayBuffer);

    function writeString(offset, value) {
      for (let i = 0; i < value.length; i++) {
        view.setUint8(offset + i, value.charCodeAt(i));
      }
    }

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeString(36, 'data');
    view.setUint32(40, dataSize, true);

    const channelData = [];

    for (let channel = 0; channel < channels; channel++) {
      channelData.push(buffer.getChannelData(channel));
    }

    let offset = 44;

    for (let i = 0; i < length; i++) {
      for (let channel = 0; channel < channels; channel++) {
        let sample = channelData[channel][start + i];

        sample = Math.max(-1, Math.min(1, sample));

        const value = sample < 0
          ? sample * 0x8000
          : sample * 0x7FFF;

        view.setInt16(offset, value, true);
        offset += 2;
      }
    }

    return new Blob([arrayBuffer], { type: 'audio/wav' });
  }

  async function prepareAudioClip() {
    if (!decodedAudio || !Number.isFinite(originalDuration)) {
      throw new Error('Аудиофайлът още не е зареден.');
    }

    const duration = Math.min(MAX_DURATION, originalDuration);

    selectedStart = Math.max(
      0,
      Math.min(selectedStart, originalDuration - duration)
    );

    const wavBlob = encodeWav(
      decodedAudio,
      selectedStart,
      duration
    );

    audioData = await blobDataUrl(wavBlob);
    audioDuration = duration;

    trimStatus.textContent =
      `Готов откъс: ${duration.toFixed(1)} секунди.`;

    updateButton();
  }

  function updateTrimLabels() {
    const duration = Math.min(MAX_DURATION, originalDuration || 0);
    const start = Number(startSlider.value) || 0;

    selectedStart = start;

    startLabel.textContent =
      `Начало: ${start.toFixed(1)} сек.`;

    endLabel.textContent =
      `Край: ${(start + duration).toFixed(1)} сек.`;
  }

  function delay(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException(
          'Изчакването е прекъснато.',
          'AbortError'
        ));
        return;
      }

      const timer = setTimeout(done, ms);

      function done() {
        signal.removeEventListener('abort', aborted);
        resolve();
      }

      function aborted() {
        clearTimeout(timer);
        signal.removeEventListener('abort', aborted);

        reject(new DOMException(
          'Изчакването е прекъснато.',
          'AbortError'
        ));
      }

      signal.addEventListener('abort', aborted, { once: true });
    });
  }

  async function api(path, options = {}) {
    const response = await fetch(API + path, options);
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        data.error || `Сървърна грешка (${response.status})`
      );
    }

    return data;
  }

  function numericValue(value) {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : null;
    }

    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value.trim());
      return Number.isFinite(parsed) ? parsed : null;
    }

    return null;
  }

  function formatValue(value) {
    const number = numericValue(value);

    if (number !== null) {
      return number.toFixed(4);
    }

    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }

    return 'не е посочено';
  }

  function updateProviderInfo() {
    resetQuote();

    providerInfo.textContent =
      'Използва се само Sync Labs. ' +
      'Преди генериране се проверяват цената и кредитите.';

    generate.textContent = 'Провери цена и кредити';

    costInfo.textContent =
      'Проверката на оценката не стартира видео. ' +
      'Генерирането започва само след отделно потвърждение.';

    updateButton();
  }

  imageInput.addEventListener('change', async () => {
    imageData = null;
    resetQuote();

    imagePreview.removeAttribute('src');
    imagePreview.style.display = 'none';

    const file = imageInput.files && imageInput.files[0];

    if (!file) {
      updateButton();
      return;
    }

    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      setStatus('Използвай JPG, PNG или WebP снимка.');
      imageInput.value = '';
      updateButton();
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setStatus('Оригиналната снимка трябва да е до 10 MB.');
      imageInput.value = '';
      updateButton();
      return;
    }

    try {
      imageData = await portraitJpeg(file);

      imagePreview.src = imageData;
      imagePreview.style.display = 'block';

      setStatus('Снимката е готова.');

    } catch (error) {
      setStatus(
        error.message || 'Неуспешна обработка на снимката.'
      );
    }

    updateButton();
  });

  audioInput.addEventListener('change', async () => {
    const version = ++audioVersion;

    audioData = null;
    audioDuration = null;
    originalDuration = null;
    decodedAudio = null;
    audioProcessing = true;

    resetQuote();

    trimBox.style.display = 'none';

    if (audioObjectUrl) {
      URL.revokeObjectURL(audioObjectUrl);
      audioObjectUrl = null;
    }

    audioPreview.removeAttribute('src');
    audioPreview.style.display = 'none';
    audioName.textContent = '';

    const file = audioInput.files && audioInput.files[0];

    if (!file) {
      audioProcessing = false;
      updateButton();
      return;
    }

    if (file.size > 18 * 1024 * 1024) {
      setStatus('Аудиофайлът трябва да е до 18 MB.');
      audioInput.value = '';
      audioProcessing = false;
      updateButton();
      return;
    }

    audioObjectUrl = URL.createObjectURL(file);

    audioPreview.src = audioObjectUrl;
    audioPreview.style.display = 'block';

    audioName.textContent =
      `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB`;

    try {
      setStatus('Зареждам песента и подготвям избора на откъс…');

      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

      if (!AudioContextClass) {
        throw new Error(
          'Браузърът не поддържа обработка на аудио.'
        );
      }

      const audioContext = new AudioContextClass();

      try {
        const response = await fetch(audioObjectUrl);
        const arrayBuffer = await response.arrayBuffer();

        decodedAudio = await audioContext.decodeAudioData(arrayBuffer);
      } finally {
        await audioContext.close().catch(() => {});
      }

      if (version !== audioVersion) return;

      originalDuration = decodedAudio.duration;

      if (!Number.isFinite(originalDuration) || originalDuration <= 0) {
        throw new Error('Невалидна продължителност на аудиото.');
      }

      const clipDuration = Math.min(MAX_DURATION, originalDuration);
      const maxStart = Math.max(0, originalDuration - clipDuration);

      startSlider.min = '0';
      startSlider.max = maxStart.toFixed(1);
      startSlider.step = '0.1';
      startSlider.value = '0';

      selectedStart = 0;

      if (originalDuration > MAX_DURATION) {
        trimBox.style.display = 'flex';
        updateTrimLabels();

        trimStatus.textContent =
          'Подготвям първия 15-секунден откъс…';
      } else {
        trimBox.style.display = 'none';
      }

      await prepareAudioClip();

      if (version !== audioVersion) return;

      audioProcessing = false;

      if (originalDuration > MAX_DURATION) {
        setStatus(
          `Песента е ${originalDuration.toFixed(1)} секунди. ` +
          'Избери желаните 15 секунди с плъзгача.'
        );
      } else {
        setStatus(
          `Песента е готова · ${audioDuration.toFixed(1)} секунди.`
        );
      }

    } catch (error) {
      if (version !== audioVersion) return;

      audioData = null;
      audioDuration = null;
      decodedAudio = null;
      audioProcessing = false;

      setStatus(
        error.message || 'Не успях да обработя аудиофайла.'
      );
    }

    updateButton();
  });

  startSlider.addEventListener('input', () => {
    if (!decodedAudio) return;

    updateTrimLabels();

    trimStatus.textContent =
      'Новият откъс ще бъде подготвен при отпускане на плъзгача.';
  });

  startSlider.addEventListener('change', async () => {
    if (!decodedAudio || busy) return;

    const version = audioVersion;

    audioProcessing = true;
    audioData = null;
    audioDuration = null;

    resetQuote();
    updateButton();

    updateTrimLabels();

    trimStatus.textContent = 'Подготвям избрания откъс…';
    setStatus('Изрязвам избраните 15 секунди…');

    try {
      await prepareAudioClip();

      if (version !== audioVersion) return;

      setStatus(
        `Избраният откъс е готов. Начало: ` +
        `${selectedStart.toFixed(1)} секунди.`
      );

    } catch (error) {
      audioData = null;
      audioDuration = null;

      setStatus(
        error.message || 'Не успях да изрежа откъса.'
      );

      trimStatus.textContent = 'Грешка при подготовката на откъса.';
    } finally {
      audioProcessing = false;
      updateButton();
    }
  });

  consent.addEventListener('change', updateButton);
  costConfirm.addEventListener('change', updateButton);

  async function poll(requestId, signal) {
    const started = Date.now();
    const timeoutMs = 25 * 60 * 1000;

    while (Date.now() - started < timeoutMs) {
      if (signal.aborted) {
        throw new DOMException(
          'Изчакването е прекъснато.',
          'AbortError'
        );
      }

      const suffix =
        `?id=${encodeURIComponent(requestId)}` +
        '&provider=sync';

      const result = await api(
        `/api/lipsync/status${suffix}`,
        { signal }
      );

      const state = String(result.status || '').toUpperCase();

      if (
        state === 'COMPLETED' ||
        state === 'SUCCEEDED'
      ) {
        setStatus('Генерирането приключи. Запазвам в историята…');

        const output = await api(
          `/api/lipsync/result${suffix}`,
          { signal }
        );

        if (!output.video_url) {
          throw new Error('Услугата не върна видео файл.');
        }

        const dlUrl = `/api/lipsync/download${suffix}`;
        const savedBlob = await saveLipsyncClip(output.video_url, dlUrl);

        if (activeResultUrl) {
          URL.revokeObjectURL(activeResultUrl);
          activeResultUrl = null;
        }

        if (savedBlob) {
          activeResultUrl = URL.createObjectURL(savedBlob);
          video.src = activeResultUrl;
          download.href = activeResultUrl;
          download.download = `lipsync-${requestId}.mp4`;
        } else {
          video.src = output.video_url;
          download.href = dlUrl;
        }

        resultBox.style.display = 'flex';

        setStatus(
          'Готово! Видеото е запазено в историята и готово за изтегляне.'
        );

        return;
      }

      if (
        state === 'FAILED' ||
        state === 'REJECTED' ||
        state === 'CANCELED' ||
        state === 'CANCELLED'
      ) {
        throw new Error(
          result.error ||
          'AI генерирането не успя. Провери файловете и опитай отново.'
        );
      }

      setStatus(
        state === 'IN_PROGRESS'
          ? 'Sync Labs обработва снимката и песента…'
          : 'Заявката е приета. Изчаквам Sync Labs…'
      );

      await delay(4000, signal);
    }

    throw new Error(
      'Обработката отне твърде дълго. Провери отново след малко.'
    );
  }

  async function startPolling(submitted) {
    if (!submitted.request_id) {
      throw new Error('Не получих номер на заявката.');
    }

    setStatus('Заявката е приета. Стартира AI обработката…');

    await poll(
      submitted.request_id,
      pollController.signal
    );
  }

  async function getSyncEstimate() {
    resetQuote();

    if (!Number.isFinite(audioDuration) || audioDuration <= 0) {
      throw new Error('Не мога да проверя продължителността на аудиото.');
    }

    if (audioDuration > MAX_DURATION) {
      throw new Error(
        'Sync Labs приема максимум 15 секунди аудио.'
      );
    }

    setStatus('Проверявам продължителността, цената и кредитите…');

    const estimate = await api('/api/lipsync/estimate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'sync',
        image_data: imageData,
        audio_data: audioData
      })
    });

    if (!estimate.estimate_id) {
      throw new Error('Не получих валидна оценка от Sync Labs.');
    }

    const rawPrice =
      estimate.estimated_cost ??
      estimate.estimatedGenerationCost ??
      null;

    const price = numericValue(rawPrice);

    if (price === null || price < 0) {
      throw new Error(
        'Sync Labs не върна ясна цена. ' +
        'Генериране няма да започне. Провери акаунта си в Sync Labs.'
      );
    }

    const rawCredits =
      estimate.estimated_credits ??
      estimate.estimatedCredits ??
      null;

    const duration =
      numericValue(estimate.duration) ?? audioDuration;

    if (!Number.isFinite(duration) || duration > MAX_DURATION) {
      throw new Error(
        'Получената оценка е за невалидна продължителност.'
      );
    }

    estimateId = estimate.estimate_id;

    idempotencyKey = (
      typeof crypto !== 'undefined' && crypto.randomUUID
    )
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(
          /[xy]/g,
          c => {
            const r = Math.random() * 16 | 0;
            return (c === 'x' ? r : (r & 3 | 8)).toString(16);
          }
        );

    const priceText = formatValue(rawPrice);
    const creditsText = formatValue(rawCredits);

    quoteText.textContent =
      `Доставчик: Sync Labs\n` +
      `Продължителност: ${duration.toFixed(1)} секунди\n` +
      `Начало на откъса: ${selectedStart.toFixed(1)} секунди\n` +
      `Оценена цена: ${priceText}\n` +
      `Оценени кредити: ${creditsText}\n\n` +
      `ВАЖНО:\n` +
      `Това е предварителна оценка от услугата, а не гаранция ` +
      `за безплатно генериране или за наличен безплатен кредит.\n` +
      `Провери баланса и условията в Sync Labs.\n\n` +
      `Генерирането още НЕ е започнало.`;

    quoteBox.style.display = 'block';
    costConfirm.checked = false;
    confirmGenerate.disabled = true;

    setStatus(
      'Оценката е получена. Генерирането още НЕ е започнало.'
    );
  }

  generate.addEventListener('click', async () => {
    if (
      busy ||
      !serverReady ||
      !imageData ||
      !audioData ||
      audioProcessing ||
      !consent.checked
    ) {
      return;
    }

    generate.disabled = true;

    try {
      await getSyncEstimate();

    } catch (error) {
      resetQuote();
      setStatus(`Проверката не успя: ${error.message}`);

    } finally {
      updateButton();
    }
  });

  confirmGenerate.addEventListener('click', async () => {
    if (
      busy ||
      !serverReady ||
      !estimateId ||
      !idempotencyKey ||
      !costConfirm.checked ||
      !imageData ||
      !audioData ||
      !consent.checked
    ) {
      return;
    }

    busy = true;
    pollController = new AbortController();

    updateButton();

    resultBox.style.display = 'none';

    video.pause();
    video.removeAttribute('src');
    video.load();

    download.removeAttribute('href');

    setStatus('Изпращам изрично потвърдената заявка към Sync Labs…');

    try {
      const submitted = await api('/api/lipsync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'sync',
          image_data: imageData,
          audio_data: audioData,
          estimate_id: estimateId,
          idempotency_key: idempotencyKey,
          cost_confirmed: true
        }),
        signal: pollController.signal
      });

      await startPolling(submitted);

    } catch (error) {
      if (error.name === 'AbortError') {
        setStatus(
          'Спряно е изчакването. Вече изпратената заявка ' +
          'може да продължи и да бъде таксувана.'
        );
      } else {
        setStatus(`Sync Labs: ${error.message}`);
      }

    } finally {
      busy = false;
      pollController = null;

      updateButton();
    }
  });

  cancel.addEventListener('click', () => {
    if (pollController && busy) {
      pollController.abort();
    }
  });

  tab.addEventListener('click', () => {
    tabBar.querySelectorAll('button').forEach(button => {
      button.classList.toggle('on', button === tab);
    });

    studio.querySelectorAll('.pn').forEach(p => {
      p.classList.toggle('on', p === panel);
    });

    studio.classList.add('lipsync-mode');

    const canvas = $('#cv');
    const videoArea = $('#vd');

    if (canvas) canvas.style.display = 'none';
    if (videoArea) videoArea.style.display = 'none';

    renderLipsyncHistory();
    setStatus('Избери снимка и песен, за да започнеш.');
  });

  tabBar.addEventListener('click', event => {
    if (!tab.contains(event.target)) {
      studio.classList.remove('lipsync-mode');
    }
  });

  api('/api/health')
    .then(health => {
      if (!health.sync_configured) {
        serverReady = false;

        providerInfo.textContent =
          'Липсва SYNC_API_KEY. Sync Labs не е конфигуриран.';

        setStatus(
          'Няма връзка със Sync Labs. Провери настройките в Render.'
        );

        updateButton();
        return;
      }

      serverReady = true;

      providerInfo.textContent =
        'Sync Labs е свързан. Използва се само Sync Labs.';

      costInfo.textContent =
        'Първо се проверява оценката. ' +
        'Няма автоматично генериране.';

      setStatus(
        'Сървърът е открит. Избери снимка и песен.'
      );

      updateButton();
    })
    .catch(() => {
      serverReady = false;

      providerInfo.textContent =
        'Не мога да проверя връзката със Sync Labs.';

      setStatus(
        'Не откривам Lip-Sync сървъра. Провери Render ' +
        'и дали lipsync_server.py работи.'
      );

      updateButton();
    });

  renderLipsyncHistory();
  updateProviderInfo();
})();
