'use strict';

(() => {
  const state = {
    dashboard: null,
    editingShowcaseId: null,
    rawBefore: null,
    rawAfter: null,
    compBefore: null,
    compAfter: null
  };

  const els = {
    loginView: document.getElementById('loginView'),
    dashboardView: document.getElementById('dashboardView'),
    logoutBtn: document.getElementById('logoutBtn'),
    loginForm: document.getElementById('loginForm'),
    loginUsername: document.getElementById('loginUsername'),
    loginPassword: document.getElementById('loginPassword'),
    togglePwdBtn: document.getElementById('togglePwdBtn'),
    loginError: document.getElementById('loginError'),
    loginSubmitBtn: document.getElementById('loginSubmitBtn'),
    signedInUser: document.getElementById('signedInUser'),
    defaultCredsBanner: document.getElementById('defaultCredsBanner'),
    globalToast: document.getElementById('globalToast'),

    // Showcase / Slide editor
    adminSlideCircles: document.getElementById('adminSlideCircles'),
    editorHeading: document.getElementById('editorHeading'),
    newSlideBtn: document.getElementById('newSlideBtn'),
    cancelEditBtn: document.getElementById('cancelEditBtn'),
    showcaseFormError: document.getElementById('showcaseFormError'),
    showcaseEditorForm: document.getElementById('showcaseEditorForm'),
    scTitle: document.getElementById('scTitle'),
    scPublished: document.getElementById('scPublished'),
    scBeforeLabel: document.getElementById('scBeforeLabel'),
    scAfterLabel: document.getElementById('scAfterLabel'),
    scDesc: document.getElementById('scDesc'),
    scPromptName: document.getElementById('scPromptName'),
    scPromptText: document.getElementById('scPromptText'),
    compFormat: document.getElementById('compFormat'),
    compMaxWidth: document.getElementById('compMaxWidth'),
    customWidthWrap: document.getElementById('customWidthWrap'),
    compCustomWidth: document.getElementById('compCustomWidth'),
    compQuality: document.getElementById('compQuality'),
    compQualityVal: document.getElementById('compQualityVal'),
    compScale: document.getElementById('compScale'),
    compScaleVal: document.getElementById('compScaleVal'),
    matchDimensions: document.getElementById('matchDimensions'),
    recompressBtn: document.getElementById('recompressBtn'),
    beforeDropzone: document.getElementById('beforeDropzone'),
    afterDropzone: document.getElementById('afterDropzone'),
    beforeFileInput: document.getElementById('beforeFileInput'),
    afterFileInput: document.getElementById('afterFileInput'),
    beforePreviewImg: document.getElementById('beforePreviewImg'),
    afterPreviewImg: document.getElementById('afterPreviewImg'),
    beforePlaceholder: document.getElementById('beforePlaceholder'),
    afterPlaceholder: document.getElementById('afterPlaceholder'),
    beforeStatsText: document.getElementById('beforeStatsText'),
    afterStatsText: document.getElementById('afterStatsText'),
    adminLivePreviewCard: document.getElementById('adminLivePreviewCard'),
    adminCompareStage: document.getElementById('adminCompareStage'),
    adminPreviewBefore: document.getElementById('adminPreviewBefore'),
    adminPreviewAfter: document.getElementById('adminPreviewAfter'),
    adminPreviewRange: document.getElementById('adminPreviewRange'),
    adminPreviewSplitLabel: document.getElementById('adminPreviewSplitLabel'),
    saveShowcaseBtn: document.getElementById('saveShowcaseBtn'),
    showcaseList: document.getElementById('showcaseList'),

    // Settings
    siteSettingsForm: document.getElementById('siteSettingsForm'),
    setBrandName: document.getElementById('setBrandName'),
    setHeroEyebrow: document.getElementById('setHeroEyebrow'),
    setHeroTitle: document.getElementById('setHeroTitle'),
    setHeroSubtitle: document.getElementById('setHeroSubtitle'),
    setShowBadges: document.getElementById('setShowBadges'),
    credentialsForm: document.getElementById('credentialsForm'),
    credFeedback: document.getElementById('credFeedback'),
    credCurrentPwd: document.getElementById('credCurrentPwd'),
    credNewUser: document.getElementById('credNewUser'),
    credNewPwd: document.getElementById('credNewPwd'),
    credConfirmPwd: document.getElementById('credConfirmPwd')
  };

  let toastTimer = null;
  function showToast(message, type = 'success') {
    clearTimeout(toastTimer);
    els.globalToast.className = `alert alert-${type}`;
    els.globalToast.textContent = message;
    els.globalToast.classList.remove('hidden');
    toastTimer = setTimeout(() => els.globalToast.classList.add('hidden'), 3600);
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  async function api(url, options = {}) {
    const resp = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.status === 401) {
      showLogin();
      throw new Error(data.error || 'Session expired. Please sign in again.');
    }
    if (!resp.ok) {
      throw new Error(data.error || `Request failed (${resp.status})`);
    }
    return data;
  }

  function showLogin() {
    els.loginView.classList.remove('hidden');
    els.dashboardView.classList.add('hidden');
    els.logoutBtn.classList.add('hidden');
  }

  function showDashboard() {
    els.loginView.classList.add('hidden');
    els.dashboardView.classList.remove('hidden');
    els.logoutBtn.classList.remove('hidden');
  }

  // --- Image Loading, Scaling & Compression Engine ---
  function loadFileAsImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        return reject(new Error('Please select a valid image file.'));
      }
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => resolve({
          img,
          originalWidth: img.naturalWidth,
          originalHeight: img.naturalHeight,
          originalBytes: file.size
        });
        img.onerror = () => reject(new Error('Could not decode selected image.'));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });
  }

  function loadUrlAsImage(url, originalBytes, origW, origH) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve({
        img,
        originalWidth: origW || img.naturalWidth,
        originalHeight: origH || img.naturalHeight,
        originalBytes: originalBytes || 0
      });
      img.onerror = () => reject(new Error('Could not load existing image for re-compression.'));
      img.src = `${url}?t=${Date.now()}`;
    });
  }

  function getCompressionSettings() {
    const format = els.compFormat.value || 'image/webp';
    const quality = Number(els.compQuality.value) || 80;
    const scalePercent = Number(els.compScale.value) || 100;
    let maxWidth = Number(els.compMaxWidth.value) || 0;
    if (els.compMaxWidth.value === 'custom') {
      maxWidth = Math.max(100, Math.min(4096, Number(els.compCustomWidth.value) || 1024));
    }
    return {
      format,
      quality,
      scalePercent,
      maxWidth,
      matchDimensions: els.matchDimensions.checked
    };
  }

  function computeTargetSize(srcW, srcH, cfg, forcedTarget = null) {
    if (forcedTarget) return forcedTarget;
    let w = Math.max(1, Math.round(srcW * (cfg.scalePercent / 100)));
    let h = Math.max(1, Math.round(srcH * (cfg.scalePercent / 100)));
    if (cfg.maxWidth > 0 && w > cfg.maxWidth) {
      const ratio = cfg.maxWidth / w;
      w = cfg.maxWidth;
      h = Math.max(1, Math.round(h * ratio));
    }
    return { width: w, height: h };
  }

  function compressImage(raw, cfg, forcedTarget = null) {
    const { width, height } = computeTargetSize(raw.img.naturalWidth, raw.img.naturalHeight, cfg, forcedTarget);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (cfg.format === 'image/jpeg') {
      ctx.fillStyle = '#0b0e14';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(raw.img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL(cfg.format, cfg.quality / 100);
    let actualFormat = cfg.format;
    if (cfg.format === 'image/webp' && !dataUrl.startsWith('data:image/webp')) {
      actualFormat = 'image/jpeg';
      dataUrl = canvas.toDataURL('image/jpeg', cfg.quality / 100);
    }

    const base64Len = dataUrl.split(',')[1]?.length || 0;
    const bytes = Math.floor((base64Len * 3) / 4);

    return {
      dataUrl,
      width,
      height,
      originalWidth: raw.originalWidth,
      originalHeight: raw.originalHeight,
      bytes,
      originalBytes: raw.originalBytes || bytes,
      format: actualFormat,
      quality: cfg.quality,
      scalePercent: cfg.scalePercent
    };
  }

  function updateSlotPreview(side, compressed, existingMeta = null) {
    const imgEl = side === 'before' ? els.beforePreviewImg : els.afterPreviewImg;
    const phEl = side === 'before' ? els.beforePlaceholder : els.afterPlaceholder;
    const statsEl = side === 'before' ? els.beforeStatsText : els.afterStatsText;

    const info = compressed || existingMeta;
    if (!info) {
      imgEl.classList.add('hidden');
      imgEl.removeAttribute('src');
      phEl.classList.remove('hidden');
      statsEl.textContent = 'No image selected';
      return;
    }

    imgEl.src = compressed ? compressed.dataUrl : existingMeta.url;
    imgEl.classList.remove('hidden');
    phEl.classList.add('hidden');

    const fmt = (info.format || '').replace('image/', '').toUpperCase();
    const saved = info.originalBytes > info.bytes
      ? ` (${Math.round((1 - info.bytes / info.originalBytes) * 100)}% saved)`
      : '';
    statsEl.textContent = `${fmt} \u2022 ${info.width}\u00d7${info.height}px \u2022 ${formatBytes(info.bytes)}${saved} \u2022 Scale ${info.scalePercent || 100}%`;
  }

  function updateLiveComparePreview() {
    const editingItem = state.editingShowcaseId
      ? (state.dashboard?.showcases || []).find((s) => s.id === state.editingShowcaseId)
      : null;

    const beforeSrc = state.compBefore?.dataUrl || editingItem?.beforeImage?.url;
    const afterSrc = state.compAfter?.dataUrl || editingItem?.afterImage?.url;

    if (beforeSrc && afterSrc) {
      els.adminPreviewBefore.src = beforeSrc;
      els.adminPreviewAfter.src = afterSrc;
      els.adminLivePreviewCard.classList.remove('hidden');
    } else {
      els.adminLivePreviewCard.classList.add('hidden');
    }
  }

  function runCompressionPipeline() {
    const cfg = getCompressionSettings();
    els.compQualityVal.textContent = `${cfg.quality}%`;
    els.compScaleVal.textContent = `${cfg.scalePercent}%`;

    let sharedTarget = null;
    if (cfg.matchDimensions && state.rawBefore && state.rawAfter) {
      const targetBefore = computeTargetSize(state.rawBefore.img.naturalWidth, state.rawBefore.img.naturalHeight, cfg);
      const targetAfter = computeTargetSize(state.rawAfter.img.naturalWidth, state.rawAfter.img.naturalHeight, cfg);
      sharedTarget = {
        width: Math.min(targetBefore.width, targetAfter.width),
        height: Math.min(targetBefore.height, targetAfter.height)
      };
    }

    if (state.rawBefore) {
      state.compBefore = compressImage(state.rawBefore, cfg, sharedTarget);
      updateSlotPreview('before', state.compBefore);
    }
    if (state.rawAfter) {
      state.compAfter = compressImage(state.rawAfter, cfg, sharedTarget);
      updateSlotPreview('after', state.compAfter);
    }
    updateLiveComparePreview();
  }

  async function handleSelectedFile(side, file) {
    els.showcaseFormError.classList.add('hidden');
    try {
      const raw = await loadFileAsImage(file);
      if (side === 'before') state.rawBefore = raw;
      else state.rawAfter = raw;
      runCompressionPipeline();
    } catch (err) {
      els.showcaseFormError.textContent = err.message;
      els.showcaseFormError.classList.remove('hidden');
    }
  }

  function setupDropzone(zoneEl, inputEl, side) {
    inputEl.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        handleSelectedFile(side, e.target.files[0]);
      }
    });
    zoneEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      zoneEl.classList.add('dragover');
    });
    zoneEl.addEventListener('dragleave', () => zoneEl.classList.remove('dragover'));
    zoneEl.addEventListener('drop', (e) => {
      e.preventDefault();
      zoneEl.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleSelectedFile(side, e.dataTransfer.files[0]);
      }
    });
  }

  function startNewSlideEditor() {
    state.editingShowcaseId = null;
    state.rawBefore = null;
    state.rawAfter = null;
    state.compBefore = null;
    state.compAfter = null;

    const nextNum = (state.dashboard?.showcases?.length || 0) + 1;
    els.editorHeading.textContent = `Add New Slide (#${nextNum})`;
    els.saveShowcaseBtn.textContent = 'Create Slide';
    els.cancelEditBtn.classList.remove('hidden');
    els.recompressBtn.classList.add('hidden');
    els.showcaseFormError.classList.add('hidden');

    els.scTitle.value = '';
    els.scDesc.value = '';
    els.scPromptName.value = '';
    els.scPromptText.value = '';
    els.scBeforeLabel.value = 'Before';
    els.scAfterLabel.value = 'After';
    els.scPublished.checked = true;
    els.beforeFileInput.value = '';
    els.afterFileInput.value = '';

    updateSlotPreview('before', null);
    updateSlotPreview('after', null);
    updateLiveComparePreview();
    renderAdminSlideCircles();
  }

  function startEditShowcase(item, slideIndex = null) {
    state.rawBefore = null;
    state.rawAfter = null;
    state.compBefore = null;
    state.compAfter = null;
    state.editingShowcaseId = item.id;

    const showcases = state.dashboard?.showcases || [];
    const idx = slideIndex !== null ? slideIndex : showcases.findIndex((s) => s.id === item.id);
    const slideNum = idx >= 0 ? idx + 1 : 1;

    els.editorHeading.textContent = `Edit Slide ${slideNum}: ${item.title}`;
    els.saveShowcaseBtn.textContent = `Save Slide ${slideNum}`;
    els.cancelEditBtn.classList.add('hidden');
    els.recompressBtn.classList.remove('hidden');
    els.showcaseFormError.classList.add('hidden');

    els.scTitle.value = item.title || '';
    els.scDesc.value = item.description || '';
    els.scPromptName.value = item.promptName || '';
    els.scPromptText.value = item.promptText || '';
    els.scBeforeLabel.value = item.beforeLabel || 'Before';
    els.scAfterLabel.value = item.afterLabel || 'After';
    els.scPublished.checked = item.published !== false;
    els.beforeFileInput.value = '';
    els.afterFileInput.value = '';

    if (item.afterImage?.quality) {
      els.compQuality.value = String(item.afterImage.quality);
      els.compQualityVal.textContent = `${item.afterImage.quality}%`;
    }
    if (item.afterImage?.scalePercent) {
      els.compScale.value = String(item.afterImage.scalePercent);
      els.compScaleVal.textContent = `${item.afterImage.scalePercent}%`;
    }

    updateSlotPreview('before', null, item.beforeImage);
    updateSlotPreview('after', null, item.afterImage);
    updateLiveComparePreview();
    renderAdminSlideCircles();
  }

  function renderAdminSlideCircles() {
    const showcases = state.dashboard?.showcases || [];
    els.adminSlideCircles.innerHTML = '';
    showcases.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = state.editingShowcaseId === item.id;
      btn.className = `slide-circle-btn${isSelected ? ' active' : ''}`;
      btn.textContent = String(idx + 1);
      btn.title = `Edit Slide ${idx + 1}: ${item.title || ''}`;
      btn.addEventListener('click', () => startEditShowcase(item, idx));
      els.adminSlideCircles.appendChild(btn);
    });
  }

  function renderShowcasesList() {
    const showcases = state.dashboard?.showcases || [];
    els.showcaseList.innerHTML = '';
    if (showcases.length === 0) {
      els.showcaseList.innerHTML = '<div class="empty-state">No slides saved yet.</div>';
      return;
    }

    showcases.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'list-row';

      const left = document.createElement('div');
      left.className = 'row-left';

      const numBadge = document.createElement('div');
      numBadge.className = `slide-circle-btn${state.editingShowcaseId === item.id ? ' active' : ''}`;
      numBadge.style.width = '36px';
      numBadge.style.height = '36px';
      numBadge.style.fontSize = '0.88rem';
      numBadge.style.flexShrink = '0';
      numBadge.textContent = String(idx + 1);
      numBadge.addEventListener('click', () => {
        startEditShowcase(item, idx);
        els.showcaseEditorForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });

      const thumbs = document.createElement('div');
      thumbs.className = 'row-thumbs';
      const tb = document.createElement('img');
      tb.src = item.beforeImage.url;
      tb.alt = 'Before';
      const ta = document.createElement('img');
      ta.src = item.afterImage.url;
      ta.alt = 'After';
      thumbs.append(tb, ta);

      const info = document.createElement('div');
      const titleRow = document.createElement('div');
      titleRow.style.display = 'flex';
      titleRow.style.alignItems = 'center';
      titleRow.style.gap = '0.5rem';
      titleRow.style.flexWrap = 'wrap';

      const title = document.createElement('strong');
      title.textContent = item.title;

      const badge = document.createElement('span');
      badge.className = `badge ${item.published !== false ? 'badge-published' : 'badge-hidden'}`;
      badge.textContent = item.published !== false ? 'Published' : 'Hidden';

      titleRow.append(title, badge);

      const promptInfo = document.createElement('div');
      promptInfo.style.fontSize = '0.82rem';
      promptInfo.style.color = 'var(--sky)';
      promptInfo.style.marginTop = '0.18rem';
      promptInfo.textContent = `Prompt: ${item.promptName || 'Untitled Prompt'}`;

      const meta = document.createElement('div');
      meta.style.fontSize = '0.8rem';
      meta.style.color = 'var(--text-muted)';
      meta.style.marginTop = '0.15rem';
      meta.textContent = `Before: ${item.beforeImage.width}\u00d7${item.beforeImage.height} (${formatBytes(item.beforeImage.bytes)}) \u2022 After: ${item.afterImage.width}\u00d7${item.afterImage.height} (${formatBytes(item.afterImage.bytes)})`;

      info.append(titleRow, promptInfo, meta);
      left.append(numBadge, thumbs, info);

      const actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.flexWrap = 'wrap';
      actions.style.gap = '0.4rem';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn btn-sm';
      upBtn.textContent = 'Up';
      upBtn.disabled = idx === 0;
      upBtn.addEventListener('click', () => moveShowcase(idx, -1));

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'btn btn-sm';
      downBtn.textContent = 'Down';
      downBtn.disabled = idx === showcases.length - 1;
      downBtn.addEventListener('click', () => moveShowcase(idx, 1));

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'btn btn-sm';
      toggleBtn.textContent = item.published !== false ? 'Hide' : 'Publish';
      toggleBtn.addEventListener('click', async () => {
        try {
          await api(`/api/admin/showcases/${encodeURIComponent(item.id)}`, {
            method: 'PUT',
            body: JSON.stringify({ published: item.published === false })
          });
          await loadDashboard(state.editingShowcaseId);
          showToast('Slide visibility updated.');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-sm';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => {
        startEditShowcase(item, idx);
        els.showcaseEditorForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-sm btn-danger';
      delBtn.textContent = 'Delete';
      delBtn.disabled = showcases.length <= 1;
      delBtn.addEventListener('click', async () => {
        if (!window.confirm(`Delete Slide ${idx + 1} ("${item.title}") permanently?`)) return;
        try {
          await api(`/api/admin/showcases/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
          await loadDashboard(null);
          showToast('Slide deleted.');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      actions.append(upBtn, downBtn, toggleBtn, editBtn, delBtn);
      row.append(left, actions);
      els.showcaseList.appendChild(row);
    });
  }

  async function moveShowcase(idx, delta) {
    const items = [...(state.dashboard?.showcases || [])];
    const target = idx + delta;
    if (target < 0 || target >= items.length) return;
    [items[idx], items[target]] = [items[target], items[idx]];
    try {
      await api('/api/admin/showcases/reorder', {
        method: 'POST',
        body: JSON.stringify({ ids: items.map((s) => s.id) })
      });
      await loadDashboard(state.editingShowcaseId);
      showToast('Slide order updated.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderSettings() {
    const s = state.dashboard?.settings || {};
    els.setBrandName.value = s.brandName || '';
    els.setHeroEyebrow.value = s.heroEyebrow || '';
    els.setHeroTitle.value = s.heroTitle || '';
    els.setHeroSubtitle.value = s.heroSubtitle || '';
    els.setShowBadges.checked = s.showCompressionBadges !== false;
    els.credNewUser.value = state.dashboard?.username || '';
  }

  async function loadDashboard(preserveEditingId = state.editingShowcaseId) {
    const data = await api('/api/admin/dashboard');
    state.dashboard = data;
    els.signedInUser.textContent = data.username;
    els.defaultCredsBanner.classList.toggle('hidden', !data.isDefaultCredentials);

    const showcases = data.showcases || [];
    const targetItem = preserveEditingId
      ? showcases.find((s) => s.id === preserveEditingId)
      : showcases[0];

    if (targetItem) {
      startEditShowcase(targetItem);
    } else if (showcases[0]) {
      startEditShowcase(showcases[0], 0);
    } else {
      startNewSlideEditor();
    }

    renderShowcasesList();
    renderSettings();
  }

  // --- Event Bindings ---
  els.togglePwdBtn.addEventListener('click', () => {
    const isPwd = els.loginPassword.type === 'password';
    els.loginPassword.type = isPwd ? 'text' : 'password';
    els.togglePwdBtn.textContent = isPwd ? 'Hide' : 'Show';
  });

  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.loginError.classList.add('hidden');
    els.loginSubmitBtn.disabled = true;
    try {
      const resp = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: els.loginUsername.value.trim(),
          password: els.loginPassword.value
        })
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Login failed.');
      }
      els.loginPassword.value = '';
      showDashboard();
      await loadDashboard(null);
    } catch (err) {
      els.loginError.textContent = err.message;
      els.loginError.classList.remove('hidden');
    } finally {
      els.loginSubmitBtn.disabled = false;
    }
  });

  els.logoutBtn.addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    state.dashboard = null;
    state.editingShowcaseId = null;
    showLogin();
  });

  document.querySelectorAll('.tab-btn[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn[data-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${tab}`));
    });
  });

  [els.compFormat, els.compMaxWidth, els.compCustomWidth, els.compQuality, els.compScale, els.matchDimensions].forEach((ctrl) => {
    ctrl.addEventListener('input', () => {
      els.customWidthWrap.classList.toggle('hidden', els.compMaxWidth.value !== 'custom');
      runCompressionPipeline();
    });
  });

  els.recompressBtn.addEventListener('click', async () => {
    const item = (state.dashboard?.showcases || []).find((s) => s.id === state.editingShowcaseId);
    if (!item) return;
    els.recompressBtn.disabled = true;
    els.recompressBtn.textContent = 'Loading...';
    try {
      if (!state.rawBefore) {
        state.rawBefore = await loadUrlAsImage(
          item.beforeImage.url,
          item.beforeImage.originalBytes,
          item.beforeImage.originalWidth,
          item.beforeImage.originalHeight
        );
      }
      if (!state.rawAfter) {
        state.rawAfter = await loadUrlAsImage(
          item.afterImage.url,
          item.afterImage.originalBytes,
          item.afterImage.originalWidth,
          item.afterImage.originalHeight
        );
      }
      runCompressionPipeline();
      showToast('Re-compressed existing images with current settings.');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      els.recompressBtn.disabled = false;
      els.recompressBtn.textContent = 'Re-compress Existing Images';
    }
  });

  els.adminPreviewRange.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    els.adminCompareStage.style.setProperty('--split', `${val}%`);
    els.adminPreviewSplitLabel.textContent = `Split ${val}%`;
  });

  let draggingAdminPreview = false;
  function updateAdminPreviewSplit(clientX) {
    const rect = els.adminCompareStage.getBoundingClientRect();
    if (!rect.width) return;
    const pct = Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)));
    els.adminCompareStage.style.setProperty('--split', `${pct}%`);
    els.adminPreviewRange.value = String(pct);
    els.adminPreviewSplitLabel.textContent = `Split ${pct}%`;
  }
  els.adminCompareStage.addEventListener('pointerdown', (e) => {
    draggingAdminPreview = true;
    els.adminCompareStage.setPointerCapture(e.pointerId);
    updateAdminPreviewSplit(e.clientX);
  });
  window.addEventListener('pointermove', (e) => {
    if (draggingAdminPreview) updateAdminPreviewSplit(e.clientX);
  });
  window.addEventListener('pointerup', () => {
    draggingAdminPreview = false;
  });

  els.newSlideBtn.addEventListener('click', startNewSlideEditor);
  els.cancelEditBtn.addEventListener('click', () => {
    const first = state.dashboard?.showcases?.[0];
    if (first) startEditShowcase(first, 0);
  });

  els.showcaseEditorForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.showcaseFormError.classList.add('hidden');
    const title = els.scTitle.value.trim();
    if (!title) {
      els.showcaseFormError.textContent = 'Slide title is required.';
      els.showcaseFormError.classList.remove('hidden');
      return;
    }

    const isEdit = Boolean(state.editingShowcaseId);
    if (!isEdit && (!state.compBefore || !state.compAfter)) {
      els.showcaseFormError.textContent = 'Please select both Before and After images.';
      els.showcaseFormError.classList.remove('hidden');
      return;
    }

    els.saveShowcaseBtn.disabled = true;
    const origText = els.saveShowcaseBtn.textContent;
    els.saveShowcaseBtn.textContent = 'Saving...';

    try {
      const payload = {
        title,
        description: els.scDesc.value.trim(),
        promptName: els.scPromptName.value.trim(),
        promptText: els.scPromptText.value,
        beforeLabel: els.scBeforeLabel.value.trim() || 'Before',
        afterLabel: els.scAfterLabel.value.trim() || 'After',
        published: els.scPublished.checked
      };
      if (state.compBefore) payload.beforeImage = state.compBefore;
      if (state.compAfter) payload.afterImage = state.compAfter;

      let savedId = state.editingShowcaseId;
      if (isEdit) {
        await api(`/api/admin/showcases/${encodeURIComponent(state.editingShowcaseId)}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        showToast('Slide updated successfully.');
      } else {
        const res = await api('/api/admin/showcases', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        savedId = res.showcase.id;
        showToast('New slide created.');
      }
      await loadDashboard(savedId);
    } catch (err) {
      els.showcaseFormError.textContent = err.message;
      els.showcaseFormError.classList.remove('hidden');
    } finally {
      els.saveShowcaseBtn.disabled = false;
      els.saveShowcaseBtn.textContent = origText;
    }
  });

  // Site Settings
  els.siteSettingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          brandName: els.setBrandName.value.trim(),
          heroEyebrow: els.setHeroEyebrow.value.trim(),
          heroTitle: els.setHeroTitle.value.trim(),
          heroSubtitle: els.setHeroSubtitle.value.trim(),
          showCompressionBadges: els.setShowBadges.checked
        })
      });
      await loadDashboard(state.editingShowcaseId);
      showToast('Site settings saved.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Credentials Update
  els.credentialsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.credFeedback.classList.add('hidden');
    if (els.credNewPwd.value !== els.credConfirmPwd.value) {
      els.credFeedback.className = 'alert alert-error';
      els.credFeedback.textContent = 'New password and confirmation do not match.';
      els.credFeedback.classList.remove('hidden');
      return;
    }

    try {
      const res = await api('/api/admin/credentials', {
        method: 'PUT',
        body: JSON.stringify({
          currentPassword: els.credCurrentPwd.value,
          newUsername: els.credNewUser.value.trim(),
          newPassword: els.credNewPwd.value
        })
      });
      els.credCurrentPwd.value = '';
      els.credNewPwd.value = '';
      els.credConfirmPwd.value = '';
      els.credFeedback.className = 'alert alert-success';
      els.credFeedback.textContent = `Credentials updated for "${res.username}".`;
      els.credFeedback.classList.remove('hidden');
      await loadDashboard(state.editingShowcaseId);
    } catch (err) {
      els.credFeedback.className = 'alert alert-error';
      els.credFeedback.textContent = err.message;
      els.credFeedback.classList.remove('hidden');
    }
  });

  setupDropzone(els.beforeDropzone, els.beforeFileInput, 'before');
  setupDropzone(els.afterDropzone, els.afterFileInput, 'after');

  async function init() {
    try {
      const resp = await fetch('/api/auth/me');
      const data = await resp.json();
      if (data.authenticated) {
        showDashboard();
        await loadDashboard(null);
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  }

  init();
})();
