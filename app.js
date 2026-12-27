'use strict';
const $ = id => document.getElementById(id);
const API = 'https://api.waktusolat.app';
const HOUR = 36e5, DAY = 864e5;
const store = {
  get(k, d) { try { const v = localStorage.getItem('ws:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ws:' + k, JSON.stringify(v)); } catch { /* storan penuh atau disekat */ } }
};
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

/* ---------- Tarikh: semua kiraan ikut waktu Malaysia (UTC+8) ---------- */
const kl = ms => { const d = new Date(ms + 8 * HOUR); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay(), h: d.getUTCHours(), i: d.getUTCMinutes() }; };
const klMs = (y, m, d, h = 0, i = 0) => Date.UTC(y, m - 1, d, h, i) - 8 * HOUR;
const BULAN = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
const HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
const HIJRI = ['Muharam', 'Safar', 'Rabiulawal', 'Rabiulakhir', 'Jamadilawal', 'Jamadilakhir', 'Rejab', 'Syaaban', 'Ramadan', 'Syawal', 'Zulkaedah', 'Zulhijah'];
const hhmm = ms => { const t = kl(ms); return (t.h % 12 || 12) + ':' + String(t.i).padStart(2, '0'); };
const part = ms => { const h = kl(ms).h; return h < 12 ? 'pagi' : h < 14 ? 'tengah hari' : h < 19 ? 'petang' : 'malam'; };
const hijriText = s => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? `${+m[3]} ${HIJRI[m[2] - 1]} ${m[1]}H` : ''; };

/* ---------- Zon ----------
   Selangor bertukar daripada 3 zon kepada 9 zon pada 1 Januari 2027, dan kod lama
   digunakan semula untuk daerah lain. Jadi pilihan Selangor disimpan ikut nama daerah. */
const SGR = [
  ['Hulu Selangor', 'SGR01', 'SGR01'], ['Gombak', 'SGR01', 'SGR02'], ['Petaling', 'SGR01', 'SGR03'],
  ['Hulu Langat', 'SGR01', 'SGR04'], ['Sepang', 'SGR01', 'SGR05'], ['Sabak Bernam', 'SGR02', 'SGR06'],
  ['Kuala Selangor', 'SGR02', 'SGR07'], ['Klang', 'SGR03', 'SGR08'], ['Kuala Langat', 'SGR03', 'SGR09']
];
const SGR_NOTE = { Petaling: 'Petaling (PJ, Subang Jaya, Shah Alam)' };
let zone = store.get('zone', null);
const sgrRow = z => SGR.find(r => r[0] === z.d);
const codeFor = (z, y) => z.k === 'SGR' ? sgrRow(z)[y < 2027 ? 1 : 2] : z.k;
const zoneLabel = z => { if (z.k === 'SGR') return z.d + ', Selangor'; const r = ZONES.find(x => x[0] === z.k); return r[2].startsWith('Seluruh') ? r[1] : r[2] + ', ' + r[1]; };
if (zone && (zone.k === 'SGR' ? !sgrRow(zone) : !ZONES.some(x => x[0] === zone.k))) zone = null;

/* ---------- Data waktu solat ---------- */
const KEYS = ['imsak', 'fajr', 'syuruk', 'dhuha', 'dhuhr', 'asr', 'maghrib', 'isha'];
const NAMES = { imsak: 'Imsak', fajr: 'Subuh', syuruk: 'Syuruk', dhuha: 'Dhuha', dhuhr: 'Zohor', asr: 'Asar', maghrib: 'Maghrib', isha: 'Isyak' };
const PRAY = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const inflight = {};
let sgrData = null;

