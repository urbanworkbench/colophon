/*
 * Colophon — EXIF reader, formatter and a tiny TIFF/EXIF writer.
 * Works with JPEG, PNG (eXIf chunk) and WebP. No dependencies, no network.
 */
(function (root) {
  'use strict';

  const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8 };

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------

  function isFiniteNumber(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function isPositive(v) {
    return isFiniteNumber(v) && v > 0;
  }

  function cleanString(value) {
    if (typeof value !== 'string') return '';
    return value
      .replace(/[\u0000-\u001F\u007F]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function rationalNumber(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return NaN;
    if (!v.d) return v.n === 0 ? 0 : NaN;
    return v.n / v.d;
  }

  function firstNumber(v) {
    if (typeof v === 'number') return v;
    if (Array.isArray(v)) return v.length ? firstNumber(v[0]) : NaN;
    if (v && typeof v === 'object') return rationalNumber(v);
    return NaN;
  }

  function firstRational(v) {
    if (Array.isArray(v)) return v.length ? rationalNumber(v[0]) : NaN;
    return rationalNumber(v);
  }

  // ---------------------------------------------------------------------------
  // TIFF / IFD reading
  // ---------------------------------------------------------------------------

  function readValue(view, off, type, count, le, end) {
    switch (type) {
      case 2: { // ASCII
        const n = Math.min(count, end - off);
        const bytes = new Uint8Array(view.buffer, view.byteOffset + off, n);
        let text = '';
        if (typeof TextDecoder !== 'undefined') {
          text = new TextDecoder('utf-8').decode(bytes);
        } else {
          for (let i = 0; i < n; i++) text += String.fromCharCode(bytes[i]);
        }
        return text.replace(/\0+$/, '');
      }
      case 1: // BYTE
      case 7: { // UNDEFINED
        const arr = [];
        for (let i = 0; i < count; i++) arr.push(view.getUint8(off + i));
        return count === 1 ? arr[0] : arr;
      }
      case 6: { // SBYTE
        if (count === 1) return view.getInt8(off);
        const arr = [];
        for (let i = 0; i < count; i++) arr.push(view.getInt8(off + i));
        return arr;
      }
      case 3: { // SHORT
        if (count === 1) return view.getUint16(off, le);
        const arr = [];
        for (let i = 0; i < count; i++) arr.push(view.getUint16(off + i * 2, le));
        return arr;
      }
      case 8: { // SSHORT
        if (count === 1) return view.getInt16(off, le);
        const arr = [];
        for (let i = 0; i < count; i++) arr.push(view.getInt16(off + i * 2, le));
        return arr;
      }
      case 4: { // LONG
        if (count === 1) return view.getUint32(off, le);
        const arr = [];
        for (let i = 0; i < count; i++) arr.push(view.getUint32(off + i * 4, le));
        return arr;
      }
      case 9: { // SLONG
        if (count === 1) return view.getInt32(off, le);
        const arr = [];
        for (let i = 0; i < count; i++) arr.push(view.getInt32(off + i * 4, le));
        return arr;
      }
      case 5: // RATIONAL
      case 10: { // SRATIONAL
        const signed = type === 10;
        const get = signed
          ? (o) => view.getInt32(o, le)
          : (o) => view.getUint32(o, le);
        if (count === 1) return { n: get(off), d: get(off + 4) };
        const arr = [];
        for (let i = 0; i < count; i++) {
          arr.push({ n: get(off + i * 8), d: get(off + i * 8 + 4) });
        }
        return arr;
      }
      default:
        return undefined;
    }
  }

  function readIfd(view, tiffStart, end, offset, le) {
    const base = tiffStart + offset;
    if (offset <= 0 || base + 2 > end) return null;
    const count = view.getUint16(base, le);
    if (count === 0 || count > 512) return null;
    const tags = {};
    for (let i = 0; i < count; i++) {
      const entry = base + 2 + i * 12;
      if (entry + 12 > end) break;
      const tag = view.getUint16(entry, le);
      const type = view.getUint16(entry + 2, le);
      const n = view.getUint32(entry + 4, le);
      const unit = TYPE_SIZE[type];
      if (!unit || n === 0) continue;
      const size = unit * n;
      if (size > 2e6) continue;
      try {
        if (size <= 4) {
          tags[tag] = readValue(view, entry + 8, type, n, le, end);
        } else {
          const dataOffset = tiffStart + view.getUint32(entry + 8, le);
          if (dataOffset < tiffStart || dataOffset + size > end) continue;
          tags[tag] = readValue(view, dataOffset, type, n, le, end);
        }
      } catch (err) {
        // A single malformed tag should not lose the rest of the metadata.
      }
    }
    return tags;
  }

  function parseTiff(view, start, length) {
    const end = Math.min(view.byteLength, start + length);
    if (start < 0 || start + 8 > end) return null;
    const bom = view.getUint16(start, false);
    let le;
    if (bom === 0x4949) le = true;        // "II"
    else if (bom === 0x4D4D) le = false;  // "MM"
    else return null;
    if (view.getUint16(start + 2, le) !== 42) return null;
    const ifd0Offset = view.getUint32(start + 4, le);
    const ifd0 = readIfd(view, start, end, ifd0Offset, le);
    if (!ifd0) return null;
    let exifIfd = null;
    const exifPointer = ifd0[0x8769];
    if (isPositive(exifPointer)) {
      exifIfd = readIfd(view, start, end, exifPointer, le);
    }
    let gpsIfd = null;
    const gpsPointer = ifd0[0x8825];
    if (isPositive(gpsPointer)) {
      gpsIfd = readIfd(view, start, end, gpsPointer, le);
    }
    const tags = Object.assign({}, ifd0, exifIfd || {});
    tags.gps = gpsIfd || null;
    return tags;
  }

  // ---------------------------------------------------------------------------
  // Container parsing
  // ---------------------------------------------------------------------------

  function parseJpeg(view) {
    const len = view.byteLength;
    let off = 2;
    while (off + 4 <= len) {
      if (view.getUint8(off) !== 0xFF) { off++; continue; }
      const marker = view.getUint8(off + 1);
      if (marker === 0xFF) { off++; continue; } // fill byte
      if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
        off += 2;
        continue;
      }
      if (marker === 0xDA || marker === 0xD9) break; // start of scan / end of image
      const segLen = view.getUint16(off + 2, false);
      if (segLen < 2) break;
      if (marker === 0xE1 && segLen >= 8 && off + 2 + segLen <= len) {
        // "Exif\0\0" followed by TIFF data
        if (view.getUint32(off + 4, false) === 0x45786966 && view.getUint16(off + 8, false) === 0) {
          const tags = parseTiff(view, off + 10, segLen - 8);
          if (tags) return tags;
        }
      }
      off += 2 + segLen;
    }
    return null;
  }

  function parsePng(view) {
    const len = view.byteLength;
    let off = 8;
    while (off + 12 <= len) {
      const size = view.getUint32(off, false);
      const type = String.fromCharCode(
        view.getUint8(off + 4), view.getUint8(off + 5), view.getUint8(off + 6), view.getUint8(off + 7)
      );
      const dataStart = off + 8;
      if (dataStart + size > len) break;
      if (type === 'eXIf') {
        let start = dataStart;
        let length = size;
        // Some writers include the JPEG "Exif\0\0" prefix; tolerate both.
        if (size > 6 && view.getUint32(dataStart, false) === 0x45786966 && view.getUint16(dataStart + 4, false) === 0) {
          start += 6;
          length -= 6;
        }
        return parseTiff(view, start, length);
      }
      if (type === 'IEND') break;
      off = dataStart + size + 4;
    }
    return null;
  }

  function parseWebp(view) {
    const len = view.byteLength;
    let off = 12;
    while (off + 8 <= len) {
      const fourcc = String.fromCharCode(
        view.getUint8(off), view.getUint8(off + 1), view.getUint8(off + 2), view.getUint8(off + 3)
      );
      const size = view.getUint32(off + 4, true);
      const dataStart = off + 8;
      if (dataStart + size > len) break;
      if (fourcc === 'EXIF') {
        let start = dataStart;
        let length = size;
        if (size > 6 && view.getUint32(dataStart, false) === 0x45786966 && view.getUint16(dataStart + 4, false) === 0) {
          start += 6;
          length -= 6;
        }
        return parseTiff(view, start, length);
      }
      off = dataStart + size + (size % 2);
    }
    return null;
  }

  function parse(input) {
    let view;
    try {
      if (input instanceof ArrayBuffer) view = new DataView(input);
      else if (ArrayBuffer.isView(input)) view = new DataView(input.buffer, input.byteOffset, input.byteLength);
      else return null;
      if (view.byteLength < 12) return null;
      let tags = null;
      const b0 = view.getUint8(0);
      const b1 = view.getUint8(1);
      if (b0 === 0xFF && b1 === 0xD8) {
        tags = parseJpeg(view);
      } else if (b0 === 0x89 && view.getUint32(1, false) === 0x504E470D) { // PNG signature
        tags = parsePng(view);
      } else if (view.getUint32(0, false) === 0x52494646 && view.getUint32(8, false) === 0x57454250) { // RIFF....WEBP
        tags = parseWebp(view);
      }
      return tags ? extractMetadata(tags) : null;
    } catch (err) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Metadata extraction
  // ---------------------------------------------------------------------------

  function gpsCoordinate(value, ref) {
    if (value === undefined || value === null) return NaN;
    const list = Array.isArray(value) ? value : [value];
    if (!list.length) return NaN;
    const deg = rationalNumber(list[0]);
    const min = list.length > 1 ? rationalNumber(list[1]) : 0;
    const sec = list.length > 2 ? rationalNumber(list[2]) : 0;
    if (!(deg >= 0) || !(min >= 0) || !(sec >= 0)) return NaN;
    let coord = deg + min / 60 + sec / 3600;
    const hemisphere = cleanString(ref).toUpperCase().charAt(0);
    if (hemisphere === 'S' || hemisphere === 'W') coord = -coord;
    return coord;
  }

  function extractMetadata(tags) {
    if (!tags) return null;
    const meta = {};

    meta.make = cleanString(tags[0x010F]);
    meta.model = cleanString(tags[0x0110]);
    meta.software = cleanString(tags[0x0131]);
    meta.orientation = firstNumber(tags[0x0112]);

    // GPS position (only when the camera or phone recorded a real fix)
    let latitude = null;
    let longitude = null;
    if (tags.gps) {
      const lat = gpsCoordinate(tags.gps[0x0002], tags.gps[0x0001]);
      const lon = gpsCoordinate(tags.gps[0x0004], tags.gps[0x0003]);
      if (isFiniteNumber(lat) && isFiniteNumber(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
        && !(Math.abs(lat) < 1e-6 && Math.abs(lon) < 1e-6)) {
        latitude = Math.round(lat * 1e6) / 1e6;
        longitude = Math.round(lon * 1e6) / 1e6;
      }
    }
    meta.latitude = latitude;
    meta.longitude = longitude;

    // Exposure time (fall back to APEX shutter speed value)
    let exposure = firstRational(tags[0x829A]);
    if (!isPositive(exposure)) {
      const apex = firstRational(tags[0x9201]);
      if (isFiniteNumber(apex)) exposure = Math.pow(2, -apex);
    }
    meta.exposureTime = isPositive(exposure) && exposure < 86400 ? exposure : null;

    // Aperture (fall back to APEX aperture value)
    let fNumber = firstRational(tags[0x829D]);
    if (!isPositive(fNumber)) {
      const apex = firstRational(tags[0x9202]);
      if (isFiniteNumber(apex)) fNumber = Math.pow(2, apex / 2);
    }
    meta.fNumber = isPositive(fNumber) && fNumber < 200 ? fNumber : null;

    let iso = firstNumber(tags[0x8827]);
    if (!isPositive(iso)) iso = firstNumber(tags[0x8833]);
    if (!isPositive(iso)) iso = firstNumber(tags[0x8832]);
    meta.iso = isPositive(iso) ? iso : null;

    const focal = firstRational(tags[0x920A]);
    meta.focalLength = isPositive(focal) ? focal : null;

    const focal35 = firstNumber(tags[0xA405]);
    meta.focalLength35 = isPositive(focal35) ? focal35 : null;

    meta.dateTimeOriginal =
      cleanString(tags[0x9003]) || cleanString(tags[0x9004]) || cleanString(tags[0x0132]);

    meta.lensModel = cleanString(tags[0xA434]);
    meta.lensMake = cleanString(tags[0xA433]);
    const lensSpec = tags[0xA432];
    if (Array.isArray(lensSpec) && lensSpec.length >= 4) {
      const values = lensSpec.map((v) => rationalNumber(v));
      if (values.every((v) => isFiniteNumber(v))) meta.lensSpecification = values;
    }

    meta.exifImageWidth = firstNumber(tags[0xA002]);
    meta.exifImageHeight = firstNumber(tags[0xA003]);
    meta.focalPlaneXResolution = firstRational(tags[0xA20E]);
    meta.focalPlaneResolutionUnit = firstNumber(tags[0xA210]);
    meta.bodySerialNumber = cleanString(tags[0xA431]);

    return meta;
  }

  // ---------------------------------------------------------------------------
  // Camera / lens naming
  // ---------------------------------------------------------------------------

  const SONY_MODELS = {
    'ILCE-7': 'a7',
    'ILCE-7M2': 'a7 II',
    'ILCE-7M3': 'a7 III',
    'ILCE-7M4': 'a7 IV',
    'ILCE-7C': 'a7C',
    'ILCE-7CM2': 'a7C II',
    'ILCE-7CR': 'a7CR',
    'ILCE-7R': 'a7R',
    'ILCE-7RM2': 'a7R II',
    'ILCE-7RM3': 'a7R III',
    'ILCE-7RM4': 'a7R IV',
    'ILCE-7RM4A': 'a7R IVA',
    'ILCE-7RM5': 'a7R V',
    'ILCE-7S': 'a7S',
    'ILCE-7SM2': 'a7S II',
    'ILCE-7SM3': 'a7S III',
    'ILCE-9': 'a9',
    'ILCE-9M2': 'a9 II',
    'ILCE-9M3': 'a9 III',
    'ILCE-1': 'a1',
    'ILCE-1M2': 'a1 II',
    'ILCE-6700': 'a6700',
    'ILCE-6600': 'a6600',
    'ILCE-6500': 'a6500',
    'ILCE-6400': 'a6400',
    'ILCE-6300': 'a6300',
    'ILCE-6100': 'a6100',
    'ILCE-6000': 'a6000',
    'ILCE-5100': 'a5100',
    'ILCE-5000': 'a5000',
    'ILCE-3000': 'a3000',
    'ILCE-ZV-E10': 'ZV-E10',
    'ILCE-ZVE10M2': 'ZV-E10 II',
    'ILCE-ZV-E10M2': 'ZV-E10 II',
    'ILCE-ZV-1': 'ZV-1',
    'ILCE-ZV1': 'ZV-1',
    'ILCE-ZV-1M2': 'ZV-1 II',
    'ILCE-ZV1M2': 'ZV-1 II'
  };

  const NIKON_MODELS = {
    'Z 6_2': 'Z 6II',
    'Z 7_2': 'Z 7II',
    'Z 6_3': 'Z 6III',
    'Z 5_2': 'Z 5II'
  };

  function cleanMake(raw) {
    const make = cleanString(raw);
    if (!make) return '';
    if (/^om (digital|system)/i.test(make)) return 'OM SYSTEM';
    if (/^sony/i.test(make)) return 'SONY';
    if (/^nikon/i.test(make)) return 'NIKON';
    if (/^fujifilm/i.test(make)) return 'FUJIFILM';
    if (/^canon/i.test(make)) return 'Canon';
    if (/^olympus/i.test(make)) return 'OLYMPUS';
    if (/^panasonic/i.test(make)) return 'Panasonic';
    if (/^leica/i.test(make)) return 'Leica';
    if (/^apple/i.test(make)) return 'Apple';
    if (/^samsung/i.test(make)) return 'SAMSUNG';
    if (/^google/i.test(make)) return 'Google';
    if (/^dji/i.test(make)) return 'DJI';
    if (/^hasselblad/i.test(make)) return 'Hasselblad';
    if (/^pentax/i.test(make)) return 'PENTAX';
    if (/^ricoh/i.test(make)) return 'RICOH';
    if (/^sigma/i.test(make)) return 'SIGMA';
    if (/^gopro/i.test(make)) return 'GoPro';
    return make;
  }

  function identifyCamera(makeRaw, modelRaw) {
    const brand = cleanMake(makeRaw);
    let model = cleanString(modelRaw).replace(/^["']|["']$/g, '');
    if (!brand && !model) return { key: '', model: '', camera: '' };

    if (brand === 'Apple') {
      const text = model || 'iPhone';
      return { key: 'apple', model: text, camera: text };
    }

    const strip = (prefix) => {
      const pattern = new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+', 'i');
      model = model.replace(pattern, '');
    };

    let key = '';
    let label = brand;

    if (brand === 'SONY') {
      key = 'sony';
      const code = model.toUpperCase().replace(/^SONY\s+/, '');
      if (SONY_MODELS[code]) model = SONY_MODELS[code];
      else strip('SONY');
    } else if (brand === 'NIKON') {
      key = 'nikon';
      const code = model.toUpperCase().replace(/^NIKON\s+/, '');
      if (NIKON_MODELS[code]) model = NIKON_MODELS[code];
      else strip('NIKON');
    } else if (brand === 'Canon') {
      key = 'canon';
      strip('Canon');
      const roman = ['', '', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
      model = model.replace(/^(EOS\s+(?:R\d*|R))\s*m(\d)$/i, (m, base, n) => `${base} Mark ${roman[Number(n)] || n}`);
    } else if (brand === 'OM SYSTEM') {
      key = 'omsystem';
      strip('OM SYSTEM');
      strip('OM Digital Solutions');
    } else if (brand === 'OLYMPUS') {
      key = 'olympus';
      strip('OLYMPUS');
    } else if (brand === 'FUJIFILM') {
      key = 'fujifilm';
      strip('FUJIFILM');
    } else if (brand === 'Panasonic') {
      key = 'panasonic';
      strip('Panasonic');
    } else if (brand === 'Leica') {
      key = 'leica';
      strip('LEICA CAMERA AG');
      strip('LEICA');
      strip('Leica');
    } else if (brand === 'SAMSUNG') {
      key = 'samsung';
      strip('SAMSUNG');
    } else if (brand === 'Google') {
      key = 'google';
      strip('Google');
    } else if (brand === 'DJI') {
      key = 'dji';
      strip('DJI');
    } else if (brand === 'Hasselblad') {
      key = 'hasselblad';
      strip('Hasselblad');
    } else if (brand === 'PENTAX') {
      key = 'pentax';
      strip('PENTAX');
    } else if (brand === 'RICOH') {
      if (/^PENTAX\b/i.test(model)) {
        key = 'pentax';
        label = 'PENTAX';
        strip('PENTAX');
      } else {
        key = 'ricoh';
        strip('RICOH IMAGING COMPANY, LTD.');
        strip('RICOH IMAGING');
        strip('RICOH');
      }
    } else if (brand === 'SIGMA') {
      key = 'sigma';
      strip('SIGMA');
    } else if (brand === 'GoPro') {
      key = 'gopro';
      strip('GoPro');
    } else if (brand) {
      strip(brand);
    }

    if (!key) {
      if (!brand) return { key: '', model: model, camera: model };
      return { key: '', model: model, camera: model ? brand + ' ' + model : brand };
    }
    return { key: key, model: model, camera: model ? label + ' ' + model : label };
  }

  function normalizeCamera(makeRaw, modelRaw) {
    return identifyCamera(makeRaw, modelRaw).camera;
  }

  function iphoneModelFromLens(raw) {
    const lens = cleanString(raw).replace(/^["']|["']$/g, '');
    const match = /^(iPhone(?:\s+[A-Za-z0-9]+)*(?:\s*\([^)]*\))?)\s+(?:back|front|rear)\b/i.exec(lens);
    return match ? match[1] : '';
  }

  function isGenericCameraModel(model) {
    const m = cleanString(model);
    if (!m) return true;
    if (/^iPhone/i.test(m)) return false;
    return /^(?:dual|triple|single|quad|back|front|rear|wide|ultra[\s-]*wide|telephoto|main|true\s*depth)?\s*camera(s)?$/i.test(m);
  }

  function cleanLens(raw, makeRaw) {
    let lens = cleanString(raw).replace(/^["']|["']$/g, '');
    if (!lens) return '';
    if (/^[-–—\s.?]+$/.test(lens)) return '';
    if (/^(unknown|undefined|null|n\/a|none|built-in|built in)$/i.test(lens)) return '';

    // iPhone lens names are long ("iPhone 15 Pro back triple camera 6.765mm f/1.78").
    // Name the actual lens, not the camera array, so "Dual camera" never reads
    // like the phone model.
    if (/^iPhone/i.test(lens) && /camera/i.test(lens)) {
      const front = /\bfront\b|truedepth/i.test(lens);
      const ultra = /ultra[\s-]*wide/i.test(lens);
      const tele = /telephoto/i.test(lens);
      const spec = lens.match(/(\d+(?:\.\d+)?mm f\/\d+(?:\.\d+)?)/i);
      let label = front ? 'Front camera' : ultra ? 'Ultra Wide camera' : tele ? 'Telephoto camera' : 'Main camera';
      if (spec) label += ' · ' + spec[1];
      return label;
    }
    return lens;
  }

  function lensFromSpec(spec) {
    if (!Array.isArray(spec) || spec.length < 4) return '';
    const f1 = spec[0];
    const f2 = spec[1];
    const a1 = spec[2];
    const a2 = spec[3];
    if (!(f1 > 0) || !(a1 > 0)) return '';
    const n = (v) => String(Math.round(v * 10) / 10);
    const focal = Math.abs(f2 - f1) < 0.01 ? `${n(f1)}mm` : `${n(f1)}-${n(f2)}mm`;
    const aperture = Math.abs(a2 - a1) < 0.01 ? `f/${n(a1)}` : `f/${n(a1)}-${n(a2)}`;
    return `${focal} ${aperture}`;
  }

  // ---------------------------------------------------------------------------
  // 35mm-equivalent focal length
  // ---------------------------------------------------------------------------

  function sensorWidthFor(makeRaw, modelRaw) {
    const brand = cleanMake(makeRaw).toUpperCase();
    let model = cleanString(modelRaw).toUpperCase();
    if (!brand && !model) return 0;
    if (brand) {
      model = model.replace(new RegExp('^' + brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+'), '');
    }
    const m = model;

    if (brand === 'OLYMPUS' || brand === 'OM SYSTEM') return 17.3;

    if (brand === 'PANASONIC') {
      if (/^DC-S/.test(m)) return 36;
      if (/^DC-(G|GH|GX|GM)/.test(m)) return 17.3;
      return 0;
    }

    if (brand === 'SONY') {
      if (/^ILCE-(7|9|1)(\b|M|C|R|S)/.test(m)) return 36;
      if (/^ILCE-(ZVE|ZV-E)/.test(m)) return 23.5;
      if (/^ILCE-\d{4}/.test(m)) return 23.5;
      if (/^ZV-E10/.test(m)) return 23.5;
      if (/^(ZV-1|RX100|RX10|RX0)/.test(m)) return 13.2;
      return 0;
    }

    if (brand === 'CANON') {
      if (/^EOS RP\b/.test(m)) return 36;
      if (/^EOS R(\s|$)/.test(m)) return 36;
      const rSeries = /^EOS R(\d+)/.exec(m);
      if (rSeries) {
        const n = parseInt(rSeries[1], 10);
        if ([1, 3, 5, 6, 8].indexOf(n) !== -1) return 36;
        if ([7, 10, 50, 100, 200].indexOf(n) !== -1) return 22.3;
      }
      if (/^(EOS )?(5D|6D)/.test(m)) return 36;
      if (/^EOS (M|Rebel|D\d+|\d+D)/.test(m)) return 22.3;
      return 0;
    }

    if (brand === 'NIKON') {
      if (/^Z\s?(5|6|7|8|9|F)(?!\d)/.test(m)) return 36;
      if (/^Z\s?(30|50|FC)(?!\d)/.test(m)) return 23.5;
      if (/^(D850|D810|D800|D780|D750|D700|D610|D600|D5|D6|D4|D3|DF)\b/.test(m)) return 36;
      if (/^(D500|D7500|D7200|D7100|D7000|D5600|D5500|D5300|D5200|D5100|D3500|D3400|D3300|D3200|D3100|D300|D300S|D90|D60)\b/.test(m)) return 23.5;
      if (/^1\s/.test(m)) return 13.2;
      return 0;
    }

    if (brand === 'FUJIFILM') {
      if (/^GFX/.test(m)) return 43.8;
      if (/^X/.test(m)) return 23.5;
      return 0;
    }

    if (brand === 'LEICA') {
      if (/^(Q|SL)/.test(m)) return 36;
      if (/^(CL|T|TL2|X)/.test(m)) return 23.5;
      return 0;
    }

    if (brand === 'PENTAX') {
      if (/^K-1/.test(m)) return 36;
      if (/^K-/.test(m)) return 23.5;
      return 0;
    }

    if (brand === 'HASSELBLAD') {
      if (/^X1D|^X2D/.test(m)) return 43.8;
      return 0;
    }

    if (brand === 'SIGMA') {
      if (/^FP/.test(m)) return 36;
      return 0;
    }

    if (brand === 'SAMSUNG') {
      if (/^NX/.test(m)) return 23.5;
      return 0;
    }

    return 0;
  }

  function computeFocal35(meta, pixelWidth) {
    if (!meta) return null;
    if (isPositive(meta.focalLength35) && meta.focalLength35 < 2000) {
      return meta.focalLength35;
    }
    const focal = meta.focalLength;
    if (!isPositive(focal)) return null;

    // 1. From focal-plane resolution: sensor width (mm) = image width / pixels per mm.
    const unit = meta.focalPlaneResolutionUnit;
    const unitMm = unit === 2 ? 25.4 : unit === 3 ? 10 : unit === 4 ? 1 : unit === 5 ? 0.001 : 0;
    const imageWidth = isPositive(meta.exifImageWidth) ? meta.exifImageWidth : pixelWidth;
    const resolution = meta.focalPlaneXResolution;
    if (imageWidth > 0 && resolution > 0 && unitMm) {
      const pixelsPerMm = resolution / unitMm;
      const sensorWidthMm = imageWidth / pixelsPerMm;
      if (sensorWidthMm > 3 && sensorWidthMm < 100) {
        const crop = 36 / sensorWidthMm;
        const equivalent = focal * crop;
        if (equivalent > focal * 0.5 && equivalent < focal * 15) return equivalent;
      }
    }

    // 2. Fall back to a sensor-size lookup for well-known camera families.
    const sensorWidth = sensorWidthFor(meta.make, meta.model);
    if (sensorWidth) return focal * 36 / sensorWidth;

    return null;
  }

  // ---------------------------------------------------------------------------
  // Display formatting
  // ---------------------------------------------------------------------------

  function fmtFocal(mm) {
    if (!isPositive(mm)) return '';
    const value = mm >= 10 ? Math.round(mm) : Math.round(mm * 10) / 10;
    return String(value) + 'mm';
  }

  function fmtAperture(f) {
    if (!isPositive(f)) return '';
    const value = f < 1 ? Math.round(f * 100) / 100 : Math.round(f * 10) / 10;
    return 'f/' + String(value);
  }

  function fmtShutter(seconds) {
    if (!isPositive(seconds)) return '';
    if (seconds >= 1) {
      const value = Math.round(seconds * 10) / 10;
      return (Number.isInteger(value) ? String(value) : value.toFixed(1)) + 's';
    }
    const inverse = 1 / seconds;
    const rounded = Math.round(inverse);
    if (rounded >= 2 && Math.abs(inverse - rounded) <= 0.03 * inverse) {
      return '1/' + rounded + 's';
    }
    return String(Math.round(seconds * 100) / 100) + 's';
  }

  function fmtISO(iso) {
    if (!isPositive(iso)) return '';
    return 'ISO' + Math.round(iso);
  }

  function parseExifDate(raw) {
    const match = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(raw || '');
    if (!match) return null;
    const year = Number(match[1]);
    const date = new Date(year, Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6] || 0));
    if (!isFinite(date.getTime()) || year < 1900) return null;
    return date;
  }

  function formatDateShort(raw) {
    const date = (raw instanceof Date) ? raw : parseExifDate(raw);
    if (!date) return '';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatDateTime(raw) {
    const date = (raw instanceof Date) ? raw : parseExifDate(raw);
    if (!date) return '';
    return date.toLocaleString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
    });
  }

  function summarize(meta, pixelWidth) {
    if (!meta) return null;
    // iPhone lens names start with the phone model ("iPhone 16 back dual wide
    // camera 5.96mm f/1.6"). Some exports and edited photos drop Make/Model or
    // leave a generic "Dual camera"; the lens name still identifies the iPhone.
    const lensRaw = cleanString(meta.lensModel);
    const inferredModel = iphoneModelFromLens(lensRaw);
    let makeRaw = meta.make;
    let modelRaw = meta.model;
    const brand = cleanMake(meta.make);
    if (!brand && /^iPhone/i.test(cleanString(meta.model))) {
      makeRaw = 'Apple';
    } else if (inferredModel && (!brand || brand === 'Apple') && isGenericCameraModel(meta.model)) {
      makeRaw = 'Apple';
      modelRaw = inferredModel;
    }
    const identity = identifyCamera(makeRaw, modelRaw);
    const camera = identity.camera;
    const lens = cleanLens(meta.lensModel, meta.make) || lensFromSpec(meta.lensSpecification);
    const hasGps = isFiniteNumber(meta.latitude) && isFiniteNumber(meta.longitude);
    const latitude = hasGps ? meta.latitude : null;
    const longitude = hasGps ? meta.longitude : null;

    const focal = isPositive(meta.focalLength) ? meta.focalLength : null;
    let focal35 = computeFocal35(meta, pixelWidth);
    if (!isPositive(focal35) || focal35 > 5000) focal35 = null;

    const focalText = fmtFocal(focal);
    const focal35Text = fmtFocal(focal35);
    const focal35Differs = !!(focal && focal35 && Math.abs(focal35 - focal) / focal > 0.03);

    const apertureText = fmtAperture(meta.fNumber);
    const shutterText = fmtShutter(meta.exposureTime);
    const isoText = fmtISO(meta.iso);

    const date = parseExifDate(meta.dateTimeOriginal);
    const dateText = date ? formatDateShort(date) : '';
    const dateTimeText = date ? formatDateTime(date) : '';
    const pad2 = (n) => (n < 10 ? '0' : '') + n;
    const dateCode = date ? pad2(date.getFullYear() % 100) + ' ' + pad2(date.getMonth() + 1) + ' ' + pad2(date.getDate()) : '';
    const dateUpper = date ? formatDateShort(date).toUpperCase() : '';
    const dateDot = date ? pad2(date.getDate()) + '.' + pad2(date.getMonth() + 1) + '.' + date.getFullYear() : '';

    if (!camera && !lens && !focalText && !apertureText && !shutterText && !isoText && !dateText && !hasGps) {
      return null;
    }

    return {
      camera,
      brandKey: identity.key,
      model: identity.model,
      latitude,
      longitude,
      lens,
      focal,
      focal35,
      focalText,
      focal35Text,
      focal35Differs,
      apertureText,
      shutterText,
      isoText,
      dateText,
      dateTimeText,
      dateCode,
      dateUpper,
      dateDot
    };
  }

  // ---------------------------------------------------------------------------
  // Tiny EXIF writer (used by the built-in sample photo)
  // ---------------------------------------------------------------------------

  function buildTiff(spec) {
    const encoder = new TextEncoder();

    function asciiEntry(tag, value) {
      if (value === undefined || value === null || value === '') return null;
      const raw = encoder.encode(String(value));
      const bytes = new Uint8Array(raw.length + 1);
      bytes.set(raw);
      return { tag, type: 2, count: bytes.length, bytes };
    }

    function shortEntry(tag, values) {
      const list = Array.isArray(values) ? values : [values];
      const bytes = new Uint8Array(list.length * 2);
      const dv = new DataView(bytes.buffer);
      list.forEach((v, i) => dv.setUint16(i * 2, v & 0xFFFF, true));
      return { tag, type: 3, count: list.length, bytes };
    }

    function longEntry(tag, values) {
      const list = Array.isArray(values) ? values : [values];
      const bytes = new Uint8Array(list.length * 4);
      const dv = new DataView(bytes.buffer);
      list.forEach((v, i) => dv.setUint32(i * 4, v >>> 0, true));
      return { tag, type: 4, count: list.length, bytes };
    }

    function rationalEntry(tag, pairs) {
      const list = Array.isArray(pairs[0]) ? pairs : [pairs];
      const bytes = new Uint8Array(list.length * 8);
      const dv = new DataView(bytes.buffer);
      const ints = (p) => {
        let n = p[0];
        let d = p[1];
        if (!Number.isInteger(n) || !Number.isInteger(d)) {
          n = Math.round(n * 100);
          d = Math.round(d * 100);
        }
        return [n, d];
      };
      list.forEach((p, i) => {
        const pair = ints(p);
        dv.setUint32(i * 8, pair[0], true);
        dv.setUint32(i * 8 + 4, pair[1], true);
      });
      return { tag, type: 5, count: list.length, bytes };
    }

    const ifd0 = [];
    const exif = [];
    const add = (list, entry) => { if (entry) list.push(entry); };

    add(ifd0, asciiEntry(0x010F, spec.make));
    add(ifd0, asciiEntry(0x0110, spec.model));
    add(ifd0, shortEntry(0x0112, 1)); // Orientation: normal
    add(ifd0, asciiEntry(0x0132, spec.dateTimeOriginal || spec.dateTime));
    add(ifd0, asciiEntry(0x0131, spec.software));

    add(exif, spec.exposureTime ? rationalEntry(0x829A, spec.exposureTime) : null);
    add(exif, spec.fNumber ? rationalEntry(0x829D, spec.fNumber) : null);
    add(exif, spec.iso ? shortEntry(0x8827, Math.round(spec.iso)) : null);
    add(exif, asciiEntry(0x9003, spec.dateTimeOriginal || spec.dateTime));
    add(exif, spec.focalLength ? rationalEntry(0x920A, spec.focalLength) : null);
    add(exif, spec.exifImageWidth ? longEntry(0xA002, spec.exifImageWidth) : null);
    add(exif, spec.exifImageHeight ? longEntry(0xA003, spec.exifImageHeight) : null);
    add(exif, spec.focalLength35 ? shortEntry(0xA405, Math.round(spec.focalLength35)) : null);
    add(exif, spec.lensSpecification ? rationalEntry(0xA432, spec.lensSpecification) : null);
    add(exif, asciiEntry(0xA433, spec.lensMake));
    add(exif, asciiEntry(0xA434, spec.lensModel));

    if (!exif.length) return null;

    const gps = [];
    const hasGpsInput = spec.latitude !== undefined && spec.latitude !== null
      && spec.longitude !== undefined && spec.longitude !== null;
    const lat = hasGpsInput ? Number(spec.latitude) : NaN;
    const lon = hasGpsInput ? Number(spec.longitude) : NaN;
    if (isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      const toDms = (value) => {
        const abs = Math.abs(value);
        const deg = Math.floor(abs);
        const minFloat = (abs - deg) * 60;
        const min = Math.floor(minFloat);
        const sec = Math.round((minFloat - min) * 60 * 10000);
        return [[deg, 1], [min, 1], [sec, 10000]];
      };
      gps.push({ tag: 0x0000, type: 1, count: 4, bytes: new Uint8Array([2, 3, 0, 0]) }); // GPSVersionID
      gps.push(asciiEntry(0x0001, lat < 0 ? 'S' : 'N'));
      gps.push(rationalEntry(0x0002, toDms(lat)));
      gps.push(asciiEntry(0x0003, lon < 0 ? 'W' : 'E'));
      gps.push(rationalEntry(0x0004, toDms(lon)));
    }

    const pointerEntry = { tag: 0x8769, type: 4, count: 1, bytes: new Uint8Array(4) };
    ifd0.push(pointerEntry);
    const gpsPointerEntry = { tag: 0x8825, type: 4, count: 1, bytes: new Uint8Array(4) };
    if (gps.length) ifd0.push(gpsPointerEntry);

    function layout(entries, start) {
      const tableSize = 2 + entries.length * 12 + 4;
      let cursor = start + tableSize;
      const placed = entries.map((entry) => {
        if (entry.bytes.length <= 4) return { entry, offset: null };
        if (cursor % 2) cursor++;
        const offset = cursor;
        cursor += entry.bytes.length;
        if (cursor % 2) cursor++;
        return { entry, offset };
      });
      return { placed, end: cursor };
    }

    const ifd0Layout = layout(ifd0, 8);
    const exifOffset = ifd0Layout.end;
    new DataView(pointerEntry.bytes.buffer).setUint32(0, exifOffset, true);
    const exifLayout = layout(exif, exifOffset);

    let gpsLayout = null;
    let gpsOffset = 0;
    if (gps.length) {
      gpsOffset = exifLayout.end;
      new DataView(gpsPointerEntry.bytes.buffer).setUint32(0, gpsOffset, true);
      gpsLayout = layout(gps, gpsOffset);
    }

    const out = new Uint8Array(gpsLayout ? gpsLayout.end : exifLayout.end);
    const dv = new DataView(out.buffer);
    out[0] = 0x49; out[1] = 0x49; // "II" little-endian
    dv.setUint16(2, 42, true);
    dv.setUint32(4, 8, true);

    function writeIfd(result, start) {
      dv.setUint16(start, result.placed.length, true);
      result.placed.forEach((item, i) => {
        const at = start + 2 + i * 12;
        dv.setUint16(at, item.entry.tag, true);
        dv.setUint16(at + 2, item.entry.type, true);
        dv.setUint32(at + 4, item.entry.count, true);
        if (item.offset === null) {
          out.set(item.entry.bytes, at + 8);
        } else {
          dv.setUint32(at + 8, item.offset, true);
          out.set(item.entry.bytes, item.offset);
        }
      });
      dv.setUint32(start + 2 + result.placed.length * 12, 0, true);
    }

    writeIfd(ifd0Layout, 8);
    writeIfd(exifLayout, exifOffset);
    if (gpsLayout) writeIfd(gpsLayout, gpsOffset);
    return out;
  }

  function injectExif(jpegBytes, spec) {
    if (!jpegBytes || jpegBytes.length < 4) return jpegBytes;
    if (jpegBytes[0] !== 0xFF || jpegBytes[1] !== 0xD8) return jpegBytes;
    const tiff = buildTiff(spec);
    if (!tiff || tiff.length > 65527) return jpegBytes;
    const segmentLength = 2 + 6 + tiff.length;
    // SOI (2) + APP1 marker (2) + length field + "Exif\0\0" + TIFF + rest of the JPEG
    const out = new Uint8Array(2 + 2 + segmentLength + (jpegBytes.length - 2));
    let o = 0;
    out[o++] = 0xFF; out[o++] = 0xD8; // SOI
    out[o++] = 0xFF; out[o++] = 0xE1; // APP1
    out[o++] = (segmentLength >> 8) & 0xFF;
    out[o++] = segmentLength & 0xFF;
    out.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], o); // "Exif\0\0"
    o += 6;
    out.set(tiff, o);
    o += tiff.length;
    out.set(jpegBytes.subarray(2), o);
    return out;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  const api = {
    parse,
    summarize,
    injectExif,
    computeFocal35,
    normalizeCamera,
    identifyCamera,
    cleanLens,
    sensorWidthFor,
    formatDateShort,
    formatDateTime
  };

  root.ExifCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
