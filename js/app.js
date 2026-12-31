/*
 * Colophon — app controller: loading photos, preview, settings and export.
 * Everything runs locally in the browser; there is no server and no upload.
 */
(function () {
  'use strict';

  const ExifCore = window.ExifCore;
  const Frame = window.Frame;
  const Zip = window.Zip;
  const SamplePhoto = window.SamplePhoto;
  const WallPlaces = window.WallPlaces;

  const PREVIEW_LONG_EDGE = 1500;

  const BG_NAMES = {
    '#ffffff': 'White',
    '#f4f0e8': 'Warm cream',
    '#e9e4da': 'Stone',
    '#141418': 'Ink black'
  };

  // Suffixes appended to exported file names, before the extension.
  const FILE_SUFFIXES = {
    colophon: ' - colophon',
    colophonTight: '-colophon',
    framed: '-framed',
    none: ''
  };

  function $(id) { return document.getElementById(id); }

  const els = {
    body: document.body,
    emptyState: $('emptyState'),
    dropzone: $('dropzone'),
    chooseBtn: $('chooseBtn'),
    sampleBtn: $('sampleBtn'),
    workspace: $('workspace'),
    previewWrap: $('previewWrap'),
    canvas: $('previewCanvas'),
    outputInfo: $('outputInfo'),
    noExifNote: $('noExifNote'),
    progress: $('progress'),
    filmstrip: $('filmstrip'),
    fileInput: $('fileInput'),
    panel: $('settingsPanel'),
    badge: $('photoCountBadge'),
    presetGroup: $('presetGroup'),
    borderRange: $('borderRange'),
    borderOut: $('borderOut'),
    ratioSelect: $('ratioSelect'),
    zoomRange: $('zoomRange'),
    zoomOut: $('zoomOut'),
    angleRange: $('angleRange'),
    angleOut: $('angleOut'),
    chkGrid: $('chkGrid'),
    cropResetBtn: $('cropResetBtn'),
    cropHint: $('cropHint'),
    bgOut: $('bgOut'),
    bgCustom: $('bgCustom'),
    swatches: Array.prototype.slice.call(document.querySelectorAll('.swatch[data-bg]')),
    customSwatch: document.querySelector('.swatch-custom'),
    fontSelect: $('fontSelect'),
    fontRange: $('fontRange'),
    fontOut: $('fontOut'),
    alignGroup: $('alignGroup'),
    chkCamera: $('chkCamera'),
    chkExposure: $('chkExposure'),
    chkLens: $('chkLens'),
    chkDate: $('chkDate'),
    chkLocation: $('chkLocation'),
    chkEquiv: $('chkEquiv'),
    captionInput: $('captionInput'),
    watermarkInput: $('watermarkInput'),
    watermarkPlace: $('watermarkPlace'),
    watermarkHint: $('watermarkHint'),
    watermarkChooseBtn: $('watermarkChooseBtn'),
    watermarkClearBtn: $('watermarkClearBtn'),
    watermarkFile: $('watermarkFile'),
    watermarkFileHint: $('watermarkFileHint'),
    detailsBody: $('detailsBody'),
    formatSelect: $('formatSelect'),
    sizeSelect: $('sizeSelect'),
    suffixSelect: $('suffixSelect'),
    qualityRange: $('qualityRange'),
    qualityOut: $('qualityOut'),
    qualityControl: $('qualityControl'),
    downloadBtn: $('downloadBtn'),
    downloadBtnLabel: $('downloadBtnLabel'),
    downloadAllBtn: $('downloadAllBtn'),
    downloadAllLabel: $('downloadAllLabel'),
    downloadAllCount: $('downloadAllCount'),
    toast: $('toast')
  };

  const state = {
    photos: [],
    selectedId: null,
    busy: false,     // exporting
    loading: false,  // reading files
    dragDepth: 0,
    nextId: 1,
    options: {
      preset: 'classic',
      ratio: 'original',
      showGrid: true,
      borderScale: 1,
      fontScale: 1,
      font: 'sans',
      align: 'center',
      background: '#ffffff',
      showCamera: true,
      showExposure: true,
      showLens: true,
      showDate: true,
      showLocation: false,
      showEquiv: false,
      watermarkText: '',
      watermarkPlace: 'frame-left',
      watermarkImage: null,
      format: 'jpeg',
      quality: 0.92,
      size: 'original',
      suffix: 'framed'
    }
  };

  let previewQueued = false;
  let toastTimer = null;
  let lastPreview = null;
  let dragState = null;

  // ---------------------------------------------------------------------------
  // Small utilities
  // ---------------------------------------------------------------------------

  function selectedPhoto() {
    for (let i = 0; i < state.photos.length; i++) {
      if (state.photos[i].id === state.selectedId) return state.photos[i];
    }
    return null;
  }

  function sizeLimit() {
    return state.options.size === 'original' ? null : Number(state.options.size);
  }

  function mimeFor(format) {
    return format === 'png' ? 'image/png' : 'image/jpeg';
  }

  function extFor(format) {
    return format === 'png' ? 'png' : 'jpg';
  }

  function formatBytes(bytes) {
    if (typeof bytes !== 'number' || !isFinite(bytes) || bytes < 0) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }

  function nextPaint() {
    return new Promise((resolve) => {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    });
  }

  function toast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 3600);
  }

  function setProgress(message) {
    els.progress.textContent = message || '';
  }

  function linesFor(photo) {
    const summary = photo.summary
      ? Object.assign({}, photo.summary, { placeText: photo.placeText || '' })
      : null;
    return Frame.buildLines(summary, Object.assign({}, state.options, { caption: photo.caption }));
  }

  // Options for rendering one photo, including its place in a multi-photo
  // batch so styles like Editorial can show "03 / 12".
  function optionsForPhoto(photo) {
    const index = state.photos.indexOf(photo);
    return Object.assign({}, state.options, {
      seriesIndex: index >= 0 ? index + 1 : 0,
      seriesCount: state.photos.length
    });
  }

  function cropFor(photo) {
    const c = photo.crop || {};
    return {
      cx: typeof c.cx === 'number' ? c.cx : 0.5,
      cy: typeof c.cy === 'number' ? c.cy : 0.5,
      angle: typeof c.angle === 'number' ? c.angle : 0,
      zoom: typeof c.zoom === 'number' ? c.zoom : 1
    };
  }

  function setPhotoCrop(photo, info) {
    photo.crop = { cx: info.cx, cy: info.cy, angle: info.angle, zoom: info.zoom };
  }

  function cropHasSlack(photo, crop) {
    const srcAspect = photo.width / photo.height;
    return crop.zoom > 1.001 || Math.abs(crop.angle) > 0.05
      || Math.abs(crop.aspect - srcAspect) > 0.002;
  }

  function cropOverlayOn(photo) {
    if (!state.options.showGrid) return false;
    if (state.options.ratio !== 'original' || state.options.preset === 'polaroid' || state.options.preset === 'catalogue') return true;
    const crop = cropFor(photo);
    return Math.abs(crop.angle) > 0.05 || crop.zoom > 1.001
      || Math.abs(crop.cx - 0.5) > 0.0005 || Math.abs(crop.cy - 0.5) > 0.0005;
  }

  function windowRect(layout) {
    return {
      x: layout.winX !== undefined ? layout.winX : layout.pad,
      y: layout.winY !== undefined ? layout.winY : layout.pad,
      w: layout.imgW,
      h: layout.imgH
    };
  }

  // Catalogue Card is a landscape record card; portrait output shapes leave the
  // data column stranded, so it only offers its own 5:3 card and wide formats.
  const CATALOGUE_RATIOS = ['original', '16:9', '3:2'];

  function syncRatioOptions() {
    const catalogue = state.options.preset === 'catalogue';
    Array.prototype.forEach.call(els.ratioSelect.options, (opt) => {
      const allowed = !catalogue || CATALOGUE_RATIOS.indexOf(opt.value) !== -1;
      opt.hidden = !allowed;
      opt.disabled = !allowed;
    });
    if (catalogue && CATALOGUE_RATIOS.indexOf(state.options.ratio) === -1) {
      state.options.ratio = 'original';
      els.ratioSelect.value = 'original';
    }
  }

  // Frame positions need a caption bar, so they are only offered on Classic,
  // Gallery and Polaroid; other styles fall back to a photo corner.
  function syncWatermarkUI() {
    const hasFrameText = state.options.preset === 'classic'
      || state.options.preset === 'polaroid'
      || state.options.preset === 'gallery';
    const image = state.options.watermarkImage;
    Array.prototype.forEach.call(els.watermarkPlace.options, (opt) => {
      opt.disabled = opt.value.indexOf('frame-') === 0 && !hasFrameText;
    });
    els.watermarkPlace.value = state.options.watermarkPlace;
    els.watermarkHint.hidden = hasFrameText;
    els.watermarkInput.disabled = !!image;
    els.watermarkChooseBtn.textContent = image ? 'Choose another PNG or SVG…' : 'Choose PNG or SVG…';
    els.watermarkClearBtn.hidden = !image;
    els.watermarkFileHint.textContent = image
      ? 'Using ' + image.name + ' instead of the text watermark.'
      : 'No image — using the text above.';
  }

  function setWatermarkImage(image) {
    const previous = state.options.watermarkImage;
    state.options.watermarkImage = image || null;
    if (previous && previous !== state.options.watermarkImage && previous.source && typeof previous.source.close === 'function') {
      try { previous.source.close(); } catch (err) { /* ignore */ }
    }
    syncWatermarkUI();
    schedulePreview();
  }

  function clearWatermarkImage() {
    els.watermarkFile.value = '';
    setWatermarkImage(null);
  }

  // Loads a transparent PNG or an SVG (rasterised at a high resolution so it
  // stays crisp in exports) as the watermark image.
  async function loadWatermarkImage(file) {
    if (!file) return;
    const lower = (file.name || '').toLowerCase();
    const isSvg = file.type === 'image/svg+xml' || /\.svg$/.test(lower);
    const isPng = file.type === 'image/png' || /\.png$/.test(lower);
    if (!isSvg && !isPng) {
      toast('Choose a PNG or SVG image for the watermark.');
      return;
    }
    try {
      if (isSvg) {
        const svgText = await file.text();
        const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
        const svg = doc.documentElement;
        if (!svg || String(svg.nodeName).toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
          throw new Error('bad svg');
        }
        const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
        let aspect = 0;
        if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) aspect = vb[2] / vb[3];
        if (!aspect) {
          const wAttr = parseFloat(svg.getAttribute('width'));
          const hAttr = parseFloat(svg.getAttribute('height'));
          if (wAttr > 0 && hAttr > 0) aspect = wAttr / hAttr;
        }
        if (!aspect) aspect = 1;
        const url = URL.createObjectURL(file);
        try {
          const img = new Image();
          img.decoding = 'async';
          img.src = url;
          if (img.decode) {
            await img.decode();
          } else {
            await new Promise((resolve, reject) => {
              img.onload = resolve;
              img.onerror = () => reject(new Error('svg load'));
            });
          }
          const longEdge = 2048;
          const tw = aspect >= 1 ? longEdge : Math.max(1, Math.round(longEdge * aspect));
          const th = aspect >= 1 ? Math.max(1, Math.round(longEdge / aspect)) : longEdge;
          const canvas = document.createElement('canvas');
          canvas.width = tw;
          canvas.height = th;
          canvas.getContext('2d').drawImage(img, 0, 0, tw, th);
          setWatermarkImage({ source: canvas, width: tw, height: th, name: file.name || 'watermark.svg' });
        } finally {
          URL.revokeObjectURL(url);
        }
      } else {
        const decoded = await decodeImage(file);
        if (!decoded || !decoded.width || !decoded.height) throw new Error('empty image');
        setWatermarkImage({ source: decoded.source, width: decoded.width, height: decoded.height, name: file.name || 'watermark.png' });
      }
      toast('Watermark image added');
    } catch (err) {
      toast('Couldn’t read that watermark image.');
    }
  }

  function updateRatioLabels() {
    syncRatioOptions();
    syncWatermarkUI();
    const polaroidFixed = state.options.preset === 'polaroid' && state.options.ratio === 'original';
    const firstOption = els.ratioSelect.querySelector('option[value="original"]');
    if (firstOption) {
      firstOption.textContent = state.options.preset === 'polaroid'
        ? 'Polaroid · 88 × 107'
        : state.options.preset === 'catalogue' ? 'Catalogue card · 5:3' : 'Original';
    }
    els.borderRange.disabled = polaroidFixed;
    const minBorder = !polaroidFixed && Frame.minBorderScale ? Frame.minBorderScale(state.options.preset) : 0;
    els.borderRange.min = String(minBorder);
    if (state.options.borderScale < minBorder) {
      state.options.borderScale = minBorder;
      els.borderRange.value = String(minBorder);
      updateRangeFill(els.borderRange);
    }
    els.borderOut.textContent = polaroidFixed ? 'Fixed' : Math.round(state.options.borderScale * 100) + '%';
    els.cropHint.textContent = polaroidFixed
      ? 'Traditional Polaroid: 88 × 107 card with a 1:1 image window.'
      : 'Drag the photo to reposition it. Pinch or ⌘-scroll to zoom.';
  }

  function applyCropControls(info) {
    const minPct = Math.min(500, Math.max(100, Math.ceil(info.minZoom * 100)));
    const zoomPct = Math.max(minPct, Math.round(info.zoom * 100));
    els.zoomRange.min = String(minPct);
    els.zoomRange.value = String(Math.min(500, Math.max(minPct, zoomPct)));
    els.zoomOut.textContent = zoomPct + '%';
    updateRangeFill(els.zoomRange);
    const angle = Math.round(info.angle * 10) / 10;
    els.angleRange.value = String(angle);
    updateRangeFill(els.angleRange);
    els.angleOut.textContent = (angle > 0 ? '+' : '') + angle.toFixed(1) + '°';
  }

  async function locatePendingPhotos() {
    if (!state.options.showLocation || !WallPlaces) return false;
    const pending = state.photos.filter((photo) => {
      if (photo.placeResolved) return false;
      const s = photo.summary;
      return !!(s && typeof s.latitude === 'number' && typeof s.longitude === 'number');
    });
    if (!pending.length) return false;

    setProgress(pending.length > 1 ? 'Locating ' + pending.length + ' photos…' : 'Locating photo…');
    let changed = false;
    try {
      for (let i = 0; i < pending.length; i++) {
        const photo = pending[i];
        const text = await WallPlaces.locate(photo.summary.latitude, photo.summary.longitude);
        photo.placeText = text || '';
        photo.placeResolved = true;
        changed = true;
      }
    } catch (err) {
      toast('The offline places data could not be loaded.');
    }
    setProgress('');
    return changed;
  }

  async function locateAndRefresh() {
    const changed = await locatePendingPhotos();
    if (!changed) return;
    const current = selectedPhoto();
    if (current) {
      renderDetails(current);
      renderPreview();
    }
  }

  // ---------------------------------------------------------------------------
  // Controls
  // ---------------------------------------------------------------------------

  function setPressed(group, dataKey, value) {
    const buttons = group.querySelectorAll('button[data-' + dataKey + ']');
    Array.prototype.forEach.call(buttons, (btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset[dataKey] === value));
    });
  }

  function updateRangeFill(input) {
    const min = Number(input.min);
    const max = Number(input.max);
    const value = Number(input.value);
    const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
    input.style.setProperty('--fill', pct.toFixed(1) + '%');
  }

  function syncBackgroundUI() {
    const fixed = Frame.fixedBackground ? Frame.fixedBackground(state.options.preset) : null;
    const bg = state.options.background.toLowerCase();
    let presetMatch = false;
    els.swatches.forEach((btn) => {
      const on = !fixed && btn.dataset.bg.toLowerCase() === bg;
      btn.disabled = !!fixed;
      btn.setAttribute('aria-pressed', String(on));
      if (on) presetMatch = true;
    });
    els.bgCustom.disabled = !!fixed;
    els.customSwatch.classList.toggle('is-active', !fixed && !presetMatch);
    els.customSwatch.classList.toggle('is-disabled', !!fixed);
    els.customSwatch.style.background = fixed || presetMatch ? '' : state.options.background;
    els.bgOut.textContent = fixed ? 'Fixed' : (BG_NAMES[bg] || state.options.background.toUpperCase());
    els.bgCustom.value = /^#[0-9a-f]{6}$/i.test(state.options.background) ? state.options.background : '#ffffff';
  }

  function syncControlsFromState() {
    const o = state.options;

    setPressed(els.presetGroup, 'preset', o.preset);

    els.borderRange.value = String(o.borderScale);
    updateRangeFill(els.borderRange);
    els.borderOut.textContent = Math.round(o.borderScale * 100) + '%';
    els.ratioSelect.value = o.ratio;
    els.chkGrid.checked = o.showGrid;
    updateRatioLabels();

    syncBackgroundUI();

    els.fontSelect.value = o.font;
    els.fontRange.value = String(o.fontScale);
    updateRangeFill(els.fontRange);
    els.fontOut.textContent = Math.round(o.fontScale * 100) + '%';

    setPressed(els.alignGroup, 'align', o.align);

    els.chkCamera.checked = o.showCamera;
    els.chkExposure.checked = o.showExposure;
    els.chkLens.checked = o.showLens;
    els.chkDate.checked = o.showDate;
    els.chkLocation.checked = o.showLocation;
    els.chkEquiv.checked = o.showEquiv;
    els.watermarkInput.value = o.watermarkText;
    syncWatermarkUI();

    els.formatSelect.value = o.format;
    els.sizeSelect.value = o.size;
    els.suffixSelect.value = o.suffix;
    els.qualityRange.value = String(o.quality);
    updateRangeFill(els.qualityRange);
    els.qualityOut.textContent = Math.round(o.quality * 100) + '%';
    els.qualityControl.classList.toggle('is-hidden', o.format !== 'jpeg');
  }

  function schedulePreview() {
    if (previewQueued) return;
    previewQueued = true;
    requestAnimationFrame(() => {
      previewQueued = false;
      renderPreview();
    });
  }

  function refreshChrome() {
    const count = state.photos.length;
    const has = count > 0;
    const busy = state.busy || state.loading;

    els.workspace.hidden = !has;
    els.emptyState.hidden = has;

    els.panel.toggleAttribute('inert', !has);
    els.panel.classList.toggle('is-disabled', !has);

    els.badge.textContent = has ? count + (count === 1 ? ' photo' : ' photos') : 'No photo';

    els.downloadBtn.disabled = !has || busy;
    els.downloadAllBtn.disabled = !has || busy;
    els.downloadBtnLabel.textContent = state.busy ? 'Rendering…' : 'Download photo';
    els.downloadAllBtn.hidden = count < 2;
    els.downloadAllLabel.textContent = state.busy ? 'Exporting…' : 'Download all';
    els.downloadAllCount.textContent = count > 1 ? '(' + count + ')' : '';

    els.chooseBtn.disabled = busy;
    els.sampleBtn.disabled = busy;
    els.body.classList.toggle('is-busy', busy);
  }

  // ---------------------------------------------------------------------------
  // Rendering the preview and details
  // ---------------------------------------------------------------------------

  function renderPreview() {
    const photo = selectedPhoto();
    if (!photo) {
      lastPreview = null;
      return;
    }
    lastPreview = null;
    try {
      const lines = linesFor(photo);
      const result = Frame.render(els.canvas, photo.source, photo.width, photo.height, lines, optionsForPhoto(photo), {
        maxLongEdge: PREVIEW_LONG_EDGE,
        allowUpscale: true,
        crop: cropFor(photo),
        overlay: { grid: cropOverlayOn(photo) }
      });
      lastPreview = { photoId: photo.id, layout: result.layout };

      // Persist any crop clamping the layout had to apply, then mirror it in the controls.
      const lc = result.layout.crop;
      const stored = cropFor(photo);
      if (Math.abs(stored.cx - lc.cx) > 1e-6 || Math.abs(stored.cy - lc.cy) > 1e-6
        || Math.abs(stored.angle - lc.angle) > 1e-6 || Math.abs(stored.zoom - lc.zoom) > 1e-6) {
        setPhotoCrop(photo, lc);
      }
      applyCropControls(lc);
      updateRatioLabels();

      const out = Frame.outputSize(photo.width, photo.height, lines, state.options, sizeLimit(), cropFor(photo));
      const ratioNote = state.options.ratio === 'original'
        ? (state.options.preset === 'polaroid' ? ' · Polaroid 88:107' : state.options.preset === 'catalogue' ? ' · Catalogue 5:3' : '')
        : ' · ' + state.options.ratio;
      els.outputInfo.textContent = 'Export ' + out.width + ' × ' + out.height + ' px · ' +
        (state.options.format === 'png' ? 'PNG' : 'JPEG') + ratioNote;
      els.noExifNote.hidden = !!photo.summary;
    } catch (err) {
      toast('Could not render this photo.');
    }
  }

  function appendDetailRow(dl, label, value) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    dl.append(dt, dd);
  }

  function renderDetails(photo) {
    els.detailsBody.textContent = '';
    const s = photo.summary;
    if (!s) {
      const p = document.createElement('p');
      p.className = 'details-empty';
      p.textContent = photo.exif
        ? 'EXIF data was found, but it has none of the camera, lens, exposure or date fields this app displays.'
        : 'No EXIF metadata was found in this file. You can still add a white border and a caption.';
      els.detailsBody.appendChild(p);
      return;
    }

    const dl = document.createElement('dl');
    dl.className = 'detail-grid';
    if (s.camera) appendDetailRow(dl, 'Camera', s.camera);
    if (s.lens) appendDetailRow(dl, 'Lens', s.lens);
    if (s.focalText) appendDetailRow(dl, 'Focal length', s.focalText);
    if (s.focal35Text) appendDetailRow(dl, '35mm equivalent', s.focal35Text);
    if (s.apertureText) appendDetailRow(dl, 'Aperture', s.apertureText);
    if (s.shutterText) appendDetailRow(dl, 'Shutter', s.shutterText);
    if (s.isoText) appendDetailRow(dl, 'ISO', s.isoText.replace(/^ISO/, ''));
    if (s.dateTimeText) appendDetailRow(dl, 'Taken', s.dateTimeText);
    if (photo.placeText) appendDetailRow(dl, 'Location', photo.placeText);
    appendDetailRow(dl, 'Image', photo.width + ' × ' + photo.height + ' px');
    appendDetailRow(dl, 'File', photo.name + (photo.size ? ' · ' + formatBytes(photo.size) : ''));
    els.detailsBody.appendChild(dl);
  }

  // ---------------------------------------------------------------------------
  // Photo loading
  // ---------------------------------------------------------------------------

  function isImageFile(file) {
    if (!file) return false;
    if (file.type && file.type.indexOf('image/') === 0) return true;
    return /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(file.name || '');
  }

  async function decodeImage(blob) {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
        if (bitmap && bitmap.width && bitmap.height) {
          return { source: bitmap, width: bitmap.width, height: bitmap.height };
        }
        if (bitmap && typeof bitmap.close === 'function') bitmap.close();
      } catch (err) {
        // Fall through to <img>, which also honours EXIF orientation in modern browsers.
      }
    }
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      if (img.decode) {
        await img.decode();
      } else {
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = () => reject(new Error('decode failed'));
        });
      }
      return { source: img, width: img.naturalWidth, height: img.naturalHeight };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function makeThumb(source, width, height) {
    const tw = 192;
    const th = 136;
    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e9e7e2';
    ctx.fillRect(0, 0, tw, th);
    const scale = Math.max(tw / width, th / height);
    const dw = width * scale;
    const dh = height * scale;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(source, (tw - dw) / 2, (th - dh) / 2, dw, dh);
    return canvas.toDataURL('image/jpeg', 0.82);
  }

  async function addFiles(fileList) {
    const files = Array.prototype.slice.call(fileList || []).filter(isImageFile);
    if (!files.length) {
      toast('Those files don’t look like photos.');
      return;
    }
    if (state.loading) {
      toast('Still loading the previous photos — try again in a moment.');
      return;
    }

    state.loading = true;
    refreshChrome();
    const failures = [];
    let added = 0;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (files.length > 1) setProgress('Loading ' + (i + 1) + ' of ' + files.length + '…');
      try {
        const buffer = await file.arrayBuffer();
        const exif = ExifCore.parse(buffer);
        const blob = new Blob([buffer], { type: file.type || 'image/jpeg' });
        const decoded = await decodeImage(blob);
        const width = decoded.width;
        const height = decoded.height;
        if (!width || !height) throw new Error('empty image');
        const summary = ExifCore.summarize(exif, width);
        const thumbUrl = makeThumb(decoded.source, width, height);
        const photo = {
          id: state.nextId++,
          name: file.name || 'photo',
          size: file.size || buffer.byteLength || 0,
          source: decoded.source,
          width: width,
          height: height,
          exif: exif,
          summary: summary,
          caption: '',
          thumbUrl: thumbUrl
        };
        state.photos.push(photo);
        added++;
        if (state.selectedId === null) state.selectedId = photo.id;
      } catch (err) {
        failures.push(file.name || 'file');
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    state.loading = false;
    setProgress('');
    refreshChrome();

    if (added > 0) {
      renderFilmstrip();
      const current = selectedPhoto();
      if (current) {
        els.captionInput.value = current.caption;
        renderDetails(current);
        renderPreview();
      }
    }

    if (added > 0 && state.options.showLocation) {
      await locateAndRefresh();
    }

    if (failures.length) {
      const heic = failures.some((name) => /\.hei[cf]$/i.test(name));
      const tip = heic ? ' HEIC decoding depends on your browser; Safari can open it.' : '';
      if (added > 0) {
        toast('Added ' + added + ' photo' + (added === 1 ? '' : 's') + '. ' + failures.length +
          ' file' + (failures.length === 1 ? '' : 's') + ' couldn’t be read.' + tip);
      } else {
        toast('Couldn’t read ' + (failures.length === 1 ? failures[0] : failures.length + ' files') + '.' + tip);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Filmstrip and selection
  // ---------------------------------------------------------------------------

  function revealThumb(el) {
    if (!el) return;
    const strip = els.filmstrip;
    if (strip.scrollWidth <= strip.clientWidth + 1) return;
    const stripRect = strip.getBoundingClientRect();
    const itemRect = el.getBoundingClientRect();
    const itemLeft = itemRect.left - stripRect.left + strip.scrollLeft;
    if (itemRect.left < stripRect.left) {
      strip.scrollLeft = Math.max(0, itemLeft - 8);
    } else if (itemRect.right > stripRect.right) {
      strip.scrollLeft = itemLeft + itemRect.width - strip.clientWidth + 8;
    }
  }

  function selectPhoto(id) {
    const photo = state.photos.find((p) => p.id === id);
    if (!photo) return;
    state.selectedId = id;

    Array.prototype.forEach.call(els.filmstrip.querySelectorAll('.thumb[data-id]'), (el) => {
      const on = Number(el.dataset.id) === id;
      el.classList.toggle('is-selected', on);
      const btn = el.querySelector('.thumb-select');
      if (btn) btn.setAttribute('aria-pressed', String(on));
    });

    els.captionInput.value = photo.caption;
    dragState = null;
    renderDetails(photo);
    renderPreview();
    revealThumb(els.filmstrip.querySelector('.thumb.is-selected'));
  }

  function renderFilmstrip() {
    els.filmstrip.textContent = '';
    state.photos.forEach((photo) => {
      const item = document.createElement('div');
      item.className = 'thumb' + (photo.id === state.selectedId ? ' is-selected' : '');
      item.dataset.id = String(photo.id);
      item.setAttribute('role', 'listitem');

      const select = document.createElement('button');
      select.type = 'button';
      select.className = 'thumb-select';
      select.setAttribute('aria-label', 'Preview ' + photo.name);
      select.setAttribute('aria-pressed', String(photo.id === state.selectedId));
      select.title = photo.name;

      const frameEl = document.createElement('span');
      frameEl.className = 'thumb-frame';
      const img = document.createElement('img');
      img.src = photo.thumbUrl;
      img.alt = '';
      img.draggable = false;
      frameEl.appendChild(img);

      const name = document.createElement('span');
      name.className = 'thumb-name';
      name.textContent = photo.name;

      select.append(frameEl, name);
      select.addEventListener('click', () => selectPhoto(photo.id));

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'thumb-remove';
      remove.setAttribute('aria-label', 'Remove ' + photo.name);
      remove.title = 'Remove photo';
      remove.textContent = '×';
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        removePhoto(photo.id);
      });

      item.append(select, remove);
      els.filmstrip.appendChild(item);
    });

    const addWrap = document.createElement('div');
    addWrap.className = 'thumb thumb-add';
    addWrap.setAttribute('role', 'listitem');
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'thumb-add-btn';
    addBtn.setAttribute('aria-label', 'Add more photos');
    addBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">' +
      '<path d="M9 3.5v11M3.5 9h11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    const addLabel = document.createElement('span');
    addLabel.textContent = 'Add photos';
    addBtn.appendChild(addLabel);
    addBtn.addEventListener('click', openPicker);
    addWrap.appendChild(addBtn);
    els.filmstrip.appendChild(addWrap);

    revealThumb(els.filmstrip.querySelector('.thumb.is-selected'));
  }

  function removePhoto(id) {
    if (state.busy || state.loading) return;
    const index = state.photos.findIndex((p) => p.id === id);
    if (index === -1) return;
    const removed = state.photos.splice(index, 1)[0];
    if (removed && removed.source && typeof removed.source.close === 'function') {
      try { removed.source.close(); } catch (err) { /* ignore */ }
    }

    if (state.selectedId === id) {
      const next = state.photos[Math.min(index, state.photos.length - 1)] || null;
      state.selectedId = next ? next.id : null;
    }

    refreshChrome();
    renderFilmstrip();

    const current = selectedPhoto();
    if (current) {
      els.captionInput.value = current.caption;
      renderDetails(current);
      renderPreview();
    } else {
      els.captionInput.value = '';
      els.outputInfo.textContent = '';
      els.detailsBody.textContent = '';
      setProgress('');
      els.noExifNote.hidden = true;
      lastPreview = null;
      dragState = null;
      els.canvas.style.cursor = '';
    }
  }

  // ---------------------------------------------------------------------------
  // Export
  // ---------------------------------------------------------------------------

  function outputName(photo, usedNames) {
    const base = (photo.name || 'photo')
      .replace(/\.[^.]+$/, '')
      .replace(/[\\/:*?"<>|]+/g, '-')
      .trim() || 'photo';
    const ext = extFor(state.options.format);
    const suffix = Object.prototype.hasOwnProperty.call(FILE_SUFFIXES, state.options.suffix)
      ? FILE_SUFFIXES[state.options.suffix]
      : FILE_SUFFIXES.framed;
    let name = base + suffix + '.' + ext;
    if (usedNames) {
      let n = 2;
      while (usedNames.has(name.toLowerCase())) {
        name = base + suffix + ' ' + n + '.' + ext;
        n++;
      }
      usedNames.add(name.toLowerCase());
    }
    return name;
  }

  async function renderExportBlob(photo) {
    const lines = linesFor(photo);
    const canvas = document.createElement('canvas');
    const result = Frame.render(canvas, photo.source, photo.width, photo.height, lines, optionsForPhoto(photo), {
      maxLongEdge: sizeLimit(),
      allowUpscale: false,
      crop: cropFor(photo)
    });
    const mime = mimeFor(state.options.format);
    const quality = mime === 'image/jpeg' ? state.options.quality : undefined;
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error('The browser could not encode this image (it may be too large).'));
      }, mime, quality);
    });
    canvas.width = 0;
    canvas.height = 0;
    return { blob: blob, width: result.width, height: result.height };
  }

  function blobToBase64(blob) {
    return blob.arrayBuffer().then((buffer) => {
      const bytes = new Uint8Array(buffer);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    });
  }

  function saveBlob(blob, filename) {
    // The native Mac wrapper (mac/) shows a real Save panel and reports back
    // whether the file was written; in a browser this falls through to the
    // normal download link.
    const native = window.ColophonNative;
    if (native && typeof native.save === 'function') {
      return blobToBase64(blob)
        .then((data) => native.save(filename, data))
        .then((ok) => ok !== false);
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return Promise.resolve(true);
  }

  async function downloadSelected() {
    const photo = selectedPhoto();
    if (!photo || state.busy || state.loading) return;

    state.busy = true;
    refreshChrome();
    setProgress('Rendering ' + outputName(photo) + '…');
    try {
      await nextPaint();
      const result = await renderExportBlob(photo);
      const name = outputName(photo);
      const saved = await saveBlob(result.blob, name);
      if (saved) toast('Saved ' + name + ' · ' + result.width + ' × ' + result.height + ' px');
      setProgress('');
    } catch (err) {
      setProgress('');
      toast('Export failed: ' + (err && err.message ? err.message : 'unknown error'));
    } finally {
      state.busy = false;
      refreshChrome();
    }
  }

  async function downloadAll() {
    if (state.busy || state.loading) return;
    const list = state.photos.slice();
    if (!list.length) return;
    if (list.length === 1) {
      await downloadSelected();
      return;
    }

    state.busy = true;
    refreshChrome();
    try {
      const used = new Set();
      const entries = [];
      for (let i = 0; i < list.length; i++) {
        setProgress('Framing ' + (i + 1) + ' of ' + list.length + '…');
        await nextPaint();
        const result = await renderExportBlob(list[i]);
        entries.push({
          name: outputName(list[i], used),
          data: new Uint8Array(await result.blob.arrayBuffer())
        });
      }
      setProgress('Packing ZIP…');
      await nextPaint();
      const zip = Zip.create(entries);
      const zipBlob = new Blob([zip], { type: 'application/zip' });
      const saved = await saveBlob(zipBlob, 'colophon-frames.zip');
      if (saved) toast(list.length + ' framed photos saved as colophon-frames.zip');
      setProgress('');
    } catch (err) {
      setProgress('');
      toast('Batch export failed: ' + (err && err.message ? err.message : 'unknown error'));
    } finally {
      state.busy = false;
      refreshChrome();
    }
  }

  // ---------------------------------------------------------------------------
  // File picker, sample and drag & drop
  // ---------------------------------------------------------------------------

  function openPicker() {
    if (state.loading || state.busy) return;
    els.fileInput.click();
  }

  async function addSample() {
    if (state.loading || state.busy) return;
    els.sampleBtn.disabled = true;
    try {
      const file = await SamplePhoto.createSampleFile();
      await addFiles([file]);
    } catch (err) {
      toast('Could not create the sample photo.');
    } finally {
      refreshChrome();
    }
  }

  function hasFiles(event) {
    const dt = event.dataTransfer;
    if (!dt) return false;
    if (dt.types) {
      for (let i = 0; i < dt.types.length; i++) {
        if (dt.types[i] === 'Files') return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // Event wiring
  // ---------------------------------------------------------------------------

  function bindEvents() {
    // File picking
    els.fileInput.addEventListener('change', () => {
      const files = els.fileInput.files;
      if (files && files.length) addFiles(files);
      els.fileInput.value = '';
    });
    els.chooseBtn.addEventListener('click', openPicker);
    els.sampleBtn.addEventListener('click', addSample);
    els.dropzone.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      openPicker();
    });
    els.dropzone.addEventListener('keydown', (event) => {
      if (event.target !== els.dropzone) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openPicker();
      }
    });

    // Drag & drop anywhere on the page
    window.addEventListener('dragenter', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      state.dragDepth++;
      els.body.classList.add('is-dragging');
    });
    window.addEventListener('dragover', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', (event) => {
      if (!state.dragDepth) return;
      if (event.relatedTarget === null) {
        state.dragDepth = 0;
        els.body.classList.remove('is-dragging');
        return;
      }
      state.dragDepth = Math.max(0, state.dragDepth - 1);
      if (state.dragDepth === 0) els.body.classList.remove('is-dragging');
    });
    window.addEventListener('drop', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      state.dragDepth = 0;
      els.body.classList.remove('is-dragging');
      if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) {
        addFiles(event.dataTransfer.files);
      }
    });

    // Frame style
    els.presetGroup.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-preset]');
      if (!btn) return;
      state.options.preset = btn.dataset.preset;
      setPressed(els.presetGroup, 'preset', state.options.preset);
      syncBackgroundUI();
      updateRatioLabels();
      schedulePreview();
    });

    els.borderRange.addEventListener('input', () => {
      state.options.borderScale = Number(els.borderRange.value);
      updateRangeFill(els.borderRange);
      els.borderOut.textContent = Math.round(state.options.borderScale * 100) + '%';
      schedulePreview();
    });

    els.swatches.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.options.background = btn.dataset.bg;
        syncBackgroundUI();
        schedulePreview();
      });
    });
    els.bgCustom.addEventListener('input', () => {
      state.options.background = els.bgCustom.value;
      syncBackgroundUI();
      schedulePreview();
    });

    els.fontSelect.addEventListener('change', () => {
      state.options.font = els.fontSelect.value;
      if (Frame.ensureFonts) Frame.ensureFonts().then(schedulePreview);
      schedulePreview();
    });
    els.fontRange.addEventListener('input', () => {
      state.options.fontScale = Number(els.fontRange.value);
      updateRangeFill(els.fontRange);
      els.fontOut.textContent = Math.round(state.options.fontScale * 100) + '%';
      schedulePreview();
    });
    els.alignGroup.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-align]');
      if (!btn) return;
      state.options.align = btn.dataset.align;
      setPressed(els.alignGroup, 'align', state.options.align);
      schedulePreview();
    });

    // Crop & output ratio
    els.ratioSelect.addEventListener('change', () => {
      state.options.ratio = els.ratioSelect.value;
      updateRatioLabels();
      schedulePreview();
    });
    els.zoomRange.addEventListener('input', () => {
      const photo = selectedPhoto();
      if (!photo) return;
      const crop = cropFor(photo);
      crop.zoom = Number(els.zoomRange.value) / 100;
      const info = Frame.cropInfo(photo.width, photo.height, linesFor(photo), state.options, crop);
      setPhotoCrop(photo, info);
      applyCropControls(info);
      schedulePreview();
    });
    els.angleRange.addEventListener('input', () => {
      const photo = selectedPhoto();
      if (!photo) return;
      const before = Frame.cropInfo(photo.width, photo.height, linesFor(photo), state.options, cropFor(photo));
      const crop = cropFor(photo);
      const followMin = crop.zoom <= before.minZoom + 0.002;
      crop.angle = Number(els.angleRange.value);
      let info = Frame.cropInfo(photo.width, photo.height, linesFor(photo), state.options, crop);
      if (followMin) {
        crop.zoom = info.minZoom;
        crop.cx = info.cx;
        crop.cy = info.cy;
        info = Frame.cropInfo(photo.width, photo.height, linesFor(photo), state.options, crop);
      }
      setPhotoCrop(photo, info);
      applyCropControls(info);
      schedulePreview();
    });
    els.chkGrid.addEventListener('change', () => {
      state.options.showGrid = els.chkGrid.checked;
      schedulePreview();
    });
    els.cropResetBtn.addEventListener('click', () => {
      const photo = selectedPhoto();
      if (!photo) return;
      const info = Frame.cropInfo(photo.width, photo.height, linesFor(photo), state.options, {
        cx: 0.5, cy: 0.5, angle: 0, zoom: 1
      });
      setPhotoCrop(photo, info);
      applyCropControls(info);
      schedulePreview();
    });

    // Drag the photo inside the window to reposition the crop. Pinch or ⌘-scroll zooms.
    els.canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      const photo = selectedPhoto();
      if (!photo || !lastPreview || lastPreview.photoId !== photo.id) return;
      const layout = lastPreview.layout;
      if (!cropHasSlack(photo, layout.crop)) return;
      const rect = els.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = (event.clientX - rect.left) * (layout.outW / rect.width);
      const y = (event.clientY - rect.top) * (layout.outH / rect.height);
      const win = windowRect(layout);
      if (x < win.x || x > win.x + win.w || y < win.y || y > win.y + win.h) return;
      dragState = {
        pointerId: event.pointerId,
        lastX: event.clientX,
        lastY: event.clientY,
        rect: rect,
        theta: layout.crop.theta,
        scale: layout.crop.scale
      };
      try { els.canvas.setPointerCapture(event.pointerId); } catch (err) { /* ignore */ }
      els.canvas.style.cursor = 'grabbing';
      event.preventDefault();
    });
    els.canvas.addEventListener('pointermove', (event) => {
      const photo = selectedPhoto();
      if (!photo || !lastPreview || lastPreview.photoId !== photo.id) {
        if (!dragState) els.canvas.style.cursor = '';
        return;
      }
      const rect = els.canvas.getBoundingClientRect();
      if (!dragState) {
        const layout = lastPreview.layout;
        const win = windowRect(layout);
        const x = (event.clientX - rect.left) * (layout.outW / rect.width);
        const y = (event.clientY - rect.top) * (layout.outH / rect.height);
        const inside = x >= win.x && x <= win.x + win.w
          && y >= win.y && y <= win.y + win.h;
        els.canvas.style.cursor = inside && cropHasSlack(photo, layout.crop) ? 'grab' : '';
        return;
      }
      if (event.pointerId !== dragState.pointerId) return;
      if (!rect.width || !rect.height) return;
      const dx = (event.clientX - dragState.lastX) * (lastPreview.layout.outW / rect.width);
      const dy = (event.clientY - dragState.lastY) * (lastPreview.layout.outH / rect.height);
      dragState.lastX = event.clientX;
      dragState.lastY = event.clientY;
      const cos = Math.cos(dragState.theta);
      const sin = Math.sin(dragState.theta);
      const crop = cropFor(photo);
      // The photo follows the pointer, so the crop centre moves the opposite way.
      crop.cx -= (dx * cos + dy * sin) / dragState.scale / photo.width;
      crop.cy -= (-dx * sin + dy * cos) / dragState.scale / photo.height;
      const info = Frame.cropInfo(photo.width, photo.height, linesFor(photo), state.options, crop);
      setPhotoCrop(photo, info);
      applyCropControls(info);
      schedulePreview();
      event.preventDefault();
    });
    const endCropDrag = (event) => {
      if (!dragState) return;
      if (event && event.pointerId !== undefined && event.pointerId !== dragState.pointerId) return;
      try { els.canvas.releasePointerCapture(dragState.pointerId); } catch (err) { /* ignore */ }
      dragState = null;
      els.canvas.style.cursor = 'grab';
    };
    els.canvas.addEventListener('pointerup', endCropDrag);
    els.canvas.addEventListener('pointercancel', endCropDrag);
    els.canvas.addEventListener('pointerleave', () => {
      if (!dragState) els.canvas.style.cursor = '';
    });
    els.canvas.addEventListener('wheel', (event) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const photo = selectedPhoto();
      if (!photo || !lastPreview || lastPreview.photoId !== photo.id) return;
      const layout = lastPreview.layout;
      const rect = els.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = (event.clientX - rect.left) * (layout.outW / rect.width);
      const y = (event.clientY - rect.top) * (layout.outH / rect.height);
      const win = windowRect(layout);
      if (x < win.x || x > win.x + win.w || y < win.y || y > win.y + win.h) return;
      event.preventDefault();
      const crop = cropFor(photo);
      crop.zoom *= Math.exp(-event.deltaY * 0.0022);
      const info = Frame.cropInfo(photo.width, photo.height, linesFor(photo), state.options, crop);
      setPhotoCrop(photo, info);
      applyCropControls(info);
      schedulePreview();
    }, { passive: false });

    // Text on the frame
    els.chkCamera.addEventListener('change', () => {
      state.options.showCamera = els.chkCamera.checked;
      schedulePreview();
    });
    els.chkExposure.addEventListener('change', () => {
      state.options.showExposure = els.chkExposure.checked;
      schedulePreview();
    });
    els.chkLens.addEventListener('change', () => {
      state.options.showLens = els.chkLens.checked;
      schedulePreview();
    });
    els.chkDate.addEventListener('change', () => {
      state.options.showDate = els.chkDate.checked;
      schedulePreview();
    });
    els.chkEquiv.addEventListener('change', () => {
      state.options.showEquiv = els.chkEquiv.checked;
      schedulePreview();
    });
    els.chkLocation.addEventListener('change', () => {
      state.options.showLocation = els.chkLocation.checked;
      schedulePreview();
      if (state.options.showLocation) locateAndRefresh();
    });
    els.captionInput.addEventListener('input', () => {
      const photo = selectedPhoto();
      if (!photo) return;
      photo.caption = els.captionInput.value;
      schedulePreview();
    });
    els.watermarkInput.addEventListener('input', () => {
      state.options.watermarkText = els.watermarkInput.value;
      schedulePreview();
    });
    els.watermarkPlace.addEventListener('change', () => {
      state.options.watermarkPlace = els.watermarkPlace.value;
      schedulePreview();
    });
    els.watermarkChooseBtn.addEventListener('click', () => {
      els.watermarkFile.click();
    });
    els.watermarkFile.addEventListener('change', () => {
      const file = els.watermarkFile.files && els.watermarkFile.files[0];
      els.watermarkFile.value = '';
      if (file) loadWatermarkImage(file);
    });
    els.watermarkClearBtn.addEventListener('click', clearWatermarkImage);

    // Export settings
    els.formatSelect.addEventListener('change', () => {
      state.options.format = els.formatSelect.value;
      els.qualityControl.classList.toggle('is-hidden', state.options.format !== 'jpeg');
      schedulePreview();
    });
    els.sizeSelect.addEventListener('change', () => {
      state.options.size = els.sizeSelect.value;
      schedulePreview();
    });
    els.suffixSelect.addEventListener('change', () => {
      state.options.suffix = els.suffixSelect.value;
    });
    els.qualityRange.addEventListener('input', () => {
      state.options.quality = Number(els.qualityRange.value);
      updateRangeFill(els.qualityRange);
      els.qualityOut.textContent = Math.round(state.options.quality * 100) + '%';
    });

    // Downloads
    els.downloadBtn.addEventListener('click', downloadSelected);
    els.downloadAllBtn.addEventListener('click', downloadAll);
  }

  function init() {
    // The native Mac wrapper injects ColophonNative before the page loads, so
    // its copy can say "this Mac"; the browser edition stays device-neutral.
    if (window.ColophonNative) {
      const privacy = $('privacyText');
      if (privacy) privacy.textContent = '100% on this Mac · nothing uploaded';
      const fineprint = $('fineprintText');
      if (fineprint) fineprint.textContent = 'nothing leaves this Mac';
    }
    syncControlsFromState();
    bindEvents();
    refreshChrome();
    if (Frame.ensureFonts) Frame.ensureFonts().then(() => schedulePreview());
  }

  init();

  // Entry point for the native Mac wrapper (mac/), which hands opened files
  // to the same path as the file picker.
  window.Colophon = { addFiles: addFiles };
})();
