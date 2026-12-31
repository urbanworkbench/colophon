/*
 * Colophon — canvas layout, cropping and rendering of the framed photo.
 * Layout is computed in source-pixel units, so the preview and a full-resolution
 * export share exactly the same geometry.
 */
(function (root) {
  'use strict';

  const FONTS = {
    sans: '"Avenir Next", "Helvetica Neue", Helvetica, Arial, sans-serif',
    rounded: '"SF Pro Rounded", "Arial Rounded MT Bold", "Avenir Next", "Helvetica Neue", sans-serif',
    serif: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
    mono: '"SF Mono", ui-monospace, Menlo, Monaco, Consolas, monospace',
    hand: '"Caveat", "Bradley Hand", "Noteworthy", "Segoe Print", "Comic Sans MS", cursive'
  };

  const FONT_LABELS = {
    sans: 'Clean Sans',
    rounded: 'Rounded',
    serif: 'Editorial Serif',
    mono: 'Mono',
    hand: 'Handwritten'
  };

  const TYPE_FONT = '"American Typewriter", "Courier Prime", "Courier New", Courier, monospace';
  const MONO_FONT = '"SF Mono", ui-monospace, Menlo, Monaco, Consolas, monospace';
  const HAND_FONT = FONTS.hand;

  // Style parameters. Sizes are fractions of the image-window width.
  const PRESETS = {
    classic: { pad: 0.048, font: 0.025, lens: 0.84, meta: 0.78, gap: 0.62, bottom: 0.95, bottomExtra: 0 },
    polaroid: { pad: 4.5 / 79, font: 0.022, lens: 0.84, meta: 0.78, gap: 0.75, bottom: 0.8, bottomExtra: 0 },
    gallery: { pad: 0.1, font: 0.021, lens: 0.86, meta: 0.82, gap: 0.8, bottom: 1.15, bottomExtra: 0 },
    taped: { pad: 0.052, font: 0.03, lens: 0.84, meta: 0.78, gap: 0.6, bottom: 0.9, bottomExtra: 0 },
    tape: { pad: 0.048, font: 0.029, lens: 0.84, meta: 0.78, gap: 0.6, bottom: 0.85, bottomExtra: 0 },
    contact: { pad: 0.058, font: 0.03, lens: 0.86, meta: 0.82, gap: 0.7, bottom: 0.95, bottomExtra: 0 },
    catalogue: { pad: 0.055, font: 0.03, lens: 0.86, meta: 0.82, gap: 0.7, bottom: 0.9, bottomExtra: 0 },
    backdrop: { pad: 0.045, font: 0.036, lens: 0.86, meta: 0.82, gap: 0.7, bottom: 0.9, bottomExtra: 0 },
    editorial: { pad: 0.02, font: 0.07, lens: 0.86, meta: 0.82, gap: 0.7, bottom: 0.9, bottomExtra: 0 }
  };

  const PRESET_LABELS = {
    classic: 'Classic',
    polaroid: 'Polaroid',
    gallery: 'Gallery',
    backdrop: 'Backdrop',
    editorial: 'Editorial',
    taped: 'Taped Label',
    tape: 'Masking Tape',
    contact: 'Contact Sheet',
    catalogue: 'Catalogue Card'
  };

  // Presets that draw their own card instead of a plain border + text block.
  const PRESET_KINDS = {
    backdrop: 'backdrop',
    editorial: 'editorial',
    taped: 'taped',
    tape: 'tape',
    contact: 'contact',
    catalogue: 'catalogue'
  };

  // Presets whose card colour is part of the style itself.
  const FIXED_BACKGROUNDS = { contact: '#0b0c0f', catalogue: '#f3eee2', backdrop: '#0b0c10', editorial: '#0b0c10' };

  // Real Polaroid 600 proportions, in millimetres: an 88 × 107 mm card with a
  // 79 × 79 mm square image window, 4.5 mm top and side margins and a 23.5 mm bottom band.
  const POLAROID = { side: 4.5, window: 79, bottom: 23.5 };

  // Output ratios for the whole framed card (border and caption included).
  const RATIOS = {
    original: { label: 'Original', w: 0, h: 0 },
    '1:1': { label: 'Square · 1:1', w: 1, h: 1 },
    '4:5': { label: 'Portrait · 4:5', w: 4, h: 5 },
    '3:4': { label: 'Portrait · 3:4', w: 3, h: 4 },
    '2:3': { label: 'Portrait · 2:3', w: 2, h: 3 },
    '4:3': { label: 'Landscape · 4:3', w: 4, h: 3 },
    '3:2': { label: 'Landscape · 3:2', w: 3, h: 2 },
    '16:9': { label: 'Wide · 16:9', w: 16, h: 9 },
    '9:16': { label: 'Story · 9:16', w: 9, h: 16 }
  };

  const LINE_HEIGHT = 1.42;
  const MARK_GAP = 0.36;
  const MAX_ZOOM = 5;
  const MAX_ANGLE = 45;
  const RATIO_MIN_WINDOW = 0.12;
  // Masking Tape needs enough side margin for the rotated strip to sit inside the card.
  const TAPE_MIN_BORDER = 0.6;

  let measureCtx = null;

  function makeMeasureShim() {
    let size = 16;
    return {
      set font(value) {
        const m = /(\d+(?:\.\d+)?)px/.exec(String(value));
        size = m ? Number(m[1]) : 16;
      },
      get font() { return size + 'px sans-serif'; },
      measureText(text) {
        return { width: String(text == null ? '' : text).length * size * 0.55 };
      }
    };
  }

  function getMeasureContext() {
    if (!measureCtx) {
      if (typeof document !== 'undefined') {
        measureCtx = document.createElement('canvas').getContext('2d');
      } else {
        measureCtx = makeMeasureShim();
      }
    }
    return measureCtx;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function num(value, fallback) {
    const n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function fontString(weight, size, family) {
    return weight + ' ' + size + 'px ' + family;
  }

  function borderScaleOf(opts) {
    return clamp(num((opts || {}).borderScale, 1), 0, 3);
  }

  function fontScaleOf(opts) {
    return clamp(num((opts || {}).fontScale, 1), 0.6, 1.8);
  }

  // Card presets may shrink their type further than the text-size slider goes,
  // so a fixed output ratio can always keep its minimum photo window.
  function customFontScale(opts) {
    return clamp(num((opts || {}).fontScale, 1), 0.25, 1.8);
  }

  function backgroundOf(opts) {
    const o = opts || {};
    return typeof o.background === 'string' && /^#[0-9a-f]{6}$/i.test(o.background)
      ? o.background
      : '#ffffff';
  }

  function presetKind(key) {
    return PRESET_KINDS[key] || 'classic';
  }

  function fixedBackground(key) {
    return FIXED_BACKGROUNDS[key] || null;
  }

  function minBorderScale(preset) {
    return preset === 'tape' ? TAPE_MIN_BORDER : 0;
  }

  // ---------------------------------------------------------------------------
  // Watermark
  // ---------------------------------------------------------------------------

  const WATERMARK_PLACES = ['frame-left', 'frame-right', 'photo-tl', 'photo-tr', 'photo-bl', 'photo-br'];

  function watermarkTextOf(opts) {
    const raw = opts && typeof opts.watermarkText === 'string' ? opts.watermarkText : '';
    return raw.replace(/\s+/g, ' ').trim();
  }

  function watermarkPlaceOf(opts) {
    const place = opts && typeof opts.watermarkPlace === 'string' ? opts.watermarkPlace : '';
    return WATERMARK_PLACES.indexOf(place) !== -1 ? place : 'frame-left';
  }

  // A loaded PNG/SVG watermark, as { source, width, height }. It takes the
  // place of the text watermark whenever one is set.
  function watermarkImageOf(opts) {
    const img = opts && opts.watermarkImage;
    if (img && img.source && num(img.width, 0) > 0 && num(img.height, 0) > 0) return img;
    return null;
  }

  // Geometry for a watermark sitting on the photo itself. Frame placements on
  // presets without a caption bar fall back to a photo corner.
  function photoWatermarkFor(layout, opts) {
    // Editorial uses the watermark as its bottom-right credit line.
    if (layout.kind === 'editorial' && layout.editorial) return null;
    const image = watermarkImageOf(opts);
    const text = image ? '' : watermarkTextOf(opts);
    if (!image && !text) return null;
    let place = watermarkPlaceOf(opts);
    if (place === 'frame-left' || place === 'frame-right') {
      if (layout.kind === 'classic' && layout.watermark) return null;
      place = layout.kind === 'classic' ? 'photo-bl' : (place === 'frame-left' ? 'photo-bl' : 'photo-br');
    }
    const unit = Math.min(layout.imgW, layout.imgH);
    const margin = Math.max(4, unit * 0.035);
    const left = place === 'photo-tl' || place === 'photo-bl';
    const top = place === 'photo-tl' || place === 'photo-tr';

    if (image) {
      const fsc = clamp(num(opts.fontScale, 1), 0.7, 1.5);
      let h = unit * 0.075 * fsc;
      let w = h * (image.width / image.height);
      const maxW = Math.max(20, layout.imgW * 0.45);
      if (w > maxW) {
        w = maxW;
        h = w / (image.width / image.height);
      }
      return {
        kind: 'image',
        image: image,
        x: left ? layout.winX + margin : layout.winX + layout.imgW - margin - w,
        y: top ? layout.winY + margin : layout.winY + layout.imgH - margin - h,
        w: w,
        h: h
      };
    }

    const ctx = getMeasureContext();
    const family = FONTS[opts.font] || FONTS.sans;
    const fsc = clamp(num(opts.fontScale, 1), 0.7, 1.5);
    let size = Math.max(9, unit * 0.038 * fsc);
    const maxW = Math.max(20, layout.imgW - margin * 2);
    ctx.font = fontString(700, size, family);
    for (let guard = 0; guard < 30 && ctx.measureText(text).width > maxW && size > 8; guard++) {
      size *= 0.92;
      ctx.font = fontString(700, size, family);
    }
    const shown = ellipsize(ctx, text, maxW);
    return {
      kind: 'text',
      text: shown,
      x: left ? layout.winX + margin : layout.winX + layout.imgW - margin,
      y: top ? layout.winY + margin + size * 0.55 : layout.winY + layout.imgH - margin - size * 0.55,
      size: size,
      weight: 700,
      family: family,
      align: left ? 'left' : 'right'
    };
  }

  // ---------------------------------------------------------------------------
  // Text lines
  // ---------------------------------------------------------------------------

  function buildLines(summary, options) {
    const opts = options || {};
    const lines = [];
    const caption = (opts.caption || '').replace(/\s+/g, ' ').trim();
    const parts = {
      camera: '',
      brandKey: '',
      model: '',
      cameraLine: '',
      cameraLineUpper: '',
      exposureText: '',
      lens: '',
      date: '',
      dateUpper: '',
      dateDot: '',
      dateStamp: '',
      place: '',
      caption: caption
    };

    if (summary) {
      const exposure = [];
      if (opts.showExposure) {
        let focal = summary.focalText;
        if (focal && opts.showEquiv && summary.focal35Differs && summary.focal35Text) {
          focal += ' (' + summary.focal35Text + ' equiv.)';
        }
        if (focal) exposure.push(focal);
        if (summary.apertureText) exposure.push(summary.apertureText);
        if (summary.shutterText) exposure.push(summary.shutterText);
        if (summary.isoText) exposure.push(summary.isoText);
      }

      let primary = null;
      if (opts.showCamera) {
        const key = summary.brandKey && hasMark(summary.brandKey) ? summary.brandKey : '';
        if (key) {
          primary = { role: 'primary', logo: key, text: summary.model || '' };
        } else if (summary.camera) {
          primary = { role: 'primary', text: summary.camera };
        }
      }
      if (primary) {
        if (exposure.length) {
          const ex = exposure.join(' ');
          primary.text = primary.text ? primary.text + ' | ' + ex : ex;
        }
        lines.push(primary);
      } else if (exposure.length) {
        lines.push({ role: 'primary', text: exposure.join(' ') });
      }

      if (opts.showLens && summary.lens) lines.push({ role: 'lens', text: summary.lens });

      const metaParts = [];
      if (opts.showDate && summary.dateText) metaParts.push(summary.dateText);
      if (opts.showLocation && summary.placeText) metaParts.push(summary.placeText);
      if (metaParts.length) lines.push({ role: 'meta', text: metaParts.join(' · ') });

      if (caption) lines.push({ role: 'caption', text: caption });

      parts.camera = opts.showCamera ? (summary.camera || '') : '';
      parts.brandKey = opts.showCamera && summary.brandKey && hasMark(summary.brandKey) ? summary.brandKey : '';
      parts.model = opts.showCamera ? (summary.model || '') : '';
      parts.cameraLine = [parts.camera, exposure.join(' · ')].filter(Boolean).join(' · ');
      parts.cameraLineUpper = [(parts.camera || '').toUpperCase(), exposure.join(' · ')].filter(Boolean).join(' · ');
      parts.exposureText = exposure.join(' · ');
      parts.lens = opts.showLens ? (summary.lens || '') : '';
      parts.date = opts.showDate ? (summary.dateText || '') : '';
      parts.dateUpper = opts.showDate ? (summary.dateUpper || (summary.dateText || '').toUpperCase()) : '';
      parts.dateDot = opts.showDate ? (summary.dateDot || '') : '';
      parts.dateStamp = opts.showDate ? (summary.dateCode || '') : '';
      parts.place = opts.showLocation ? (summary.placeText || '') : '';
    } else if (caption) {
      lines.push({ role: 'caption', text: caption });
    }

    // Structured fields for the card-style presets, already filtered by the
    // same checkboxes as the plain caption lines above.
    lines.parts = parts;
    return lines;
  }

  // ---------------------------------------------------------------------------
  // Colour helpers
  // ---------------------------------------------------------------------------

  function hexToRgb(hex) {
    let h = String(hex || '').trim();
    if (/^#[0-9a-f]{3}$/i.test(h)) {
      h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    }
    if (!/^#[0-9a-f]{6}$/i.test(h)) return { r: 255, g: 255, b: 255 };
    return {
      r: parseInt(h.slice(1, 3), 16),
      g: parseInt(h.slice(3, 5), 16),
      b: parseInt(h.slice(5, 7), 16)
    };
  }

  function paletteFor(background) {
    const rgb = hexToRgb(background);
    const channel = (c) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    const luminance = 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
    const isLight = luminance > 0.42;
    if (isLight) {
      return {
        primary: 'rgba(28, 28, 30, 0.94)',
        secondary: 'rgba(28, 28, 30, 0.78)',
        tertiary: 'rgba(28, 28, 30, 0.58)',
        isLight: true
      };
    }
    return {
      primary: 'rgba(250, 250, 252, 0.96)',
      secondary: 'rgba(250, 250, 252, 0.82)',
      tertiary: 'rgba(250, 250, 252, 0.62)',
      isLight: false
    };
  }

  // ---------------------------------------------------------------------------
  // Measuring & wrapping
  // ---------------------------------------------------------------------------

  function wrapText(ctx, text, maxWidth, font) {
    ctx.font = font;
    const words = String(text).split(/\s+/).filter(Boolean);
    const out = [];
    let current = '';

    words.forEach((word) => {
      const candidate = current ? current + ' ' + word : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
        return;
      }
      if (current) {
        out.push(current);
        current = '';
      }
      if (ctx.measureText(word).width > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (chunk && ctx.measureText(chunk + ch).width > maxWidth) {
            out.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    });
    if (current) out.push(current);
    return out.length ? out : [''];
  }

  function ellipsize(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    const ellipsis = '…';
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(text.slice(0, mid) + ellipsis).width <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    return text.slice(0, lo).replace(/\s+$/, '') + ellipsis;
  }

  function trackedWidthPx(ctx, text, tracking) {
    const str = String(text || '');
    let width = 0;
    for (const ch of str) width += ctx.measureText(ch).width + tracking;
    return str ? width - tracking : 0;
  }

  function styleFor(line, index, fs, preset) {
    if (index === 0) {
      return { size: fs, weight: 600, tone: 'primary' };
    }
    if (line.role === 'lens') {
      return { size: fs * preset.lens, weight: 500, tone: 'secondary' };
    }
    if (line.role === 'date' || line.role === 'meta') {
      return { size: fs * preset.meta, weight: 500, tone: 'tertiary' };
    }
    return { size: fs * preset.meta, weight: 500, tone: 'secondary' };
  }

  // ---------------------------------------------------------------------------
  // Maker marks
  // ---------------------------------------------------------------------------

  function hasMark(key) {
    const marks = root.BrandMarks;
    return !!(key && marks && typeof marks.has === 'function' && marks.has(key));
  }

  function capHeightFor(ctx, weight, size, family) {
    ctx.font = fontString(weight, size, family);
    const metrics = ctx.measureText('H');
    if (metrics && metrics.actualBoundingBoxAscent > 0) return metrics.actualBoundingBoxAscent;
    return size * 0.7;
  }

  function markWidth(ctx, key, capHeight) {
    const marks = root.BrandMarks;
    if (!marks) return 0;
    try {
      const width = marks.measure(ctx, key, capHeight);
      return width > 0 ? width : 0;
    } catch (err) {
      return 0;
    }
  }

  function measureLine(ctx, line, style, family) {
    ctx.font = fontString(style.weight, style.size, family);
    let width = ctx.measureText(line.text || '').width;
    if (hasMark(line.logo)) {
      const capHeight = capHeightFor(ctx, style.weight, style.size, family);
      const logoWidth = markWidth(ctx, line.logo, capHeight);
      if (logoWidth > 0) {
        width += logoWidth;
        if (line.text) width += style.size * MARK_GAP;
      }
    }
    return width;
  }

  // ---------------------------------------------------------------------------
  // Crop & output-ratio rules
  // ---------------------------------------------------------------------------

  function outputRule(options) {
    const opts = options || {};
    const key = opts.ratio || 'original';
    const ratio = RATIOS[key];
    if (!ratio || !ratio.w) {
      if (opts.preset === 'polaroid') return { mode: 'polaroid', key: 'original' };
      // Catalogue Card is always a landscape record card: "Original" means the
      // card's own 5:3 format rather than the photo's shape, so portrait photos
      // are cropped to the window instead of stretching the card.
      if (opts.preset === 'catalogue') return { mode: 'ratio', key: 'original', ratio: 5 / 3 };
      return { mode: 'natural', key: 'original' };
    }
    return { mode: 'ratio', key: key, ratio: ratio.w / ratio.h };
  }

  // For a fixed output ratio, the caption block eats into the card height, so
  // the photo window gets the shape that is left over. Probe at a nominal width
  // to find that shape; it scales with the window.
  function ratioWindowAspect(ratio, lines, options) {
    const probe = buildTextBlock(1000, lines, options || {});
    const outW = 1000 + probe.pad * 2;
    const nonWindow = probe.pad + (probe.hasText ? probe.gap + probe.textHeight + probe.bottomPad : probe.pad);
    let wh = outW / ratio - nonWindow;
    const minWh = 1000 * RATIO_MIN_WINDOW;
    if (wh < minWh) wh = minWh;
    return 1000 / wh;
  }

  function windowAspectFor(srcW, srcH, lines, options) {
    const opts = options || {};
    const rule = outputRule(opts);
    const kind = presetKind(opts.preset);
    if (rule.mode === 'polaroid') return 1;
    if (rule.mode === 'ratio') {
      if (kind === 'classic') return ratioWindowAspect(rule.ratio, lines, opts);
      return customRatioWindow(kind, srcW, srcH, lines, opts, rule.ratio).aspect;
    }
    return srcW / srcH;
  }

  // Crop state is { cx, cy, angle, zoom }: centre as a fraction of the source,
  // straighten angle in degrees, zoom as a multiple of the minimum cover scale.
  // Returns a version that covers the whole window at the given window aspect.
  function clampCrop(srcW, srcH, aspect, input) {
    const c = input || {};
    const angle = clamp(num(c.angle, 0), -MAX_ANGLE, MAX_ANGLE);
    const theta = angle * Math.PI / 180;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const aCos = Math.abs(cos);
    const aSin = Math.abs(sin);

    // Window size relative to the photo: width = aspect, height = 1.
    const sBase = Math.max(aspect / srcW, 1 / srcH);
    const sReq = Math.max((aspect * aCos + aSin) / srcW, (aspect * aSin + aCos) / srcH);
    const minZoom = Math.max(1, sReq / sBase);
    const zoom = Math.max(minZoom, Math.min(Math.max(MAX_ZOOM, minZoom), num(c.zoom, 1)));

    const denom = 2 * sBase * zoom;
    const halfX = (aspect * aCos + aSin) / denom;
    const halfY = (aspect * aSin + aCos) / denom;

    let x = clamp(num(c.cx, 0.5), 0, 1) * srcW;
    let y = clamp(num(c.cy, 0.5), 0, 1) * srcH;
    const loX = halfX;
    const hiX = srcW - halfX;
    const loY = halfY;
    const hiY = srcH - halfY;
    x = hiX >= loX ? clamp(x, loX, hiX) : srcW / 2;
    y = hiY >= loY ? clamp(y, loY, hiY) : srcH / 2;

    return { cx: x / srcW, cy: y / srcH, angle: angle, zoom: zoom, minZoom: minZoom };
  }

  // Current crop for a set of lines and options, clamped to fit the window.
  function cropInfo(srcW, srcH, lines, options, crop) {
    const aspect = windowAspectFor(srcW, srcH, lines, options);
    const info = clampCrop(srcW, srcH, aspect, crop);
    info.aspect = aspect;
    return info;
  }

  // ---------------------------------------------------------------------------
  // Layout — plain presets (Classic, Polaroid, Gallery)
  // ---------------------------------------------------------------------------

  function buildTextBlock(imgW, lines, options, presetOverride, forcedPad) {
    const opts = options || {};
    const preset = presetOverride || PRESETS[opts.preset] || PRESETS.classic;
    const borderScale = borderScaleOf(opts);
    const fontScale = fontScaleOf(opts);
    const family = FONTS[opts.font] || FONTS.sans;
    const background = backgroundOf(opts);
    let align = opts.align === 'left' || opts.align === 'right' ? opts.align : 'center';
    const handwriting = opts.font === 'hand';

    const ctx = getMeasureContext();
    // A border of zero sends the photo full-bleed to the top and sides, while
    // the caption bar below keeps the preset's normal padding.
    const defaultPad = Math.max(8, Math.round(imgW * preset.pad));
    const zeroSides = forcedPad === undefined && borderScale <= 0.001;
    const pad = forcedPad !== undefined ? forcedPad : (zeroSides ? 0 : Math.max(8, Math.round(imgW * preset.pad * borderScale)));
    const barPad = forcedPad !== undefined ? forcedPad : Math.max(pad, defaultPad);
    const textInset = Math.max(0, barPad - pad);
    const outerLeft = pad + textInset;
    const outerWidth = Math.max(40, imgW - textInset * 2);

    // A watermark on the frame sits at one side of the caption bar; the
    // metadata lines take the other side, aligned away from it. A loaded image
    // watermark replaces the text.
    let frameWatermark = null;
    let innerLeft = outerLeft;
    let innerWidth = outerWidth;
    const wmImage = watermarkImageOf(opts);
    const wmText = wmImage ? '' : watermarkTextOf(opts);
    const wmPlace = watermarkPlaceOf(opts);
    if ((wmImage || wmText) && (wmPlace === 'frame-left' || wmPlace === 'frame-right') && outerWidth > 100) {
      if (wmImage) {
        const fscM = clamp(num(opts.fontScale, 1), 0.7, 1.5);
        let wmH = Math.max(10, imgW * preset.font * fscM * 2.8);
        let wmW = wmH * (wmImage.width / wmImage.height);
        const maxW = outerWidth * 0.4;
        if (wmW > maxW) {
          wmW = maxW;
          wmH = wmW / (wmImage.width / wmImage.height);
        }
        const reserve = wmW + Math.max(10, imgW * preset.font * fscM * 1.2);
        if (outerWidth - reserve > 60) {
          if (wmPlace === 'frame-left') {
            innerLeft = outerLeft + reserve;
            innerWidth = outerWidth - reserve;
            align = 'right';
            frameWatermark = { kind: 'image', image: wmImage, w: wmW, h: wmH, x: outerLeft };
          } else {
            innerWidth = outerWidth - reserve;
            align = 'left';
            frameWatermark = { kind: 'image', image: wmImage, w: wmW, h: wmH, x: outerLeft + outerWidth - wmW };
          }
        }
      } else {
        const wmSize = Math.max(10, imgW * preset.font * fontScale * 1.18);
        ctx.font = fontString(700, wmSize, family);
        const shown = ellipsize(ctx, wmText, outerWidth * 0.45);
        const wmWidth = ctx.measureText(shown).width;
        const reserve = wmWidth + wmSize * 0.9;
        if (outerWidth - reserve > 60) {
          if (wmPlace === 'frame-left') {
            innerLeft = outerLeft + reserve;
            innerWidth = outerWidth - reserve;
            align = 'right';
            frameWatermark = { kind: 'text', text: shown, size: wmSize, weight: 700, family: family, x: outerLeft, align: 'left' };
          } else {
            innerWidth = outerWidth - reserve;
            align = 'left';
            frameWatermark = { kind: 'text', text: shown, size: wmSize, weight: 700, family: family, x: outerLeft + outerWidth, align: 'right' };
          }
        }
      }
    }
    const textBoxLeft = innerLeft;
    const textBoxWidth = innerWidth;
    const maxTextWidth = Math.max(40, textBoxWidth);
    const inputLines = (lines || []).filter((l) => l && (l.text || l.logo));

    let fs = Math.max(11, imgW * preset.font * fontScale);

    // Handwriting sits a little larger than a sans face at the same size.
    if (inputLines.length) fs *= handwriting ? 1.14 : 1;

    // Shrink the type a little if the camera/exposure/lens lines are too long.
    const minFs = Math.max(9, fs * 0.5);
    if (ctx && inputLines.length) {
      for (let guard = 0; guard < 80 && fs > minFs; guard++) {
        let widest = 0;
        inputLines.forEach((line, index) => {
          if (line.role === 'caption') return;
          const style = styleFor(line, index, fs, preset);
          widest = Math.max(widest, measureLine(ctx, line, style, family));
        });
        if (widest <= maxTextWidth) break;
        fs = Math.max(minFs, fs * 0.95);
      }
    }

    const textLines = [];
    if (ctx) {
      inputLines.forEach((line, index) => {
        const style = styleFor(line, index, fs, preset);
        const font = fontString(style.weight, style.size, family);
        const isPen = handwriting && line.role === 'caption';
        const tone = isPen ? 'pen' : style.tone;
        if (line.role === 'caption') {
          wrapText(ctx, line.text, maxTextWidth, font).forEach((part) => {
            textLines.push({ role: line.role, text: part, size: style.size, weight: style.weight, tone: tone, logo: '', logoWidth: 0, logoGap: 0, capHeight: 0, pen: isPen });
          });
          return;
        }

        let logoKey = hasMark(line.logo) ? line.logo : '';
        let logoWidth = 0;
        let logoGap = 0;
        let capHeight = 0;
        if (logoKey) {
          ctx.font = font;
          capHeight = capHeightFor(ctx, style.weight, style.size, family);
          logoWidth = markWidth(ctx, logoKey, capHeight);
          if (logoWidth > 0) {
            if (line.text) logoGap = style.size * MARK_GAP;
          } else {
            logoKey = '';
            capHeight = 0;
          }
        }

        let text = line.text || '';
        ctx.font = font;
        if (logoKey) {
          if (text) text = ellipsize(ctx, text, Math.max(10, maxTextWidth - logoWidth - logoGap));
        } else {
          text = ellipsize(ctx, text, maxTextWidth);
        }
        textLines.push({
          role: line.role,
          text: text,
          size: style.size,
          weight: style.weight,
          tone: tone,
          logo: logoKey,
          logoWidth: logoWidth,
          logoGap: logoGap,
          capHeight: capHeight,
          pen: isPen
        });
      });
    }

    const gap = Math.round(barPad * preset.gap);
    let textHeight = 0;

    textLines.forEach((line) => {
      const lineHeight = line.size * (line.pen ? 1.2 : LINE_HEIGHT);
      line.lineHeight = lineHeight;
      if (line.logo) {
        ctx.font = fontString(line.weight, line.size, family);
        const textWidth = line.text ? ctx.measureText(line.text).width : 0;
        const totalWidth = line.logoWidth + (line.text ? line.logoGap + textWidth : 0);
        line.contentWidth = totalWidth;
        line.x = align === 'center' ? textBoxLeft + textBoxWidth / 2 - totalWidth / 2 : align === 'right' ? textBoxLeft + textBoxWidth - totalWidth : textBoxLeft;
        line.logoX = line.x;
        line.textX = line.x + line.logoWidth + (line.text ? line.logoGap : 0);
      } else {
        line.x = align === 'center' ? textBoxLeft + textBoxWidth / 2 : align === 'right' ? textBoxLeft + textBoxWidth : textBoxLeft;
      }
      textHeight += lineHeight;
    });

    const bottomPad = textLines.length || frameWatermark
      ? Math.round(barPad * preset.bottom + (preset.bottomExtra ? imgW * preset.bottomExtra * borderScale : 0))
      : pad;
    const wmBand = frameWatermark
      ? (frameWatermark.kind === 'image' ? frameWatermark.h : frameWatermark.size * LINE_HEIGHT)
      : 0;
    const linesHeight = textHeight;
    const contentHeight = Math.max(linesHeight, wmBand);
    const hasText = textLines.length > 0 || !!frameWatermark;

    return {
      pad: pad,
      outW: imgW + pad * 2,
      family: family,
      align: align,
      background: background,
      textLines: textLines,
      textHeight: contentHeight,
      linesHeight: linesHeight,
      gap: gap,
      bottomPad: bottomPad,
      hasText: hasText,
      watermark: frameWatermark
    };
  }

  // ---------------------------------------------------------------------------
  // Layout — card presets (Taped Label, Masking Tape, Contact Sheet, Catalogue Card)
  // ---------------------------------------------------------------------------

  function rnd(seed) {
    const v = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return v - Math.floor(v);
  }

  function measureSpec(ctx, spec) {
    ctx.font = fontString(spec.weight, spec.size, spec.family);
    if (spec.tracking) return trackedWidthPx(ctx, spec.text, spec.tracking * spec.size);
    return ctx.measureText(spec.text).width;
  }

  // Shrink the single-line specs until the widest fits the box.
  function shrinkSpecs(ctx, specs, maxWidth) {
    for (let guard = 0; guard < 70; guard++) {
      let widest = 0;
      specs.forEach((spec) => {
        if (spec.wrap) return;
        widest = Math.max(widest, measureSpec(ctx, spec));
      });
      if (widest <= maxWidth) break;
      let changed = false;
      specs.forEach((spec) => {
        if (spec.wrap) return;
        const minSize = spec.minSize || spec.size * 0.55;
        if (spec.size > minSize) {
          spec.size = Math.max(minSize, spec.size * 0.94);
          changed = true;
        }
      });
      if (!changed) break;
    }
  }

  // Lay a list of styled text specs out from the top of a box.
  // Returns lines with their anchor x and vertical centre y, plus the bottom cursor.
  function layoutSpecList(ctx, specs, boxLeft, boxW, top, align) {
    const lines = [];
    let cursor = top;
    const anchorX = align === 'center' ? boxLeft + boxW / 2 : align === 'right' ? boxLeft + boxW : boxLeft;
    specs.forEach((spec) => {
      if (!spec.text) return;
      if (spec.gapBefore) cursor += spec.gapBefore;
      const font = fontString(spec.weight, spec.size, spec.family);
      ctx.font = font;
      if (spec.wrap) {
        const lh = spec.size * (spec.lineHeight || 1.3);
        wrapText(ctx, spec.text, boxW, font).forEach((part) => {
          lines.push({
            text: part,
            x: anchorX,
            y: cursor + lh / 2,
            size: spec.size,
            weight: spec.weight,
            family: spec.family,
            color: spec.color,
            tracking: 0,
            align: align
          });
          cursor += lh;
        });
        return;
      }
      let text = spec.text;
      if (spec.ellipsize && measureSpec(ctx, spec) > boxW) {
        ctx.font = font;
        if (spec.tracking) {
          // Trim until the tracked width fits.
          let hi = text.length;
          while (hi > 1 && trackedWidthPx(ctx, text.slice(0, hi) + '…', spec.tracking * spec.size) > boxW) hi--;
          text = text.slice(0, hi).replace(/\s+$/, '') + '…';
        } else {
          text = ellipsize(ctx, text, boxW);
        }
      }
      const lh = spec.size * (spec.lineHeight || 1.3);
      lines.push({
        text: text,
        x: anchorX,
        y: cursor + lh / 2,
        size: spec.size,
        weight: spec.weight,
        family: spec.family,
        color: spec.color,
        tracking: spec.tracking ? spec.tracking * spec.size : 0,
        align: align
      });
      cursor += lh;
    });
    return { lines: lines, bottom: cursor };
  }

  // --- Taped Label -----------------------------------------------------------

  function geomTaped(W, H, lines, opts) {
    const parts = lines.parts || {};
    const bs = borderScaleOf(opts);
    const fsc = customFontScale(opts);
    const ctx = getMeasureContext();
    const pad = Math.max(8, Math.round(W * 0.052 * bs));
    const labelW = Math.round(W * 0.72);
    const innerPadX = Math.round(W * 0.05);
    const innerW = Math.max(20, labelW - innerPadX * 2);

    const specs = [];
    // A caption, when given, leads the tag in pen; the typed specs follow it.
    if (parts.caption) {
      specs.push({ text: parts.caption, family: HAND_FONT, weight: 600, size: W * 0.064 * fsc, color: '#22365f', lineHeight: 1.1, wrap: true });
    }
    if (parts.cameraLine) {
      specs.push({ text: parts.cameraLineUpper, family: TYPE_FONT, weight: 700, size: W * 0.031 * fsc, color: '#26251f', lineHeight: 1.34, ellipsize: true, minSize: W * 0.019, gapBefore: parts.caption ? W * 0.022 : 0 });
    }
    if (parts.lens) {
      specs.push({ text: parts.lens, family: TYPE_FONT, weight: 500, size: W * 0.025 * fsc, color: '#4c463b', lineHeight: 1.32, ellipsize: true, minSize: W * 0.015, gapBefore: W * 0.006 });
    }
    const metaParts = [parts.date, parts.place].filter(Boolean);
    if (metaParts.length) {
      specs.push({ text: metaParts.join(' · '), family: TYPE_FONT, weight: 500, size: W * 0.024 * fsc, color: '#6b6353', lineHeight: 1.32, ellipsize: true, minSize: W * 0.014, gapBefore: W * 0.008 });
    }
    shrinkSpecs(ctx, specs, innerW);

    const outW = W + 2 * pad;
    let outH;
    let label = null;
    let tape = null;

    if (specs.length) {
      const padTop = Math.round(W * 0.036);
      const padBottom = Math.round(W * 0.042);
      const laid = layoutSpecList(ctx, specs, innerPadX, innerW, padTop, 'center');
      const labelH = Math.round(laid.bottom + padBottom);
      const gap = Math.round(W * 0.05);
      const labelX = Math.round(pad + (W - labelW) / 2);
      const labelY = Math.round(pad + H + gap);
      label = { x: labelX, y: labelY, w: labelW, h: labelH, angle: -0.8 * Math.PI / 180, lines: laid.lines };
      outH = labelY + labelH + Math.round(pad);

      const tw = Math.round(W * 0.21);
      const th = Math.round(W * 0.072);
      const photoBottom = pad + H;
      tape = {
        x: Math.round(labelX + labelW / 2 - tw / 2),
        y: photoBottom - Math.round(W * 0.012),
        w: tw,
        h: th,
        angle: -2.3 * Math.PI / 180
      };
    } else {
      outH = pad + H + pad;
    }

    return {
      kind: 'taped',
      outW: outW,
      outH: outH,
      winX: pad,
      winY: pad,
      imgW: W,
      imgH: H,
      pad: pad,
      background: backgroundOf(opts),
      label: label,
      tape: tape,
      textLines: []
    };
  }

  // --- Masking Tape ----------------------------------------------------------

  function geomTape(W, H, lines, opts) {
    const parts = lines.parts || {};
    const bs = Math.max(TAPE_MIN_BORDER, borderScaleOf(opts));
    const fsc = customFontScale(opts);
    const ctx = getMeasureContext();
    const pad = Math.max(8, Math.round(W * 0.048 * bs));
    const outW = W + 2 * pad;
    const ov = Math.min(Math.round(pad * 0.55), Math.round(W * 0.02));
    const tapeW = W + ov * 2;
    const innerPadX = Math.round(W * 0.055);
    const innerW = Math.max(20, tapeW - innerPadX * 2);

    const specs = [];
    const handSize = W * 0.05 * fsc;
    // The handwritten caption leads the tape when there is one; the printed
    // specs and the smaller handwritten details follow.
    if (parts.caption) {
      specs.push({ text: parts.caption, family: HAND_FONT, weight: 600, size: handSize * 1.16, color: '#26241c', lineHeight: 1.05, wrap: true });
    }
    if (parts.cameraLine) {
      specs.push({ text: parts.cameraLineUpper, family: FONTS.sans, weight: 700, size: W * 0.029 * fsc, color: '#2a2922', lineHeight: 1.3, ellipsize: true, minSize: W * 0.018, gapBefore: parts.caption ? W * 0.01 : 0 });
    }
    if (parts.lens) {
      specs.push({ text: parts.lens, family: HAND_FONT, weight: 600, size: handSize * 0.8, color: '#35311f', lineHeight: 1.05, wrap: true, gapBefore: W * 0.006 });
    }
    const metaParts = [parts.date, parts.place].filter(Boolean);
    if (metaParts.length) {
      specs.push({ text: metaParts.join(' · '), family: HAND_FONT, weight: 600, size: handSize, color: '#2f2c22', lineHeight: 1.05, wrap: true, gapBefore: W * 0.006 });
    }
    shrinkSpecs(ctx, specs, innerW);

    const padY = Math.round(W * 0.022);
    let tapeH;
    let tapeLines = [];
    if (specs.length) {
      const laid = layoutSpecList(ctx, specs, innerPadX, innerW, padY, 'center');
      tapeLines = laid.lines;
      tapeH = Math.round(laid.bottom + padY);
    } else {
      tapeH = Math.round(W * 0.085);
    }
    const overlap = Math.min(Math.round(tapeH * 0.2), Math.round(W * 0.06));
    const tapeTop = pad + H - overlap;
    const tapeX = Math.round(pad + (W - tapeW) / 2);
    const outH = tapeTop + tapeH + Math.round(pad * 0.8);

    return {
      kind: 'tape',
      outW: outW,
      outH: outH,
      winX: pad,
      winY: pad,
      imgW: W,
      imgH: H,
      pad: pad,
      background: backgroundOf(opts),
      tape: { x: tapeX, y: tapeTop, w: tapeW, h: tapeH, angle: -1.0 * Math.PI / 180, lines: tapeLines },
      textLines: []
    };
  }

  // --- Contact Sheet ---------------------------------------------------------

  function geomContact(W, H, lines, opts) {
    const parts = lines.parts || {};
    const bs = borderScaleOf(opts);
    const fsc = customFontScale(opts);
    const ctx = getMeasureContext();
    const side = Math.max(8, Math.round(W * 0.058 * bs));
    const outW = W + side * 2;
    const railH = Math.round(W * 0.075);
    const fsCode = W * 0.024 * fsc;
    const codeH = fsCode * 1.25;
    const ecTop = Math.round(W * 0.02);
    const ecGap = Math.round(W * 0.018);
    const winX = side;
    const winY = railH + ecTop + codeH + ecGap;

    const specs = [];
    if (parts.cameraLine) {
      specs.push({ text: parts.cameraLineUpper, family: MONO_FONT, weight: 700, size: W * 0.034 * fsc, color: '#f0c57f', lineHeight: 1.34, tracking: 0.02, ellipsize: true, minSize: W * 0.021 });
    }
    if (parts.lens) {
      specs.push({ text: parts.lens, family: MONO_FONT, weight: 500, size: W * 0.023 * fsc, color: '#b79b72', lineHeight: 1.35, tracking: 0.04, ellipsize: true, minSize: W * 0.015, gapBefore: W * 0.006 });
    }
    // The date is already on the LED stamp in the corner, so the line under
    // the frame carries the place only.
    const metaParts = [];
    if (parts.place) metaParts.push(parts.place.toUpperCase());
    if (metaParts.length) {
      specs.push({ text: metaParts.join(' · '), family: MONO_FONT, weight: 500, size: W * 0.023 * fsc, color: '#a38d6d', lineHeight: 1.35, tracking: 0.08, ellipsize: true, minSize: W * 0.014, gapBefore: W * 0.008 });
    }
    if (parts.caption) {
      specs.push({ text: parts.caption, family: MONO_FONT, weight: 600, size: W * 0.026 * fsc, color: '#f0c57f', lineHeight: 1.36, wrap: true, gapBefore: W * 0.012 });
    }
    shrinkSpecs(ctx, specs, W * 0.98);

    const gapAfter = Math.round(W * 0.03);
    const gapBeforeRail = Math.round(W * 0.032);
    let textLines = [];
    let textH = 0;
    if (specs.length) {
      const textW = W * 0.98;
      const textLeft = winX + (W - textW) / 2;
      const laid = layoutSpecList(ctx, specs, textLeft, textW, winY + H + gapAfter, 'center');
      textLines = laid.lines;
      textH = laid.bottom - (winY + H + gapAfter);
    }
    const outH = winY + H + (specs.length ? gapAfter + textH + gapBeforeRail : gapBeforeRail) + railH;

    return {
      kind: 'contact',
      outW: outW,
      outH: outH,
      winX: winX,
      winY: winY,
      imgW: W,
      imgH: H,
      pad: side,
      background: '#0b0c0f',
      contact: {
        railH: railH,
        railBottom: outH - railH,
        holeW: W * 0.028,
        holeH: W * 0.019,
        pitch: W * 0.062,
        codeY: railH + ecTop + codeH / 2,
        codeLeft: winX,
        codeRight: winX + W,
        codeSize: fsCode,
        codeLeftText: 'COLOPHON 400',
        codeRightText: '12A',
        stamp: parts.dateStamp ? "'" + parts.dateStamp : '',
        stampSize: W * 0.052 * fsc,
        stampColor: '#ff7d48',
        holeColor: '#d6cebb',
        amber: '#d8a35c'
      },
      textLines: textLines
    };
  }

  // --- Catalogue Card --------------------------------------------------------

  function geomCatalogue(W, H, lines, opts, maxDataH) {
    const parts = lines.parts || {};
    const bs = borderScaleOf(opts);
    const fsc = customFontScale(opts);
    const ctx = getMeasureContext();
    const pad = Math.max(8, Math.round(W * 0.055 * bs));
    const gapCol = Math.round(W * 0.075);
    const dataW = Math.round(W * 0.74);
    const outW = pad + W + gapCol + dataW + pad;
    const barH = Math.max(3, Math.round(W * 0.012));
    const ink = '#1a1a1f';
    const muted = '#736d62';
    const faint = '#8a8274';
    const rust = '#ab502c';

    const headSize = W * 0.026 * fsc;
    const headTop = barH + Math.round(pad * 0.85);
    const headY = headTop + headSize * 0.7;
    const headBottom = headY + headSize * 0.7;
    const divY = headBottom + Math.round(pad * 0.6);
    const divW = Math.max(1, W * 0.0016);
    const bodyTop = divY + divW + Math.round(pad * 0.85);
    const colX = pad + W + gapCol;

    const buildData = (mul) => {
      const out = { lines: [], bottom: bodyTop };
      let cursor = bodyTop;
      const addGap = (v) => { cursor += v * mul; };

      if (parts.camera) {
        let hs = W * 0.082 * fsc * mul;
        const minHs = W * 0.034 * fsc;
        const full = parts.camera.toUpperCase();
        ctx.font = fontString(800, hs, FONTS.sans);
        let guard = 0;
        while (ctx.measureText(full).width > dataW && hs > minHs && guard < 60) {
          hs *= 0.94;
          ctx.font = fontString(800, hs, FONTS.sans);
          guard++;
        }
        const lh = hs * 1.12;
        out.lines.push({
          text: ellipsize(ctx, full, dataW),
          x: colX,
          y: cursor + lh / 2,
          size: hs,
          weight: 800,
          family: FONTS.sans,
          color: ink,
          align: 'left'
        });
        cursor += lh;
      }

      if (parts.dateUpper) {
        addGap(W * 0.022);
        const fs = W * 0.03 * fsc * mul;
        const lh = fs * 1.3;
        out.lines.push({
          text: parts.dateUpper,
          x: colX,
          y: cursor + lh / 2,
          size: fs,
          weight: 700,
          family: MONO_FONT,
          color: muted,
          tracking: fs * 0.08,
          align: 'left'
        });
        cursor += lh;
      }

      const addField = (label, value) => {
        if (!value) return;
        addGap(W * 0.032);
        const ls = W * 0.024 * fsc * mul;
        const lhLabel = ls * 1.3;
        out.lines.push({
          text: label,
          x: colX,
          y: cursor + lhLabel / 2,
          size: ls,
          weight: 700,
          family: MONO_FONT,
          color: faint,
          tracking: ls * 0.12,
          align: 'left'
        });
        cursor += lhLabel;
        const vs = W * 0.038 * fsc * mul;
        const lhValue = vs * 1.3;
        const font = fontString(600, vs, FONTS.sans);
        wrapText(ctx, value, dataW, font).forEach((part) => {
          out.lines.push({
            text: part,
            x: colX,
            y: cursor + lhValue / 2,
            size: vs,
            weight: 600,
            family: FONTS.sans,
            color: ink,
            align: 'left'
          });
          cursor += lhValue;
        });
      };

      addField('EXPOSURE', parts.exposureText);
      addField('LENS', parts.lens);
      addField('NOTE', parts.caption);

      out.bottom = cursor;
      return out;
    };

    let mul = 1;
    let data = buildData(mul);
    let dataH = data.bottom - bodyTop;
    if (maxDataH !== undefined && dataH > maxDataH) {
      let guard = 0;
      while (dataH > maxDataH && mul > 0.42 && guard < 24) {
        mul *= 0.9;
        data = buildData(mul);
        dataH = data.bottom - bodyTop;
        guard++;
      }
    }

    const bodyH = Math.max(H, dataH);
    const footGap = Math.round(pad * 0.75);
    const footSize = W * 0.036 * fsc;
    const footSmall = W * 0.024 * fsc;
    const footRowH = Math.max(footSize, footSmall) * 1.3;
    const footPadY = Math.round(pad * 0.55);
    const footBottom = Math.round(pad * 0.8);
    const footerH = footGap + divW + footPadY + footRowH + footBottom;
    const hairY = bodyTop + bodyH + footGap;
    const footMid = hairY + divW + footPadY + footRowH / 2;
    const outH = bodyTop + bodyH + footerH;

    const textLines = [
      {
        text: 'SHOT RECORD / COLOPHON',
        x: pad,
        y: headY,
        size: headSize,
        weight: 700,
        family: MONO_FONT,
        color: ink,
        tracking: headSize * 0.13,
        align: 'left'
      },
      {
        text: 'No. 06',
        x: outW - pad,
        y: headY,
        size: headSize,
        weight: 700,
        family: MONO_FONT,
        color: rust,
        tracking: headSize * 0.1,
        align: 'right'
      }
    ].concat(data.lines);

    const catText = 'CAT. 06';
    ctx.font = fontString(700, footSmall, MONO_FONT);
    const catWidth = trackedWidthPx(ctx, catText, footSmall * 0.09);
    textLines.push({
      text: catText,
      x: outW - pad,
      y: footMid,
      size: footSmall,
      weight: 700,
      family: MONO_FONT,
      color: faint,
      tracking: footSmall * 0.09,
      align: 'right'
    });
    let footLeft = parts.place ? parts.place.toUpperCase() : (parts.dateUpper || '');
    if (footLeft) {
      ctx.font = fontString(700, footSize, FONTS.sans);
      footLeft = ellipsize(ctx, footLeft, Math.max(20, outW - pad * 2 - catWidth - W * 0.05));
      textLines.push({
        text: footLeft,
        x: pad,
        y: footMid,
        size: footSize,
        weight: 700,
        family: FONTS.sans,
        color: '#2b2b31',
        align: 'left'
      });
    }

    return {
      kind: 'catalogue',
      outW: outW,
      outH: outH,
      winX: pad,
      winY: bodyTop,
      imgW: W,
      imgH: H,
      pad: pad,
      background: '#f3eee2',
      dataH: dataH,
      bodyTop: bodyTop,
      footerH: footerH,
      catalogue: {
        barH: barH,
        barColor: '#1c1c21',
        divY: divY,
        divW: divW,
        divColor: '#222227',
        hairY: hairY,
        hairW: divW,
        hairColor: '#cbc4b6'
      },
      textLines: textLines
    };
  }

  // --- Backdrop --------------------------------------------------------------

  function geomBackdrop(W, H, lines, opts) {
    const parts = lines.parts || {};
    const bs = borderScaleOf(opts);
    const fsc = customFontScale(opts);
    const ctx = getMeasureContext();
    const pad = Math.max(8, Math.round(W * 0.045 * bs));
    const outW = W + 2 * pad;
    const hRef = H > 0 ? H : W;
    const radius = Math.max(0, Math.min(Math.round(Math.min(W, hRef) * 0.022), Math.round(pad * 0.9)));
    const family = FONTS.sans;
    const textColor = 'rgba(255, 255, 255, 0.96)';
    const dividerColor = 'rgba(255, 255, 255, 0.42)';
    const metaColor = 'rgba(255, 255, 255, 0.68)';

    const titleSize = Math.max(11, W * 0.036 * fsc);
    const exposureSize = Math.max(9, W * 0.027 * fsc);
    const metaSize = Math.max(8, W * 0.022 * fsc);
    const titleCap = capHeightFor(ctx, 700, titleSize, family);

    // Exposure settings with the reference style's spaced separators.
    const exposureText = (parts.exposureText || '').split(' · ').join('   ');

    const metaParts = [];
    if (parts.lens) metaParts.push(parts.lens);
    const placeBits = [parts.date, parts.place].filter(Boolean);
    if (placeBits.length) metaParts.push(placeBits.join(' · '));
    let metaText = metaParts.join(' · ');

    // The centred title row: caption | maker mark, or maker mark + model.
    let segments = [];
    if (parts.caption) {
      segments.push({ type: 'text', text: parts.caption, gapBefore: 0, color: textColor });
      if (parts.camera) {
        segments.push({ type: 'divider', text: '|', gapBefore: 0.42, color: dividerColor });
        if (parts.brandKey && hasMark(parts.brandKey)) {
          segments.push({ type: 'mark', key: parts.brandKey, gapBefore: 0.42, color: textColor });
        } else {
          segments.push({ type: 'text', text: parts.camera, gapBefore: 0.42, color: textColor });
        }
      }
    } else if (parts.camera) {
      if (parts.brandKey && hasMark(parts.brandKey) && parts.model) {
        segments.push({ type: 'mark', key: parts.brandKey, gapBefore: 0, color: textColor });
        segments.push({ type: 'text', text: parts.model, gapBefore: 0.32, color: textColor });
      } else {
        segments.push({ type: 'text', text: parts.camera, gapBefore: 0, color: textColor });
      }
    }
    const exposureAsTitle = !segments.length && !!exposureText;
    if (exposureAsTitle) {
      segments.push({ type: 'text', text: exposureText, gapBefore: 0, color: textColor });
    } else if (!segments.length && metaText) {
      segments.push({ type: 'text', text: metaText, gapBefore: 0, color: textColor });
      metaText = '';
    }

    segments.forEach((seg) => {
      if (seg.type === 'mark') {
        seg.width = markWidth(ctx, seg.key, titleCap);
      } else {
        ctx.font = fontString(700, titleSize, family);
        seg.width = ctx.measureText(seg.text).width;
      }
    });
    let total = segments.reduce((sum, seg) => sum + seg.width + seg.gapBefore * titleSize, 0);
    if (total > W) {
      const excess = total - W;
      let widest = null;
      segments.forEach((seg) => {
        if (seg.type === 'text' && (!widest || seg.width > widest.width)) widest = seg;
      });
      if (widest) {
        ctx.font = fontString(700, titleSize, family);
        widest.text = ellipsize(ctx, widest.text, Math.max(10, widest.width - excess));
        widest.width = ctx.measureText(widest.text).width;
      }
      total = segments.reduce((sum, seg) => sum + seg.width + seg.gapBefore * titleSize, 0);
    }

    const gapPhoto = Math.round(W * 0.036);
    const titleLH = titleSize * 1.22;
    const exposureLH = exposureSize * 1.34;
    const metaLH = metaSize * 1.36;
    let cursor = pad + H;
    let titleRow = null;
    let exposureLine = null;
    let metaLine = null;

    if (segments.length) {
      cursor += gapPhoto;
      const y = cursor + titleLH / 2;
      let x = outW / 2 - total / 2;
      const titleSegs = segments.map((seg) => {
        x += seg.gapBefore * titleSize;
        const item = {
          type: seg.type,
          text: seg.text || '',
          key: seg.key || '',
          x: x,
          y: y,
          size: titleSize,
          weight: 700,
          family: family,
          color: seg.color,
          align: 'left',
          capHeight: titleCap,
          width: seg.width
        };
        x += seg.width;
        return item;
      });
      titleRow = { segments: titleSegs, height: titleLH };
      cursor += titleLH;
    }

    if (exposureText && !exposureAsTitle) {
      if (titleRow) cursor += Math.round(W * 0.014);
      ctx.font = fontString(700, exposureSize, family);
      const exShown = ctx.measureText(exposureText).width > W ? ellipsize(ctx, exposureText, W) : exposureText;
      exposureLine = {
        type: 'text',
        text: exShown,
        x: outW / 2,
        y: cursor + exposureLH / 2,
        size: exposureSize,
        weight: 700,
        family: family,
        color: textColor,
        align: 'center'
      };
      cursor += exposureLH;
    }

    if (metaText) {
      if (titleRow || exposureLine) cursor += Math.round(W * 0.010);
      ctx.font = fontString(600, metaSize, family);
      const metaShown = ctx.measureText(metaText).width > W ? ellipsize(ctx, metaText, W) : metaText;
      metaLine = {
        type: 'text',
        text: metaShown,
        x: outW / 2,
        y: cursor + metaLH / 2,
        size: metaSize,
        weight: 600,
        family: family,
        color: metaColor,
        align: 'center'
      };
      cursor += metaLH;
    }

    const anyText = !!(titleRow || exposureLine || metaLine);
    const bottomPad = anyText ? Math.round(W * 0.045) : pad;
    const outH = cursor + bottomPad;

    return {
      kind: 'backdrop',
      outW: outW,
      outH: outH,
      winX: pad,
      winY: pad,
      imgW: W,
      imgH: H,
      pad: pad,
      background: FIXED_BACKGROUNDS.backdrop,
      backdrop: { radius: radius, title: titleRow, exposure: exposureLine, meta: metaLine },
      textLines: []
    };
  }

  // --- Editorial -------------------------------------------------------------

  function twoDigits(n) {
    const v = Math.max(0, Math.round(num(n, 0)));
    return (v < 10 ? '0' : '') + v;
  }

  function geomEditorial(W, H, lines, opts) {
    const parts = lines.parts || {};
    const bs = borderScaleOf(opts);
    const fsc = clamp(num(opts.fontScale, 1), 0.7, 1.4);
    const ctx = getMeasureContext();
    const pad = bs <= 0.001 ? 0 : Math.max(8, Math.round(W * 0.02 * bs));
    const outW = W + 2 * pad;
    const outH = H + 2 * pad;
    const winX = pad;
    const winY = pad;
    const unit = Math.min(W, H);
    const family = FONTS.serif;
    const sans = FONTS.sans;
    const ivory = 'rgba(245, 236, 222, 0.96)';
    const soft = 'rgba(245, 236, 222, 0.82)';
    const faint = 'rgba(245, 236, 222, 0.68)';
    const m = unit * 0.058;
    const labelSize = Math.max(9, unit * 0.0205 * fsc);
    const availW = Math.max(40, W - 2 * m);
    const items = [];

    const exposureText = parts.exposureText || '';
    const dateUpper = parts.dateUpper || '';

    // The headline takes the first field that is available, preferring the
    // caption like the reference's big title.
    let titleText = '';
    let titleKind = '';
    const titleCandidates = [
      ['caption', parts.caption],
      ['place', parts.place],
      ['camera', parts.camera],
      ['exposure', exposureText],
      ['lens', parts.lens],
      ['date', dateUpper]
    ];
    for (const [kind, value] of titleCandidates) {
      if (value) { titleText = value; titleKind = kind; break; }
    }

    const count = num(opts.seriesCount, 0);
    const index = num(opts.seriesIndex, 0);
    const seriesLabel = count > 1 && index >= 1 ? twoDigits(index) + ' / ' + twoDigits(count) : '';

    // Top corners: the watermark (text or image) on the left in line with the
    // batch counter on the right. The date fills whichever corner is free and
    // otherwise joins the small metadata line under the headline.
    const wmImage = watermarkImageOf(opts);
    const wmRaw = wmImage ? '' : watermarkTextOf(opts);
    const wmText = wmRaw ? wmRaw.toUpperCase() : '';
    const hasMark = !!(wmImage || wmText);
    const dateTopLeft = !hasMark && !!dateUpper;
    const dateTopRight = hasMark && !!dateUpper && !seriesLabel;
    const dateExtra = dateUpper && !dateTopLeft && !dateTopRight ? dateUpper : '';

    const topLabelY = winY + m + labelSize * 0.58;
    let markImageBox = null;
    if (wmImage) {
      let h = unit * 0.058 * fsc;
      let w = h * (wmImage.width / wmImage.height);
      const maxW = availW * 0.42;
      if (w > maxW) {
        w = maxW;
        h = w / (wmImage.width / wmImage.height);
      }
      markImageBox = { x: winX + m, y: winY + m, w: w, h: h };
      items.push({ type: 'image', image: wmImage, x: markImageBox.x, y: markImageBox.y, w: w, h: h });
    } else if (wmText) {
      items.push({
        type: 'text', text: wmText, x: winX + m, y: topLabelY, size: labelSize, weight: 600,
        family: family, color: soft, tracking: labelSize * 0.14, align: 'left'
      });
    } else if (dateTopLeft) {
      items.push({
        type: 'text', text: dateUpper, x: winX + m, y: topLabelY, size: labelSize, weight: 600,
        family: family, color: soft, tracking: labelSize * 0.14, align: 'left'
      });
    }
    if (seriesLabel) {
      items.push({
        type: 'text', text: seriesLabel, x: winX + W - m, y: topLabelY, size: labelSize, weight: 600,
        family: family, color: soft, tracking: labelSize * 0.14, align: 'right'
      });
    } else if (dateTopRight) {
      items.push({
        type: 'text', text: dateUpper, x: winX + W - m, y: topLabelY, size: labelSize, weight: 600,
        family: family, color: soft, tracking: labelSize * 0.14, align: 'right'
      });
    }
    const headerH = Math.max(labelSize * 1.15, markImageBox ? markImageBox.h : 0);

    // Subtitle under the headline: exposure settings, plus the date if neither
    // top corner had room for it.
    const subParts = [];
    if (exposureText && titleKind !== 'exposure') subParts.push(exposureText);
    if (dateExtra) subParts.push(parts.date || dateUpper);
    const subtitle = subParts.join(' · ');

    // Bottom-left: camera and lens together (the camera is left out when it is
    // already the headline).
    const bottomLeftParts = [];
    if (parts.camera && titleKind !== 'camera') bottomLeftParts.push(parts.camera);
    if (parts.lens && titleKind !== 'lens') bottomLeftParts.push(parts.lens);
    const bottomLeft = bottomLeftParts.join(' · ').toUpperCase();

    // Bottom-right: location when enabled, or COLOPHON when there is no
    // watermark brand at the top of the card.
    let bottomRight = '';
    if (parts.place && titleKind !== 'place') bottomRight = parts.place.toUpperCase();
    else if (!hasMark) bottomRight = 'COLOPHON';

    let titleTop = winY + m + headerH + labelSize * 0.95;
    let titleBottom = titleTop;
    if (titleText) {
      let titleSize = unit * 0.082 * fsc;
      const minSingle = unit * 0.052 * fsc;
      let titleLines = [titleText];
      for (let guard = 0; guard < 40; guard++) {
        const wrapped = wrapText(ctx, titleText, availW, fontString(500, titleSize, family));
        if (wrapped.length <= 1 || titleSize <= minSingle) {
          titleLines = wrapped;
          break;
        }
        titleSize *= 0.94;
      }
      if (titleLines.length > 3) {
        ctx.font = fontString(500, titleSize, family);
        const rest = titleLines.slice(2).join(' ');
        titleLines = [titleLines[0], titleLines[1], ellipsize(ctx, rest, availW)];
      }
      const lineHeight = titleSize * 1.14;
      titleLines.forEach((part, i) => {
        items.push({
          type: 'text', text: part, x: winX + m, y: titleTop + lineHeight * i + lineHeight / 2,
          size: titleSize, weight: 500, family: family, color: ivory,
          tracking: titleSize * 0.022, align: 'left'
        });
      });
      titleBottom = titleTop + lineHeight * titleLines.length;
    } else {
      titleTop = winY + m + headerH;
      titleBottom = titleTop;
    }

    let subtitleBottom = titleBottom;
    if (subtitle) {
      const subSize = Math.max(8, labelSize * 0.92);
      ctx.font = fontString(600, subSize, sans);
      const shown = ellipsize(ctx, subtitle, availW);
      const subY = titleBottom + titleSizeGap(titleText, unit, fsc) + subSize * 0.62;
      items.push({
        type: 'text', text: shown, x: winX + m, y: subY, size: subSize, weight: 600,
        family: sans, color: faint, tracking: subSize * 0.03, align: 'left'
      });
      subtitleBottom = subY + subSize * 0.62;
    }

    // Bottom row: camera and lens on the left, location on the right.
    const bottomBaseY = winY + H - m;
    const bottomY = bottomBaseY - labelSize * 0.62;
    let creditWidth = 0;
    if (bottomRight) {
      ctx.font = fontString(600, labelSize, family);
      const shown = ellipsize(ctx, bottomRight, availW * 0.48);
      items.push({
        type: 'text', text: shown, x: winX + W - m, y: bottomY, size: labelSize, weight: 600,
        family: family, color: soft, tracking: labelSize * 0.12, align: 'right'
      });
      let tw = 0;
      for (const ch of shown) tw += ctx.measureText(ch).width + labelSize * 0.12;
      creditWidth = Math.max(0, tw - labelSize * 0.12);
    }
    if (bottomLeft) {
      const maxLeft = Math.max(30, availW - creditWidth - labelSize * 1.5);
      ctx.font = fontString(600, labelSize, family);
      const shown = ellipsize(ctx, bottomLeft, maxLeft);
      items.push({
        type: 'text', text: shown, x: winX + m, y: bottomY, size: labelSize, weight: 600,
        family: family, color: soft, tracking: labelSize * 0.12, align: 'left'
      });
    }

    const hasText = items.length > 0;
    const topText = !!(hasMark || dateTopLeft || dateTopRight || titleText || subtitle);
    const bottomText = !!(bottomLeft || bottomRight);
    const headerBottom = winY + m + headerH;
    const topScrimEnd = topText
      ? clamp(Math.max(subtitleBottom, headerBottom) + m * 0.85, winY + H * 0.16, winY + H * 0.7)
      : winY;
    const bottomRowTop = bottomY - labelSize * 0.75;
    const bottomScrimStart = bottomText
      ? clamp(bottomRowTop - m * 1.1, winY + H * 0.52, winY + H * 0.9)
      : winY + H;

    return {
      kind: 'editorial',
      outW: outW,
      outH: outH,
      winX: winX,
      winY: winY,
      imgW: W,
      imgH: H,
      pad: pad,
      background: FIXED_BACKGROUNDS.editorial,
      editorial: {
        items: items,
        hasText: hasText,
        topScrimEnd: topScrimEnd,
        bottomScrimStart: bottomScrimStart,
        hairline: pad > 0
      },
      textLines: []
    };
  }

  // Gap between the headline and the small metadata line below it.
  function titleSizeGap(titleText, unit, fsc) {
    if (!titleText) return 0;
    return unit * 0.021 * fsc;
  }

  function customGeom(kind, W, H, lines, opts, maxDataH) {
    if (kind === 'catalogue') return geomCatalogue(W, H, lines, opts, maxDataH);
    if (kind === 'backdrop') return geomBackdrop(W, H, lines, opts);
    if (kind === 'editorial') return geomEditorial(W, H, lines, opts);
    if (kind === 'taped') return geomTaped(W, H, lines, opts);
    if (kind === 'tape') return geomTape(W, H, lines, opts);
    return geomContact(W, H, lines, opts);
  }

  // Window aspect that makes a card preset hit the output ratio exactly.
  // Card chrome scales with the window width, so a probe at 1000 px gives the shape.
  function probeCustomAspect(kind, lines, options, ratio) {
    const opts = options || {};
    const minWh = 1000 * RATIO_MIN_WINDOW;
    let outW;
    let chrome;
    if (kind === 'catalogue') {
      const g = geomCatalogue(1000, 0, lines, opts);
      outW = g.outW;
      // The data column sits beside the photo, so only the header and footer
      // take height away from the window.
      chrome = g.bodyTop + g.footerH;
    } else {
      const g = customGeom(kind, 1000, 0, lines, opts);
      outW = g.outW;
      chrome = g.outH;
    }
    let wh = outW / ratio - chrome;
    if (wh < minWh) wh = minWh;
    return 1000 / wh;
  }

  function finishLayout(g, srcW, srcH, cropInput, mode, opts) {
    const aspect = g.imgW / g.imgH;
    const crop = clampCrop(srcW, srcH, aspect, cropInput);
    const theta = crop.angle * Math.PI / 180;
    const sBase = Math.max(g.imgW / srcW, g.imgH / srcH);
    const scale = sBase * crop.zoom;
    const layout = {
      outW: g.outW,
      outH: g.outH,
      pad: g.pad,
      imgW: g.imgW,
      imgH: g.imgH,
      winX: g.winX,
      winY: g.winY,
      kind: g.kind,
      align: 'center',
      family: FONTS.sans,
      background: g.background,
      textLines: g.textLines || [],
      textHeight: 0,
      bottomPad: 0,
      gap: 0,
      hasText: !!(g.textLines && g.textLines.length),
      textTop: g.winY + g.imgH,
      mode: mode,
      label: g.label || null,
      tape: g.tape || null,
      contact: g.contact || null,
      catalogue: g.catalogue || null,
      backdrop: g.backdrop || null,
      editorial: g.editorial || null,
      watermark: null,
      photoWatermark: null,
      crop: {
        cx: crop.cx,
        cy: crop.cy,
        cxPx: crop.cx * srcW,
        cyPx: crop.cy * srcH,
        angle: crop.angle,
        zoom: crop.zoom,
        minZoom: crop.minZoom,
        theta: theta,
        scale: scale,
        aspect: aspect
      }
    };
    layout.photoWatermark = photoWatermarkFor(layout, opts || {});
    return layout;
  }

  // Exact window width and height for a card preset at a fixed output ratio.
  // Shared by cropInfo and the layout so both agree on the window shape. Long
  // captions shrink the card's type until the photo window keeps its minimum size.
  function customRatioWindow(kind, srcW, srcH, lines, opts, ratio) {
    const baseFsc = customFontScale(opts);
    let fsc = baseFsc;
    let W = 1;
    let H = 1;
    let chrome = 0;
    for (let guard = 0; guard < 24; guard++) {
      const o2 = Object.assign({}, opts, { fontScale: fsc });
      const probe = probeCustomAspect(kind, lines, o2, ratio);
      W = Math.max(1, Math.round(Math.min(srcW, srcH * probe)));
      const g0 = kind === 'catalogue' ? geomCatalogue(W, 0, lines, o2) : customGeom(kind, W, 0, lines, o2);
      const targetH = g0.outW / ratio;
      chrome = kind === 'catalogue' ? g0.bodyTop + g0.footerH : g0.outH;
      H = targetH - chrome;
      if (H >= W * RATIO_MIN_WINDOW || fsc <= baseFsc * 0.42) break;
      fsc *= 0.9;
    }
    if (H < W * RATIO_MIN_WINDOW) H = W * RATIO_MIN_WINDOW;
    return { W: W, H: H, aspect: W / H, fontScale: fsc };
  }

  function layoutCustom(kind, srcW, srcH, lines, options, cropInput) {
    const opts = options || {};
    const rule = outputRule(opts);
    let mode = 'natural';
    let W;
    let H;
    let g;

    if (rule.mode === 'ratio') {
      mode = 'ratio';
      const dims = customRatioWindow(kind, srcW, srcH, lines, opts, rule.ratio);
      const o2 = Object.assign({}, opts, { fontScale: dims.fontScale });
      W = dims.W;
      H = dims.H;
      if (kind === 'catalogue') {
        g = geomCatalogue(W, H, lines, o2, H);
      } else {
        g = customGeom(kind, W, H, lines, o2);
      }
    } else {
      W = srcW;
      H = srcH;
      g = customGeom(kind, W, H, lines, opts);
    }

    return finishLayout(g, srcW, srcH, cropInput, mode, opts);
  }

  // ---------------------------------------------------------------------------
  // Layout — entry point
  // ---------------------------------------------------------------------------

  function layoutFrame(srcW, srcH, lines, options, cropInput) {
    const opts = options || {};
    const kind = presetKind(opts.preset);
    if (kind !== 'classic') return layoutCustom(kind, srcW, srcH, lines, opts, cropInput);

    const rule = outputRule(opts);
    let imgW;
    let imgH;
    let block;
    let outW;
    let outH;
    let textTop;

    if (rule.mode === 'polaroid') {
      // Fixed traditional Polaroid card: square window, 88:107 card.
      imgW = Math.min(srcW, srcH);
      imgH = imgW;
      const pad = Math.max(8, Math.round(imgW * (POLAROID.side / POLAROID.window)));
      const chin = Math.max(pad, Math.round(imgW * (POLAROID.bottom / POLAROID.window)));
      let fontScale = clamp(num(opts.fontScale, 1), 0.6, 1.8);
      block = buildTextBlock(imgW, lines, Object.assign({}, opts, { fontScale: fontScale, borderScale: 1 }), PRESETS.polaroid, pad);
      let guard = 0;
      while (block.hasText && block.textHeight > chin - imgW * 0.035 && guard < 14) {
        fontScale *= 0.9;
        block = buildTextBlock(imgW, lines, Object.assign({}, opts, { fontScale: fontScale, borderScale: 1 }), PRESETS.polaroid, pad);
        guard++;
      }
      outW = imgW + pad * 2;
      outH = pad + imgH + chin;
      textTop = pad + imgH + (chin - block.textHeight) / 2;
    } else if (rule.mode === 'ratio') {
      // Whole card keeps the chosen ratio; the photo window gets the rest.
      const aspect = ratioWindowAspect(rule.ratio, lines, opts);
      imgW = Math.max(1, Math.round(Math.min(srcW, srcH * aspect)));
      block = buildTextBlock(imgW, lines, opts);
      outW = block.outW;
      const targetH = outW / rule.ratio;
      const nonWindow = block.pad + (block.hasText ? block.gap + block.textHeight + block.bottomPad : block.pad);
      let wh = targetH - nonWindow;
      const minWh = Math.max(1, imgW * RATIO_MIN_WINDOW);
      if (wh < minWh) wh = minWh;
      imgH = wh;
      outH = imgH + nonWindow;
      textTop = block.pad + imgH + block.gap;
    } else {
      // Free "Original" card: the window has the photo's own shape.
      imgW = srcW;
      imgH = srcH;
      block = buildTextBlock(imgW, lines, opts);
      outW = block.outW;
      const nonWindow = block.pad + (block.hasText ? block.gap + block.textHeight + block.bottomPad : block.pad);
      outH = imgH + nonWindow;
      textTop = block.pad + imgH + block.gap;
    }

    let cursor = textTop + Math.max(0, (block.textHeight - block.linesHeight) / 2);
    block.textLines.forEach((line) => {
      line.y = cursor + line.lineHeight / 2;
      cursor += line.lineHeight;
    });

    const aspect = imgW / imgH;
    const crop = clampCrop(srcW, srcH, aspect, cropInput);
    const theta = crop.angle * Math.PI / 180;
    const sBase = Math.max(imgW / srcW, imgH / srcH);
    const scale = sBase * crop.zoom;

    const layout = {
      outW: outW,
      outH: outH,
      pad: block.pad,
      imgW: imgW,
      imgH: imgH,
      winX: block.pad,
      winY: block.pad,
      kind: 'classic',
      align: block.align,
      family: block.family,
      background: block.background,
      textLines: block.textLines,
      textHeight: block.textHeight,
      bottomPad: block.bottomPad,
      gap: block.gap,
      hasText: block.hasText,
      textTop: textTop,
      mode: rule.mode,
      label: null,
      tape: null,
      contact: null,
      catalogue: null,
      watermark: block.watermark
        ? Object.assign({}, block.watermark, block.watermark.kind === 'image'
          ? { y: textTop + (block.textHeight - block.watermark.h) / 2 }
          : { y: textTop + block.textHeight / 2 })
        : null,
      photoWatermark: null,
      crop: {
        cx: crop.cx,
        cy: crop.cy,
        cxPx: crop.cx * srcW,
        cyPx: crop.cy * srcH,
        angle: crop.angle,
        zoom: crop.zoom,
        minZoom: crop.minZoom,
        theta: theta,
        scale: scale,
        aspect: aspect
      }
    };
    layout.photoWatermark = photoWatermarkFor(layout, opts);
    return layout;
  }

  function outputSize(srcW, srcH, lines, options, maxLongEdge, crop) {
    const layout = layoutFrame(srcW, srcH, lines, options, crop);
    const longest = Math.max(layout.outW, layout.outH);
    const scale = maxLongEdge && longest > maxLongEdge ? maxLongEdge / longest : 1;
    return {
      width: Math.max(1, Math.round(layout.outW * scale)),
      height: Math.max(1, Math.round(layout.outH * scale)),
      scale: scale,
      layout: layout
    };
  }

  // ---------------------------------------------------------------------------
  // Rendering helpers
  // ---------------------------------------------------------------------------

  function ctxScale(ctx) {
    try {
      if (typeof ctx.getTransform === 'function') {
        const m = ctx.getTransform();
        return Math.max(0.01, Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)));
      }
    } catch (err) { /* ignore */ }
    return 1;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  // Jagged torn-paper outline filling the box 0..w, 0..h.
  function tornPaperPath(ctx, w, h) {
    const amp = Math.max(1, w * 0.012);
    const n = 20;
    ctx.beginPath();
    ctx.moveTo(0, amp * (0.6 + rnd(1) * 0.5));
    for (let i = 1; i <= n; i++) {
      const x = (w * i) / n;
      const y = i === n ? amp * 0.7 : amp * (0.3 + rnd(i * 3 + 2) * 1.1);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w - amp * 0.25, h * 0.5);
    ctx.lineTo(w, h - amp * (0.5 + rnd(4) * 0.5));
    for (let i = n - 1; i >= 0; i--) {
      const x = (w * i) / n;
      const y = h - amp * (0.25 + rnd(i * 5 + 7) * 0.85);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(0, amp * 0.6);
    ctx.closePath();
  }

  // Zigzag-ended masking-tape outline filling the box 0..w, 0..h.
  function tapePath(ctx, w, h) {
    const amp = Math.max(1, w * 0.0055);
    const steps = 7;
    ctx.beginPath();
    ctx.moveTo(amp, 0);
    ctx.lineTo(w - amp, 0);
    for (let i = 1; i <= steps; i++) {
      const y = (h * i) / steps;
      const x = w - (i % 2 ? amp * 0.3 : amp);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(amp, h);
    for (let i = steps - 1; i >= 1; i--) {
      const y = (h * i) / steps;
      const x = (i % 2 ? amp * 0.3 : amp);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function drawTextLine(ctx, line) {
    if (!line || !line.text) return;
    ctx.font = fontString(line.weight || 500, line.size, line.family || FONTS.sans);
    ctx.fillStyle = line.color || '#1a1a1f';
    ctx.textBaseline = 'middle';
    const tracking = line.tracking || 0;
    if (tracking) {
      ctx.textAlign = 'left';
      const w = trackedWidthPx(ctx, line.text, tracking);
      let x = line.align === 'center' ? line.x - w / 2 : line.align === 'right' ? line.x - w : line.x;
      for (const ch of line.text) {
        ctx.fillText(ch, x, line.y);
        x += ctx.measureText(ch).width + tracking;
      }
    } else {
      ctx.textAlign = line.align === 'center' ? 'center' : line.align === 'right' ? 'right' : 'left';
      ctx.fillText(line.text, line.x, line.y);
    }
  }

  function drawTextLines(ctx, lines) {
    (lines || []).forEach((line) => drawTextLine(ctx, line));
  }

  // Paper tag with torn edges, drawn in the label's rotated local space.
  function drawTornLabel(ctx, label) {
    const cs = ctxScale(ctx);
    ctx.save();
    ctx.translate(label.x + label.w / 2, label.y + label.h / 2);
    ctx.rotate(label.angle);
    ctx.translate(-label.w / 2, -label.h / 2);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.30)';
    ctx.shadowBlur = label.w * 0.03 * cs;
    ctx.shadowOffsetY = label.w * 0.012 * cs;
    const g = ctx.createLinearGradient(0, 0, 0, label.h);
    g.addColorStop(0, '#faf4e4');
    g.addColorStop(0.55, '#f3ead4');
    g.addColorStop(1, '#e9dcc0');
    ctx.fillStyle = g;
    tornPaperPath(ctx, label.w, label.h);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(120, 100, 60, 0.20)';
    ctx.lineWidth = Math.max(0.75, label.w * 0.0014);
    tornPaperPath(ctx, label.w, label.h);
    ctx.stroke();

    drawTextLines(ctx, label.lines);
    ctx.restore();
  }

  function drawTapeStrip(ctx, tape) {
    if (!tape) return;
    const cs = ctxScale(ctx);
    ctx.save();
    ctx.translate(tape.x + tape.w / 2, tape.y + tape.h / 2);
    ctx.rotate(tape.angle);
    ctx.translate(-tape.w / 2, -tape.h / 2);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.26)';
    ctx.shadowBlur = tape.w * 0.02 * cs;
    ctx.shadowOffsetY = tape.w * 0.007 * cs;
    const g = ctx.createLinearGradient(0, 0, 0, tape.h);
    g.addColorStop(0, '#f2e5a9');
    g.addColorStop(0.5, '#ead688');
    g.addColorStop(1, '#dfc76b');
    ctx.fillStyle = g;
    tapePath(ctx, tape.w, tape.h);
    ctx.fill();
    ctx.restore();

    // Fibrous vertical grain and faint crepe lines.
    ctx.save();
    tapePath(ctx, tape.w, tape.h);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = Math.max(0.6, tape.w * 0.0012);
    const pitch = Math.max(3, tape.w * 0.0085);
    ctx.beginPath();
    for (let x = pitch / 2; x < tape.w; x += pitch) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, tape.h);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(120, 95, 30, 0.05)';
    ctx.beginPath();
    for (let y = tape.h * 0.2; y < tape.h; y += tape.h * 0.22) {
      ctx.moveTo(0, y);
      ctx.lineTo(tape.w, y);
    }
    ctx.stroke();
    const hg = ctx.createLinearGradient(0, 0, 0, tape.h * 0.45);
    hg.addColorStop(0, 'rgba(255, 255, 255, 0.26)');
    hg.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = hg;
    ctx.fillRect(0, 0, tape.w, tape.h * 0.45);
    ctx.restore();

    drawTextLines(ctx, tape.lines);
    ctx.restore();
  }

  function drawSprocketRow(ctx, x0, width, y, c) {
    const count = Math.max(1, Math.floor((width - c.holeW) / c.pitch));
    const span = (count - 1) * c.pitch;
    const start = x0 + (width - span) / 2;
    ctx.fillStyle = c.holeColor;
    for (let i = 0; i < count; i++) {
      const hx = start + i * c.pitch - c.holeW / 2;
      ctx.beginPath();
      roundRectPath(ctx, hx, y - c.holeH / 2, c.holeW, c.holeH, c.holeH * 0.42);
      ctx.fill();
    }
  }

  function drawContact(ctx, layout) {
    const c = layout.contact;
    if (!c) return;
    drawSprocketRow(ctx, layout.winX, layout.imgW, c.railH / 2, c);
    drawSprocketRow(ctx, layout.winX, layout.imgW, c.railBottom + c.railH / 2, c);

    drawTextLine(ctx, {
      text: c.codeLeftText,
      x: c.codeLeft,
      y: c.codeY,
      size: c.codeSize,
      weight: 700,
      family: MONO_FONT,
      color: c.amber,
      tracking: c.codeSize * 0.13,
      align: 'left'
    });
    drawTextLine(ctx, {
      text: c.codeRightText,
      x: c.codeRight,
      y: c.codeY,
      size: c.codeSize,
      weight: 700,
      family: MONO_FONT,
      color: c.amber,
      tracking: c.codeSize * 0.13,
      align: 'right'
    });

    drawTextLines(ctx, layout.textLines);

    if (c.stamp) {
      const cs = ctxScale(ctx);
      ctx.save();
      ctx.font = fontString(700, c.stampSize, MONO_FONT);
      ctx.fillStyle = c.stampColor;
      ctx.shadowColor = 'rgba(255, 84, 32, 0.9)';
      ctx.shadowBlur = c.stampSize * 0.5 * cs;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(c.stamp, layout.winX + layout.imgW - layout.imgW * 0.035, layout.winY + layout.imgH - layout.imgW * 0.03);
      ctx.restore();
    }
  }

  function drawCatalogue(ctx, layout) {
    const c = layout.catalogue;
    if (!c) return;
    ctx.fillStyle = c.barColor;
    ctx.fillRect(0, 0, layout.outW, c.barH);
    ctx.fillStyle = c.divColor;
    ctx.fillRect(layout.pad, c.divY, layout.outW - layout.pad * 2, c.divW);
    drawTextLines(ctx, layout.textLines);
    ctx.fillStyle = c.hairColor;
    ctx.fillRect(layout.pad, c.hairY, layout.outW - layout.pad * 2, c.hairW);
  }

  function drawCropGrid(ctx, layout) {
    const wx = layout.winX !== undefined ? layout.winX : layout.pad;
    const wy = layout.winY !== undefined ? layout.winY : layout.pad;
    const w = layout.imgW;
    const h = layout.imgH;
    const unit = Math.min(w, h);
    const line = Math.max(0.75, unit * 0.0018);

    ctx.save();
    ctx.beginPath();
    ctx.rect(wx, wy, w, h);
    ctx.clip();

    const strokeGrid = (color, width) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(wx + w / 3, wy);
      ctx.lineTo(wx + w / 3, wy + h);
      ctx.moveTo(wx + (w * 2) / 3, wy);
      ctx.lineTo(wx + (w * 2) / 3, wy + h);
      ctx.moveTo(wx, wy + h / 3);
      ctx.lineTo(wx + w, wy + h / 3);
      ctx.moveTo(wx, wy + (h * 2) / 3);
      ctx.lineTo(wx + w, wy + (h * 2) / 3);
      ctx.stroke();
      ctx.strokeRect(wx, wy, w, h);
    };

    strokeGrid('rgba(0, 0, 0, 0.35)', line * 3);
    strokeGrid('rgba(255, 255, 255, 0.86)', line);
    ctx.restore();
  }

  // A pen caption on the plain presets gets a red-pencil underline.
  function drawPenUnderline(ctx, line, layout) {
    const total = line.underlineWidth;
    const x0 = layout.align === 'center' ? line.x - total / 2 : layout.align === 'right' ? line.x - total : line.x;
    const y = line.y + line.size * 0.42;
    const w = total;
    ctx.save();
    ctx.strokeStyle = 'rgba(183, 64, 45, 0.9)';
    ctx.lineWidth = Math.max(1, line.size * 0.055);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0 + w * 0.01, y + line.size * 0.03);
    ctx.bezierCurveTo(x0 + w * 0.2, y - line.size * 0.05, x0 + w * 0.35, y + line.size * 0.05, x0 + w * 0.52, y);
    ctx.bezierCurveTo(x0 + w * 0.7, y - line.size * 0.04, x0 + w * 0.86, y + line.size * 0.04, x0 + w * 0.99, y - line.size * 0.02);
    ctx.stroke();
    ctx.restore();
  }

  function drawPhotoWindow(ctx, layout, source, srcW, srcH) {
    const c = layout.crop;
    const wx = layout.winX !== undefined ? layout.winX : layout.pad;
    const wy = layout.winY !== undefined ? layout.winY : layout.pad;
    ctx.save();
    ctx.beginPath();
    ctx.rect(wx, wy, layout.imgW, layout.imgH);
    ctx.clip();
    ctx.fillStyle = '#101014';
    ctx.fillRect(wx, wy, layout.imgW, layout.imgH);
    ctx.translate(wx + layout.imgW / 2, wy + layout.imgH / 2);
    ctx.rotate(c.theta);
    ctx.scale(c.scale, c.scale);
    ctx.translate(-c.cxPx, -c.cyPx);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, srcW, srcH);
    ctx.restore();
  }

  // Two downscales of the cropped photo make a soft blur that works in every
  // browser without relying on canvas filters, stretched to cover the card.
  function drawBlurredBackdropFill(ctx, layout, source, srcW, srcH) {
    const c = layout.crop;
    try {
      const bw = 64;
      const bh = Math.max(8, Math.round(bw * layout.imgH / layout.imgW));
      const off = document.createElement('canvas');
      off.width = bw;
      off.height = bh;
      const octx = off.getContext('2d');
      octx.imageSmoothingEnabled = true;
      octx.imageSmoothingQuality = 'high';
      const f = bw / layout.imgW;
      octx.translate(bw / 2, bh / 2);
      octx.rotate(c.theta);
      octx.scale(c.scale * f, c.scale * f);
      octx.translate(-c.cxPx, -c.cyPx);
      octx.drawImage(source, 0, 0, srcW, srcH);

      const sw = 10;
      const sh = Math.max(4, Math.round(sw * bh / bw));
      const tiny = document.createElement('canvas');
      tiny.width = sw;
      tiny.height = sh;
      const tctx = tiny.getContext('2d');
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(off, 0, 0, sw, sh);

      const s = Math.max(layout.outW / sw, layout.outH / sh);
      const dw = sw * s;
      const dh = sh * s;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(tiny, (layout.outW - dw) / 2, (layout.outH - dh) / 2, dw, dh);
      ctx.restore();
    } catch (err) {
      // Without an offscreen canvas the flat dark background remains.
    }
  }

  // Backdrop: a blurred, darkened copy of the photo fills the card, the photo
  // sits on it with rounded corners and a soft shadow, and the caption rows
  // below are drawn in white. Maker marks use the same white as the title so
  // they never disappear into the dark background.
  function drawBackdrop(ctx, layout, source, srcW, srcH) {
    const b = layout.backdrop;
    if (!b) return;
    const c = layout.crop;

    drawBlurredBackdropFill(ctx, layout, source, srcW, srcH);

    ctx.save();
    ctx.fillStyle = 'rgba(8, 10, 14, 0.55)';
    ctx.fillRect(0, 0, layout.outW, layout.outH);
    const vg = ctx.createRadialGradient(
      layout.outW / 2, layout.outH * 0.42, Math.min(layout.outW, layout.outH) * 0.2,
      layout.outW / 2, layout.outH * 0.42, Math.max(layout.outW, layout.outH) * 0.72
    );
    vg.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vg.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, layout.outW, layout.outH);
    ctx.restore();

    // Rounded photo edge with a soft shadow.
    const cs = ctxScale(ctx);
    const r = b.radius;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.50)';
    ctx.shadowBlur = Math.max(6, layout.imgW * 0.035) * cs;
    ctx.shadowOffsetY = Math.max(3, layout.imgW * 0.014) * cs;
    ctx.fillStyle = '#0a0b0d';
    ctx.beginPath();
    roundRectPath(ctx, layout.winX, layout.winY, layout.imgW, layout.imgH, r);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    roundRectPath(ctx, layout.winX, layout.winY, layout.imgW, layout.imgH, r);
    ctx.clip();
    ctx.fillStyle = '#101014';
    ctx.fillRect(layout.winX, layout.winY, layout.imgW, layout.imgH);
    ctx.translate(layout.winX + layout.imgW / 2, layout.winY + layout.imgH / 2);
    ctx.rotate(c.theta);
    ctx.scale(c.scale, c.scale);
    ctx.translate(-c.cxPx, -c.cyPx);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, srcW, srcH);
    ctx.restore();

    if (b.title) {
      b.title.segments.forEach((seg) => {
        if (seg.type === 'mark') {
          const marks = root.BrandMarks;
          if (marks && hasMark(seg.key)) {
            try {
              marks.draw(ctx, seg.key, seg.x, seg.y, seg.capHeight, seg.color);
            } catch (err) {
              // ignore a mark that fails to draw
            }
          }
        } else {
          drawTextLine(ctx, seg);
        }
      });
    }
    if (b.exposure) drawTextLine(ctx, b.exposure);
    if (b.meta) drawTextLine(ctx, b.meta);
  }

  // Editorial: the photo runs to the corners with a headline, a small date or
  // index row, a metadata line and corner captions laid over soft dark scrims.
  // With a border above 0% it sits inside a blurred copy of the photo with a
  // thin hairline frame; at 0% it is full-bleed like the reference post.
  function drawEditorial(ctx, layout, source, srcW, srcH) {
    const e = layout.editorial;
    if (!e) return;

    if (layout.pad > 0) {
      drawBlurredBackdropFill(ctx, layout, source, srcW, srcH);
      const cs = ctxScale(ctx);
      ctx.save();
      ctx.fillStyle = 'rgba(7, 9, 13, 0.55)';
      ctx.fillRect(0, 0, layout.outW, layout.outH);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = Math.max(6, layout.imgW * 0.02) * cs;
      ctx.shadowOffsetY = Math.max(2, layout.imgW * 0.008) * cs;
      ctx.fillStyle = '#07090d';
      ctx.fillRect(layout.winX, layout.winY, layout.imgW, layout.imgH);
      ctx.restore();
    }

    drawPhotoWindow(ctx, layout, source, srcW, srcH);

    if (layout.pad > 0) {
      const lw = Math.max(1, layout.imgW * 0.0013);
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 236, 222, 0.34)';
      ctx.lineWidth = lw;
      ctx.strokeRect(layout.winX + lw / 2, layout.winY + lw / 2, layout.imgW - lw, layout.imgH - lw);
      ctx.restore();
    }

    if (e.hasText) {
      // Scrims keep the ivory type readable on bright photographs.
      ctx.save();
      ctx.beginPath();
      ctx.rect(layout.winX, layout.winY, layout.imgW, layout.imgH);
      ctx.clip();
      if (e.topScrimEnd > layout.winY) {
        const topGrad = ctx.createLinearGradient(0, layout.winY, 0, e.topScrimEnd);
        topGrad.addColorStop(0, 'rgba(6, 8, 12, 0.62)');
        topGrad.addColorStop(0.65, 'rgba(6, 8, 12, 0.26)');
        topGrad.addColorStop(1, 'rgba(6, 8, 12, 0)');
        ctx.fillStyle = topGrad;
        ctx.fillRect(layout.winX, layout.winY, layout.imgW, e.topScrimEnd - layout.winY);
      }
      if (e.bottomScrimStart < layout.winY + layout.imgH) {
        const bottomGrad = ctx.createLinearGradient(0, e.bottomScrimStart, 0, layout.winY + layout.imgH);
        bottomGrad.addColorStop(0, 'rgba(6, 8, 12, 0)');
        bottomGrad.addColorStop(0.4, 'rgba(6, 8, 12, 0.34)');
        bottomGrad.addColorStop(1, 'rgba(6, 8, 12, 0.68)');
        ctx.fillStyle = bottomGrad;
        ctx.fillRect(layout.winX, e.bottomScrimStart, layout.imgW, layout.winY + layout.imgH - e.bottomScrimStart);
      }
      ctx.restore();
    }

    const cs = ctxScale(ctx);
    e.items.forEach((item) => {
      if (item.type === 'image') {
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        // A soft shadow keeps a light logo readable on bright or misty photos.
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = Math.max(4, item.h * 0.14) * cs;
        ctx.shadowOffsetY = Math.max(1, item.h * 0.035) * cs;
        ctx.drawImage(item.image.source, item.x, item.y, item.w, item.h);
        ctx.restore();
        return;
      }
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.50)';
      ctx.shadowBlur = item.size * 0.22 * cs;
      ctx.shadowOffsetY = item.size * 0.03 * cs;
      drawTextLine(ctx, item);
      ctx.restore();
    });
  }

  function render(canvas, source, srcW, srcH, lines, options, renderOptions) {
    const ro = renderOptions || {};
    const layout = layoutFrame(srcW, srcH, lines, options, ro.crop);
    const longest = Math.max(layout.outW, layout.outH);

    let scale = 1;
    if (ro.maxLongEdge) {
      scale = ro.maxLongEdge / longest;
      scale = ro.allowUpscale ? Math.min(scale, 3) : Math.min(scale, 1);
    }

    const width = Math.max(1, Math.round(layout.outW * scale));
    const height = Math.max(1, Math.round(layout.outH * scale));
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(width / layout.outW, 0, 0, height / layout.outH, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.fillStyle = layout.background;
    ctx.fillRect(0, 0, layout.outW, layout.outH);

    if (layout.kind === 'backdrop') {
      drawBackdrop(ctx, layout, source, srcW, srcH);
    } else if (layout.kind === 'editorial') {
      drawEditorial(ctx, layout, source, srcW, srcH);
    } else {
      drawPhotoWindow(ctx, layout, source, srcW, srcH);

      if (layout.kind === 'taped') {
        if (layout.label) drawTornLabel(ctx, layout.label);
        if (layout.tape) drawTapeStrip(ctx, layout.tape);
      } else if (layout.kind === 'tape') {
        if (layout.tape) drawTapeStrip(ctx, layout.tape);
      } else if (layout.kind === 'contact') {
        drawContact(ctx, layout);
      } else if (layout.kind === 'catalogue') {
        drawCatalogue(ctx, layout);
      } else {
        const palette = paletteFor(layout.background);
        layout.textLines.forEach((line) => {
          const color = line.pen && palette.isLight ? '#b7402d' : (palette[line.tone] || palette.primary);
          ctx.font = fontString(line.weight, line.size, layout.family);
          ctx.fillStyle = color;
          if (line.logo && hasMark(line.logo)) {
            const marks = root.BrandMarks;
            const capHeight = line.capHeight || line.size * 0.7;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'alphabetic';
            try {
              marks.draw(ctx, line.logo, line.logoX, line.y, capHeight, color);
            } catch (err) {
              // If a mark fails to draw, the model text still appears.
            }
            if (line.text) ctx.fillText(line.text, line.textX, line.y + capHeight / 2);
          } else {
            ctx.textAlign = layout.align;
            ctx.textBaseline = 'middle';
            ctx.fillText(line.text, line.x, line.y);
          }
          if (line.pen) {
            line.underlineWidth = Math.min(layout.imgW * 0.9, ctx.measureText(line.text).width + line.size * 0.7);
            drawPenUnderline(ctx, line, layout);
          }
        });
        if (layout.watermark) {
          const wm = layout.watermark;
          if (wm.kind === 'image') {
            ctx.drawImage(wm.image.source, wm.x, wm.y, wm.w, wm.h);
          } else {
            ctx.font = fontString(wm.weight, wm.size, wm.family);
            ctx.fillStyle = palette.primary;
            ctx.textAlign = wm.align === 'right' ? 'right' : 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(wm.text, wm.x, wm.y);
          }
        }
      }
    }

    if (layout.photoWatermark) {
      drawPhotoWatermark(ctx, layout.photoWatermark, layout);
    }

    // Grid lines are a preview-only editing aid, never part of an export.
    if (ro.overlay && ro.overlay.grid) {
      drawCropGrid(ctx, layout);
    }

    return { layout: layout, width: width, height: height, scale: scale };
  }

  // A watermark on the photo is clipped to the photo window so it never spills
  // onto the frame. Text is white with a soft shadow; images keep their own
  // transparency and colours.
  function drawPhotoWatermark(ctx, wm, layout) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(layout.winX, layout.winY, layout.imgW, layout.imgH);
    ctx.clip();
    if (wm.kind === 'image') {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(wm.image.source, wm.x, wm.y, wm.w, wm.h);
    } else {
      const cs = ctxScale(ctx);
      ctx.font = fontString(wm.weight, wm.size, wm.family);
      ctx.textAlign = wm.align === 'right' ? 'right' : 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = wm.size * 0.28 * cs;
      ctx.shadowOffsetY = wm.size * 0.04 * cs;
      ctx.fillText(wm.text, wm.x, wm.y);
    }
    ctx.restore();
  }

  // Loads the bundled handwriting face so canvas can draw with it.
  let fontPromise = null;
  function ensureFonts() {
    if (fontPromise) return fontPromise;
    if (typeof document === 'undefined' || !document.fonts || typeof document.fonts.load !== 'function') {
      fontPromise = Promise.resolve(false);
      return fontPromise;
    }
    fontPromise = Promise.all([
      document.fonts.load('600 32px "Caveat"', 'first light'),
      document.fonts.load('700 32px "Caveat"', 'first light')
    ]).then(() => true).catch(() => false);
    return fontPromise;
  }

  const api = {
    FONTS: FONTS,
    FONT_LABELS: FONT_LABELS,
    PRESETS: PRESETS,
    PRESET_LABELS: PRESET_LABELS,
    RATIOS: RATIOS,
    POLAROID: POLAROID,
    MAX_ZOOM: MAX_ZOOM,
    MAX_ANGLE: MAX_ANGLE,
    buildLines: buildLines,
    layoutFrame: layoutFrame,
    outputSize: outputSize,
    render: render,
    cropInfo: cropInfo,
    clampCrop: clampCrop,
    windowAspectFor: windowAspectFor,
    paletteFor: paletteFor,
    hexToRgb: hexToRgb,
    fixedBackground: fixedBackground,
    minBorderScale: minBorderScale,
    ensureFonts: ensureFonts
  };

  root.Frame = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
