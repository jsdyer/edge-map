// Pure functions for Edge Map. No DOM or network access here.

const FIELDS = ['fl', 'h', 'ip', 'ts', 'visit_scheme', 'uag', 'colo', 'sliver', 'http', 'loc', 'tls', 'sni', 'warp', 'gateway', 'rbi', 'kex'];

export function parseTrace(text) {
  const result = {};
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at < 1) continue;
    const key = line.slice(0, at).trim();
    if (FIELDS.includes(key)) result[key] = line.slice(at + 1).trim();
  }
  if (!/^[A-Z]{3}$/.test(result.colo ?? '')) throw new Error('Not a Cloudflare trace response');
  return result;
}

export function ipVersion(ip) {
  if (!ip) return null;
  return ip.includes(':') ? 6 : 4;
}

export function maskIp(ip) {
  if (!ip) return '';
  return 'Hidden';
}

export function describe(trace, colos, home) {
  const colo = colos?.[trace.colo] ?? null;
  const country = colo?.country ?? null;
  return {
    colo: trace.colo,
    city: colo?.city ?? null,
    country,
    lat: colo?.lat ?? null,
    lon: colo?.lon ?? null,
    known: Boolean(colo),
    visitorCountry: trace.loc ?? null,
    inHome: country == null ? null : country === home,
    // Cloudflare geolocates the visitor IP to home; this does not locate the person.
    detour: trace.loc === home && country != null && country !== home,
    version: ipVersion(trace.ip),
    http: trace.http ?? null,
    tls: trace.tls ?? null,
    warp: trace.warp ?? null,
    gateway: trace.gateway ?? null,
    kex: trace.kex ?? null,
  };
}

export function headline(results, home) {
  const ok = results.filter(r => r.description);
  if (!ok.length) return null;
  const colos = [...new Set(ok.map(r => r.description.colo))];
  const detours = ok.filter(r => r.description.detour);
  return {
    colos,
    allHome: ok.every(r => r.description.inHome),
    detours: detours.map(r => r.endpoint.label),
    mixed: colos.length > 1,
    home,
  };
}

export function project(lat, lon, view, width, height) {
  const x = ((lon - view.west) / (view.east - view.west)) * width;
  const y = ((view.north - lat) / (view.north - view.south)) * height;
  return { x, y, inside: x >= 0 && x <= width && y >= 0 && y <= height };
}

export const VIEWS = {
  'north-america': { west: -170, east: -50, north: 81, south: 8 },
  world: { west: -180, east: 180, north: 90, south: -90 },
};

export function addEntry(history, entry, limit) {
  const list = Array.isArray(history) ? history.filter(e => e && typeof e.at === 'string') : [];
  list.push(entry);
  return list.slice(-limit);
}

export function historyEntry(at, results) {
  return {
    at,
    results: Object.fromEntries(results.filter(r => r.description).map(r => [r.endpoint.id, {
      colo: r.description.colo, version: r.description.version, loc: r.description.visitorCountry, http: r.description.http,
    }])),
  };
}

export function drift(history, endpointId) {
  const seen = [];
  let changes = 0;
  let last = null;
  const counts = {};
  for (const entry of history) {
    const colo = entry.results?.[endpointId]?.colo;
    if (!colo) continue;
    counts[colo] = (counts[colo] ?? 0) + 1;
    if (last && colo !== last) changes += 1;
    if (!seen.includes(colo)) seen.push(colo);
    last = colo;
  }
  return { colos: seen, counts, changes, samples: Object.values(counts).reduce((a, b) => a + b, 0) };
}