async function apiMonth(code, y, m, force) {
  const key = `m:${code}:${y}-${m}`, hit = store.get(key, null);
  const fresh = hit && Date.now() - hit.at < DAY / 2;
  if (hit && (fresh || !force)) return hit;
  if (!inflight[key]) inflight[key] = (async () => {
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
      const r = await fetch(`${API}/v2/solat/${code}?year=${y}&month=${m}`, { signal: ctl.signal }).finally(() => clearTimeout(t));
      if (r.status === 404) throw new Error('nodata');
      if (!r.ok) throw new Error('server');
      const j = await r.json(), n = new Date(Date.UTC(y, m, 0)).getUTCDate();
      if (j.zone !== code || +j.year !== y || +j.month_number !== m || !Array.isArray(j.prayers) || j.prayers.length !== n) throw new Error('server');
      const days = j.prayers.map(p => {
        const o = { d: +p.day, hijri: p.hijri };
        for (const k of KEYS) o[k] = p[k] ? p[k] * 1000 : null;
        // Tolak data yang rosak: setiap waktu mesti pada hari yang betul dan menaik
        const t = PRAY.map(k => o[k]);
        if (t.some((v, i) => !v || kl(v).d !== o.d || kl(v).m !== m || (i && v <= t[i - 1]))) throw new Error('server');
        return o;
      });
      const out = { days, at: Date.now(), src: 'jakim' };
      store.set(key, out);
      return out;
    } catch (e) {
      if (hit) return hit;
      throw e.message === 'nodata' ? e : new Error('net');
    } finally { delete inflight[key]; }
  })();
  return inflight[key];
}

async function sgr2027(d, m, force) {
  if (!sgrData) { const r = await fetch('selangor2027.json'); if (!r.ok) throw new Error('net'); sgrData = await r.json(); }
  const start = Math.round((Date.UTC(2027, m - 1, 1) - Date.UTC(2027, 0, 1)) / DAY), n = new Date(Date.UTC(2027, m, 0)).getUTCDate();
  const days = sgrData[d].slice(start, start + n).map((r, i) => {
    const [imsak, fajr, syuruk, dhuhr, asr, maghrib, isha] = r.map(t => { const [h, mm] = t.split(':'); return klMs(2027, m, i + 1, +h, +mm); });
    return { d: i + 1, imsak, fajr, syuruk, dhuha: null, dhuhr, asr, maghrib, isha };
  });
  try { const h = await apiMonth('WLY01', 2027, m, force); days.forEach((x, i) => { x.hijri = h.days[i].hijri; }); } catch { /* tarikh Hijri tidak wajib */ }
  return { days, at: Date.now(), src: 'mufti' };
}
const getMonth = (z, y, m, force) => z.k === 'SGR' && y === 2027 ? sgr2027(z.d, m, force) : apiMonth(codeFor(z, y), y, m, force);
async function getDay(z, ms, force) { const t = kl(ms), mo = await getMonth(z, t.y, t.m, force); return { ...mo.days[t.d - 1], src: mo.src, at: mo.at }; }

