/*
 * Colophon — built-in sample photo.
 * Paints a small dusk landscape, encodes it as JPEG and injects real EXIF data
 * so the whole pipeline (parse → frame → export) can be tried without a photo.
 */
(function (root) {
  'use strict';

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function drawPine(ctx, x, baseY, height, width, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x - width * 0.04, baseY - height * 0.2, width * 0.08, height * 0.2);
    const tiers = 5;
    for (let i = 0; i < tiers; i++) {
      const t = i / (tiers - 1);
      const y = baseY - height * 0.12 - height * 0.7 * t;
      const half = width * (1 - t * 0.8) * 0.5;
      const spike = height * 0.24;
      ctx.beginPath();
      ctx.moveTo(x, y - spike);
      ctx.lineTo(x + half, y + spike * 0.08);
      ctx.lineTo(x + half * 0.42, y + spike * 0.02);
      ctx.lineTo(x + half * 0.8, y + spike * 0.18);
      ctx.lineTo(x - half * 0.8, y + spike * 0.18);
      ctx.lineTo(x - half * 0.42, y + spike * 0.02);
      ctx.lineTo(x - half, y + spike * 0.08);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawScene(ctx, W, H) {
    const horizon = Math.round(H * 0.6);
    const sunX = W * 0.635;
    const sunY = horizon - H * 0.085;
    const rnd = mulberry32(20250406);

    // Sky
    const g = ctx.createLinearGradient(0, 0, 0, horizon);
    g.addColorStop(0, '#0b1634');
    g.addColorStop(0.3, '#2a2c63');
    g.addColorStop(0.56, '#74406f');
    g.addColorStop(0.78, '#cf655f');
    g.addColorStop(0.93, '#f39d5b');
    g.addColorStop(1, '#ffd28a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, horizon);

    // Stars
    for (let i = 0; i < 110; i++) {
      const x = rnd() * W;
      const y = rnd() * horizon * 0.45;
      const radius = 0.4 + rnd() * 1.3;
      const alpha = (1 - y / (horizon * 0.55)) * (0.2 + rnd() * 0.55);
      if (alpha <= 0.02) continue;
      ctx.fillStyle = 'rgba(255, 240, 220, ' + alpha.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft cloud bands
    const cloud = (cx, cy, cw, ch, color) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(cw, ch);
      const cg = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
      cg.addColorStop(0, color);
      cg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    cloud(W * 0.18, horizon * 0.34, W * 0.3, H * 0.038, 'rgba(255, 160, 150, 0.18)');
    cloud(W * 0.52, horizon * 0.5, W * 0.36, H * 0.042, 'rgba(255, 190, 140, 0.2)');
    cloud(W * 0.85, horizon * 0.3, W * 0.22, H * 0.03, 'rgba(210, 150, 190, 0.15)');
    cloud(W * 0.33, horizon * 0.68, W * 0.25, H * 0.024, 'rgba(255, 208, 150, 0.26)');
    cloud(W * 0.76, horizon * 0.64, W * 0.2, H * 0.022, 'rgba(255, 180, 130, 0.2)');

    // Sun glow
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, H * 0.58);
    glow.addColorStop(0, 'rgba(255, 228, 168, 0.95)');
    glow.addColorStop(0.07, 'rgba(255, 192, 112, 0.78)');
    glow.addColorStop(0.28, 'rgba(255, 128, 82, 0.34)');
    glow.addColorStop(0.6, 'rgba(180, 78, 112, 0.12)');
    glow.addColorStop(1, 'rgba(50, 40, 100, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, horizon + 40);
    ctx.restore();

    // Sun disc
    ctx.fillStyle = '#fff2c8';
    ctx.beginPath();
    ctx.arc(sunX, sunY, H * 0.04, 0, Math.PI * 2);
    ctx.fill();

    // Mountain ridges
    const ridge = (baseY, amp, phase, topColor, bottomColor, sharpness) => {
      ctx.beginPath();
      ctx.moveTo(0, H);
      const step = Math.max(4, W / 260);
      for (let x = 0; x <= W + step; x += step) {
        const t = x / W;
        const n = Math.sin(t * 9.4 + phase) * 0.55
          + Math.sin(t * 21.3 + phase * 1.7) * 0.3
          + Math.sin(t * 46.1 + phase * 0.6) * 0.15;
        const peak = Math.pow(1 - Math.min(1, Math.abs(n)), sharpness);
        const swell = Math.sin(t * 3.3 + phase * 0.8) * 0.5 + 0.5;
        const y = baseY - amp * (peak * 0.62 + swell * 0.38);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      const mg = ctx.createLinearGradient(0, baseY - amp, 0, horizon);
      mg.addColorStop(0, topColor);
      mg.addColorStop(1, bottomColor);
      ctx.fillStyle = mg;
      ctx.fill();
    };
    ridge(horizon - H * 0.004, H * 0.15, 0.9, '#7a4a78', '#47345f', 1.7);
    ridge(horizon + H * 0.006, H * 0.105, 2.7, '#342b53', '#1e1b38', 2.1);
    ridge(horizon + H * 0.013, H * 0.06, 4.4, '#141526', '#0b0c18', 2.3);

    // Lake
    const lake = ctx.createLinearGradient(0, horizon, 0, H);
    lake.addColorStop(0, '#e9a06f');
    lake.addColorStop(0.09, '#b26776');
    lake.addColorStop(0.3, '#543c71');
    lake.addColorStop(0.62, '#22264e');
    lake.addColorStop(1, '#0a0f22');
    ctx.fillStyle = lake;
    ctx.fillRect(0, horizon, W, H - horizon);

    // Water ripples
    for (let i = 0; i < 260; i++) {
      const y = horizon + H * 0.006 + rnd() * (H - horizon);
      const depth = (y - horizon) / (H - horizon);
      const length = W * (0.012 + rnd() * 0.06) * (0.5 + depth);
      const x = rnd() * W;
      const nearSun = Math.abs(x - sunX) < W * 0.24;
      const alpha = (0.03 + rnd() * 0.055) * (1 - depth * 0.55);
      ctx.strokeStyle = nearSun
        ? 'rgba(255, 204, 148, ' + (alpha * 1.8).toFixed(3) + ')'
        : 'rgba(176, 186, 250, ' + alpha.toFixed(3) + ')';
      ctx.lineWidth = Math.max(1, H * 0.0015 * (0.6 + depth));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + length, y);
      ctx.stroke();
    }

    // Sun reflection column
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 72; i++) {
      const t = i / 72;
      const y = horizon + H * 0.012 + Math.pow(t, 1.35) * (H - horizon) * 0.52;
      const spread = W * (0.018 + t * 0.085);
      const w = spread * (0.35 + rnd() * 0.9);
      const alpha = (1 - t) * 0.5 * (0.35 + rnd() * 0.65);
      const rx = sunX + (rnd() - 0.5) * W * 0.02 * (1 + t * 5);
      ctx.fillStyle = 'rgba(255, ' + Math.round(198 - t * 42) + ', ' + Math.round(132 - t * 32) + ', ' + alpha.toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(rx, y, w, Math.max(1.2, H * 0.0032 * (1 - t * 0.4)), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Foreground bank (left)
    ctx.fillStyle = '#070912';
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, H * 0.77);
    ctx.bezierCurveTo(W * 0.05, H * 0.77, W * 0.11, H * 0.83, W * 0.17, H * 0.87);
    ctx.bezierCurveTo(W * 0.24, H * 0.915, W * 0.32, H * 0.955, W * 0.4, H);
    ctx.closePath();
    ctx.fill();

    // Pines on the left bank
    drawPine(ctx, W * 0.035, H * 0.79, H * 0.42, W * 0.045, '#070912');
    drawPine(ctx, W * 0.085, H * 0.83, H * 0.34, W * 0.038, '#080a14');
    drawPine(ctx, W * 0.13, H * 0.87, H * 0.25, W * 0.03, '#080a14');
    drawPine(ctx, W * 0.172, H * 0.905, H * 0.16, W * 0.022, '#090b16');

    // Small right corner bank
    ctx.fillStyle = '#070912';
    ctx.beginPath();
    ctx.moveTo(W, H);
    ctx.lineTo(W, H * 0.9);
    ctx.bezierCurveTo(W * 0.965, H * 0.92, W * 0.935, H * 0.955, W * 0.9, H);
    ctx.closePath();
    ctx.fill();
    drawPine(ctx, W * 0.965, H * 0.925, H * 0.22, W * 0.028, '#070912');
    drawPine(ctx, W * 0.985, H * 0.945, H * 0.16, W * 0.022, '#070912');

    // Vignette
    const vignette = ctx.createRadialGradient(W / 2, H * 0.48, H * 0.22, W / 2, H * 0.5, Math.max(W, H) * 0.72);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(4, 6, 18, 0.42)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);
  }

  async function createSampleFile() {
    const W = 1800;
    const H = 1200;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    drawScene(ctx, W, H);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode sample image'))), 'image/jpeg', 0.93);
    });
    const raw = new Uint8Array(await blob.arrayBuffer());
    const withExif = root.ExifCore.injectExif(raw, {
      make: 'SONY',
      model: 'ILCE-7CM2',
      dateTimeOriginal: '2025:04:06 18:42:10',
      exposureTime: [8, 1],
      fNumber: [9, 1],
      iso: 250,
      focalLength: [99, 1],
      focalLength35: 99,
      lensMake: 'SONY',
      lensModel: 'E 70-300mm F4.5-6.3 A047',
      lensSpecification: [[70, 1], [300, 1], [45, 10], [63, 10]],
      exifImageWidth: W,
      exifImageHeight: H,
      latitude: 51.1784,
      longitude: -115.5708
    });
    return new File([withExif], 'dusk-lake-sample.jpg', { type: 'image/jpeg' });
  }

  root.SamplePhoto = { createSampleFile };
})(window);
