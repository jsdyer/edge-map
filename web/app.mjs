import { compareCodes, kilometres, parseTrace, describe, headline, maskIp, project, cityView, VIEWS, addEntry, historyEntry, drift, historyCsv, validateConfig, cleanHistory } from './model.mjs?v=globe';

const $ = selector => document.querySelector(selector);
const SVG = 'http://www.w3.org/2000/svg';
const KEYS = { history: 'coolcode:edge-map:history', remember: 'coolcode:edge-map:remember' };
let config = null;
let results = [];
let kept = null;
let checks = 0;
let csvUrl = null;
let storageFailed = false;

function el(tag, text, attrs = {}) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

const storage = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); storageFailed = false; } catch { storageFailed = true; } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* storage unavailable */ } },
};

async function fetchTrace(endpoint) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeout_seconds * 1000);
  try {
    const started = performance.now();
    const response = await fetch(endpoint.url, { cache: 'no-store', signal: controller.signal, credentials: 'omit' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const trace = parseTrace(await response.text());
    return { endpoint, trace, elapsed: Math.round(performance.now() - started), description: describe(trace, config.colos, config.home_country) };
  } catch (error) {
    const reason = error.name === 'AbortError' ? 'timed out'
      : /Cloudflare trace|HTTP 404/.test(error.message) ? 'trace unavailable at this URL'
        : /HTTP/.test(error.message) ? error.message
          : 'blocked or unreachable (no IPv6, a firewall, or the browser refused the cross-site request)';
    return { endpoint, error: reason };
  } finally {
    clearTimeout(timer);
  }
}

const countryName = code => {
  try { return new Intl.DisplayNames(['en-CA'], { type: 'region' }).of(code); } catch { return code; }
};

function renderResults() {
  if (!config) return;
  const body = $('#results tbody');
  body.replaceChildren();
  const showIp = $('#show-ip').checked;
  for (const result of results) {
    const tr = el('tr');
    const name = el('td');
    name.append(el('strong', result.endpoint.label));
    if (result.endpoint.note) name.append(el('br'), el('span', result.endpoint.note, { class: 'muted small' }));
    tr.append(name);
    if (result.error) {
      tr.append(el('td', `No answer: ${result.error}`, { colspan: '4', class: 'muted' }));
    } else {
      const d = result.description;
      const where = el('td');
      where.append(el('span', d.colo, { class: `code ${d.inHome === null ? '' : d.inHome ? 'home' : 'away'}` }), ` ${d.city ?? 'Unlisted location'}${d.country ? `, ${countryName(d.country)}` : ''}`);
      if (d.detour) where.append(el('br'), el('span', `Cloudflare locates your IP in ${countryName(config.home_country)}; this edge is outside it.`, { class: 'warn small' }));
      const ip = result.trace.ip ?? '';
      tr.append(where, el('td', `${showIp ? ip : maskIp(ip)} (IPv${d.version ?? '?'}, ${d.visitorCountry ?? '??'})`, { class: 'mono' }),
        el('td', [d.http, d.tls, d.warp === 'on' ? 'WARP' : null, d.gateway === 'on' ? 'Gateway' : null, d.kex].filter(Boolean).join(' · ')), el('td', result.elapsed + ' ms', {class:'mono'}));
    }
    body.append(tr);
  }
  const head = headline(results, config.home_country);
  const text = $('#headline');
  if (!head) {
    text.textContent = 'No Cloudflare trace was available. You can still explore the map.';
  } else if (head.detours.length) {
    text.textContent = `Not in ${countryName(config.home_country)}: ${head.detours.join(', ')} answered from outside the country (${head.colos.join(', ')}).`;
  } else if (head.allHome) {
    text.textContent = `Served from ${countryName(config.home_country)}: ${head.colos.join(', ')}${head.mixed ? ' (different endpoints use different data centres)' : ''}.`;
  } else {
    text.textContent = `Served from ${head.colos.join(', ')}.`;
  }
}

let countries = [];
let areaChosen = false;
const centreName = ([code, c]) => `${c.city}, ${countryName(c.country)} (${code})`;
function focusCity(code) {
  areaChosen = true;
  $('#view').value = code;
  renderMap();
}

function addMapLabels(root, markers, width, height) {
  // Place labels away from other answers, especially nearby pairs such as YVR and SEA.
  const boxes = [];
  for (const {x,y,code} of markers) {
    const positions = [[13,0],[-13,0],[13,-26],[-13,-26],[13,26],[-13,26],[13,-52],[-13,-52],[13,52],[-13,52]];
    for (const [dx,dy] of positions) {
      const left=x+dx-(dx<0?34:0), top=y+dy-10;
      if(left<2 || left+34>width-2 || top<2 || top+20>height-2) continue;
      if(boxes.some(([a,b])=>Math.abs(left-a)<38 && Math.abs(top-b)<23)) continue;
      if(markers.some(p=>p.x>left-10 && p.x<left+44 && p.y>top-10 && p.y<top+30)) continue;
      boxes.push([left,top]);
      const group=svg('g',{'pointer-events':'none'});
      if(dy) group.append(svg('line',{x1:x,y1:y,x2:x+dx,y2:y+dy,class:'leader'}));
      const label=svg('text',{x:left+17,y:top+15,'text-anchor':'middle',class:'label'});
      label.textContent=code;
      group.append(svg('rect',{x:left,y:top,width:34,height:20,rx:3,class:'tag-bg'}),label);
      root.append(group);
      break;
    }
  }
}

const towns = {
  langley:{city:'Langley, BC',lat:49.104,lon:-122.66},
  halifax:{city:'Downtown Halifax',lat:44.648,lon:-63.575},
  vancouver:{city:'Downtown Vancouver',lat:49.283,lon:-123.12},
  toronto:{city:'Downtown Toronto',lat:43.653,lon:-79.384}
};
function reference() {
  const key=$('#origin').value;
  if(key!=='custom') return towns[key] || config.colos[key];
  const lat=$('#latitude').valueAsNumber,lon=$('#longitude').valueAsNumber;
  if(Math.abs(lat)<=90 && Math.abs(lon)<=180) return {lat,lon,city:'Your point'};
}
function comparePlaces(root,view,width,height,active,selected) {
  const origin=reference(), list=$('#distances'), note=$('#distance-note');
  list.replaceChildren();
  $('#coords').hidden=$('#origin').value!=='custom';
  if(!origin) {
    note.textContent='Enter latitude from −90 to 90 and longitude from −180 to 180.';
    return;
  }
  const ranked=Object.entries(config.colos).map(([code,c])=>({code,c,km:kilometres(origin,c)}))
    .sort((a,b)=>a.km-b.km);
  const shown=ranked.filter(({code},i)=>i<3 || active.has(code) || code===selected);
  const scale=Math.max(1,...shown.map(r=>r.km));
  const point=project(origin.lat,origin.lon,view,width,height);
  if(point.inside) root.append(svg('circle',{cx:point.x,cy:point.y,r:11,fill:'none',stroke:'#c75110','stroke-width':3,'pointer-events':'none'}));
  const nearest=ranked[0];
  if (!nearest) { note.textContent='No centres are listed.'; return; }
  const status=!active.size?'No answers to compare.'
    : active.has(nearest.code)?'It answered this check.':'It did not appear in the replies.';
  note.textContent=nearest.c.city+' ('+nearest.code+') is closest to '+origin.city+'. '+status+
    (point.inside?'':' Your starting point is outside this view.');
  for(const {code,c,km} of shown) {
    const item=el('li'), jump=el('button',c.city+' ('+code+')',{type:'button',class:'jump'});
    jump.onclick=()=>{focusCity(code);$('#view').focus();};
    const versions=[...new Set(results.filter(r=>r.description?.colo===code).map(r=>r.description.version?'IPv'+r.description.version:'check'))];
    item.append(jump,el('strong',Math.round(km).toLocaleString('en-CA')+' km'));
    const bar=el('span',null,{class:'distance-bar'+(active.has(code)?' answered-bar':'')});
    bar.style.width=(km/scale*100)+'%';
    item.append(bar);
    const marks=[shown[0].code===code?'Nearest listed point':'',code===selected?'Selected':'',
      active.has(code)?'Answered over '+versions.join(' and '):''].filter(Boolean);
    const caption=el('small',marks.join(' · '));
    const airport=config.airports?.[code];
    if(airport) caption.append(marks.length?' · ':'',el('a',code+' airport record',{href:'https://coolcode.ca/flightweather/airports/'+airport+'/'}));
    item.append(caption);
    list.append(item);
  }
}

function renderMap() {
  if (!config) return;
  const selected = $('#view').value;
  const focus = config.colos[selected];
  const view = focus ? cityView(focus) : VIEWS[selected];
  const width = Math.max(220, $('#map').clientWidth);
  const height = Math.round(width * (selected === 'world' ? .5 : .65));
  const root = svg('svg', {viewBox:`0 0 ${width} ${height}`});
  root.append(svg('rect', {width,height,class:'sea'}));
  const land = svg('g',{transform:`scale(${width/(view.east-view.west)} ${height/(view.north-view.south)}) translate(${-view.west} ${view.north}) scale(.01)`});
  for (const [name,d] of countries) {
    const path=svg('path',{d,class:'country','fill-rule':'evenodd','vector-effect':'non-scaling-stroke'});
    const title=svg('title');
    title.textContent=name;
    path.append(title);
    land.append(path);
  }
  root.append(land);
  if (selected==='north-america') {
    for(const [name,lat,lon] of [['Canada',60,-108],['United States',39,-104],['Mexico',25,-106]]){
      const {x,y}=project(lat,lon,view,width,height);
      const label=svg('text',{x,y,class:'country-name','text-anchor':'middle'});
      label.textContent=name;
      root.append(label);
    }
  }
  const active = new Set(results.filter(r => r.description).map(r => r.description.colo));
  const entries = Object.entries(config.colos).sort(([a], [b]) => active.has(a) - active.has(b));
  const labels=[];
  for (const [code, colo] of entries) {
    const point = project(colo.lat, colo.lon, view, width, height);
    if (!point.inside) continue;
    const on = active.has(code);
    const dot = svg('circle', {cx:point.x,cy:point.y,r:on?7:3.7,class:`colo ${colo.country===config.home_country?'home':'away'}${on?' active':''}`});
    const title=svg('title');
    title.textContent=centreName([code,colo])+(on?' · Answered this check':'');
    dot.append(title);
    dot.addEventListener('click',()=>focusCity(code));
    root.append(dot);
    if(on || code===selected) labels.push({...point,code});
  }
  addMapLabels(root,labels,width,height);
  comparePlaces(root,view,width,height,active,selected);
  $('#map').replaceChildren(root);
  const summary=$('#map-summary');
  summary.replaceChildren();
  if(focus) summary.append(el('strong',centreName([selected,focus])+(active.has(selected)?' answered this check.':' is a reference point in this check.')));
  if(active.size){
    summary.append(' Centres that answered ');
    for(const code of active){
      const c=config.colos[code];
      if(!c){summary.append(` ${code} (location unknown) `);continue;}
      const jump=el('button',centreName([code,c]),{type:'button',class:'jump'});
      jump.onclick=()=>{focusCity(code);$('#view').focus();};
      summary.append(jump);
    }
  }else if(results.length) summary.append(' No centres answered this check.');
  $('#map').setAttribute('aria-label',`Cloudflare centres in ${$('#view').selectedOptions[0].textContent}. ${summary.textContent}`);
}

function prepareMap() {
  $('#local-key').textContent='Answered in '+countryName(config.home_country);
  $('#away-key').textContent='Answered outside '+countryName(config.home_country);
  const cities=el('optgroup',null,{label:'Closer look by city'});
  for(const entry of Object.entries(config.colos).sort((a,b)=>a[1].city.localeCompare(b[1].city))){
    cities.append(new Option(centreName(entry),entry[0]));
  }
  $('#view').append(cities);
  const origin=$('#origin');
  for(const [id,town] of Object.entries(towns)) origin.add(new Option(town.city+(id==='langley'?' (example)':''),id));
  origin.add(new Option('Enter coordinates locally','custom'));
  origin.append(cities.cloneNode(true));
  origin.lastElementChild.label='Airport reference points';
  const code=new URLSearchParams(location.search).get('centre');
  if(Object.hasOwn(config.colos,code)){origin.value=code;$('#view').value=code;areaChosen=true;}
  for(const input of [origin,$('#latitude'),$('#longitude')]) input.addEventListener('input',renderMap);
  renderMap();
  import('./countries.mjs').then(module=>{countries=module.countries;renderMap();})
    .catch(()=>{$('#boundary-error').hidden=false;});
  if(typeof ResizeObserver==='function'){
    let previous=$('#map').clientWidth;
    new ResizeObserver(()=>{
      const width=$('#map').clientWidth;
      if(width!==previous){previous=width;renderMap();}
    }).observe($('#map'));
  }
}

function renderHistory() {
  if (!config) return;
  const remember = $('#remember').checked;
  const history = remember ? cleanHistory(storage.get(KEYS.history, []), config.history_limit) : [];
  const body = $('#history tbody');
  body.replaceChildren();
  for (const endpoint of config.endpoints) {
    const d = drift(history, endpoint.id);
    if (!d.samples) continue;
    const tr = el('tr');
    tr.append(el('td', endpoint.label), el('td', d.colos.map(c => `${c} ×${d.counts[c]}`).join(', ')), el('td', String(d.changes)));
    body.append(tr);
  }
  $('#history').hidden = !body.children.length;
  $('#history-clear').hidden = !history.length;
  $('#history-csv').hidden = !history.length;
  $('#history-summary').textContent = remember
    ? `${history.length} ${history.length === 1 ? 'check' : 'checks'} saved in this browser${history.length ? `, from ${history[0].at.slice(0, 16).replace('T', ' ')} to ${history.at(-1).at.slice(0, 16).replace('T', ' ')} UTC` : ''}.`
    : 'Off. Turn it on and revisit over days to see whether your edge moves.';
  if (storageFailed) $('#history-summary').textContent = 'Browser storage is unavailable or full. This check was not saved.';
  if (csvUrl) URL.revokeObjectURL(csvUrl);
  csvUrl = null;
  if (history.length) {
    csvUrl = URL.createObjectURL(new Blob([historyCsv(history, config.endpoints)], { type: 'text/csv' }));
    $('#history-csv').setAttribute('href', csvUrl);
  }
}

function showOverview() {
  const outside = results.some(r => {
    const c = config.colos[r.description?.colo];
    return c && !project(c.lat, c.lon, VIEWS['north-america'], 1, 1).inside;
  });
  $('#view').value = outside ? 'world' : 'north-america';
}

// Only codes are held, in this page's memory. Missing replies are never changes.
function renderComparison() {
  const pending = kept?.check === checks;
  $('#keep').disabled = pending || $('#rerun').disabled || !results.some(r => r.description);
  $('#keep').textContent = kept ? 'Keep latest instead' : 'Keep this check';
  $('#comparison').hidden = !kept;
  $('#pairs').replaceChildren();
  if (!kept) {
    $('#summary').textContent = '';
    return;
  }
  const {pairs, comparable, changed} = compareCodes(kept.codes, results, pending);
  for (const {label, before, after, change} of pairs) {
    const row = el('tr', null, {class: change === 'Changed' ? 'changed' : ''});
    row.append(el('th', label, {scope: 'row'}), el('td', before || '—'),
      el('td', after || '—'), el('td', change));
    $('#pairs').append(row);
  }
  $('#summary').textContent = pending ? 'Try another connection, then choose Check again. Reloading clears this comparison.'
    : comparable ? `${changed} of ${comparable} comparable endpoints changed data centres. Only endpoints that answered both times count.`
      : 'No endpoint answered both times. Check again to keep comparing.';
}

$('#keep').addEventListener('click', () => {
  kept = {check: checks, codes: new Map(results.map(r => [r.endpoint.id, r.description?.colo]))};
  renderComparison();
  $('#rerun').focus();
});
$('#discard').addEventListener('click', () => {
  kept = null;
  renderComparison();
  ($('#keep:enabled') || $('#rerun')).focus();
});
$('#overview').addEventListener('click', () => {
  if (!config) return;
  areaChosen = false;
  showOverview();
  renderMap();
  $('#view').focus();
});

async function check() {
  if (!config || $('#rerun').disabled) return;
  $('#rerun').disabled = true;
  $('#keep').disabled = true;
  $('#coverage').textContent = '';
  $('#headline').textContent = 'Asking Cloudflare…';
  results = await Promise.all(config.endpoints.map(fetchTrace));
  renderResults();
  checks++;
  if (!areaChosen) showOverview();
  $('#overview').textContent = results.some(r => config.colos[r.description?.colo]) ? 'Show all answers' : 'Reset map';
  $('#rerun').disabled = false;
  const answers = results.filter(r => r.description).length;
  $('#coverage').textContent = `${answers} of ${results.length} endpoints answered.` +
    (answers < results.length ? ' See endpoint details for missing replies.' : '');
  renderComparison();
  renderMap();
  if ($('#remember').checked && results.some(r => r.description)) {
    const entry = historyEntry(new Date().toISOString(), results);
    storage.set(KEYS.history, addEntry(cleanHistory(storage.get(KEYS.history, []), config.history_limit), entry, config.history_limit));
  }
  renderHistory();
}

$('#rerun').addEventListener('click', check);
$('#show-ip').addEventListener('change', renderResults);
$('#view').addEventListener('change',()=>{areaChosen=true;renderMap();});
$('#remember').addEventListener('change', () => {
  if ($('#remember').checked) storage.set(KEYS.remember, true);
  else { storage.remove(KEYS.remember); storage.remove(KEYS.history); }
  renderHistory();
});
$('#history-clear').addEventListener('click', () => { storage.remove(KEYS.history); renderHistory(); });

try {
  const response = await fetch('./config.json');
  if (!response.ok) throw new Error(String(response.status));
  config = validateConfig(await response.json());
  $('#remember').checked = storage.get(KEYS.remember, false) === true;
  $('#rerun').disabled = false;
  prepareMap();
  await check();
} catch {
  $('#headline').textContent = 'The tool settings could not be loaded. Reload the page.';
}
