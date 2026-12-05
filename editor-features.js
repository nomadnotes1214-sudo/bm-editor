(() => {
  const undoStack = [];
  const redoStack = [];
  const historyLimit = 50;
  const audioPreview = new Audio();
  audioPreview.preload = 'metadata';
  const previewCanvas = $('previewCanvas');
  const previewContext = previewCanvas.getContext('2d', { willReadFrequently: true });
  const effectCanvas = document.createElement('canvas');
  const effectContext = effectCanvas.getContext('2d', { willReadFrequently: true });
  const previewStage = $('previewStage');
  const placeholder = $('previewPlaceholder');
  const mixedAudioPlayers = new Map();
  const backgroundImages = new Map();
  const canvasPresets = {
    '16/9': { width: 1920, height: 1080 },
    '9/16': { width: 1080, height: 1920 },
    '1/1': { width: 1080, height: 1080 },
    '4/5': { width: 1080, height: 1350 }
  };
  const titleFonts = {
    condensed: '"Roboto Condensed", Arial, sans-serif',
    sans: 'Arial, sans-serif',
    serif: 'Georgia, serif',
    mono: '"Courier New", monospace',
    rounded: '"Trebuchet MS", sans-serif',
    impact: 'Impact, "Arial Narrow Bold", sans-serif',
    script: '"Brush Script MT", cursive'
  };
  function defaultCanvasSize() {
    const preset = window.matchMedia('(max-width:760px) and (orientation:portrait)').matches
      ? canvasPresets['9/16'] : canvasPresets['16/9'];
    return { ...preset };
  }
  let lastPreviewFrame = 0;
  let currentPreviewMedia = null;
  let activePreviewClip = null;
  let previewFrozen = false;
  let resumeAfterFreeze = false;
  state.captions = [];
  state.title = { text: '', color: '#ffffff', size: 30, background: '#000000', font: 'condensed', weight: 700, italic: false, transform: 'none', style: 'shadow', align: 'center', letterSpacing: 0, underline: false };
  state.watermark = { text: '', position: 'bottom-right', opacity: 65, color: '#ffffff', size: 22 };
  state.canvasSize = defaultCanvasSize();
  state.media.forEach(media => { media.waveform = media.waveform || null; });

  const transitionNames = ['none', 'fade', 'slide', 'zoom', 'wipe', 'blur', 'spin', 'flip'];
  const transitionClasses = transitionNames.filter(name => name !== 'none').map(name => `transition-${name}`);
  const filterNames = ['none', 'vivid', 'cinematic', 'warm', 'mono', 'vintage'];
  const filterPresets = {
    none: '',
    vivid: 'saturate(1.4)',
    cinematic: 'contrast(1.12) saturate(.88)',
    warm: 'sepia(.22) saturate(1.2)',
    mono: 'grayscale(1)',
    vintage: 'sepia(.36) contrast(.92) saturate(.8)'
  };

  function setCanvasDimensions(width, height, saveHistory) {
    if (saveHistory) window.saveHistory();
    state.canvasSize = { width, height };
    $('frameWidth').value = width;
    $('frameHeight').value = height;
    previewStage.style.aspectRatio = `${width} / ${height}`;
    fitPreviewStage();
    const preset = Object.keys(canvasPresets).find(key => {
      const size = canvasPresets[key];
      return size.width * height === size.height * width;
    });
    $('ratioSelect').value = preset || 'custom';
  }

  function fitPreviewStage() {
    const wrapper = previewStage.parentElement;
    if (wrapper.clientWidth < 40 || wrapper.clientHeight < 40) return;
    const style = getComputedStyle(wrapper);
    const maxWidth = Math.max(1, wrapper.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    const maxHeight = Math.max(1, Math.min(430, wrapper.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)));
    const ratio = state.canvasSize.width / state.canvasSize.height;
    const width = Math.min(maxWidth, maxHeight * ratio);
    previewStage.style.width = `${width}px`;
    previewStage.style.height = `${width / ratio}px`;
  }

  function bindCanvasSizeControls() {
    $('ratioSelect').onchange = () => {
      const size = canvasPresets[$('ratioSelect').value];
      if (size) setCanvasDimensions(size.width, size.height, true);
    };
    $('applyFrameSize').onclick = () => {
      const width = Number($('frameWidth').value);
      const height = Number($('frameHeight').value);
      if (!Number.isInteger(width) || width < 160 || width > 3840 ||
          !Number.isInteger(height) || height < 90 || height > 2160) {
        toast('Frame width must be 160–3840 and height 90–2160 pixels.');
        return;
      }
      if (width !== state.canvasSize.width || height !== state.canvasSize.height) {
        setCanvasDimensions(width, height, true);
      }
      $('canvasSizeControls').open = false;
      toast(`Preview frame set to ${width} × ${height}`);
    };
    setCanvasDimensions(state.canvasSize.width, state.canvasSize.height, false);
    window.addEventListener('resize', fitPreviewStage);
    window.addEventListener('load', fitPreviewStage, { once: true });
    if ('ResizeObserver' in window) {
      new ResizeObserver(fitPreviewStage).observe(previewStage.parentElement);
    }
    requestAnimationFrame(() => requestAnimationFrame(fitPreviewStage));
  }

  function snapshot() {
    return JSON.stringify({
      clips: state.clips,
      captions: state.captions,
      title: state.title,
      watermark: state.watermark,
      canvasSize: state.canvasSize,
      selected: state.selected
    });
  }

  function updateHistoryButtons() {
    $('undoBtn').disabled = undoStack.length === 0;
    $('redoBtn').disabled = redoStack.length === 0;
  }

  window.saveHistory = function () {
    undoStack.push(snapshot());
    if (undoStack.length > historyLimit) undoStack.shift();
    redoStack.length = 0;
    updateHistoryButtons();
  };

  function restoreSnapshot(value) {
    const saved = JSON.parse(value);
    state.clips = saved.clips || [];
    state.captions = saved.captions || [];
    state.title = { text: '', color: '#ffffff', size: 30, background: '#000000', font: 'condensed', weight: 700, italic: false, transform: 'none', style: 'shadow', align: 'center', letterSpacing: 0, underline: false, ...(saved.title || {}) };
    state.watermark = saved.watermark || { text: '', position: 'bottom-right', opacity: 65, color: '#ffffff', size: 22 };
    state.canvasSize = saved.canvasSize || defaultCanvasSize();
    state.selected = saved.selected || null;
    setCanvasDimensions(state.canvasSize.width, state.canvasSize.height, false);
    renderTimeline();
    renderCaptionList();
    applyTitle();
    applyWatermarkControls();
    const clip = state.clips.find(item => item.id === state.selected);
    const media = clip && state.media.find(item => item.id === clip.mediaId);
    if (media) showPreview(media, clip);
    else {
      clearPreview();
      $('inspectorContent').textContent = 'Select a clip on the timeline to edit its settings.';
    }
    renderInspector();
  }

  function undo() {
    if (!undoStack.length) return;
    redoStack.push(snapshot());
    restoreSnapshot(undoStack.pop());
    updateHistoryButtons();
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(snapshot());
    restoreSnapshot(redoStack.pop());
    updateHistoryButtons();
  }

  function wireHistoryControl(element) {
    element.addEventListener('focus', () => {
      if (element.dataset.historySaved !== 'true') {
        window.saveHistory();
        element.dataset.historySaved = 'true';
      }
    });
    element.addEventListener('blur', () => {
      delete element.dataset.historySaved;
    });
  }

  function recordControlChange(element) {
    if (element.dataset.historySaved !== 'true') {
      window.saveHistory();
      element.dataset.historySaved = 'true';
    }
  }

  function clipDefaults(clip) {
    clip.brightness = Number.isFinite(clip.brightness) ? clip.brightness : 100;
    clip.contrast = Number.isFinite(clip.contrast) ? clip.contrast : 100;
    clip.saturation = Number.isFinite(clip.saturation) ? clip.saturation : 100;
    clip.filter = filterNames.includes(clip.filter) ? clip.filter : 'none';
    clip.speed = Number.isFinite(clip.speed) ? clip.speed : 1;
    clip.transition = transitionNames.includes(clip.transition) ? clip.transition : 'none';
    clip.transitionDuration = Number.isFinite(clip.transitionDuration) ? clip.transitionDuration : 0.45;
    clip.volume = Number.isFinite(clip.volume) ? clip.volume : 100;
    clip.fadeIn = Number.isFinite(clip.fadeIn) ? clip.fadeIn : 0;
    clip.fadeOut = Number.isFinite(clip.fadeOut) ? clip.fadeOut : 0;
    clip.muted = Boolean(clip.muted);
    clip.timelineStart = Number.isFinite(clip.timelineStart) ? clip.timelineStart : 0;
    clip.transform = { x: 0, y: 0, scale: 100, rotation: 0, opacity: 100, ...(clip.transform || {}) };
    clip.cropMode = clip.cropMode === 'cover' ? 'cover' : 'contain';
    clip.chroma = { enabled: false, color: '#00ff00', tolerance: 70, backgroundMediaId: '', ...(clip.chroma || {}) };
    clip.mask = ['none', 'circle', 'rounded'].includes(clip.mask) ? clip.mask : 'none';
    clip.blur = Number.isFinite(clip.blur) ? clip.blur : 0;
    clip.keyframes = Array.isArray(clip.keyframes) ? clip.keyframes : [];
    clip.speedPoints = Array.isArray(clip.speedPoints) ? clip.speedPoints : [];
    return clip;
  }

  function filterValue(clip) {
    return `${filterPresets[clip.filter] || ''} brightness(${clip.brightness}%) contrast(${clip.contrast}%) saturate(${clip.saturation}%)`.trim();
  }

  function sourceType(clip) {
    const media = clip && state.media.find(item => item.id === clip.mediaId);
    return media ? media.type : clip && clip.type;
  }

  function updatePreviewEffect(clip) {
    const effect = filterValue(clip);
    video.style.filter = effect;
    image.style.filter = effect;
    video.playbackRate = clip.speed;
  }

  function interpolatePoints(points, time, valueKey, defaults) {
    if (!points.length) return defaults;
    const sorted = [...points].sort((a, b) => a.time - b.time);
    if (time < sorted[0].time) return defaults;
    if (time === sorted[0].time) return { ...defaults, ...sorted[0][valueKey] };
    for (let index = 1; index < sorted.length; index++) {
      const before = sorted[index - 1], after = sorted[index];
      if (time <= after.time) {
        const ratio = (time - before.time) / Math.max(0.001, after.time - before.time);
        const from = { ...defaults, ...before[valueKey] }, to = { ...defaults, ...after[valueKey] };
        return Object.keys(defaults).reduce((result, key) => {
          result[key] = Number(from[key]) + (Number(to[key]) - Number(from[key])) * ratio;
          return result;
        }, {});
      }
    }
    return { ...defaults, ...sorted[sorted.length - 1][valueKey] };
  }

  function keyColorRgb(color) {
    const value = /^#[0-9a-f]{6}$/i.test(color) ? color.slice(1) : '00ff00';
    return [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16));
  }

  function applyChromaKey(clip, width, height, context) {
    if (!clip.chroma.enabled) return;
    const frame = context.getImageData(0, 0, width, height);
    const [red, green, blue] = keyColorRgb(clip.chroma.color);
    const limit = clip.chroma.tolerance * 1.8;
    const pixels = frame.data;
    for (let index = 0; index < pixels.length; index += 4) {
      const distance = Math.sqrt(
        (pixels[index] - red) ** 2 + (pixels[index + 1] - green) ** 2 + (pixels[index + 2] - blue) ** 2
      );
      if (distance < limit) pixels[index + 3] = 0;
    }
    context.putImageData(frame, 0, 0);
  }

  function getBackgroundImage(media) {
    let background = backgroundImages.get(media.id);
    if (!background) {
      background = new Image();
      background.src = media.url;
      backgroundImages.set(media.id, background);
    }
    return background;
  }

  function drawBackgroundImage(context, source, width, height) {
    if (!source.complete || !source.naturalWidth) return;
    const scale = Math.max(width / source.naturalWidth, height / source.naturalHeight);
    const drawWidth = source.naturalWidth * scale;
    const drawHeight = source.naturalHeight * scale;
    context.drawImage(source, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
  }

  function drawWatermark(context, width, height) {
    const watermark = state.watermark;
    if (!watermark.text.trim()) return;
    const padding = Math.max(12, width * 0.025);
    const fontSize = Math.max(12, Math.min(42, watermark.size));
    const left = watermark.position.endsWith('left');
    const top = watermark.position.startsWith('top');
    context.save();
    context.globalAlpha = watermark.opacity / 100;
    context.fillStyle = watermark.color;
    context.font = `700 ${fontSize}px "Roboto Condensed", Arial, sans-serif`;
    context.textAlign = left ? 'left' : 'right';
    context.textBaseline = top ? 'top' : 'bottom';
    context.shadowColor = 'rgba(0,0,0,.7)';
    context.shadowBlur = 4;
    context.fillText(watermark.text, left ? padding : width - padding, top ? padding : height - padding, width * 0.8);
    context.restore();
  }

  function renderPreviewFrame(timestamp) {
    requestAnimationFrame(renderPreviewFrame);
    if (timestamp - lastPreviewFrame < 33) return;
    lastPreviewFrame = timestamp;
    const media = currentPreviewMedia;
    const clip = activePreviewClip;
    if (!media || !clip || media.type === 'audio') return;
    const source = media.type === 'video' ? video : image;
    const ready = media.type === 'video' ? video.readyState >= 2 : image.complete && image.naturalWidth > 0;
    if (!ready) return;

    const width = Math.max(1, Math.round(previewStage.clientWidth));
    const height = Math.max(1, Math.round(previewStage.clientHeight));
    if (previewCanvas.width !== width || previewCanvas.height !== height) {
      previewCanvas.width = width;
      previewCanvas.height = height;
      effectCanvas.width = width;
      effectCanvas.height = height;
    }
    placeholder.classList.remove('active');
    previewCanvas.classList.add('active');
    previewContext.clearRect(0, 0, width, height);
    previewContext.fillStyle = '#050609';
    previewContext.fillRect(0, 0, width, height);
    const backgroundMedia = clip.chroma.enabled && state.media.find(item => item.id === clip.chroma.backgroundMediaId);
    if (backgroundMedia && backgroundMedia.type === 'image' && backgroundMedia.id !== media.id) {
      drawBackgroundImage(previewContext, getBackgroundImage(backgroundMedia), width, height);
    }
    const time = media.type === 'video' ? video.currentTime : clip.start;
    const base = clip.transform;
    const transform = interpolatePoints(clip.keyframes, time, 'transform', base);
    effectContext.clearRect(0, 0, width, height);
    effectContext.save();
    effectContext.beginPath();
    if (clip.mask === 'circle') {
      effectContext.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
    } else if (clip.mask === 'rounded' && typeof effectContext.roundRect === 'function') {
      effectContext.roundRect(0, 0, width, height, Math.min(width, height) * 0.08);
    } else {
      effectContext.rect(0, 0, width, height);
    }
    effectContext.clip();
    effectContext.translate(width / 2 + transform.x / 100 * width, height / 2 + transform.y / 100 * height);
    effectContext.rotate(transform.rotation * Math.PI / 180);
    effectContext.scale(transform.scale / 100, transform.scale / 100);
    effectContext.globalAlpha = Math.min(1, Math.max(0, transform.opacity / 100));
    effectContext.filter = `${filterValue(clip)} blur(${clip.blur}px)`;
    const sourceWidth = source.videoWidth || source.naturalWidth;
    const sourceHeight = source.videoHeight || source.naturalHeight;
    const fitScale = clip.cropMode === 'cover'
      ? Math.max(width / sourceWidth, height / sourceHeight)
      : Math.min(width / sourceWidth, height / sourceHeight);
    const drawWidth = sourceWidth * fitScale;
    const drawHeight = sourceHeight * fitScale;
    effectContext.drawImage(source, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    effectContext.restore();
    applyChromaKey(clip, width, height, effectContext);
    previewContext.drawImage(effectCanvas, 0, 0);
    drawWatermark(previewContext, width, height);
  }

  function applyTransitionPreview(clip) {
    if (!currentPreviewMedia || currentPreviewMedia.type === 'audio') return;
    const previewElement = previewCanvas;
    previewElement.classList.remove(...transitionClasses);
    previewElement.style.setProperty('--transition-duration', `${clip.transitionDuration}s`);
    if (clip.transition !== 'none') {
      requestAnimationFrame(() => previewElement.classList.add(`transition-${clip.transition}`));
    }
  }

  function updateFreezeControl(frozen) {
    previewFrozen = frozen;
    $('freezeBtn').textContent = frozen ? '▶' : '❄';
    $('freezeBtn').setAttribute('aria-label', frozen ? 'Unfreeze preview' : 'Freeze preview');
    $('freezeBtn').setAttribute('aria-pressed', String(frozen));
    $('freezeBtn').title = frozen ? 'Resume the frozen preview' : 'Freeze preview at the current frame';
  }

  function resetPreviewFreeze() {
    resumeAfterFreeze = false;
    updateFreezeControl(false);
  }

  function clearPreview() {
    currentPreviewMedia = null;
    activePreviewClip = null;
    resetPreviewFreeze();
    video.pause();
    audioPreview.pause();
    video.classList.remove('active');
    image.classList.remove('active');
    previewCanvas.classList.remove('active', ...transitionClasses);
    placeholder.classList.add('active');
    $('previewEmpty').style.display = 'none';
    $('textOverlay').textContent = '';
    $('captionOverlay').style.display = 'none';
    $('playBtn').textContent = '▶';
    $('timeDisplay').textContent = '00:00.0 / 00:00.0';
  }

  function showPreview(media, clip) {
    currentPreviewMedia = media;
    activePreviewClip = clipDefaults(clip);
    resetPreviewFreeze();
    video.pause();
    audioPreview.pause();
    video.classList.remove('active', ...transitionClasses);
    image.classList.remove('active', ...transitionClasses);
    previewCanvas.classList.remove('active', ...transitionClasses);
    placeholder.classList.add('active');
    $('previewEmpty').style.display = 'none';

    if (media.type === 'video') {
      image.classList.remove('active');
      if (video.src !== media.url) {
        video.src = media.url;
        video.addEventListener('loadedmetadata', () => {
          if (state.selected === clip.id) {
            if (clip.id === null) {
              clip.duration = video.duration;
              clip.end = video.duration;
              state.duration = video.duration;
            }
            video.currentTime = clip.start || 0;
            updateTimeDisplay();
          }
        }, { once: true });
      } else {
        video.currentTime = clip.start || 0;
      }
      video.classList.add('active');
      state.duration = media.duration || video.duration || 0;
      updatePreviewEffect(clip);
    } else if (media.type === 'image') {
      video.classList.remove('active');
      image.src = media.url;
      image.classList.add('active');
      state.duration = clip.end - clip.start || 5;
      updatePreviewEffect(clip);
    } else if (media.type === 'audio') {
      video.classList.remove('active');
      image.classList.remove('active');
      if (audioPreview.src !== media.url) {
        audioPreview.src = media.url;
        audioPreview.addEventListener('loadedmetadata', () => {
          if (state.selected === clip.id) audioPreview.currentTime = clip.start || 0;
        }, { once: true });
      } else {
        audioPreview.currentTime = clip.start || 0;
      }
      state.duration = clip.end - clip.start || media.duration || 0;
      $('previewEmpty').style.display = 'block';
      $('previewEmpty').textContent = 'Audio ready — press Play to listen';
      applyAudioSettings(clip);
    }

    applyTransitionPreview(clip);
    applyTitle();
    updateCaptionPreview();
    updateTimeDisplay();
  }

  function applyTitle() {
    const overlay = $('textOverlay');
    const title = state.title;
    overlay.textContent = state.title.text;
    overlay.style.color = title.color;
    overlay.style.fontSize = `${title.size}px`;
    overlay.style.backgroundColor = title.style === 'gradient' ? 'transparent' : title.background;
    overlay.style.fontFamily = titleFonts[title.font] || titleFonts.condensed;
    overlay.style.fontWeight = String(title.weight || 700);
    overlay.style.fontStyle = title.italic ? 'italic' : 'normal';
    overlay.style.textTransform = ['uppercase', 'lowercase', 'capitalize'].includes(title.transform) ? title.transform : 'none';
    overlay.style.textAlign = ['left', 'center', 'right'].includes(title.align) ? title.align : 'center';
    overlay.style.letterSpacing = `${Number(title.letterSpacing) || 0}px`;
    overlay.style.textDecoration = title.underline ? 'underline' : 'none';
    overlay.style.textShadow = title.style === 'neon'
      ? `0 0 3px #fff, 0 0 10px ${title.color}, 0 0 24px ${title.color}`
      : title.style === 'glow' ? `0 0 12px ${title.color}`
        : title.style === '3d' ? '1px 1px 0 #333, 2px 2px 0 #222, 3px 3px 0 #111, 4px 4px 8px #000'
          : title.style === 'shadow' ? '0 2px 10px #000' : 'none';
    overlay.style.webkitTextStroke = title.style === 'outline' ? '1px #10131d' : '0 transparent';
    overlay.style.backgroundImage = title.style === 'gradient'
      ? 'linear-gradient(90deg, #ff3e87, #8b5cf6, #42d9d0)' : 'none';
    overlay.style.backgroundClip = title.style === 'gradient' ? 'text' : 'border-box';
    overlay.style.webkitBackgroundClip = title.style === 'gradient' ? 'text' : 'border-box';
    overlay.style.webkitTextFillColor = title.style === 'gradient' ? 'transparent' : title.color;
  }

  function applyAudioSettings(clip) {
    const elapsed = audioPreview.currentTime || 0;
    let volume = clip.muted ? 0 : clip.volume / 100;
    if (clip.fadeIn > 0) volume *= Math.min(1, Math.max(0, (elapsed - clip.start) / clip.fadeIn));
    if (clip.fadeOut > 0) volume *= Math.min(1, Math.max(0, (clip.end - elapsed) / clip.fadeOut));
    audioPreview.volume = Math.min(1, Math.max(0, volume));
  }

  function stopAudioMix() {
    mixedAudioPlayers.forEach(player => player.pause());
    mixedAudioPlayers.clear();
  }

  function syncAudioMixAt(timelineTime, selectedAudioClipId) {
    const activeIds = new Set();
    state.clips.filter(clip => clip.type === 'audio').forEach(clip => {
      if (clip.id === selectedAudioClipId) return;
      const speed = Math.max(0.25, clip.speed || 1);
      const timelineLength = (clip.end - clip.start) / speed;
      if (timelineTime < clip.timelineStart || timelineTime >= clip.timelineStart + timelineLength) return;
      const media = state.media.find(item => item.id === clip.mediaId);
      if (!media) return;
      activeIds.add(clip.id);
      let player = mixedAudioPlayers.get(clip.id);
      const sourceTime = clip.start + (timelineTime - clip.timelineStart) * speed;
      if (!player) {
        player = new Audio(media.url);
        player.preload = 'auto';
        player.addEventListener('loadedmetadata', () => {
          if (mixedAudioPlayers.has(clip.id)) player.currentTime = sourceTime;
        }, { once: true });
        mixedAudioPlayers.set(clip.id, player);
      }
      if (Math.abs(player.currentTime - sourceTime) > 0.35 && player.readyState >= 1) player.currentTime = sourceTime;
      const elapsed = sourceTime - clip.start;
      let volume = clip.muted ? 0 : clip.volume / 100;
      if (clip.fadeIn > 0) volume *= Math.min(1, Math.max(0, elapsed / clip.fadeIn));
      if (clip.fadeOut > 0) volume *= Math.min(1, Math.max(0, (clip.end - sourceTime) / clip.fadeOut));
      player.volume = Math.min(1, Math.max(0, volume));
      if (player.paused) {
        const playback = player.play();
        if (playback) playback.catch(error => toast(`Audio mix playback failed: ${error.message}`));
      }
    });
    mixedAudioPlayers.forEach((player, id) => {
      if (!activeIds.has(id)) {
        player.pause();
        mixedAudioPlayers.delete(id);
      }
    });
  }

  function updateCaptionPreview() {
    const clip = state.clips.find(item => item.id === state.selected) || activePreviewClip;
    const type = sourceType(clip);
    const time = type === 'audio'
      ? audioPreview.currentTime
      : type === 'video' && video.classList.contains('active') ? video.currentTime : state.current;
    const caption = state.captions.find(item => time >= item.start && time < item.end);
    const overlay = $('captionOverlay');
    overlay.textContent = caption ? caption.text : '';
    overlay.style.display = caption ? 'block' : 'none';
  }

  function updateTimeDisplay() {
    const clip = state.clips.find(item => item.id === state.selected) || activePreviewClip;
    const type = sourceType(clip);
    const isAudio = type === 'audio';
    const current = isAudio ? audioPreview.currentTime : type === 'video' ? video.currentTime : state.current;
    const duration = clip ? clip.end - clip.start : video.duration || audioPreview.duration || state.duration;
    const relativeTime = clip && (type === 'video' || isAudio)
      ? Math.min(duration, Math.max(0, current - clip.start)) : current;
    $('timeDisplay').textContent = `${fmt(relativeTime)} / ${fmt(duration)}`;
  }

  function refreshPlayback() {
    const clip = state.clips.find(item => item.id === state.selected) || activePreviewClip;
    const type = sourceType(clip);
    if (clip && type === 'audio') applyAudioSettings(clip);
    if (clip && type === 'video' && video.currentTime >= clip.end && !video.paused) {
      video.currentTime = clip.end;
      video.pause();
    }
    if (clip && type === 'audio' && audioPreview.currentTime >= clip.end && !audioPreview.paused) {
      audioPreview.currentTime = clip.end;
      audioPreview.pause();
    }
    if (clip && type === 'video' && video.classList.contains('active')) {
      const speed = interpolatePoints(clip.speedPoints, video.currentTime, 'speed', { speed: clip.speed }).speed;
      video.playbackRate = Math.min(4, Math.max(0.25, speed));
      const keyframeTime = $('keyframeTime');
      if (keyframeTime && document.activeElement !== keyframeTime) keyframeTime.value = video.currentTime.toFixed(1);
    }
    if (clip && type === 'video' && !video.paused) {
      const timelineTime = clip.timelineStart + (video.currentTime - clip.start) / Math.max(0.25, video.playbackRate);
      syncAudioMixAt(timelineTime, null);
    } else if (clip && type === 'audio' && !audioPreview.paused) {
      const timelineTime = clip.timelineStart + (audioPreview.currentTime - clip.start);
      syncAudioMixAt(timelineTime, clip.id);
    } else {
      stopAudioMix();
    }
    updateTimeDisplay();
    updateCaptionPreview();
  }

  function renderTimeline() {
    const tracks = { video: [], overlay: [], audio: [] };
    state.clips.forEach(clip => {
      tracks[clip.type === 'audio' ? 'audio' : clip.type === 'overlay' ? 'overlay' : 'video'].push(clip);
    });
    const draw = (clips, extraClass) => clips.length
      ? clips.map(clip => {
        clipDefaults(clip);
        const width = Math.max(75, Math.min(520, (clip.end - clip.start) / Math.max(0.25, clip.speed) * 24 * state.zoom));
        const offset = Math.max(0, clip.timelineStart * 24 * state.zoom);
        const media = state.media.find(item => item.id === clip.mediaId);
        const waveform = clip.type === 'audio' && media && media.waveform
          ? `<div class="waveform">${media.waveform.map(level => `<i style="height:${Math.max(2, level * 18)}px"></i>`).join('')}</div>` : '';
        return `<div class="clip ${extraClass || ''} ${state.selected === clip.id ? 'selected' : ''}" draggable="true" data-clip="${clip.id}" style="position:absolute;left:${offset}px;top:4px;height:calc(100% - 8px);width:${width}px">
          <div class="clip-name">${safeName(clip.name)}</div><small>${fmt((clip.end - clip.start) / Math.max(0.25, clip.speed))} · ${clip.transition}</small>${waveform}
        </div>`;
      }).join('')
      : '<div class="track-empty">Empty track</div>';

    $('videoTrack').innerHTML = draw(tracks.video);
    $('overlayTrack').innerHTML = draw(tracks.overlay);
    $('audioTrack').innerHTML = draw(tracks.audio, 'audio');
    document.querySelectorAll('[data-clip]').forEach(element => {
      element.onclick = () => selectClip(element.dataset.clip);
      element.ondragstart = event => event.dataTransfer.setData('text/plain', element.dataset.clip);
      element.ondragover = event => event.preventDefault();
      element.ondrop = event => {
        event.preventDefault();
        const from = event.dataTransfer.getData('text/plain');
        const to = element.dataset.clip;
        const fromIndex = state.clips.findIndex(item => item.id === from);
        const toIndex = state.clips.findIndex(item => item.id === to);
        if (fromIndex >= 0 && toIndex >= 0 && fromIndex !== toIndex) {
          window.saveHistory();
          const [moved] = state.clips.splice(fromIndex, 1);
          state.clips.splice(toIndex, 0, moved);
          renderTimeline();
        }
      };
    });
  }

  function selectClip(id) {
    state.selected = id;
    const clip = state.clips.find(item => item.id === id);
    renderTimeline();
    if (!clip) {
      $('inspectorContent').textContent = 'Select a clip on the timeline to edit its settings.';
      clearPreview();
      return;
    }
    clipDefaults(clip);
    const media = state.media.find(item => item.id === clip.mediaId);
    if (media) showPreview(media, clip);
    $('projectStatus').textContent = clip.name;
    renderInspector();
  }

  function renderInspector() {
    const clip = state.clips.find(item => item.id === state.selected);
    if (!clip) {
      $('inspectorContent').textContent = 'Select a clip on the timeline to edit its settings.';
      return;
    }
    const media = state.media.find(item => item.id === clip.mediaId);
    if (!media) return;
    clipDefaults(clip);

    let controls = `<div class="field"><label>Clip name</label><div class="value">${safeName(clip.name)}</div></div>
      <div class="field"><label>Start time (seconds)</label><input id="clipStart" type="number" min="0" step=".1" value="${clip.start}"></div>
      <div class="field"><label>End time (seconds)</label><input id="clipEnd" type="number" min=".1" step=".1" value="${clip.end}"></div>
      <div class="field"><label>Timeline position (seconds)</label><input id="timelineStart" type="number" min="0" step=".1" value="${clip.timelineStart}"></div>
      <button class="wide" id="applyTrim">Apply trim</button>`;

    if (clip.type === 'audio') {
      controls += `<section class="inspector-section"><h3>Audio controls</h3>
        <div class="field"><label>Volume <span id="volumeValue">${clip.volume}%</span></label><input id="clipVolume" type="range" min="0" max="100" value="${clip.volume}"></div>
        <div class="field"><label>Fade in (seconds)</label><input id="fadeIn" type="number" min="0" step=".1" value="${clip.fadeIn}"></div>
        <div class="field"><label>Fade out (seconds)</label><input id="fadeOut" type="number" min="0" step=".1" value="${clip.fadeOut}"></div>
        <label class="check-field"><input id="clipMuted" type="checkbox" ${clip.muted ? 'checked' : ''}> Mute this clip</label>
        <p class="muted">${media.waveform ? 'Waveform ready for this audio clip.' : 'Waveform is being analyzed.'}</p>
      </section>`;
    } else {
      controls += `<section class="inspector-section"><h3>Filters & color</h3>
        <div class="field"><label>Filter</label><select id="clipFilter">${filterNames.map(name => `<option value="${name}" ${clip.filter === name ? 'selected' : ''}>${name[0].toUpperCase() + name.slice(1)}</option>`).join('')}</select></div>
        ${rangeControl('Brightness', 'clipBrightness', clip.brightness, 50, 150)}
        ${rangeControl('Contrast', 'clipContrast', clip.contrast, 50, 150)}
        ${rangeControl('Saturation', 'clipSaturation', clip.saturation, 0, 200)}
      </section>
      <section class="inspector-section"><h3>Motion</h3>
        ${media.type === 'video' ? `<div class="field"><label>Playback speed</label><select id="clipSpeed">${[0.5, 0.75, 1, 1.25, 1.5, 2].map(speed => `<option value="${speed}" ${clip.speed === speed ? 'selected' : ''}>${speed}×</option>`).join('')}</select></div>` : ''}
        <div class="field"><label>Transition preview</label><select id="clipTransition">${transitionNames.map(name => `<option value="${name}" ${clip.transition === name ? 'selected' : ''}>${name[0].toUpperCase() + name.slice(1)}</option>`).join('')}</select></div>
        <div class="field"><label>Transition duration (seconds)</label><input id="transitionDuration" type="number" min=".1" max="2" step=".05" value="${clip.transitionDuration}"></div>
      </section>
      <section class="advanced-section"><h3>Transform & crop</h3>
        <div class="advanced-grid">
          ${rangeControl('X position', 'transformX', clip.transform.x, -50, 50)}
          ${rangeControl('Y position', 'transformY', clip.transform.y, -50, 50)}
          ${rangeControl('Scale', 'transformScale', clip.transform.scale, 25, 300)}
          ${rangeControl('Rotation', 'transformRotation', clip.transform.rotation, -180, 180)}
          ${rangeControl('Opacity', 'transformOpacity', clip.transform.opacity, 0, 100)}
          <div class="field"><label>Crop mode</label><select id="cropMode"><option value="contain" ${clip.cropMode === 'contain' ? 'selected' : ''}>Fit</option><option value="cover" ${clip.cropMode === 'cover' ? 'selected' : ''}>Fill / crop</option></select></div>
        </div>
        <div class="field"><label>Keyframe time (seconds)</label><input id="keyframeTime" type="number" min="${clip.start}" max="${clip.end}" step=".1" value="${media.type === 'video' ? Math.max(clip.start, video.currentTime || clip.start) : clip.start}"></div>
        <button class="wide" id="addKeyframeBtn">＋ Add transform keyframe</button><div class="keyframe-list" id="keyframeList"></div>
      </section>
      <section class="advanced-section"><h3>Green screen & effects</h3>
        <label class="check-field"><input id="chromaEnabled" type="checkbox" ${clip.chroma.enabled ? 'checked' : ''}> Enable chroma key</label>
        <div class="advanced-grid">
          <div class="field"><label>Background photo</label><select id="chromaBackground"><option value="">None</option>${state.media.filter(item => item.type === 'image' && item.id !== clip.mediaId).map(item => `<option value="${item.id}" ${clip.chroma.backgroundMediaId === item.id ? 'selected' : ''}>${safeName(item.name)}</option>`).join('')}</select></div>
          <div class="field"><label>Key color</label><input id="chromaColor" type="color" value="${clip.chroma.color}"></div>
          ${rangeControl('Tolerance', 'chromaTolerance', clip.chroma.tolerance, 0, 180)}
          <div class="field"><label>Mask</label><select id="clipMask"><option value="none" ${clip.mask === 'none' ? 'selected' : ''}>None</option><option value="circle" ${clip.mask === 'circle' ? 'selected' : ''}>Circle</option><option value="rounded" ${clip.mask === 'rounded' ? 'selected' : ''}>Rounded</option></select></div>
          ${rangeControl('Blur', 'clipBlur', clip.blur, 0, 20)}
        </div>
      </section>
      ${media.type === 'video' ? `<section class="advanced-section"><h3>Speed ramp</h3>
        <div class="field"><label>Speed point (×)</label><select id="speedPointValue">${[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map(speed => `<option value="${speed}">${speed}×</option>`).join('')}</select></div>
        <button class="wide" id="addSpeedPointBtn">＋ Add speed point at playhead</button><div id="speedPointList" class="keyframe-list"></div>
      </section>` : ''}`;
    }
    controls += `<section class="inspector-section"><h3>Title</h3><button class="wide" id="openTitleEditor">Edit title style</button></section>`;
    $('inspectorContent').innerHTML = controls;
    wireHistoryControl($('clipStart'));
    wireHistoryControl($('clipEnd'));
    wireHistoryControl($('timelineStart'));
    $('timelineStart').onchange = () => {
      recordControlChange($('timelineStart'));
      clip.timelineStart = Math.max(0, Number($('timelineStart').value) || 0);
      renderTimeline();
    };
    $('applyTrim').onclick = () => {
      const start = Math.max(0, Number($('clipStart').value));
      const end = Math.max(start + 0.1, Number($('clipEnd').value));
      window.saveHistory();
      clip.start = start;
      clip.end = end;
      clip.timelineStart = Math.max(0, Number($('timelineStart').value) || 0);
      renderTimeline();
      selectClip(clip.id);
    };
    $('openTitleEditor').onclick = openTitleStyles;

    if (clip.type === 'audio') {
      const volume = $('clipVolume');
      wireHistoryControl(volume);
      volume.oninput = () => {
        recordControlChange(volume);
        clip.volume = Number(volume.value);
        $('volumeValue').textContent = `${clip.volume}%`;
        applyAudioSettings(clip);
      };
      ['fadeIn', 'fadeOut'].forEach(id => {
        const input = $(id);
        wireHistoryControl(input);
        input.onchange = () => {
          recordControlChange(input);
          clip[id] = Math.max(0, Number(input.value) || 0);
          applyAudioSettings(clip);
        };
      });
      const muted = $('clipMuted');
      wireHistoryControl(muted);
      muted.onchange = () => {
        recordControlChange(muted);
        clip.muted = muted.checked;
        applyAudioSettings(clip);
      };
    } else {
      const filter = $('clipFilter');
      wireHistoryControl(filter);
      filter.onchange = () => {
        recordControlChange(filter);
        clip.filter = filter.value;
        updatePreviewEffect(clip);
      };
      [['clipBrightness', 'brightness'], ['clipContrast', 'contrast'], ['clipSaturation', 'saturation']].forEach(([id, key]) => {
        const input = $(id);
        wireHistoryControl(input);
        input.oninput = () => {
          recordControlChange(input);
          clip[key] = Number(input.value);
          $(`${id}Value`).textContent = `${clip[key]}%`;
          updatePreviewEffect(clip);
        };
      });
      const speed = $('clipSpeed');
      if (speed) {
        wireHistoryControl(speed);
        speed.onchange = () => {
          recordControlChange(speed);
          clip.speed = Number(speed.value);
          video.playbackRate = clip.speed;
        };
      }
      const transition = $('clipTransition');
      wireHistoryControl(transition);
      transition.onchange = () => {
        recordControlChange(transition);
        clip.transition = transition.value;
        applyTransitionPreview(clip);
        renderTimeline();
      };
      const transitionDuration = $('transitionDuration');
      wireHistoryControl(transitionDuration);
      transitionDuration.onchange = () => {
        recordControlChange(transitionDuration);
        clip.transitionDuration = Math.min(2, Math.max(0.1, Number(transitionDuration.value) || 0.45));
        applyTransitionPreview(clip);
        renderTimeline();
      };
    }
    if (clip.type !== 'audio') bindAdvancedControls(clip);
  }

  function bindAdvancedControls(clip) {
    [['transformX', 'x'], ['transformY', 'y'], ['transformScale', 'scale'],
      ['transformRotation', 'rotation'], ['transformOpacity', 'opacity']].forEach(([id, key]) => {
      const input = $(id);
      wireHistoryControl(input);
      input.oninput = () => {
        recordControlChange(input);
        clip.transform[key] = Number(input.value);
        $(`${id}Value`).textContent = key === 'rotation' ? `${input.value}°`
          : key === 'scale' ? `${input.value}%` : `${input.value}%`;
      };
    });

    const crop = $('cropMode');
    wireHistoryControl(crop);
    crop.onchange = () => { recordControlChange(crop); clip.cropMode = crop.value; };
    const timeline = $('timelineStart');
    timeline.onchange = () => {
      recordControlChange(timeline);
      clip.timelineStart = Math.max(0, Number(timeline.value) || 0);
      renderTimeline();
    };

    const keyframeButton = $('addKeyframeBtn');
    keyframeButton.onclick = () => {
      const time = Math.min(clip.end, Math.max(clip.start, Number($('keyframeTime').value) || clip.start));
      window.saveHistory();
      const frame = { time, transform: { ...clip.transform } };
      const existing = clip.keyframes.findIndex(item => Math.abs(item.time - time) < 0.02);
      if (existing >= 0) clip.keyframes.splice(existing, 1, frame);
      else clip.keyframes.push(frame);
      clip.keyframes.sort((a, b) => a.time - b.time);
      renderKeyframeList(clip);
      toast(`Transform keyframe added at ${fmt(time)}`);
    };
    renderKeyframeList(clip);

    const chromaEnabled = $('chromaEnabled');
    wireHistoryControl(chromaEnabled);
    chromaEnabled.onchange = () => { recordControlChange(chromaEnabled); clip.chroma.enabled = chromaEnabled.checked; };
    const chromaColor = $('chromaColor');
    wireHistoryControl(chromaColor);
    chromaColor.oninput = () => { recordControlChange(chromaColor); clip.chroma.color = chromaColor.value; };
    const chromaBackground = $('chromaBackground');
    wireHistoryControl(chromaBackground);
    chromaBackground.onchange = () => {
      recordControlChange(chromaBackground);
      clip.chroma.backgroundMediaId = chromaBackground.value;
    };
    const chromaTolerance = $('chromaTolerance');
    wireHistoryControl(chromaTolerance);
    chromaTolerance.oninput = () => {
      recordControlChange(chromaTolerance);
      clip.chroma.tolerance = Number(chromaTolerance.value);
      $('chromaToleranceValue').textContent = `${clip.chroma.tolerance}`;
    };
    const mask = $('clipMask');
    wireHistoryControl(mask);
    mask.onchange = () => { recordControlChange(mask); clip.mask = mask.value; };
    const blur = $('clipBlur');
    wireHistoryControl(blur);
    blur.oninput = () => {
      recordControlChange(blur);
      clip.blur = Number(blur.value);
      $('clipBlurValue').textContent = `${clip.blur}px`;
    };

    const speedButton = $('addSpeedPointBtn');
    if (speedButton) {
      speedButton.onclick = () => {
        const time = Math.min(clip.end, Math.max(clip.start, video.currentTime || clip.start));
        window.saveHistory();
        const point = { time, speed: { speed: Number($('speedPointValue').value) } };
        const existing = clip.speedPoints.findIndex(item => Math.abs(item.time - time) < 0.02);
        if (existing >= 0) clip.speedPoints.splice(existing, 1, point);
        else clip.speedPoints.push(point);
        clip.speedPoints.sort((a, b) => a.time - b.time);
        renderSpeedPointList(clip);
        toast(`Speed point added at ${fmt(time)}`);
      };
      renderSpeedPointList(clip);
    }
  }

  function renderKeyframeList(clip) {
    const list = $('keyframeList');
    if (!list) return;
    list.innerHTML = clip.keyframes.length
      ? clip.keyframes.map(frame => `<div class="keyframe-row">◆ ${fmt(frame.time)} · ${Math.round(frame.transform.scale)}% scale · ${Math.round(frame.transform.opacity)}% opacity
          <button type="button" data-remove-keyframe="${frame.time}" aria-label="Remove keyframe">×</button></div>`).join('')
      : '<div class="muted">Add keyframes to animate position, scale and opacity.</div>';
    list.querySelectorAll('[data-remove-keyframe]').forEach(button => {
      button.onclick = () => {
        window.saveHistory();
        clip.keyframes = clip.keyframes.filter(frame => frame.time !== Number(button.dataset.removeKeyframe));
        renderKeyframeList(clip);
      };
    });
  }

  function renderSpeedPointList(clip) {
    const list = $('speedPointList');
    if (!list) return;
    list.innerHTML = clip.speedPoints.length
      ? clip.speedPoints.map(point => `<div class="keyframe-row">${fmt(point.time)} · ${point.speed.speed}×
          <button type="button" data-remove-speed="${point.time}" aria-label="Remove speed point">×</button></div>`).join('')
      : '<div class="muted">Add speed points for smooth speed ramps.</div>';
    list.querySelectorAll('[data-remove-speed]').forEach(button => {
      button.onclick = () => {
        window.saveHistory();
        clip.speedPoints = clip.speedPoints.filter(point => point.time !== Number(button.dataset.removeSpeed));
        renderSpeedPointList(clip);
      };
    });
  }

  function rangeControl(label, id, value, min, max) {
    const suffix = id === 'transformRotation' ? '°' : id === 'clipBlur' ? 'px' : '%';
    return `<div class="field"><label>${label} <span id="${id}Value">${value}${suffix}</span></label>
      <input id="${id}" type="range" min="${min}" max="${max}" value="${value}"></div>`;
  }

  function showTitleEditor() {
    const title = state.title;
    $('inspectorContent').innerHTML = `<section class="inspector-section"><h3>Text & title style</h3>
      <div class="field"><label for="titleText">Title text</label><textarea id="titleText" rows="3">${safeName(title.text)}</textarea></div>
      <div class="field"><label for="titleSize">Font size <span id="titleSizeValue">${title.size}px</span></label>
        <div class="title-size-controls"><input id="titleSize" type="range" min="12" max="120" value="${title.size}"><input id="titleSizeNumber" type="number" min="12" max="120" value="${title.size}" aria-label="Font size in pixels"></div></div>
      <div class="advanced-grid">
        <div class="field"><label for="titleFont">Font family</label><select id="titleFont">
          <option value="condensed" ${title.font === 'condensed' ? 'selected' : ''}>Roboto Condensed</option>
          <option value="sans" ${title.font === 'sans' ? 'selected' : ''}>Arial Sans</option>
          <option value="serif" ${title.font === 'serif' ? 'selected' : ''}>Georgia Serif</option>
          <option value="mono" ${title.font === 'mono' ? 'selected' : ''}>Courier Mono</option>
          <option value="rounded" ${title.font === 'rounded' ? 'selected' : ''}>Trebuchet</option>
          <option value="impact" ${title.font === 'impact' ? 'selected' : ''}>Impact</option>
          <option value="script" ${title.font === 'script' ? 'selected' : ''}>Brush Script</option>
        </select></div>
        <div class="field"><label for="titleWeight">Font weight</label><select id="titleWeight">
          <option value="400" ${title.weight === 400 ? 'selected' : ''}>Regular</option>
          <option value="600" ${title.weight === 600 ? 'selected' : ''}>Medium</option>
          <option value="700" ${title.weight === 700 ? 'selected' : ''}>Bold</option>
          <option value="900" ${title.weight === 900 ? 'selected' : ''}>Black</option>
        </select></div>
        <div class="field"><label for="titleTransform">Letter case</label><select id="titleTransform">
          <option value="none" ${!title.transform || title.transform === 'none' ? 'selected' : ''}>As typed</option>
          <option value="uppercase" ${title.transform === 'uppercase' ? 'selected' : ''}>UPPERCASE</option>
          <option value="lowercase" ${title.transform === 'lowercase' ? 'selected' : ''}>lowercase</option>
          <option value="capitalize" ${title.transform === 'capitalize' ? 'selected' : ''}>Capitalize</option>
        </select></div>
        <div class="field"><label for="titleStyle">Text effect</label><select id="titleStyle">
          <option value="shadow" ${!title.style || title.style === 'shadow' ? 'selected' : ''}>Shadow</option>
          <option value="outline" ${title.style === 'outline' ? 'selected' : ''}>Outline</option>
          <option value="glow" ${title.style === 'glow' ? 'selected' : ''}>Glow</option>
          <option value="neon" ${title.style === 'neon' ? 'selected' : ''}>Neon</option>
          <option value="gradient" ${title.style === 'gradient' ? 'selected' : ''}>Gradient</option>
          <option value="3d" ${title.style === '3d' ? 'selected' : ''}>3D depth</option>
          <option value="none" ${title.style === 'none' ? 'selected' : ''}>None</option>
        </select></div>
        <div class="field"><label for="titleAlign">Alignment</label><select id="titleAlign">
          <option value="left" ${title.align === 'left' ? 'selected' : ''}>Left</option>
          <option value="center" ${!title.align || title.align === 'center' ? 'selected' : ''}>Center</option>
          <option value="right" ${title.align === 'right' ? 'selected' : ''}>Right</option>
        </select></div>
      </div>
      <div class="field"><label for="titleLetterSpacing">Letter spacing <span id="titleLetterSpacingValue">${title.letterSpacing || 0}px</span></label><input id="titleLetterSpacing" type="range" min="-2" max="12" value="${title.letterSpacing || 0}"></div>
      <div class="title-checks">
        <label class="check-field"><input id="titleItalic" type="checkbox" ${title.italic ? 'checked' : ''}> Italic</label>
        <label class="check-field"><input id="titleUnderline" type="checkbox" ${title.underline ? 'checked' : ''}> Underline</label>
      </div>
      <div class="field"><label for="titleColor">Text color</label><input id="titleColor" type="color" value="${title.color}"></div>
      <div class="field"><label for="titleBackground">Background color</label><input id="titleBackground" type="color" value="${title.background}"></div>
      <button class="wide" id="clearTitle">Clear title</button></section>`;
    ['titleText', 'titleSize', 'titleSizeNumber', 'titleFont', 'titleWeight', 'titleTransform', 'titleStyle', 'titleAlign', 'titleLetterSpacing', 'titleItalic', 'titleUnderline', 'titleColor', 'titleBackground'].forEach(id => wireHistoryControl($(id)));
    $('titleText').oninput = () => { recordControlChange($('titleText')); state.title.text = $('titleText').value; applyTitle(); };
    $('titleSize').oninput = () => {
      recordControlChange($('titleSize'));
      state.title.size = Number($('titleSize').value);
      $('titleSizeNumber').value = state.title.size;
      $('titleSizeValue').textContent = `${state.title.size}px`;
      applyTitle();
    };
    $('titleSizeNumber').onchange = () => {
      recordControlChange($('titleSizeNumber'));
      state.title.size = Math.min(120, Math.max(12, Number($('titleSizeNumber').value) || 12));
      $('titleSize').value = state.title.size;
      $('titleSizeNumber').value = state.title.size;
      $('titleSizeValue').textContent = `${state.title.size}px`;
      applyTitle();
    };
    $('titleFont').onchange = () => { recordControlChange($('titleFont')); state.title.font = $('titleFont').value; applyTitle(); };
    $('titleWeight').onchange = () => { recordControlChange($('titleWeight')); state.title.weight = Number($('titleWeight').value); applyTitle(); };
    $('titleTransform').onchange = () => { recordControlChange($('titleTransform')); state.title.transform = $('titleTransform').value; applyTitle(); };
    $('titleStyle').onchange = () => { recordControlChange($('titleStyle')); state.title.style = $('titleStyle').value; applyTitle(); };
    $('titleAlign').onchange = () => { recordControlChange($('titleAlign')); state.title.align = $('titleAlign').value; applyTitle(); };
    $('titleLetterSpacing').oninput = () => {
      recordControlChange($('titleLetterSpacing'));
      state.title.letterSpacing = Number($('titleLetterSpacing').value);
      $('titleLetterSpacingValue').textContent = `${state.title.letterSpacing}px`;
      applyTitle();
    };
    $('titleItalic').onchange = () => { recordControlChange($('titleItalic')); state.title.italic = $('titleItalic').checked; applyTitle(); };
    $('titleUnderline').onchange = () => { recordControlChange($('titleUnderline')); state.title.underline = $('titleUnderline').checked; applyTitle(); };
    $('titleColor').oninput = () => { recordControlChange($('titleColor')); state.title.color = $('titleColor').value; applyTitle(); };
    $('titleBackground').oninput = () => { recordControlChange($('titleBackground')); state.title.background = $('titleBackground').value; applyTitle(); };
    $('clearTitle').onclick = () => {
      window.saveHistory();
      state.title.text = '';
      applyTitle();
      openTitleStyles();
    };
  }

  function openTitleStyles() {
    showTitleEditor();
    if (window.matchMedia('(max-width:760px), (max-height:650px) and (orientation:landscape)').matches) {
      document.querySelector('.mobile-tabs [data-mobile-tab="inspector"]').click();
    }
  }

  function renderCaptionList() {
    const list = $('captionList');
    list.innerHTML = state.captions.length
      ? state.captions.map(caption => `<div class="caption-row" data-caption="${caption.id}">
          <span>${safeName(caption.text)}</span><small>${fmt(caption.start)}–${fmt(caption.end)}</small>
          <button type="button" aria-label="Delete caption" data-delete-caption="${caption.id}">×</button></div>`).join('')
      : '<div class="muted">No captions yet.</div>';
    list.querySelectorAll('[data-delete-caption]').forEach(button => {
      button.onclick = () => {
        window.saveHistory();
        state.captions = state.captions.filter(caption => caption.id !== button.dataset.deleteCaption);
        renderCaptionList();
        updateCaptionPreview();
      };
    });
    list.querySelectorAll('[data-caption]').forEach(row => {
      row.onclick = event => {
        if (event.target.closest('[data-delete-caption]')) return;
        const caption = state.captions.find(item => item.id === row.dataset.caption);
        if (caption && video.classList.contains('active')) video.currentTime = caption.start;
      };
    });
  }

  function addCaption() {
    const text = $('captionText').value.trim();
    const start = Math.max(0, Number($('captionStart').value));
    const end = Number($('captionEnd').value);
    if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      toast('Enter caption text and a valid start/end time.');
      return;
    }
    window.saveHistory();
    state.captions.push({ id: crypto.randomUUID(), text, start, end });
    $('captionText').value = '';
    renderCaptionList();
    updateCaptionPreview();
    toast('Caption added');
  }

  function applyWatermarkControls() {
    $('watermarkText').value = state.watermark.text;
    $('watermarkPosition').value = state.watermark.position;
    $('watermarkOpacity').value = state.watermark.opacity;
    $('watermarkOpacityValue').textContent = `${state.watermark.opacity}%`;
    $('watermarkColor').value = state.watermark.color;
    $('watermarkSize').value = state.watermark.size;
    $('watermarkSizeValue').textContent = `${state.watermark.size}px`;
  }

  function bindWatermarkControls() {
    const text = $('watermarkText');
    const position = $('watermarkPosition');
    const opacity = $('watermarkOpacity');
    const color = $('watermarkColor');
    const size = $('watermarkSize');
    [text, position, opacity, color, size].forEach(wireHistoryControl);
    text.oninput = () => { recordControlChange(text); state.watermark.text = text.value; };
    position.onchange = () => { recordControlChange(position); state.watermark.position = position.value; };
    opacity.oninput = () => {
      recordControlChange(opacity);
      state.watermark.opacity = Number(opacity.value);
      $('watermarkOpacityValue').textContent = `${opacity.value}%`;
    };
    color.oninput = () => { recordControlChange(color); state.watermark.color = color.value; };
    size.oninput = () => {
      recordControlChange(size);
      state.watermark.size = Number(size.value);
      $('watermarkSizeValue').textContent = `${size.value}px`;
    };
  }

  function openProjectDatabase() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('This browser does not support local project storage.'));
        return;
      }
      const request = indexedDB.open('bm-video-editor-projects', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('projects');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open project storage.'));
    });
  }

  async function saveProject() {
    let database;
    try {
      database = await openProjectDatabase();
      const saved = {
        clips: state.clips,
        captions: state.captions,
        title: state.title,
        watermark: state.watermark,
        canvasSize: state.canvasSize,
        selected: state.selected,
        media: state.media.map(media => ({
          id: media.id, name: media.name, type: media.type, duration: media.duration,
          file: media.file, waveform: media.waveform
        }))
      };
      await new Promise((resolve, reject) => {
        const transaction = database.transaction('projects', 'readwrite');
        transaction.objectStore('projects').put(saved, 'current');
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error || new Error('Project save failed.'));
        transaction.onabort = () => reject(transaction.error || new Error('Project save was cancelled.'));
      });
      toast('Project saved on this device');
    } catch (error) {
      toast(`Project save failed: ${error.message}`);
    } finally {
      if (database) database.close();
    }
  }

  async function loadProject() {
    let database;
    try {
      database = await openProjectDatabase();
      const saved = await new Promise((resolve, reject) => {
        const transaction = database.transaction('projects', 'readonly');
        const request = transaction.objectStore('projects').get('current');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Could not load the saved project.'));
      });
      if (!saved) {
        toast('No saved project was found on this device.');
        return;
      }
      const mediaRecords = saved.media || [];
      const missingMedia = mediaRecords.find(media => !media.file);
      if (missingMedia) throw new Error(`The source file for "${missingMedia.name}" is missing.`);
      const loadedMedia = mediaRecords.map(media => {
        if (!media.file) throw new Error(`The source file for "${media.name}" is missing.`);
        return { ...media, url: URL.createObjectURL(media.file) };
      });
      state.media.forEach(media => URL.revokeObjectURL(media.url));
      state.media = loadedMedia;
      state.clips = saved.clips || [];
      state.captions = saved.captions || [];
      state.title = { text: '', color: '#ffffff', size: 30, background: '#000000', font: 'condensed', weight: 700, italic: false, transform: 'none', style: 'shadow', align: 'center', letterSpacing: 0, underline: false, ...(saved.title || {}) };
      state.watermark = saved.watermark || { text: '', position: 'bottom-right', opacity: 65, color: '#ffffff', size: 22 };
      state.canvasSize = saved.canvasSize || defaultCanvasSize();
      state.selected = saved.selected || null;
      undoStack.length = 0;
      redoStack.length = 0;
      renderMedia();
      renderTimeline();
      renderCaptionList();
      setCanvasDimensions(state.canvasSize.width, state.canvasSize.height, false);
      applyTitle();
      applyWatermarkControls();
      updateHistoryButtons();
      const clip = state.clips.find(item => item.id === state.selected);
      const media = clip && state.media.find(item => item.id === clip.mediaId);
      if (clip && media) {
        selectClip(clip.id);
      } else {
        const firstVideo = state.media.find(item => item.type === 'video');
        if (firstVideo) previewUploadedMedia(firstVideo);
        else clearPreview();
      }
      toast('Project loaded');
    } catch (error) {
      toast(`Project load failed: ${error.message}`);
    } finally {
      if (database) database.close();
    }
  }

  function previewUploadedMedia(media) {
    const duration = media.duration || 10;
    const previewClip = clipDefaults({
      id: null, mediaId: media.id, type: media.type, name: media.name,
      duration, start: 0, end: duration
    });
    showPreview(media, previewClip);
    $('projectStatus').textContent = media.name;
  }

  async function buildWaveform(media) {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor || !media.file) return;
    let context;
    try {
      context = new AudioContextConstructor();
      const audio = await context.decodeAudioData(await media.file.arrayBuffer());
      const samples = audio.getChannelData(0);
      const bins = 72;
      const step = Math.max(1, Math.floor(samples.length / bins));
      media.waveform = Array.from({ length: bins }, (_, bin) => {
        let peak = 0;
        for (let index = bin * step; index < Math.min(samples.length, (bin + 1) * step); index++) {
          peak = Math.max(peak, Math.abs(samples[index]));
        }
        return peak;
      });
      renderTimeline();
      if (state.selected) renderInspector();
    } catch (error) {
      toast(`Waveform analysis failed for ${media.name}: ${error.message}`);
    } finally {
      if (context && context.state !== 'closed') {
        try {
          await context.close();
        } catch (error) {
          toast(`Audio analysis cleanup failed: ${error.message}`);
        }
      }
    }
  }

  window.renderTimeline = renderTimeline;
  window.selectClip = selectClip;
  window.showPreview = showPreview;
  window.previewUploadedMedia = previewUploadedMedia;
  window.addClip = function (id, kind) {
    const media = state.media.find(item => item.id === id);
    if (!media) return;
    window.saveHistory();
    const duration = media.duration || (media.type === 'image' ? 5 : 10);
    const clip = clipDefaults({
      id: crypto.randomUUID(),
      mediaId: id,
      type: kind || media.type,
      name: media.name,
      duration,
      start: 0,
      end: duration
    });
    state.clips.push(clip);
    renderTimeline();
    selectClip(clip.id);
    toast('Added to timeline');
  };

  $('addCaptionBtn').onclick = addCaption;
  $('openTitleStyles').onclick = openTitleStyles;
  $('undoBtn').onclick = undo;
  $('redoBtn').onclick = redo;
  $('saveProjectBtn').onclick = saveProject;
  $('loadProjectBtn').onclick = loadProject;
  bindCanvasSizeControls();
  bindWatermarkControls();
  $('mediaInput').addEventListener('change', () => {
    state.media.filter(media => media.type === 'audio' && !media.waveform).forEach(buildWaveform);
    if (state.selected) renderInspector();
  });
  document.querySelectorAll('[data-tool]').forEach(button => {
    button.onclick = () => {
      if (button.dataset.tool === 'text') {
        openTitleStyles();
      } else if (button.dataset.tool === 'audio') {
        const media = state.media.find(item => item.type === 'audio');
        if (media) window.addClip(media.id);
        else $('mediaInput').click();
      } else {
        const media = state.media.find(item => item.type === 'image' || item.type === 'video');
        if (media) window.addClip(media.id, 'overlay');
        else toast('Import a photo or video first');
      }
    };
  });

  $('playBtn').onclick = () => {
    if (previewFrozen) {
      toast('Unfreeze the preview before resuming playback.');
      return;
    }
    const clip = state.clips.find(item => item.id === state.selected) || activePreviewClip;
    if (!clip) { toast('Select a clip first'); return; }
    const type = sourceType(clip);
    const player = type === 'audio' ? audioPreview : type === 'video' ? video : null;
    if (!player) { toast('Photos are still images; select a video or audio clip to play.'); return; }
    if (player.paused) {
      const playback = player.play();
      const timelineTime = clip.timelineStart + (
        type === 'audio' ? audioPreview.currentTime - clip.start : video.currentTime - clip.start
      ) / Math.max(0.25, clip.speed);
      syncAudioMixAt(timelineTime, type === 'audio' ? clip.id : null);
      if (playback) playback.catch(error => toast(`Playback failed: ${error.message}`));
    }
    else player.pause();
  };
  $('freezeBtn').onclick = () => {
    const clip = state.clips.find(item => item.id === state.selected) || activePreviewClip;
    if (sourceType(clip) !== 'video') {
      toast('Select a video clip to freeze its current frame.');
      return;
    }
    if (!previewFrozen) {
      resumeAfterFreeze = !video.paused;
      updateFreezeControl(true);
      video.pause();
      stopAudioMix();
      toast('Preview frozen at the current frame.');
      return;
    }
    const resume = resumeAfterFreeze;
    resumeAfterFreeze = false;
    updateFreezeControl(false);
    if (resume) $('playBtn').click();
  };
  video.addEventListener('timeupdate', refreshPlayback);
  audioPreview.addEventListener('timeupdate', refreshPlayback);
  video.addEventListener('error', () => {
    if (currentPreviewMedia && currentPreviewMedia.type === 'video') {
      toast('Video preview could not be decoded. Try a supported video file.');
    }
  });
  [video, audioPreview].forEach(player => {
    player.addEventListener('play', () => { $('playBtn').textContent = 'Ⅱ'; });
    player.addEventListener('pause', () => { $('playBtn').textContent = '▶'; stopAudioMix(); });
    player.addEventListener('ended', () => { $('playBtn').textContent = '▶'; stopAudioMix(); });
  });

  $('splitBtn').onclick = () => {
    const clip = state.clips.find(item => item.id === state.selected);
    if (!clip) { toast('Select a clip first'); return; }
    if (clip.end - clip.start < 0.4) { toast('Clip is too short to split'); return; }
    window.saveHistory();
    const midpoint = (clip.start + clip.end) / 2;
    const second = {
      ...clip,
      id: crypto.randomUUID(),
      start: midpoint,
      timelineStart: clip.timelineStart + (midpoint - clip.start) / Math.max(0.25, clip.speed),
      transform: { ...clip.transform },
      chroma: { ...clip.chroma },
      keyframes: clip.keyframes.filter(frame => frame.time >= midpoint).map(frame => ({ ...frame, transform: { ...frame.transform } })),
      speedPoints: clip.speedPoints.filter(point => point.time >= midpoint).map(point => ({ ...point, speed: { ...point.speed } }))
    };
    clip.keyframes = clip.keyframes.filter(frame => frame.time <= midpoint);
    clip.speedPoints = clip.speedPoints.filter(point => point.time <= midpoint);
    clip.end = midpoint;
    state.clips.splice(state.clips.indexOf(clip) + 1, 0, second);
    renderTimeline();
    selectClip(clip.id);
    toast('Clip split into two parts');
  };
  $('deleteBtn').onclick = () => {
    const index = state.clips.findIndex(item => item.id === state.selected);
    if (index < 0) { toast('Select a clip first'); return; }
    window.saveHistory();
    state.clips.splice(index, 1);
    state.selected = null;
    renderTimeline();
    clearPreview();
    $('inspectorContent').textContent = 'Select a clip on the timeline to edit its settings.';
    toast('Clip deleted');
  };
  $('zoomIn').onclick = () => { state.zoom = Math.min(2, state.zoom + 0.1); renderTimeline(); };
  $('zoomOut').onclick = () => { state.zoom = Math.max(0.5, state.zoom - 0.1); renderTimeline(); };
  $('newProjectBtn').onclick = () => {
    if (!confirm('Start a new project? Current timeline clips and captions will be cleared.')) return;
    window.saveHistory();
    state.clips = [];
    state.captions = [];
    state.selected = null;
    state.title.text = '';
    state.canvasSize = defaultCanvasSize();
    setCanvasDimensions(state.canvasSize.width, state.canvasSize.height, false);
    renderTimeline();
    renderCaptionList();
    clearPreview();
    applyTitle();
    $('projectStatus').textContent = 'Untitled project';
    $('inspectorContent').textContent = 'Select a clip on the timeline to edit its settings.';
    toast('New project created');
  };

  document.addEventListener('keydown', event => {
    const target = event.target;
    const isEditing = target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
    if (isEditing) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      redo();
    } else if (event.code === 'Space') {
      event.preventDefault();
      $('playBtn').click();
    } else if (event.key === 'Delete') {
      $('deleteBtn').click();
    } else if (event.key.toLowerCase() === 's') {
      $('splitBtn').click();
    }
  });

  renderTimeline();
  renderCaptionList();
  applyWatermarkControls();
  updateHistoryButtons();
  clearPreview();
  renderPreviewFrame();
})();
