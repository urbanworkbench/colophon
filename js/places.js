/*
 * Colophon — offline place lookup for the Location caption option.
 *
 * The places index (js/places-data.js, generated from GeoNames) is loaded on
 * first use and read locally, so the photo's coordinates never leave the
 * browser. A town or city within 50 km is used when there is one (inside a
 * 6 km cluster the most populous place wins, so a city is not replaced by one
 * of its neighbourhoods); otherwise the nearest regional centroid is used,
 * giving a town or region rather than a precise position.
 */
(function (root) {
  'use strict';

  const CITY_KM = 50;
  const CLUSTER_KM = 6;
  const EARTH_RADIUS_KM = 6371;
  const SCRIPT_SRC = 'js/places-data.js';

  let index = null;
  let loading = null;
  let displayNames = null;

  function rad(deg) {
    return deg * Math.PI / 180;
  }

  function parseCoord(value) {
    const n = parseInt(value, 36);
    return isFinite(n) ? n / 1e5 : NaN;
  }

  function buildIndex(data) {
    const regions = [];
    String(data.regions || '').split(';').forEach((token) => {
      if (!token) return;
      const p = token.split('|');
      if (p.length < 4) return;
      const lat = parseCoord(p[2]);
      const lon = parseCoord(p[3]);
      if (!isFinite(lat) || !isFinite(lon)) return;
      regions.push({ name: p[0], cc: p[1], lat: lat, lon: lon });
    });

    const cities = [];
    String(data.cities || '').split(';').forEach((token) => {
      if (!token) return;
      const p = token.split('|');
      if (p.length < 5) return;
      const lat = parseCoord(p[1]);
      const lon = parseCoord(p[2]);
      if (!isFinite(lat) || !isFinite(lon)) return;
      const region = parseInt(p[3], 10) || 0;
      const rank = parseInt(p[4], 36);
      cities.push({
        name: p[0],
        lat: lat,
        lon: lon,
        region: region,
        rank: isFinite(rank) ? rank : 1e9,
        cc: region > 0 ? '' : (p[5] || '')
      });
    });

    return { cities: cities, regions: regions, countries: data.countries || {} };
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (typeof document === 'undefined') {
        reject(new Error('The offline places data is not available here.'));
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        if (script.parentNode) script.parentNode.removeChild(script);
        reject(new Error('The offline places data could not be loaded.'));
      };
      document.head.appendChild(script);
    });
  }

  // Resolves with the parsed index, loading js/places-data.js on first call.
  function ready() {
    if (index) return Promise.resolve(index);
    if (root.PlacesData) {
      index = buildIndex(root.PlacesData);
      return Promise.resolve(index);
    }
    if (loading) return loading;
    loading = loadScript(SCRIPT_SRC).then(() => {
      if (!root.PlacesData) throw new Error('The offline places data is missing.');
      index = buildIndex(root.PlacesData);
      return index;
    }).catch((err) => {
      loading = null;
      throw err;
    });
    return loading;
  }

  function countryName(idx, code) {
    if (!code) return '';
    try {
      if (!displayNames && typeof Intl !== 'undefined' && Intl.DisplayNames) {
        displayNames = new Intl.DisplayNames(['en'], { type: 'region' });
      }
      if (displayNames) {
        const name = displayNames.of(code);
        if (name && name !== code) return name;
      }
    } catch (err) {
      // Fall back to the bundled English names.
    }
    return idx.countries[code] || code;
  }

  function dedupe(parts) {
    const out = [];
    const keys = [];
    parts.forEach((part) => {
      const text = (part || '').trim();
      if (!text) return;
      let key = text.toLowerCase();
      try {
        key = key.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      } catch (err) {
        // Keep the plain lower-cased key when String.prototype.normalize is unavailable.
      }
      if (keys.indexOf(key) !== -1) return;
      keys.push(key);
      out.push(text);
    });
    return out;
  }

  function cityLabel(idx, city) {
    const parts = [city.name];
    if (city.region > 0 && idx.regions[city.region - 1]) {
      const region = idx.regions[city.region - 1];
      parts.push(region.name);
      parts.push(countryName(idx, region.cc));
    } else {
      parts.push(countryName(idx, city.cc));
    }
    return dedupe(parts).join(', ');
  }

  function regionLabel(idx, region) {
    return dedupe([region.name, countryName(idx, region.cc)]).join(', ');
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const dLat = rad(lat2 - lat1);
    const dLon = rad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // Nearest place overall, but within a small cluster prefer the most populous
  // one so that city districts do not mask the city itself.
  function findCity(idx, lat, lon) {
    const cities = idx.cities;
    const cosLat = Math.cos(rad(lat));
    let nearest = null;
    let nearestD2 = Infinity;
    let closeBest = null;
    let closeBestRank = Infinity;
    let closeBestD2 = Infinity;

    for (let i = 0; i < cities.length; i++) {
      const city = cities[i];
      const dy = (city.lat - lat) * 111.32;
      let dLon = city.lon - lon;
      if (dLon > 180) dLon -= 360;
      else if (dLon < -180) dLon += 360;
      const dx = dLon * 111.32 * cosLat;
      const d2 = dx * dx + dy * dy;

      if (d2 < nearestD2) {
        nearestD2 = d2;
        nearest = city;
      }
      if (d2 <= CLUSTER_KM * CLUSTER_KM) {
        if (city.rank < closeBestRank || (city.rank === closeBestRank && d2 < closeBestD2)) {
          closeBest = city;
          closeBestRank = city.rank;
          closeBestD2 = d2;
        }
      }
    }
    return closeBest || nearest;
  }

  function nearestRegion(idx, lat, lon) {
    let best = null;
    let bestKm = Infinity;
    for (let i = 0; i < idx.regions.length; i++) {
      const region = idx.regions[i];
      const km = haversineKm(lat, lon, region.lat, region.lon);
      if (km < bestKm) {
        bestKm = km;
        best = region;
      }
    }
    return best;
  }

  function labelAt(idx, lat, lon) {
    const city = findCity(idx, lat, lon);
    if (city && haversineKm(lat, lon, city.lat, city.lon) <= CITY_KM) {
      return cityLabel(idx, city);
    }
    const region = nearestRegion(idx, lat, lon);
    if (region) return regionLabel(idx, region);
    if (city) return cityLabel(idx, city);
    return '';
  }

  // Resolves with a generalised place label such as "Banff, Alberta, Canada"
  // or "Alberta, Canada", or an empty string when the coordinates are invalid.
  function locate(lat, lon) {
    if (typeof lat !== 'number' || typeof lon !== 'number' || !isFinite(lat) || !isFinite(lon)
      || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return Promise.resolve('');
    }
    return ready().then((idx) => labelAt(idx, lat, lon));
  }

  const api = { locate, ready };
  root.WallPlaces = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