function csvField(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function historyCsv(history, endpoints) {
  const lines = [['time_utc', ...endpoints.map(e => `${e.id}_colo`)].join(',')];
  for (const entry of history) {
    lines.push([entry.at, ...endpoints.map(e => entry.results?.[e.id]?.colo ?? '')].map(csvField).join(','));
  }
  return lines.join('\n') + '\n';
}

export function validateConfig(config) {
  if (!config || !/^[A-Z]{2}$/.test(config.home_country ?? '')) throw new Error('home_country must be a two-letter code');
  if (!Array.isArray(config.endpoints) || !config.endpoints.length) throw new Error('List at least one endpoint');
  if (!Number.isFinite(config.timeout_seconds) || config.timeout_seconds < 1 || config.timeout_seconds > 60) throw new Error('timeout_seconds must be 1–60');
  if (!Number.isInteger(config.history_limit) || config.history_limit < 1 || config.history_limit > 10000) throw new Error('history_limit must be 1–10000');
  const ids = new Set();
  for (const endpoint of config.endpoints) {
    if (!/^[a-z0-9-]+$/.test(endpoint.id ?? '') || ids.has(endpoint.id)) throw new Error(`Bad or duplicate endpoint id: ${endpoint.id}`);
    ids.add(endpoint.id);
    if (typeof endpoint.url !== 'string' || !validEndpoint(endpoint.url)) throw new Error(`Endpoint ${endpoint.id} must be an https or root-relative /cdn-cgi/trace URL`);
  }
  for (const [code, colo] of Object.entries(config.colos ?? {})) {
    if (!/^[A-Z]{3}$/.test(code) || !/^[A-Z]{2}$/.test(colo.country) || !Number.isFinite(colo.lat) || !Number.isFinite(colo.lon) || Math.abs(colo.lat) > 90 || Math.abs(colo.lon) > 180) {
      throw new Error(`Bad colo entry: ${code}`);
    }
  }
  return config;
}

function validEndpoint(value) {
  if (value === '/cdn-cgi/trace') return true;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/cdn-cgi/trace'; } catch { return false; }
}

export function cleanHistory(value, limit = 365) {
  if (!Array.isArray(value)) return [];
  return value.filter(e => e && typeof e.at === 'string' && Number.isFinite(Date.parse(e.at)) && e.results && typeof e.results === 'object')
    .map(e => ({at: e.at, results: Object.fromEntries(Object.entries(e.results)
      .filter(([id,r]) => /^[a-z0-9-]+$/.test(id) && /^[A-Z]{3}$/.test(r?.colo ?? ''))
      .map(([id,r]) => [id, {colo:r.colo, version:[4,6].includes(r.version)?r.version:null,
        loc:/^[A-Z]{2}$/.test(r.loc ?? '')?r.loc:null, http:typeof r.http==='string'?r.http.slice(0,20):null}]))})).slice(-limit);
}


// A close-up covers a region around the airport. Keep the frame inside the world extent.
export function cityView({lat, lon}) {
  const halfWidth = Math.min(30, 10 / Math.max(.1, Math.cos(lat * Math.PI / 180)));
  const west = Math.max(-180, Math.min(lon - halfWidth, 180 - 2 * halfWidth));
  const south = Math.max(-90, Math.min(lat - 7, 76));
  return {west, east: west + 2 * halfWidth, south, north: south + 14};
}

// Great-circle distances between reference points, never estimates of network path length.
export function kilometres(a,b) {
  const rad = Math.PI/180;
  const h = Math.sin((a.lat-b.lat)*rad/2)**2 +
    Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lon-b.lon)*rad/2)**2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1,h)));
}

// Match by endpoint ID, even if the list order differs. Omit all trace fields.
export function compareCodes(codes, results, pending = false) {
  let comparable = 0;
  let changed = 0;
  const pairs = results.map(({endpoint, description}) => {
    const before = codes.get(endpoint.id);
    const after = pending ? null : description?.colo;
    let change = pending ? 'Waiting' : 'No pair';
    if (before && after) {
      comparable++;
      if (before !== after) changed++;
      change = before === after ? 'Same' : 'Changed';
    }
    return {label: endpoint.label, before, after, change};
  });
  return {pairs, comparable, changed};
}
