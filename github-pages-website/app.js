'use strict';

(() => {
  const state = {
    site: null,
    activeIndex: 0,
    viewMode: 'slider', // 'slider' | 'side'
    split: 50,
    scale: 100,
    panX: 0,
    panY: 0,
    draggingSlider: false,
    panning: false,
    panStartX: 0,
    panStartY: 0,
    panOriginX: 0,
    panOriginY: 0
  };

  const els = {
    brandName: document.getElementById('brandName'),
    footerBrand: document.getElementById('footerBrand'),
    heroEyebrow: document.getElementById('heroEyebrow'),
    heroTitle: document.getElementById('heroTitle'),
    heroSubtitle: document.getElementById('heroSubtitle'),
    navPromptLink: document.getElementById('navPromptLink'),
    slideCircleBar: document.getElementById('slideCircleBar'),
    showcaseEmpty: document.getElementById('showcaseEmpty'),
    showcaseContent: document.getElementById('showcaseContent'),
    activeTitle: document.getElementById('activeTitle'),
    activeDesc: document.getElementById('activeDesc'),
    modeSliderBtn: document.getElementById('modeSliderBtn'),
    modeSideBtn: document.getElementById('modeSideBtn'),
    sliderModeWrap: document.getElementById('sliderModeWrap'),
    sideModeWrap: document.getElementById('sideModeWrap'),
    viewerScaleSlider: document.getElementById('viewerScaleSlider'),
    viewerScaleValue: document.getElementById('viewerScaleValue'),
    resetPanBtn: document.getElementById('resetPanBtn'),
    panHint: document.getElementById('panHint'),
    compareViewport: document.getElementById('compareViewport'),
    compareStage: document.getElementById('compareStage'),
    compareZoomLayer: document.getElementById('compareZoomLayer'),
    beforeImg: document.getElementById('beforeImg'),
    afterImg: document.getElementById('afterImg'),
    sideBeforeImg: document.getElementById('sideBeforeImg'),
    sideAfterImg: document.getElementById('sideAfterImg'),
    beforeBadge: document.getElementById('beforeBadge'),
    afterBadge: document.getElementById('afterBadge'),
    sideBeforeBadge: document.getElementById('sideBeforeBadge'),
    sideAfterBadge: document.getElementById('sideAfterBadge'),
    compareDivider: document.getElementById('compareDivider'),
    splitRangeInput: document.getElementById('splitRangeInput'),
    splitBeforePct: document.getElementById('splitBeforePct'),
    splitAfterPct: document.getElementById('splitAfterPct'),
    compressionStrip: document.getElementById('compressionStrip'),
    promptSection: document.getElementById('promptSection'),
    promptNameHeading: document.getElementById('promptNameHeading'),
    promptSlideTag: document.getElementById('promptSlideTag'),
    promptBoxText: document.getElementById('promptBoxText'),
    copyPromptBtn: document.getElementById('copyPromptBtn'),
    copyStatusText: document.getElementById('copyStatusText')
  };

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatTypeLabel(mime) {
    if (!mime) return 'IMAGE';
    return mime.replace('image/', '').toUpperCase();
  }

  function setSplit(pct) {
    const clamped = Math.max(0, Math.min(100, Number(pct)));
    state.split = clamped;
    els.compareStage.style.setProperty('--split', `${clamped}%`);
    els.compareDivider.setAttribute('aria-valuenow', String(Math.round(clamped)));
    els.splitRangeInput.value = String(Math.round(clamped));
    els.splitBeforePct.textContent = `Before ${Math.round(clamped)}%`;
    els.splitAfterPct.textContent = `After ${100 - Math.round(clamped)}%`;
  }

  function applyScaleAndPan() {
    const factor = state.scale / 100;
    if (state.scale <= 100) {
      state.panX = 0;
      state.panY = 0;
    }
    const maxOffset = Math.max(0, (factor - 1) * 240);
    state.panX = Math.max(-maxOffset, Math.min(maxOffset, state.panX));
    state.panY = Math.max(-maxOffset, Math.min(maxOffset, state.panY));

    els.compareZoomLayer.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${factor})`;
    els.sideBeforeImg.style.transform = `scale(${factor})`;
    els.sideAfterImg.style.transform = `scale(${factor})`;

    els.viewerScaleSlider.value = String(state.scale);
    els.viewerScaleValue.textContent = `${state.scale}%`;
    document.querySelectorAll('.preset-btn[data-scale]').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.scale) === state.scale);
    });

    if (state.scale > 100) {
      els.compareStage.style.cursor = 'grab';
      els.panHint.textContent = 'Drag image to pan \u2022 Drag handle or split bar to compare';
    } else {
      els.compareStage.style.cursor = 'ew-resize';
      els.panHint.textContent = 'Drag slider handle to compare \u2022 Use scale to zoom';
    }
  }

  function setScale(scale) {
    state.scale = Math.max(50, Math.min(250, Number(scale) || 100));
    applyScaleAndPan();
  }

  function setViewMode(mode) {
    state.viewMode = mode;
    const isSlider = mode === 'slider';
    els.modeSliderBtn.classList.toggle('active', isSlider);
    els.modeSideBtn.classList.toggle('active', !isSlider);
    els.sliderModeWrap.classList.toggle('hidden', !isSlider);
    els.sideModeWrap.classList.toggle('hidden', isSlider);
  }

  function renderCompressionStats(item) {
    const show = state.site?.settings?.showCompressionBadges !== false;
    els.compressionStrip.classList.toggle('hidden', !show);
    if (!show || !item) return;

    const b = item.beforeImage || {};
    const a = item.afterImage || {};

    const bSaved = b.originalBytes > b.bytes
      ? Math.round((1 - b.bytes / b.originalBytes) * 100)
      : 0;
    const aSaved = a.originalBytes > a.bytes
      ? Math.round((1 - a.bytes / a.originalBytes) * 100)
      : 0;

    els.compressionStrip.innerHTML = '';

    const chips = [
      {
        label: `${item.beforeLabel || 'Before'} (Compressed)`,
        value: `${formatTypeLabel(b.format)} \u2022 ${b.width || '?'} \u00d7 ${b.height || '?'}px \u2022 ${formatBytes(b.bytes)}`,
        sub: bSaved > 0 ? `${bSaved}% smaller than ${formatBytes(b.originalBytes)} (${b.scalePercent || 100}% scale)` : `Scaled ${b.scalePercent || 100}%`
      },
      {
        label: `${item.afterLabel || 'After'} (Compressed)`,
        value: `${formatTypeLabel(a.format)} \u2022 ${a.width || '?'} \u00d7 ${a.height || '?'}px \u2022 ${formatBytes(a.bytes)}`,
        sub: aSaved > 0 ? `${aSaved}% smaller than ${formatBytes(a.originalBytes)} (${a.scalePercent || 100}% scale)` : `Scaled ${a.scalePercent || 100}%`
      },
      {
        label: 'Viewer Display Scale',
        value: `${state.scale}% Zoom`,
        sub: state.viewMode === 'slider' ? 'Interactive Split View' : 'Side-by-Side View'
      }
    ];

    for (const c of chips) {
      const el = document.createElement('div');
      el.className = 'stat-chip';

      const lbl = document.createElement('span');
      lbl.className = 'stat-chip-label';
      lbl.textContent = c.label;

      const val = document.createElement('span');
      val.className = 'stat-chip-value';
      val.textContent = c.value;

      const sub = document.createElement('span');
      sub.className = 'stat-savings';
      sub.textContent = c.sub;

      el.append(lbl, val, sub);
      els.compressionStrip.appendChild(el);
    }
  }

  function renderCircleButtons(showcases) {
    els.slideCircleBar.innerHTML = '';
    if (showcases.length === 0) {
      els.slideCircleBar.classList.add('hidden');
      return;
    }
    els.slideCircleBar.classList.remove('hidden');

    showcases.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const slideNum = idx + 1;
      btn.className = `slide-circle-btn${idx === state.activeIndex ? ' active' : ''}`;
      btn.textContent = String(slideNum);
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', idx === state.activeIndex ? 'true' : 'false');
      btn.setAttribute('aria-label', `Slide ${slideNum}: ${item.title || ''}`);
      btn.title = `Slide ${slideNum}: ${item.title || ''}`;

      btn.addEventListener('click', () => {
        state.activeIndex = idx;
        state.panX = 0;
        state.panY = 0;
        applyScaleAndPan();
        renderActiveShowcase();
      });

      els.slideCircleBar.appendChild(btn);
    });
  }

  function renderPromptSection(item, slideNum) {
    if (!item) {
      els.promptSection.classList.add('hidden');
      els.navPromptLink.classList.add('hidden');
      return;
    }

    els.promptSection.classList.remove('hidden');
    els.navPromptLink.classList.remove('hidden');

    els.promptNameHeading.textContent = item.promptName || `Slide ${slideNum} Prompt`;
    els.promptSlideTag.textContent = `Slide ${slideNum}`;
    const promptBody = item.promptText || '';
    els.promptBoxText.textContent = promptBody || 'No prompt added for this slide yet.';
    els.copyPromptBtn.disabled = !promptBody;
    els.copyStatusText.textContent = '';
    els.copyPromptBtn.textContent = 'Copy Prompt';
    els.copyPromptBtn.classList.remove('btn-copied');
  }

  function renderActiveShowcase() {
    const showcases = state.site?.showcases || [];
    if (showcases.length === 0) {
      els.showcaseEmpty.classList.remove('hidden');
      els.showcaseContent.classList.add('hidden');
      els.slideCircleBar.classList.add('hidden');
      renderPromptSection(null, 1);
      return;
    }

    els.showcaseEmpty.classList.add('hidden');
    els.showcaseContent.classList.remove('hidden');

    if (state.activeIndex >= showcases.length) {
      state.activeIndex = 0;
    }
    const item = showcases[state.activeIndex];
    const slideNum = state.activeIndex + 1;

    renderCircleButtons(showcases);

    els.activeTitle.textContent = item.title || `Slide ${slideNum}`;
    els.activeDesc.textContent = item.description || '';
    els.activeDesc.classList.toggle('hidden', !item.description);
    els.beforeBadge.textContent = item.beforeLabel || 'Before';
    els.afterBadge.textContent = item.afterLabel || 'After';
    els.sideBeforeBadge.textContent = item.beforeLabel || 'Before';
    els.sideAfterBadge.textContent = item.afterLabel || 'After';

    els.beforeImg.src = item.beforeImage.url;
    els.afterImg.src = item.afterImage.url;
    els.sideBeforeImg.src = item.beforeImage.url;
    els.sideAfterImg.src = item.afterImage.url;

    const w = item.afterImage.width || item.beforeImage.width || 16;
    const h = item.afterImage.height || item.beforeImage.height || 10;
    if (w && h) {
      els.compareStage.style.aspectRatio = `${w} / ${h}`;
    }

    renderCompressionStats(item);
    renderPromptSection(item, slideNum);
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (!ok) throw new Error('Clipboard copy failed');
  }

  let copyResetTimer = null;
  els.copyPromptBtn.addEventListener('click', async () => {
    const item = state.site?.showcases?.[state.activeIndex];
    const text = item?.promptText || '';
    if (!text) return;

    try {
      await copyTextToClipboard(text);
      clearTimeout(copyResetTimer);
      els.copyPromptBtn.textContent = 'Copied!';
      els.copyPromptBtn.classList.add('btn-copied');
      els.copyStatusText.textContent = 'Prompt copied to clipboard.';
      copyResetTimer = setTimeout(() => {
        els.copyPromptBtn.textContent = 'Copy Prompt';
        els.copyPromptBtn.classList.remove('btn-copied');
        els.copyStatusText.textContent = '';
      }, 2200);
    } catch {
      els.copyStatusText.textContent = 'Could not copy automatically — please select and copy.';
    }
  });

  // --- Slider & Pan Interactions ---
  function updateSplitFromClientX(clientX) {
    const rect = els.compareStage.getBoundingClientRect();
    if (!rect.width) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplit(pct);
  }

  els.compareDivider.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    state.draggingSlider = true;
    els.compareDivider.setPointerCapture(e.pointerId);
  });

  els.compareStage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#compareDivider')) return;
    if (state.scale > 100) {
      state.panning = true;
      state.panStartX = e.clientX;
      state.panStartY = e.clientY;
      state.panOriginX = state.panX;
      state.panOriginY = state.panY;
      els.compareStage.style.cursor = 'grabbing';
      els.compareStage.setPointerCapture(e.pointerId);
    } else {
      state.draggingSlider = true;
      els.compareStage.setPointerCapture(e.pointerId);
      updateSplitFromClientX(e.clientX);
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (state.draggingSlider) {
      updateSplitFromClientX(e.clientX);
    } else if (state.panning) {
      state.panX = state.panOriginX + (e.clientX - state.panStartX);
      state.panY = state.panOriginY + (e.clientY - state.panStartY);
      applyScaleAndPan();
    }
  });

  window.addEventListener('pointerup', () => {
    state.draggingSlider = false;
    if (state.panning) {
      state.panning = false;
      els.compareStage.style.cursor = state.scale > 100 ? 'grab' : 'ew-resize';
    }
  });

  els.compareDivider.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSplit(state.split - 3);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSplit(state.split + 3);
    }
  });

  els.splitRangeInput.addEventListener('input', (e) => {
    setSplit(e.target.value);
  });

  els.viewerScaleSlider.addEventListener('input', (e) => {
    setScale(e.target.value);
    renderCompressionStats(state.site?.showcases?.[state.activeIndex]);
  });

  document.querySelectorAll('.preset-btn[data-scale]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setScale(btn.dataset.scale);
      renderCompressionStats(state.site?.showcases?.[state.activeIndex]);
    });
  });

  els.resetPanBtn.addEventListener('click', () => {
    state.panX = 0;
    state.panY = 0;
    setScale(100);
    setSplit(50);
    renderCompressionStats(state.site?.showcases?.[state.activeIndex]);
  });

  els.modeSliderBtn.addEventListener('click', () => {
    setViewMode('slider');
    renderCompressionStats(state.site?.showcases?.[state.activeIndex]);
  });

  els.modeSideBtn.addEventListener('click', () => {
    setViewMode('side');
    renderCompressionStats(state.site?.showcases?.[state.activeIndex]);
  });

  async function init() {
    try {
      let data = window.__STATIC_SITE_DATA__ || null;
      if (!data) {
        try {
          const resp = await fetch('/api/public/site');
          if (!resp.ok) throw new Error('API unavailable');
          data = await resp.json();
        } catch {
          const staticResp = await fetch('./site-data.json');
          if (!staticResp.ok) throw new Error('Failed to load site data.');
          data = await staticResp.json();
        }
      }
      state.site = data;

      const s = data.settings || {};
      const brand = s.brandName || 'BeforeAfter Studio';
      document.title = brand;
      els.brandName.textContent = brand;
      els.footerBrand.textContent = `\u00a9 ${new Date().getFullYear()} ${brand}`;
      els.heroEyebrow.textContent = s.heroEyebrow || '';
      els.heroEyebrow.classList.toggle('hidden', !s.heroEyebrow);
      els.heroTitle.textContent = s.heroTitle || '';
      els.heroSubtitle.textContent = s.heroSubtitle || '';

      setSplit(50);
      setScale(100);
      renderActiveShowcase();
    } catch (err) {
      els.showcaseEmpty.textContent = err.message;
      els.showcaseEmpty.classList.remove('hidden');
    }
  }

  init();
})();