/* ---------- Skrin waktu ---------- */
let today = null, tomorrow = null, dayKey = '', view = null, loadId = 0, lastTick = Date.now();
const errText = e => e.message === 'nodata' ? 'Jadual rasmi untuk tempoh ini belum diterbitkan dalam sistem.' : 'Tidak dapat memuatkan waktu solat. Semak internet, kemudian cuba lagi.';
function notice(txt, retry) {
  const n = $('notice'); n.hidden = !txt; n.textContent = txt || '';
  if (retry) { const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Cuba lagi'; b.onclick = () => load(true); n.append(b); }
}
async function load(force) {
  if (!zone) return;
  const id = ++loadId, now = Date.now(), z = zone;
  dayKey = Object.values(kl(now)).slice(0, 3).join('-');
  $('zoneName').textContent = zoneLabel(z);
  try {
    const a = await getDay(z, now, force);
    if (id !== loadId) return;
    today = a; notice('');
  } catch (e) {
    if (id !== loadId) return;
    today = tomorrow = null; renderDay(); notice(errText(e) + ' Rujuk juga e-solat.gov.my.', true); return;
  }
  const b = await getDay(z, now + DAY, force).catch(() => null);
  if (id !== loadId) return;
  tomorrow = b; renderDay();
  if (!force) load(true); // papar simpanan dahulu, kemudian semak versi terkini
  else {
    const t = kl(now); // simpan dua bulan akan datang untuk kegunaan tanpa internet
    for (const k of [1, 2]) { const m0 = t.m - 1 + k; getMonth(z, t.y + Math.floor(m0 / 12), m0 % 12 + 1, true).catch(() => {}); }
  }
}
function nextPrayer(now) {
  if (!today) return null;
  for (const k of PRAY) if (today[k] > now) return { k, at: today[k] };
  return tomorrow ? { k: 'fajr', at: tomorrow.fajr, esok: true } : null;
}
function renderDay() {
  const now = Date.now(), t = kl(now), nx = nextPrayer(now);
  $('dates').textContent = `${HARI[t.w]}, ${t.d} ${BULAN[t.m - 1]} ${t.y}` + (today && hijriText(today.hijri) ? ' · ' + hijriText(today.hijri) : '');
  $('times').innerHTML = today ? KEYS.filter(k => today[k]).map(k => {
    const is = nx && nx.k === k && !nx.esok, nm = k === 'dhuhr' && t.w === 5 ? 'Zohor (Jumaat)' : NAMES[k];
    return `<li class="${is ? 'next' : PRAY.includes(k) ? '' : 'minor'}"><span>${nm}</span><b>${hhmm(today[k])} ${part(today[k])}</b></li>`;
  }).join('') : '';
  $('source').textContent = !today ? '' : today.src === 'mufti'
    ? `Sumber: Takwim Solat Selangor 2027 (${codeFor(zone, 2027)}), Jabatan Mufti Negeri Selangor.`
    : `Sumber: JAKIM e-Solat (${codeFor(zone, t.y)}) melalui waktusolat.app. Dikemas kini ${kl(today.at).d} ${BULAN[kl(today.at).m - 1]}.`;
  tick();
}
function sky(now) {
  if (!today) return 'malam';
  const s = [['fajr', 'subuh'], ['syuruk', 'pagi'], ['dhuhr', 'zohor'], ['asr', 'asar'], ['maghrib', 'maghrib'], ['isha', 'malam']];
  let r = 'malam'; for (const [k, v] of s) if (now >= today[k]) r = v; return r;
}
function tick() {
  const now = Date.now(), t = kl(now);
  if (zone && dayKey && [t.y, t.m, t.d].join('-') !== dayKey) { load(); }
  const nx = nextPrayer(now), key = nx ? nx.k + nx.at : '';
  if (tick.key !== undefined && tick.key !== key && nx) { tick.key = key; renderDay(); return; }
  tick.key = key;
  document.body.dataset.sky = sky(now);
  if (nx) {
    const s = Math.ceil((nx.at - now) / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    $('nextLabel').textContent = NAMES[nx.k] + (nx.esok ? ' esok' : ' seterusnya');
    $('nextTime').innerHTML = `${hhmm(nx.at)}<small>${part(nx.at)}</small>`;
    $('countdown').textContent = 'Lagi ' + (h ? h + ' jam ' : '') + (h || m ? m + ' minit ' : '') + (h ? '' : s % 60 + ' saat');
  } else { $('nextLabel').textContent = $('countdown').textContent = '\u00a0'; $('nextTime').textContent = '--:--'; }
  // Matahari bergerak dari Syuruk ke Maghrib, bulan dari Maghrib ke Syuruk
  let p = .5;
  if (today) {
    if (now >= today.syuruk && now < today.maghrib) p = (now - today.syuruk) / (today.maghrib - today.syuruk);
    else { const a = now < today.syuruk ? today.maghrib - DAY : today.maghrib, b = now < today.syuruk ? today.syuruk : today.syuruk + DAY; p = (now - a) / (b - a); }
  }
  const x = 20 + 360 * p, y = 128 * (1 - p) ** 2 - 140 * p * (1 - p) + 128 * p * p;
  for (const id of ['orb', 'orbGlow']) { $(id).setAttribute('cx', x); $(id).setAttribute('cy', y); }
  // Pemberitahuan masuk waktu, hanya jika baru melepasi waktunya
  if (today && store.get('note', false)) for (const k of PRAY) if (lastTick < today[k] && now >= today[k] && now - today[k] < 6e4) announce(k);
  lastTick = now;
}
let audio = null;
function announce(k) {
  const title = 'Telah masuk waktu ' + NAMES[k], body = zoneLabel(zone) + ', ' + hhmm(today[k]);
  if ('Notification' in window && Notification.permission === 'granted') navigator.serviceWorker?.ready.then(r => r.showNotification(title, { body, icon: 'icon-192.png', tag: 'solat' })).catch(() => {});
  navigator.vibrate?.([300, 150, 300]);
  if (audio) [523, 659, 784].forEach((f, i) => { const o = audio.createOscillator(), g = audio.createGain(), s = audio.currentTime + i * .45; o.frequency.value = f; g.gain.setValueAtTime(.25, s); g.gain.exponentialRampToValueAtTime(.001, s + 1.2); o.connect(g).connect(audio.destination); o.start(s); o.stop(s + 1.2); });
}

/* ---------- Jadual bulanan ---------- */
let mId = 0;
async function renderMonth() {
  if (!zone) return;
  const id = ++mId, now = kl(Date.now()); view = view || { y: now.y, m: now.m };
  $('mTitle').textContent = BULAN[view.m - 1] + ' ' + view.y; $('mMsg').textContent = '';
  try {
    const mo = await getMonth(zone, view.y, view.m);
    if (id !== mId) return;
    $('mBody').innerHTML = mo.days.map(d => `<tr class="${now.y === view.y && now.m === view.m && now.d === d.d ? 'today' : ''}"><td>${d.d}</td>${['fajr', 'syuruk', 'dhuhr', 'asr', 'maghrib', 'isha'].map(k => `<td>${hhmm(d[k])}</td>`).join('')}</tr>`).join('');
  } catch (e) { if (id === mId) { $('mBody').innerHTML = ''; $('mMsg').textContent = errText(e); } }
}
const shift = n => { const a = view.m - 1 + n; view = { y: view.y + Math.floor(a / 12), m: (a + 12) % 12 + 1 }; renderMonth(); };
$('mPrev').onclick = () => view && shift(-1);
$('mNext').onclick = () => view && shift(1);

/* ---------- Pilih zon ---------- */
const STATES = [...new Set([...ZONES.map(z => z[1]), 'Selangor'])].sort();
$('selState').innerHTML = '<option value="">Pilih negeri</option>' + STATES.map(s => `<option>${esc(s)}</option>`).join('');
function zoneButtons() {
  const s = $('selState').value;
  const rows = s === 'Selangor' ? SGR.map(r => [{ k: 'SGR', d: r[0] }, SGR_NOTE[r[0]] || r[0]]) : ZONES.filter(z => z[1] === s).map(z => [{ k: z[0] }, z[2]]);
  $('zoneList').replaceChildren(...rows.map(([z, label]) => {
    const b = document.createElement('button'); b.textContent = label;
    b.setAttribute('aria-pressed', !!zone && zone.k === z.k && zone.d === z.d);
    b.onclick = () => setZone(z); return b;
  }));
}
function setZone(z) { zone = z; store.set('zone', z); today = tomorrow = null; view = null; tick.key = undefined; $('dlgZone').close(); load(); renderMonth(); }
$('selState').onchange = zoneButtons;
$('btnZone').onclick = () => { $('gpsMsg').textContent = ''; $('selState').value = zone ? (zone.k === 'SGR' ? 'Selangor' : ZONES.find(z => z[0] === zone.k)[1]) : ''; zoneButtons(); $('dlgZone').showModal(); };
const locate = () => new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => ok(p.coords), no, { enableHighAccuracy: true, timeout: 20000, maximumAge: 6e5 }) : no(new Error('none')));
$('btnGps').onclick = async () => {
  const msg = $('gpsMsg'); msg.textContent = 'Mencari lokasi…';
  let c; try { c = await locate(); } catch (e) { msg.textContent = e.code === 1 ? 'Akses lokasi tidak dibenarkan. Pilih negeri di bawah.' : 'Lokasi tidak ditemui. Pilih negeri di bawah.'; return; }
  try {
    const r = await fetch(`${API}/zones/${c.latitude.toFixed(3)}/${c.longitude.toFixed(3)}`); if (!r.ok) throw 0;
    const j = await r.json();
    if (String(j.zone).startsWith('SGR')) {
      const row = SGR.find(x => x[0].toLowerCase() === String(j.district).trim().toLowerCase());
      if (row) return setZone({ k: 'SGR', d: row[0] });
      $('selState').value = 'Selangor'; zoneButtons(); msg.textContent = 'Anda di Selangor. Pilih daerah anda.'; return;
    }
    if (!ZONES.some(z => z[0] === j.zone)) throw 0;
    setZone({ k: j.zone });
  } catch { msg.textContent = 'Zon tidak dapat dikenal pasti. Pilih negeri di bawah.'; }
};

