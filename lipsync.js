
/* AI Lip-Sync Studio for Бот: fal.ai + Sync Labs */
(() => {
  'use strict';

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
  if ($('#p-lipsync') || tabBar.querySelector('[data-t="lipsync"]')) return;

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
    #p-lipsync .ls-file,
    #p-lipsync .ls-select {
      display:block;
      width:100%;
      padding:12px;
      border-radius:10px;
      background:#353535;
      color:#fff;
      border:1px solid #555;
      font:inherit
    }
    #p-lipsync .ls-file {
      border-style:dashed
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
      line-height:1.5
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
      </div>
      <input class="ls-file" id="ls-audio"
        type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg">
      <audio id="ls-audio-preview" controls></audio>
      <div class="ls-muted" id="ls-audio-name"></div>
    </div>

    <div class="ls-card">
      <div class="ls-title">3. Избери AI доставчик</div>
      <select class="ls-select" id="ls-provider">
        <option value="fal">fal.ai</option>
        <option value="sync">Sync Labs · до 15 секунди</option>
      </select>
      <div class="ls-muted" id="ls-provider-info">
        Избрана е услугата fal.ai.
      </div>
    </div>

    <div class="ls-card">
      <div class="ls-title">4. Потвърждение</div>

      <label class="ls-consent">
        <input id="ls-consent" type="checkbox">
        <span>
          Потвърждавам, че имам право да използвам тази снимка
          и този аудиозапис, и давам съгласие файловете да бъдат
          изпратени към избраната AI услуга.
        </span>
      </label>

      <button class="ls-action" id="ls-generate"
        type="button" disabled>
        ✨ Създай Lip-Sync видео
      </button>

      <div class="ls-quote" id="ls-quote">
        <div id="ls-quote-text"></div>
        <label class="ls-consent" style="margin-top:12px">
          <input id="ls-cost-confirm" type="checkbox">
          <span>
            Видях показаната цена и изрично потвърждавам,
            че желая да стартирам генерирането.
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
        Генерирането чрез AI може да бъде платено.
        Спирането на изчакването не прекратява вече изпратена заявка.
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
  `;

  clipPanel.insertAdjacentElement('afterend', panel);

  const imageInput = $('#ls-image');
  const audioInput = $('#ls-audio');
  const imagePreview = $('#ls-image-preview');
  const audioPreview = $('#ls-audio-preview');
  const audioName = $('#ls-audio-name');
  const providerSelect = $('#ls-provider');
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

  let imageData = null;
  let audioData = null;
  let audioObjectUrl = null;
  let audioDuration = null;
  let busy = false;
  let pollController = null;
  let estimateId = null;
  let idempotencyKey = null;
  let quotedFingerprint = null;

  function setStatus(message) {
    status.textContent = message;
  }

  function provider() {
    return providerSelect.value;
  }

  function updateButton() {
    const ready = !!imageData && !!audioData && consent.checked;

    generate.disabled = busy || !ready;
    cancel.hidden = !busy;

    confirmGenerate.disabled =
      busy || !costConfirm.checked || !estimateId;
  }

  function resetQuote() {
    estimateId = null;
    idempotencyKey = null;
    quotedFingerprint = null;
    quoteBox.style.display = 'none';
    costConfirm.checked = false;
    confirmGenerate.disabled = true;
  }

  function dataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(
        new Error('Не успях да прочета аудиофайла.')
      );
      reader.readAsDataURL(file);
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

          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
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

  function updateProviderInfo() {
    resetQuote();

    if (provider() === 'sync') {
      providerInfo.textContent =
        'Sync Labs: максимум 15 секунди. Първо ще проверим цената. ' +
        'Няма да започне генериране без отделно потвърждение.';
      generate.textContent = 'Провери цена и продължителност';
      costInfo.textContent =
        'Sync Labs може да използва платени кредити. ' +
        'Преди генериране ще видиш предварителната оценка.';
    } else {
      providerInfo.textContent =
        'Избрана е услугата fal.ai.';
      generate.textContent = '✨ Създай Lip-Sync видео';
      costInfo.textContent =
        'fal.ai е платена услуга. Провери актуалната цена ' +
        'в акаунта си преди генериране.';
    }

    updateButton();
  }

  providerSelect.addEventListener('change', updateProviderInfo);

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
      setStatus(error.message || 'Неуспешна обработка на снимката.');
    }

    updateButton();
  });

  audioInput.addEventListener('change', async () => {
    audioData = null;
    audioDuration = null;
    resetQuote();

    const file = audioInput.files && audioInput.files[0];

    if (audioObjectUrl) {
      URL.revokeObjectURL(audioObjectUrl);
      audioObjectUrl = null;
    }

    audioPreview.removeAttribute('src');
    audioPreview.style.display = 'none';
    audioName.textContent = '';

    if (!file) {
      updateButton();
      return;
    }

    if (file.size > 18 * 1024 * 1024) {
      setStatus('Аудиофайлът трябва да е до 18 MB.');
      audioInput.value = '';
      updateButton();
      return;
    }

    audioObjectUrl = URL.createObjectURL(file);
    audioPreview.src = audioObjectUrl;
    audioPreview.style.display = 'block';

    audioName.textContent =
      `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB`;

    try {
      audioData = await dataUrl(file);

      audioDuration = await new Promise((resolve, reject) => {
        const probe = new Audio();
        probe.preload = 'metadata';
        probe.onloadedmetadata = () => resolve(probe.duration);
        probe.onerror = () => reject(
          new Error('Не успях да проверя продължителността на аудиото.')
        );
        probe.src = audioObjectUrl;
      });

      if (!Number.isFinite(audioDuration) || audioDuration <= 0) {
        throw new Error('Невалидна продължителност на аудиото.');
      }

      if (provider() === 'sync' && audioDuration > 15) {
        setStatus(
          `Аудиото е ${audioDuration.toFixed(1)} секунди. ` +
          'Sync Labs приема максимум 15 секунди.'
        );
      } else {
        setStatus(
          `Песента е готова · ${audioDuration.toFixed(1)} секунди.`
        );
      }
    } catch (error) {
      audioData = null;
      setStatus(error.message || 'Не успях да прочета аудиофайла.');
    }

    updateButton();
  });

  consent.addEventListener('change', updateButton);

  costConfirm.addEventListener('change', updateButton);

  async function poll(requestId, selectedProvider, signal) {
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
        `&provider=${encodeURIComponent(selectedProvider)}`;

      const result = await api(
        `/api/lipsync/status${suffix}`,
        { signal }
      );

      const state = String(result.status || '').toUpperCase();

      if (
        state === 'COMPLETED' ||
        state === 'SUCCEEDED'
      ) {
        setStatus('Генерирането приключи. Подготвям видеото…');

        const output = await api(
          `/api/lipsync/result${suffix}`,
          { signal }
        );

        if (!output.video_url) {
          throw new Error('Услугата не върна видео файл.');
        }

        video.src = output.video_url;

        download.href =
          `/api/lipsync/download${suffix}`;

        resultBox.style.display = 'flex';

        setStatus('Готово! Можеш да гледаш и изтеглиш видеото.');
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
          ? 'AI обработва снимката и песента…'
          : 'Заявката е приета. Изчаквам AI обработката…'
      );

      await delay(4000, signal);
    }

    throw new Error(
      'Обработката отне твърде дълго. Провери отново след малко.'
    );
  }

  async function startPolling(submitted, selectedProvider) {
    if (!submitted.request_id) {
      throw new Error('Не получих номер на заявката.');
    }

    setStatus('Заявката е приета. Стартира AI обработката…');

    await poll(
      submitted.request_id,
      selectedProvider,
      pollController.signal
    );
  }

  async function getSyncEstimate() {
    if (audioDuration > 15) {
      throw new Error(
        'Sync Labs приема максимум 15 секунди аудио.'
      );
    }

    setStatus('Проверявам продължителността и цената…');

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
      throw new Error('Не получих оценка от Sync Labs.');
    }

    estimateId = estimate.estimate_id;
    idempotencyKey = (
      typeof crypto !== 'undefined' && crypto.randomUUID
    ) ? crypto.randomUUID() :
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0;
        return (c === 'x' ? r : (r & 3 | 8)).toString(16);
      });

    const price = estimate.estimated_cost;

    if (typeof price !== 'number' || !Number.isFinite(price)) {
      resetQuote();
      throw new Error(
        'Sync Labs не върна ясна цена. Генериране няма да започне.'
      );
    }

    quoteText.textContent =
      `Продължителност: ${estimate.duration} сек.\n` +
      `Предварителна цена: $${price.toFixed(4)} USD\n` +
      `Кредити: ${estimate.estimated_credits ?? 'не са посочени'}\n\n` +
      'Това е предварителна оценка. Провери и условията в Sync Labs. ' +
      'Натискането на следващия бутон ще изпрати платена заявка.';

    quoteBox.style.display = 'block';
    costConfirm.checked = false;
    confirmGenerate.disabled = true;

    setStatus('Оценката е готова. Генерирането още НЕ е започнало.');
  }

  generate.addEventListener('click', async () => {
    if (
      busy ||
      !imageData ||
      !audioData ||
      !consent.checked
    ) {
      return;
    }

    if (provider() === 'sync') {
      generate.disabled = true;

      try {
        await getSyncEstimate();
      } catch (error) {
        setStatus(`Неуспешна проверка: ${error.message}`);
      }

      updateButton();
      return;
    }

    // fal.ai: existing behavior, separate from Sync Labs.
    busy = true;
    pollController = new AbortController();
    updateButton();
    resultBox.style.display = 'none';

    video.pause();
    video.removeAttribute('src');
    video.load();
    download.removeAttribute('href');

    setStatus('Изпращам заявката към fal.ai…');

    try {
      const submitted = await api('/api/lipsync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'fal',
          image_data: imageData,
          audio_data: audioData
        }),
        signal: pollController.signal
      });

      await startPolling(submitted, 'fal');

    } catch (error) {
      if (error.name === 'AbortError') {
        setStatus(
          'Спряно е изчакването. Вече изпратената заявка ' +
          'може да продължи и да бъде таксувана.'
        );
      } else {
        setStatus(`Неуспешно генериране: ${error.message}`);
      }
    } finally {
      busy = false;
      pollController = null;
      updateButton();
    }
  });

  confirmGenerate.addEventListener('click', async () => {
    if (
      busy ||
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

    setStatus('Изпращам потвърдената заявка към Sync Labs…');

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

      await startPolling(submitted, 'sync');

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

    setStatus('Избери снимка и песен, за да започнеш.');
  });

  tabBar.addEventListener('click', event => {
    if (!tab.contains(event.target)) {
      studio.classList.remove('lipsync-mode');
    }
  });

  api('/api/health')
    .then(health => {
      const messages = [];

      if (health.fal_configured) {
        messages.push('fal.ai е конфигуриран.');
      } else {
        messages.push('Липсва FAL_KEY.');
      }

      if (health.sync_configured) {
        messages.push('Sync Labs е конфигуриран.');
      } else {
        messages.push('Липсва SYNC_API_KEY.');
        providerSelect.querySelector(
          'option[value="sync"]'
        ).disabled = true;
      }

      providerInfo.textContent = messages.join(' ');
      setStatus('Сървърът е открит. Избери доставчик и файлове.');
      updateButton();
    })
    .catch(() => {
      setStatus(
        'Не откривам Lip-Sync сървъра. Провери Render ' +
        'и дали lipsync_server.py работи.'
      );
    });

  updateProviderInfo();
})();