/* ---------- Kiblat ---------- */
const MK = [21.4225, 39.8262], rad = x => x * Math.PI / 180, deg = x => x * 180 / Math.PI;
function qibla(la, lo) {
  const a = rad(la), b = rad(MK[0]), d = rad(MK[1] - lo);
  const brg = (deg(Math.atan2(Math.sin(d), Math.cos(a) * Math.tan(b) - Math.sin(a) * Math.cos(d))) + 360) % 360;
  const km = 6371 * 2 * Math.asin(Math.sqrt(Math.sin((b - a) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(d / 2) ** 2));
  return { brg, km };
}
let q = null, turn = 0, wasOk = false, gotHeading = false;
$('ticks').innerHTML = Array.from({ length: 36 }, (_, i) => `<path class="tick" d="M150 ${i % 9 ? 30 : 28}V${i % 3 ? 35 : 40}" transform="rotate(${i * 10} 150 150)"/>`).join('') + ['U', 'T', 'S', 'B'].map((s, i) => `<text class="${i ? '' : 'n'}" x="150" y="60" transform="rotate(${i * 90} 150 150)">${s}</text>`).join('');
function setQibla(c, approx) {
  q = qibla(c.latitude, c.longitude); store.set('loc', { latitude: c.latitude, longitude: c.longitude });
  $('qNeedle').style.transform = `rotate(${q.brg}deg)`;
  $('qText').textContent = `${q.brg.toFixed(1)}° dari utara, ${Math.round(q.km).toLocaleString('ms-MY')} km ke Makkah` + (approx ? ' (lokasi terakhir)' : '');
}
function heading(h) {
  gotHeading = true;
  turn += ((-h - turn) % 360 + 540) % 360 - 180;
  $('dial').style.transform = `rotate(${turn}deg)`;
  if (!q) return;
  const diff = ((q.brg - h) % 360 + 540) % 360 - 180, ok = Math.abs(diff) <= 4;
  $('compass').classList.toggle('ok', ok);
  $('qStatus').textContent = ok ? 'Anda menghadap kiblat' : `Pusing ${Math.abs(Math.round(diff))}° ke ${diff > 0 ? 'kanan' : 'kiri'}`;
  if (ok && !wasOk) navigator.vibrate?.(80);
  wasOk = ok;
}
function onOri(e) {
  const scr = screen.orientation?.angle || 0;
  if (typeof e.webkitCompassHeading === 'number') heading((e.webkitCompassHeading + scr) % 360);
  else if (e.absolute && e.alpha != null) heading((360 - e.alpha + scr) % 360);
}
$('qStart').onclick = async () => {
  const st = $('qStatus'); st.textContent = 'Mencari lokasi…';
  const D = window.DeviceOrientationEvent;
  if (D?.requestPermission) { try { await D.requestPermission(); } catch { /* ditolak */ } } // iPhone
  addEventListener('deviceorientationabsolute', onOri); addEventListener('deviceorientation', onOri);
  try { setQibla(await locate()); } catch { if (!q) { st.textContent = 'Lokasi diperlukan. Benarkan akses lokasi dalam tetapan Chrome.'; return; } }
  $('qStart').textContent = 'Kemas kini lokasi';
  setTimeout(() => { if (!gotHeading) st.textContent = 'Peranti ini tiada kompas. Guna sudut di atas atau Google Qibla Finder.'; }, 2500);
  if (!gotHeading) st.textContent = 'Menunggu kompas…';
};
{ const c = store.get('loc', null); if (c) setQibla(c, true); }

/* ---------- Doa dan zikir ---------- */
const counts = {};
const S = { doa: 'WIRID', petang: null, len: store.get('len', 's') };
const pick = t => t.replace(/\[\[(.*?)\|(.*?)\]\]/g, (_, a, b) => S.petang ? b : a);
function items(name, arr) {
  let g = '';
  return arr.map(x => {
    const id = name + ':' + x.t, c = Math.min(counts[id] || 0, x.n); let h = '';
    if (x.g && x.g !== g) { g = x.g; h = `<h2>${esc(g)}</h2>`; }
    const txt = x.b ? `<span class="bas">${BASMALAH}</span>${x.ar}` : pick(x.ar);
    return `${h}<article class="item"><h3>${esc(x.t)}</h3>${x.only ? `<p class="only">${esc(x.only)}</p>` : ''}<p class="ar${x.q ? ' q' : ''}" lang="ar">${txt}</p>${x.r ? `<p class="rumi">${esc(x.r)}</p>` : ''}${x.m ? `<p class="mean">${esc(x.m)}</p>` : ''}${x.n > 1 ? `<button class="cnt${c >= x.n ? ' done' : ''}" data-id="${esc(id)}" data-n="${x.n}">${cntText(c, x.n)}</button>` : ''}</article>`;
  }).join('');
}
const cntText = (c, n) => c >= n ? `Selesai ${n} kali. Ketik untuk ulang` : c ? `${c} / ${n}` : `Baca ${n} kali. Ketik untuk mengira`;
document.addEventListener('click', e => {
  const b = e.target.closest('.cnt'); if (!b) return;
  const n = +b.dataset.n, id = b.dataset.id, c = counts[id] >= n ? 0 : (counts[id] || 0) + 1;
  counts[id] = c; b.textContent = cntText(c, n); b.classList.toggle('done', c >= n);
  navigator.vibrate?.(c >= n ? [60, 60, 60] : 15);
});
function renderDoa() {
  const w = S.doa === 'WIRID', s = $('search').value.trim().toLowerCase(); $('search').hidden = w;
  const arr = w ? WIRID : HARIAN.filter(x => !s || (x.t + ' ' + x.g + ' ' + x.m).toLowerCase().includes(s));
  $('listDoa').innerHTML = arr.length ? items(S.doa, arr) : '<p class="empty">Tiada doa sepadan. Cuba perkataan lain.</p>';
}
function renderMathurat() {
  $('listMathurat').innerHTML = items('M' + (S.petang ? 'p' : 'a') + S.len, S.len === 's' ? MATHURAT.filter(x => x.s) : MATHURAT);
}
function seg(id, cur, cb) {
  const el = $(id), paint = v => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v));
  paint(cur); el.onclick = e => { const v = e.target.dataset.v; if (v) { paint(v); cb(v); } };
}
S.petang = kl(Date.now()).h >= 13 || kl(Date.now()).h < 3;
seg('segDoa', 'WIRID', v => { S.doa = v; renderDoa(); });
seg('segWaktu', S.petang ? '1' : '0', v => { S.petang = v === '1'; renderMathurat(); });
seg('segPanjang', S.len, v => { S.len = v; store.set('len', v); renderMathurat(); });
$('search').oninput = renderDoa;
renderDoa(); renderMathurat(); $('listManzil').innerHTML = items('Z', MANZIL);

/* ---------- Tetapan ---------- */
const applyFs = v => document.documentElement.style.setProperty('--ar', v + 'px');
$('fs').value = store.get('fs', 30); applyFs($('fs').value);
$('fs').oninput = e => { applyFs(e.target.value); store.set('fs', +e.target.value); };
for (const [id, k] of [['ckRumi', 'rumi'], ['ckMean', 'mean']]) {
  const paint = () => document.body.classList.toggle('no-' + k, !$(id).checked);
  $(id).checked = store.get(k, true); paint();
  $(id).onchange = () => { store.set(k, $(id).checked); paint(); };
}
$('ckNote').checked = store.get('note', false);
$('ckNote').onchange = async e => {
  store.set('note', e.target.checked); if (!e.target.checked) return;
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
};
addEventListener('pointerdown', () => { if (store.get('note', false)) { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } });
$('btnSet').onclick = () => $('dlgSet').showModal();
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-close]')) d.close(); }));

/* ---------- Navigasi ---------- */
function go(t) {
  document.querySelectorAll('.tab').forEach(s => { s.hidden = s.id !== 'tab-' + t; });
  document.querySelectorAll('nav button').forEach(b => b.dataset.tab === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  scrollTo(0, 0);
}
$('nav').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (location.hash !== '#' + b.dataset.tab) location.hash = b.dataset.tab; else scrollTo(0, 0); };
const route = () => { const h = location.hash.slice(1); go($('tab-' + h) ? h : 'waktu'); };
addEventListener('hashchange', route); route();

/* ---------- Pasang app ---------- */
let prompt_ = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt_ = e; $('install').hidden = false; });
$('install').onclick = async () => { if (!prompt_) return; prompt_.prompt(); await prompt_.userChoice; prompt_ = null; $('install').hidden = true; };
addEventListener('appinstalled', () => { $('install').hidden = true; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- Mula ---------- */
renderDay();
if (zone) { load(); renderMonth(); } else $('btnZone').click();
setInterval(tick, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && zone) { lastTick = Date.now(); load(); } });
