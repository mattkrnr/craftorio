import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { calculate, stacks, ingredientCounts, capItems, tracks, CONTAINERS } from './calc.js';

const SUPABASE_URL = 'https://bkhhcsmbpnlgsnbzblov.supabase.co';
const SUPABASE_KEY = 'sb_publishable_JdJa4qMmvvrD96M3fDvbQA_WGQSvzfu';
const ADMIN_EMAIL = 'mattpkoerner@gmail.com'; // the database enforces this too
const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { flowType: 'implicit', persistSession: true, detectSessionInUrl: true } });

const STATUSES = ['Planned', 'Building', 'Done'];
const AUTOMATION = ['Fully automated', 'Semi manual', 'Fully manual'];
const BUILDING_COLORS = ['#d9874a', '#3fb0a4', '#9b7fd1', '#d9a441', '#5b9bd5', '#c46a8a', '#7fb35b'];

const state = {
  items: [], buildings: [], session: null,
  tab: 'items', filter: 'All', tier: 'All', search: '', busFilter: 'All', storeSearch: '',
  targets: loadTargets(),
};
const $app = document.getElementById('app');

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n).toLocaleString();
const isAdmin = () => (state.session?.user?.email || '').toLowerCase() === ADMIN_EMAIL;
const itemByName = (n) => state.items.find(i => i.name === n);
const crafted = () => state.items.filter(i => i.kind === 'crafted');
const raws = () => state.items.filter(i => i.kind === 'raw');
const buildingNames = () => {
  const names = state.buildings.map(b => b.name);
  for (const i of crafted()) if (i.building && !names.includes(i.building)) names.push(i.building);
  return names;
};
function colorFor(item) {
  if (!item || item.kind === 'raw') return '#8a8f96';
  const idx = buildingNames().indexOf(item.building);
  return idx < 0 ? '#8a8f96' : BUILDING_COLORS[idx % BUILDING_COLORS.length];
}
function initials(name) {
  const w = String(name).split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || '') + (w[1]?.[0] || w[0]?.[1] || '')).toUpperCase();
}
const ico = (item, name) => `<div class="ico" style="background:${colorFor(item)}">${esc(initials(name || item?.name))}</div>`;
const usedIn = (name) => crafted().filter(i => (i.slots || []).includes(name));

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
}
function fail(error, what) {
  if (!error) return false;
  console.error(error); toast(`Couldn't ${what}: ${error.message || error}`); return true;
}
function loadTargets() {
  try { const t = JSON.parse(localStorage.getItem('craftorio.targets')); if (Array.isArray(t) && t.length) return t; } catch {}
  return [{ name: '', qty: 64 }];
}
function saveTargets() { try { localStorage.setItem('craftorio.targets', JSON.stringify(state.targets)); } catch {} }

function modal(html, onMount) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal">${html}</div>`;
  bg.addEventListener('click', (e) => { if (e.target === bg) bg.remove(); });
  document.body.appendChild(bg);
  const close = () => bg.remove();
  bg.querySelectorAll('[data-close]').forEach(b => b.onclick = close);
  onMount?.(bg.querySelector('.modal'), close);
  return close;
}
const closeModals = () => document.querySelectorAll('.modal-bg').forEach(m => m.remove());

// ---------- data ----------
async function load() {
  const [it, bd] = await Promise.all([
    sb.from('craftorio_items').select('*').order('sort').order('name'),
    sb.from('craftorio_buildings').select('*').order('sort').order('name'),
  ]);
  if (fail(it.error, 'load items') || fail(bd.error, 'load buildings')) {
    $app.innerHTML = `<p class="muted">Couldn't load Craftorio data. Try refreshing.</p>`; return;
  }
  state.items = it.data; state.buildings = bd.data;
  document.getElementById('itemNames').innerHTML = state.items.map(i => `<option value="${esc(i.name)}">`).join('');
  render();
}

// ---------- auth ----------
function renderAuth() {
  const el = document.getElementById('auth');
  if (!state.session) {
    el.innerHTML = `<button class="btn ghost sm" id="signin">Sign in</button>`;
    el.querySelector('#signin').onclick = openSignIn;
  } else {
    el.innerHTML = `<span class="small muted hide-sm">${isAdmin() ? 'Editing' : 'View only'}</span> <button class="btn ghost sm" id="signout">Sign out</button>`;
    el.querySelector('#signout').onclick = () => sb.auth.signOut();
  }
}
function openSignIn() {
  modal(`
    <h3>Sign in</h3>
    <p class="muted small" style="margin:0 0 14px">Anyone can view Craftorio. Signing in is only needed to edit.</p>
    <button class="btn" id="google" style="width:100%">Sign in with Google</button>
    <details style="margin-top:12px"><summary class="small muted" style="cursor:pointer">Use an email link instead</summary>
      <div style="margin-top:8px;display:grid;gap:8px">
        <input type="email" id="email" placeholder="you@email.com" autocomplete="email">
        <button class="btn ghost" id="send">Email me a sign-in link</button>
        <div id="codeBox" class="hidden" style="display:grid;gap:8px">
          <p class="small muted" style="margin:0">Tap the link in the email, or enter the 6-digit code here.</p>
          <div class="row"><input id="code" class="grow" inputmode="numeric" placeholder="123456" maxlength="10"><button class="btn" id="verify">Verify</button></div>
        </div>
      </div>
    </details>
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn ghost" data-close>Cancel</button></div>`,
  (m) => {
    const redirect = location.origin + location.pathname;
    m.querySelector('#google').onclick = async () => {
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirect } });
      fail(error, 'start Google sign-in');
    };
    const email = m.querySelector('#email');
    m.querySelector('#send').onclick = async (e) => {
      const v = email.value.trim().toLowerCase(); if (!v) return;
      e.target.disabled = true; e.target.textContent = 'Sending…';
      const { error } = await sb.auth.signInWithOtp({ email: v, options: { emailRedirectTo: redirect } });
      e.target.disabled = false; e.target.textContent = 'Send again';
      if (fail(error, 'send the email')) return;
      m.querySelector('#codeBox').classList.remove('hidden'); toast('Email sent');
    };
    m.querySelector('#verify').onclick = async () => {
      const { error } = await sb.auth.verifyOtp({ email: email.value.trim().toLowerCase(), token: m.querySelector('#code').value.trim(), type: 'email' });
      if (!fail(error, 'verify the code')) closeModals();
    };
  });
}

// ---------- tabs ----------
document.getElementById('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]'); if (!b) return;
  setTab(b.dataset.tab);
});
function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  render(); window.scrollTo(0, 0);
}
function render() {
  renderAuth();
  if (state.tab === 'items') renderItems();
  else if (state.tab === 'calc') renderCalc();
  else if (state.tab === 'buses') renderBuses();
  else if (state.tab === 'storage') renderStorage();
  else renderProgress();
}

// ---------- Items tab ----------
function itemCard(i) {
  const sub = i.kind === 'raw'
    ? esc(i.source || 'No source yet')
    : `${i.tier > 1 ? `T${i.tier} · ` : ''}makes ${i.output_count}${i.category && !(i.building || '').includes(i.category) ? ` · ${esc(i.category)}` : ''}`;
  return `<div class="item" data-item="${esc(i.name)}">
    ${ico(i)}
    <div class="grow"><div class="name">${esc(i.name)} ${i.needs_verify ? '<span class="flag" title="Verify in-game">⚠︎</span>' : ''}</div>
    <div class="small muted">${sub}</div></div>
    <span class="pill ${i.status}">${i.status}</span>
  </div>`;
}
function renderItems() {
  const chips = ['All', ...buildingNames().filter(b => crafted().some(i => i.building === b)), 'Raw inputs'];
  const q = state.search.trim().toLowerCase();
  const tierOk = (i) => i.kind === 'raw' || state.tier === 'All' || `T${i.tier}` === state.tier;
  const match = (i) => tierOk(i) && (!q || i.name.toLowerCase().includes(q) || (i.slots || []).some(s => s && s.toLowerCase().includes(q)));
  const tiers = ['All', ...[...new Set(crafted().map(i => i.tier))].sort().map(t => `T${t}`)];
  const groups = [];
  for (const b of buildingNames()) {
    if (state.filter !== 'All' && state.filter !== b) continue;
    const list = crafted().filter(i => i.building === b && match(i));
    if (list.length) groups.push([b, list]);
  }
  const orphan = crafted().filter(i => !buildingNames().includes(i.building) && match(i));
  if (orphan.length && state.filter === 'All') groups.push(['No building', orphan]);
  if (state.filter === 'All' || state.filter === 'Raw inputs') {
    const list = raws().filter(match);
    if (list.length) groups.push(['Raw inputs', list]);
  }
  $app.innerHTML = `
    <div class="row">
      <input id="search" class="grow" type="search" placeholder="Search items or ingredients…" value="${esc(state.search)}">
      ${isAdmin() ? '<button class="btn" id="add">+ Item</button>' : ''}
    </div>
    <div class="chips">${chips.map(c => `<button class="chip ${c === state.filter ? 'on' : ''}" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <div class="chips" style="padding-top:0">${tiers.map(t => `<button class="chip ${t === state.tier ? 'on' : ''}" data-tier="${t}">${t === 'All' ? 'All tiers' : `Tier ${t.slice(1)}`}</button>`).join('')}</div>
    <p class="small muted" style="margin:0">${crafted().length} crafted · ${raws().length} raw inputs</p>
    ${groups.map(([name, list]) => `<h2>${esc(name)} <span class="small">${list.length}</span></h2><div class="list">${list.map(itemCard).join('')}</div>`).join('')
      || '<p class="muted">Nothing matches.</p>'}`;
  const s = $app.querySelector('#search');
  s.oninput = () => { state.search = s.value; const pos = s.selectionStart; renderItems(); const n = $app.querySelector('#search'); n.focus(); n.setSelectionRange(pos, pos); };
  $app.querySelectorAll('[data-chip]').forEach(c => c.onclick = () => { state.filter = c.dataset.chip; renderItems(); });
  $app.querySelectorAll('[data-tier]').forEach(c => c.onclick = () => { state.tier = c.dataset.tier; renderItems(); });
  $app.querySelectorAll('[data-item]').forEach(c => c.onclick = () => openItem(c.dataset.item));
  $app.querySelector('#add')?.addEventListener('click', () => editItem(null));
}

function gridHtml(item) {
  const slots = item.slots || Array(9).fill(null);
  return `<div class="row" style="gap:14px;margin:12px 0">
    <div class="grid3">${slots.map(s => s
      ? `<div class="slot" data-goto="${esc(s)}" title="${esc(s)}">${esc(s)}</div>`
      : `<div class="slot empty disabled" title="Disabled slot"></div>`).join('')}</div>
    <div class="arrow">→</div>
    <div class="grid3" style="grid-template-columns:76px"><div class="slot out empty"><b>${esc(item.name)}</b><br>×${item.output_count}</div></div>
  </div>`;
}
function openItem(name) {
  const item = itemByName(name);
  if (!item) { toast(`${name} isn't in the item list yet`); return; }
  const uses = usedIn(name);
  const counts = [...ingredientCounts(item.slots)];
  closeModals();
  modal(`
    <div class="row" style="align-items:flex-start">${ico(item)}<div class="grow">
      <h3>${esc(item.name)}</h3>
      <div class="small muted">${item.kind === 'raw' ? 'Raw input' : `${esc(item.building || 'No building')} · ${esc(item.category || '')}`} · <span class="pill ${item.status}">${item.status}</span></div>
    </div></div>
    ${item.needs_verify ? '<p class="flag">⚠︎ Recipe not verified in-game yet.</p>' : ''}
    ${item.kind === 'crafted' ? `
      ${gridHtml(item)}
      <p class="small" style="margin:0 0 8px"><b>Per craft:</b> ${counts.map(([n, c]) => `${c}× <span class="link" data-goto="${esc(n)}">${esc(n)}</span>`).join(', ')}</p>`
    : `<p><b>Source:</b> ${esc(item.source || '—')}<br><b>Automation:</b> ${esc(item.automation || '—')}</p>`}
    <p class="small" style="margin:0 0 8px">${item.kind === 'crafted' ? `<b>Tier</b> ${item.tier} · ` : ''}<b>Stacks to</b> ${item.stack_size} · <b>Cap:</b> ${capText(item)}</p>
    ${item.notes ? `<p class="small"><b>Notes:</b> ${esc(item.notes)}</p>` : ''}
    <p class="small"><b>Used in:</b> ${uses.length ? uses.map(u => `<span class="link" data-goto="${esc(u.name)}">${esc(u.name)}</span>`).join(', ') : '<span class="muted">nothing yet</span>'}</p>
    <div class="row" style="justify-content:flex-end;margin-top:14px">
      ${isAdmin() ? '<button class="btn ghost" id="edit">Edit</button>' : ''}
      ${item.kind === 'crafted' ? '<button class="btn ghost" id="calc">Calculate</button>' : ''}
      <button class="btn" data-close>Close</button>
    </div>`,
  (m, close) => {
    m.querySelectorAll('[data-goto]').forEach(el => el.onclick = () => openItem(el.dataset.goto));
    m.querySelector('#edit')?.addEventListener('click', () => { close(); editItem(item); });
    m.querySelector('#calc')?.addEventListener('click', () => {
      close();
      const blank = state.targets.findIndex(t => !t.name);
      const t = { name: item.name, qty: item.output_count * 64 };
      if (blank >= 0) state.targets[blank] = t; else state.targets.push(t);
      saveTargets(); setTab('calc');
    });
  });
}

function editItem(item) {
  const isNew = !item;
  const it = item || { name: '', kind: 'crafted', building: state.filter !== 'All' && state.filter !== 'Raw inputs' ? state.filter : buildingNames()[0], category: '', output_count: 1, slots: Array(9).fill(null), source: '', automation: 'Fully automated', status: 'Planned', needs_verify: false, notes: '' };
  const slots = it.slots || Array(9).fill(null);
  modal(`
    <h3>${isNew ? 'Add item' : `Edit ${esc(it.name)}`}</h3>
    <div class="two" style="margin-top:12px">
      <div class="field"><label>Name</label><input id="f-name" value="${esc(it.name)}"></div>
      <div class="field"><label>Type</label><select id="f-kind">
        <option value="crafted" ${it.kind === 'crafted' ? 'selected' : ''}>Crafted</option>
        <option value="raw" ${it.kind === 'raw' ? 'selected' : ''}>Raw input</option></select></div>
    </div>
    <div id="crafted-fields">
      <div class="two">
        <div class="field"><label>Building</label><select id="f-building">${buildingNames().map(b => `<option ${b === it.building ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></div>
        <div class="field"><label>Category</label><input id="f-category" value="${esc(it.category || '')}" placeholder="e.g. Deepslate"></div>
      </div>
      <div class="two">
        <div class="field"><label>Output per craft</label><input id="f-out" type="number" min="1" value="${it.output_count || 1}"></div>
        <div class="field"><label>Tier</label><input id="f-tier" type="number" min="1" max="9" value="${it.tier || 1}"></div>
      </div>
      <div class="field"><label>Target output per hour (for bus demand)</label><input id="f-rate" type="number" min="1" value="${it.rate_per_hour || ''}" placeholder="not set"></div>
      <div class="field"><label>Crafter slots (leave blank for a disabled slot)</label>
        <div class="slots-edit">${slots.map((s, i) => `<input list="itemNames" data-slot="${i}" value="${esc(s || '')}" placeholder="${i + 1}">`).join('')}</div></div>
    </div>
    <div id="raw-fields">
      <div class="field"><label>Source</label><input id="f-source" value="${esc(it.source || '')}" placeholder="e.g. Iron farm"></div>
      <div class="field"><label>Automation</label><select id="f-auto">${AUTOMATION.map(a => `<option ${a === it.automation ? 'selected' : ''}>${a}</option>`).join('')}</select></div>
    </div>
    <div class="two">
      <div class="field"><label>Stack size</label><select id="f-stack">${[64, 16, 1].map(n => `<option ${n === (it.stack_size || 64) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="field"><label>As an ingredient</label><select id="f-bus">${[['auto', 'Auto (bus if 2+ users)'], ['bus', 'Always a bus'], ['direct', 'Direct feed']].map(([v, l]) => `<option value="${v}" ${v === (it.bus_mode || 'auto') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    </div>
    <div class="two">
      <div class="field"><label>Cap container</label><select id="f-cap"><option value="">None</option>${Object.keys(CONTAINERS).map(c => `<option ${c === it.cap_container ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div class="field"><label>Cap signal (1–15)</label><input id="f-sig" type="number" min="1" max="15" value="${it.cap_signal || ''}"></div>
    </div>
    <div class="two">
      <div class="field"><label>Status</label><select id="f-status">${STATUSES.map(s => `<option ${s === it.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="field"><label>&nbsp;</label><label class="row" style="font-size:14px;color:var(--text)"><input type="checkbox" id="f-verify" ${it.needs_verify ? 'checked' : ''}> Needs in-game check</label></div>
    </div>
    <div class="field"><label>Notes</label><textarea id="f-notes">${esc(it.notes || '')}</textarea></div>
    <div class="row" style="margin-top:6px">
      ${isNew ? '' : '<button class="btn danger" id="del">Delete</button>'}
      <span class="grow"></span>
      <button class="btn ghost" data-close>Cancel</button>
      <button class="btn" id="save">Save</button>
    </div>`,
  (m, close) => {
    const kind = m.querySelector('#f-kind');
    const sync = () => {
      m.querySelector('#crafted-fields').classList.toggle('hidden', kind.value !== 'crafted');
      m.querySelector('#raw-fields').classList.toggle('hidden', kind.value !== 'raw');
    };
    kind.onchange = sync; sync();

    m.querySelector('#save').onclick = async (e) => {
      const name = m.querySelector('#f-name').value.trim();
      if (!name) return toast('Give it a name');
      if (state.items.some(i => i.name.toLowerCase() === name.toLowerCase() && i.id !== it.id)) return toast(`${name} already exists`);
      const row = {
        name, kind: kind.value,
        status: m.querySelector('#f-status').value,
        needs_verify: m.querySelector('#f-verify').checked,
        notes: m.querySelector('#f-notes').value.trim() || null,
        stack_size: +m.querySelector('#f-stack').value,
        bus_mode: m.querySelector('#f-bus').value,
        cap_container: m.querySelector('#f-cap').value || null,
        cap_signal: parseInt(m.querySelector('#f-sig').value, 10) || null,
      };
      if (row.cap_signal && (row.cap_signal < 1 || row.cap_signal > 15)) return toast('Signal must be 1–15');
      if (row.kind === 'crafted') {
        const sl = [...m.querySelectorAll('[data-slot]')].map(x => x.value.trim() || null);
        if (!sl.some(Boolean)) return toast('Fill at least one crafter slot');
        const unknown = [...new Set(sl.filter(s => s && s !== name && !itemByName(s) && s !== it.name))];
        if (unknown.length) return toast(`Add these items first: ${unknown.join(', ')}`);
        if (sl.includes(name)) return toast("An item can't be its own ingredient");
        const out = parseInt(m.querySelector('#f-out').value, 10);
        if (!(out > 0)) return toast('Output must be at least 1');
        const tier = parseInt(m.querySelector('#f-tier').value, 10) || 1;
        const rate = parseInt(m.querySelector('#f-rate').value, 10) || null;
        const hop = Object.fromEntries(Object.entries(it.hoppers || {}).filter(([k]) => sl.includes(k)));
        Object.assign(row, { building: m.querySelector('#f-building').value, category: m.querySelector('#f-category').value.trim() || null, output_count: out, slots: sl, source: null, automation: null, tier: Math.min(9, Math.max(1, tier)), rate_per_hour: rate, hoppers: hop });
      } else {
        Object.assign(row, { building: null, category: 'Raw', output_count: null, slots: null, tier: 1, rate_per_hour: null, hoppers: {}, source: m.querySelector('#f-source').value.trim() || null, automation: m.querySelector('#f-auto').value });
      }
      e.target.disabled = true;
      let res;
      if (isNew) {
        row.sort = Math.max(0, ...state.items.map(i => i.sort || 0)) + 1;
        res = await sb.from('craftorio_items').insert(row).select().single();
      } else {
        res = await sb.from('craftorio_items').update(row).eq('id', it.id).select().single();
      }
      e.target.disabled = false;
      if (fail(res.error, 'save')) return;
      // Renamed: point every recipe that used the old name at the new one.
      if (!isNew && it.name !== name) {
        for (const u of usedIn(it.name)) {
          const ns = u.slots.map(s => s === it.name ? name : s);
          const hop = { ...(u.hoppers || {}) };
          if (it.name in hop) { hop[name] = hop[it.name]; delete hop[it.name]; }
          const r = await sb.from('craftorio_items').update({ slots: ns, hoppers: hop }).eq('id', u.id);
          if (fail(r.error, `update ${u.name}`)) break;
        }
      }
      close(); toast('Saved'); await load();
    };
    m.querySelector('#del')?.addEventListener('click', async () => {
      const uses = usedIn(it.name);
      if (uses.length) return toast(`Used in ${uses.map(u => u.name).join(', ')}. Change those first.`);
      if (!confirm(`Delete ${it.name}?`)) return;
      const { error } = await sb.from('craftorio_items').delete().eq('id', it.id);
      if (fail(error, 'delete')) return;
      close(); toast('Deleted'); await load();
    });
  });
}

// ---------- Calculator tab ----------
function renderCalc() {
  const valid = state.targets.filter(t => t.name && itemByName(t.name) && t.qty > 0);
  const unknown = state.targets.filter(t => t.name && !itemByName(t.name));
  const r = calculate(state.items, valid);
  const totalRaw = r.raw.reduce((a, x) => a + x.qty, 0);
  $app.innerHTML = `
  <div class="calc-wrap">
    <div class="card">
      <b>What do you want to make?</b>
      <div style="margin-top:10px" id="targets">
        ${state.targets.map((t, i) => `<div class="target">
          <input list="itemNames" data-tname="${i}" value="${esc(t.name)}" placeholder="Item">
          <input type="number" min="1" data-tqty="${i}" value="${t.qty}">
          <button class="btn ghost sm" data-tdel="${i}" title="Remove">✕</button>
        </div>`).join('')}
      </div>
      ${unknown.length ? `<p class="flag small">Not in the item list: ${unknown.map(t => esc(t.name)).join(', ')}</p>` : ''}
      <div class="row"><button class="btn ghost sm" id="addT">+ Add item</button><button class="btn ghost sm" id="clearT">Clear</button></div>
      <p class="small muted" style="margin-bottom:0">Amounts are in items. 64 = one stack. Smelted items (stone, smooth stone, glass, smooth quartz) count as raw inputs.</p>
    </div>
    <div>
      ${!valid.length ? '<p class="muted">Pick an item to see everything it takes, down to raw inputs.</p>' : `
      ${r.missing.length ? `<p class="flag">Missing from the item list: ${r.missing.map(esc).join(', ')}</p>` : ''}
      ${r.cycle ? `<p class="flag">Recipe loop found at ${esc(r.cycle)}. Check that recipe.</p>` : ''}
      <h2 style="margin-top:0">Raw inputs <span class="small">${fmt(totalRaw)} items</span></h2>
      <div class="card" style="padding:4px 8px"><table>
        <tr><th>Item</th><th class="num">Amount</th><th class="hide-sm">Source</th></tr>
        ${r.raw.map(x => `<tr>
          <td><span class="link" data-goto="${esc(x.name)}">${esc(x.name)}</span><div class="small muted show-sm">${esc(x.item.source || '')}</div></td>
          <td class="num"><b>${fmt(x.qty)}</b><div class="small muted">${stacks(x.qty, x.item.stack_size || 64)}</div></td>
          <td class="hide-sm small">${esc(x.item.source || '')}<div class="muted">${esc(x.item.automation || '')}</div></td>
        </tr>`).join('')}
      </table></div>
      <h2>Crafting steps <span class="small">in order</span></h2>
      <div class="card" style="padding:4px 8px"><table>
        <tr><th>Item</th><th class="num">Crafts</th><th class="num">Makes</th><th class="num">Spare</th></tr>
        ${r.steps.map(s => `<tr>
          <td><span class="link" data-goto="${esc(s.name)}">${esc(s.name)}</span><div class="small muted">${esc(s.item.building || '')}</div></td>
          <td class="num">${fmt(s.crafts)}</td>
          <td class="num">${fmt(s.produced)}</td>
          <td class="num ${s.surplus ? '' : 'muted'}">${fmt(s.surplus)}</td>
        </tr>`).join('')}
      </table></div>`}
    </div>
  </div>`;
  const rerender = () => { saveTargets(); renderCalc(); };
  $app.querySelectorAll('[data-tname]').forEach(el => el.onchange = () => { state.targets[+el.dataset.tname].name = el.value.trim(); rerender(); });
  $app.querySelectorAll('[data-tqty]').forEach(el => el.onchange = () => { state.targets[+el.dataset.tqty].qty = Math.max(1, parseInt(el.value, 10) || 1); rerender(); });
  $app.querySelectorAll('[data-tdel]').forEach(el => el.onclick = () => { state.targets.splice(+el.dataset.tdel, 1); if (!state.targets.length) state.targets.push({ name: '', qty: 64 }); rerender(); });
  $app.querySelector('#addT').onclick = () => { state.targets.push({ name: '', qty: 64 }); rerender(); $app.querySelector(`[data-tname="${state.targets.length - 1}"]`).focus(); };
  $app.querySelector('#clearT').onclick = () => { state.targets = [{ name: '', qty: 64 }]; rerender(); };
  $app.querySelectorAll('[data-goto]').forEach(el => el.onclick = () => openItem(el.dataset.goto));
}

// ---------- shared edits ----------
function capText(item) {
  const n = capItems(item.cap_container, item.cap_signal, item.stack_size || 64);
  if (n == null) return '<span class="muted">not set</span>';
  const st = stacks(n, item.stack_size || 64);
  return `${esc(item.cap_container)} at signal ${item.cap_signal} ≈ ${fmt(n)} items${st ? ` (${st})` : ''}`;
}
async function saveItem(id, patch, rerender) {
  const row = state.items.find(i => i.id === id); if (!row) return;
  const prev = {}; for (const k in patch) prev[k] = row[k];
  Object.assign(row, patch); rerender();
  const { error } = await sb.from('craftorio_items').update(patch).eq('id', id);
  if (fail(error, 'save')) { Object.assign(row, prev); rerender(); }
}

// ---------- Buses tab ----------
function renderBuses() {
  const hub = state.buildings.find(b => /sort/i.test(b.name))?.name || 'Sorting Hub';
  const all = tracks(state.items, hub);
  const list = all.filter(t => state.busFilter === 'All' || (state.busFilter === 'Bus' ? t.mode === 'bus' : t.mode === 'direct'));
  const busN = all.filter(t => t.mode === 'bus').length;
  const admin = isAdmin();
  $app.innerHTML = `
    <div class="list" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
      <div class="card"><div class="small muted">Ingredient tracks</div><b style="font-size:22px">${all.length}</b></div>
      <div class="card"><div class="small muted">Buses</div><b style="font-size:22px">${busN}</b></div>
      <div class="card"><div class="small muted">Direct feeds</div><b style="font-size:22px">${all.length - busN}</b></div>
      <div class="card"><div class="small muted">Hoppers entered</div><b style="font-size:22px">${fmt(all.reduce((a, t) => a + t.hoppers, 0))}</b></div>
    </div>
    <p class="small muted">One track per ingredient, each carrying a single item type. An ingredient used by 2 or more crafters gets a bus, otherwise it's fed directly, unless you've set it otherwise. Demand per hour comes from each station's target output per hour.</p>
    <div class="chips">${['All', 'Bus', 'Direct'].map(c => `<button class="chip ${c === state.busFilter ? 'on' : ''}" data-bf="${c}">${c}</button>`).join('')}</div>
    ${list.map(t => `
      <div class="card" style="margin-bottom:10px">
        <div class="row">
          ${ico(t.item, t.name)}
          <div class="grow"><span class="link" data-goto="${esc(t.name)}"><b>${esc(t.name)}</b></span>
            <div class="small muted">From ${esc(t.from)} · stops at ${t.route.map(esc).join(', ')}</div></div>
          ${admin && t.item ? `<select data-mode="${t.item.id}" class="small">${[['auto', `Auto (${t.stations.length >= 2 ? 'bus' : 'direct'})`], ['bus', 'Bus'], ['direct', 'Direct']].map(([v, l]) => `<option value="${v}" ${v === t.setMode ? 'selected' : ''}>${l}</option>`).join('')}</select>`
            : `<span class="pill" style="background:${t.mode === 'bus' ? 'var(--accent2)' : 'var(--panel2)'};color:${t.mode === 'bus' ? '#111' : 'var(--text)'}">${t.mode === 'bus' ? 'Bus' : 'Direct'}</span>`}
        </div>
        <div style="overflow-x:auto"><table style="margin-top:6px;min-width:440px">
          <tr><th>Station</th><th class="num">Per craft</th><th class="num">Target/hr</th><th class="num">Needs/hr</th><th class="num">Hoppers</th></tr>
          ${t.stations.map(s => `<tr>
            <td><span class="link" data-goto="${esc(s.station.name)}">${esc(s.station.name)}</span><div class="small muted">${esc(s.station.building || '')}</div></td>
            <td class="num">${s.per}</td>
            <td class="num">${admin ? `<input type="number" min="1" data-rate="${s.station.id}" value="${s.station.rate_per_hour || ''}" placeholder="—" style="width:76px;text-align:right">` : (s.station.rate_per_hour ? fmt(s.station.rate_per_hour) : '<span class="muted">—</span>')}</td>
            <td class="num">${s.perHour != null ? fmt(s.perHour) : '<span class="muted">—</span>'}</td>
            <td class="num">${admin ? `<input type="number" min="0" data-hop="${s.station.id}" data-ing="${esc(t.name)}" value="${s.hoppers ?? ''}" placeholder="—" style="width:60px;text-align:right">` : (s.hoppers ?? '<span class="muted">—</span>')}</td>
          </tr>`).join('')}
          <tr><td><b>Track total</b></td><td></td><td></td>
            <td class="num"><b>${t.perHour != null ? fmt(t.perHour) : '—'}</b>${t.ratesMissing && t.perHour != null ? `<div class="small muted">${t.ratesMissing} not set</div>` : ''}</td>
            <td class="num"><b>${t.hoppers || '—'}</b></td></tr>
        </table></div>
      </div>`).join('')}`;
  $app.querySelectorAll('[data-bf]').forEach(c => c.onclick = () => { state.busFilter = c.dataset.bf; renderBuses(); });
  $app.querySelectorAll('[data-goto]').forEach(el => el.onclick = () => openItem(el.dataset.goto));
  $app.querySelectorAll('[data-mode]').forEach(el => el.onchange = () => saveItem(+el.dataset.mode, { bus_mode: el.value }, renderBuses));
  $app.querySelectorAll('[data-rate]').forEach(el => el.onchange = () => {
    const v = parseInt(el.value, 10); saveItem(+el.dataset.rate, { rate_per_hour: v > 0 ? v : null }, renderBuses);
  });
  $app.querySelectorAll('[data-hop]').forEach(el => el.onchange = () => {
    const it = state.items.find(i => i.id === +el.dataset.hop);
    const hop = { ...(it.hoppers || {}) }; const v = parseInt(el.value, 10);
    if (v >= 0) hop[el.dataset.ing] = v; else delete hop[el.dataset.ing];
    saveItem(it.id, { hoppers: hop }, renderBuses);
  });
}

// ---------- Storage tab ----------
function renderStorage() {
  const q = state.storeSearch.trim().toLowerCase();
  const list = [...crafted(), ...raws()].filter(i => !q || i.name.toLowerCase().includes(q));
  const admin = isAdmin();
  const set = state.items.filter(i => capItems(i.cap_container, i.cap_signal) != null).length;
  $app.innerHTML = `
    <div class="row"><input id="ssearch" class="grow" type="search" placeholder="Search items…" value="${esc(state.storeSearch)}"></div>
    <p class="small muted">${set} of ${state.items.length} items have a cap. The cap is the comparator signal from the item's storage container that stops production. "≈ items" is the fewest of that item that reaches the signal: signal = 1 + floor(fullness × 14).</p>
    <div class="card" style="padding:4px 8px"><table>
      <tr><th>Item</th><th>Container</th><th class="num">Signal</th><th class="num">≈ Items</th></tr>
      ${list.map(i => {
        const n = capItems(i.cap_container, i.cap_signal, i.stack_size || 64);
        return `<tr>
          <td><span class="link" data-goto="${esc(i.name)}">${esc(i.name)}</span><div class="small muted">${i.kind === 'raw' ? 'Raw' : esc(i.building || '')}${i.stack_size !== 64 ? ` · stacks to ${i.stack_size}` : ''}</div></td>
          <td>${admin ? `<select data-cap="${i.id}"><option value="">—</option>${Object.keys(CONTAINERS).map(c => `<option ${c === i.cap_container ? 'selected' : ''}>${c}</option>`).join('')}</select>` : esc(i.cap_container || '—')}</td>
          <td class="num">${admin ? `<input type="number" min="1" max="15" data-sig="${i.id}" value="${i.cap_signal || ''}" placeholder="—" style="width:56px;text-align:right">` : (i.cap_signal || '—')}</td>
          <td class="num">${n != null ? `${fmt(n)}<div class="small muted">${stacks(n, i.stack_size || 64)}</div>` : '<span class="muted">—</span>'}</td>
        </tr>`;
      }).join('')}
    </table></div>`;
  const s = $app.querySelector('#ssearch');
  s.oninput = () => { state.storeSearch = s.value; const pos = s.selectionStart; renderStorage(); const n = $app.querySelector('#ssearch'); n.focus(); n.setSelectionRange(pos, pos); };
  $app.querySelectorAll('[data-goto]').forEach(el => el.onclick = () => openItem(el.dataset.goto));
  $app.querySelectorAll('[data-cap]').forEach(el => el.onchange = () => saveItem(+el.dataset.cap, { cap_container: el.value || null }, renderStorage));
  $app.querySelectorAll('[data-sig]').forEach(el => el.onchange = () => {
    const v = parseInt(el.value, 10);
    if (el.value && !(v >= 1 && v <= 15)) { toast('Signal must be 1–15'); el.value = ''; return; }
    saveItem(+el.dataset.sig, { cap_signal: v || null }, renderStorage);
  });
}

// ---------- Progress tab ----------
function bar(list) {
  const n = list.length || 1;
  const c = (s) => list.filter(x => x.status === s).length;
  return `<div class="progress">
    <i style="width:${c('Done') / n * 100}%;background:var(--done)"></i>
    <i style="width:${c('Building') / n * 100}%;background:var(--building)"></i>
  </div><div class="small muted" style="margin-top:4px">${c('Done')} done · ${c('Building')} building · ${c('Planned')} planned</div>`;
}
function statusCtl(kind, id, status) {
  if (!isAdmin()) return `<span class="pill ${status}">${status}</span>`;
  return `<div class="seg">${STATUSES.map(s => `<button class="${s} ${s === status ? 'on' : ''}" data-set="${kind}:${id}:${s}">${s}</button>`).join('')}</div>`;
}
function prow(kind, x, sub) {
  return `<div class="prow">
    <div class="grow"><div><span class="link" data-open="${kind}:${x.id}">${esc(x.name)}</span></div>${sub ? `<div class="small muted">${sub}</div>` : ''}</div>
    ${statusCtl(kind, x.id, x.status)}
  </div>`;
}
function renderProgress() {
  const sections = [
    ['Buildings', state.buildings, 'b', (b) => esc([b.theme, b.notes].filter(Boolean).join(' · '))],
    ['Raw input farms', raws(), 'i', (i) => esc([i.source, i.automation].filter(Boolean).join(' · '))],
  ];
  $app.innerHTML = `
    <div class="list" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">
      ${[['Buildings', state.buildings], ['Raw input farms', raws()], ['Autocrafters', crafted()]].map(([t, l]) =>
        `<div class="card"><b>${t}</b><div style="margin-top:8px">${bar(l)}</div></div>`).join('')}
    </div>
    ${!isAdmin() ? '<p class="small muted">View only. Sign in as Matt to update progress.</p>' : ''}
    ${sections.map(([title, list, kind, sub]) => `
      <h2>${title} ${kind === 'b' && isAdmin() ? '<button class="btn ghost sm" id="addB">+ Building</button>' : ''}</h2>
      <div class="card" style="padding:2px 14px">${list.map(x => prow(kind, x, sub(x))).join('') || '<p class="muted">None yet.</p>'}</div>`).join('')}
    <h2>Autocrafters</h2>
    ${buildingNames().map(b => {
      const list = crafted().filter(i => i.building === b);
      if (!list.length) return '';
      const done = list.filter(i => i.status === 'Done').length;
      return `<details class="card" style="margin-bottom:8px"><summary style="cursor:pointer"><b>${esc(b)}</b> <span class="small muted">${done}/${list.length} done</span></summary>
        ${list.map(i => prow('i', i, i.needs_verify ? '⚠︎ verify recipe in-game' : '')).join('')}</details>`;
    }).join('')}`;

  $app.querySelectorAll('[data-set]').forEach(btn => btn.onclick = () => {
    const [kind, id, status] = btn.dataset.set.split(':');
    setStatus(kind, +id, status);
  });
  $app.querySelectorAll('[data-open]').forEach(el => el.onclick = () => {
    const [kind, id] = el.dataset.open.split(':');
    if (kind === 'i') openItem(state.items.find(i => i.id === +id).name);
    else openBuilding(state.buildings.find(b => b.id === +id));
  });
  $app.querySelector('#addB')?.addEventListener('click', () => editBuilding(null));
}
async function setStatus(kind, id, status) {
  const list = kind === 'b' ? state.buildings : state.items;
  const row = list.find(x => x.id === id); if (!row || row.status === status) return;
  const prev = row.status; row.status = status; renderProgress();
  const { error } = await sb.from(kind === 'b' ? 'craftorio_buildings' : 'craftorio_items').update({ status }).eq('id', id);
  if (fail(error, 'update status')) { row.status = prev; renderProgress(); }
}
function openBuilding(b) {
  const list = crafted().filter(i => i.building === b.name);
  modal(`
    <h3>${esc(b.name)}</h3>
    <div class="small muted"><span class="pill ${b.status}">${b.status}</span> ${esc(b.theme || '')}</div>
    ${b.notes ? `<p class="small"><b>Notes:</b> ${esc(b.notes)}</p>` : ''}
    <p class="small"><b>Makes (${list.length}):</b> ${list.map(i => `<span class="link" data-goto="${esc(i.name)}">${esc(i.name)}</span>`).join(', ') || '<span class="muted">nothing yet</span>'}</p>
    <div class="row" style="justify-content:flex-end">${isAdmin() ? '<button class="btn ghost" id="edit">Edit</button>' : ''}<button class="btn" data-close>Close</button></div>`,
  (m, close) => {
    m.querySelectorAll('[data-goto]').forEach(el => el.onclick = () => openItem(el.dataset.goto));
    m.querySelector('#edit')?.addEventListener('click', () => { close(); editBuilding(b); });
  });
}
function editBuilding(b) {
  const isNew = !b;
  const x = b || { name: '', theme: '', status: 'Planned', notes: '' };
  modal(`
    <h3>${isNew ? 'Add building' : `Edit ${esc(x.name)}`}</h3>
    <div class="field" style="margin-top:12px"><label>Name</label><input id="f-name" value="${esc(x.name)}"></div>
    <div class="field"><label>Theme / what it holds</label><input id="f-theme" value="${esc(x.theme || '')}"></div>
    <div class="field"><label>Status</label><select id="f-status">${STATUSES.map(s => `<option ${s === x.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
    <div class="field"><label>Notes</label><textarea id="f-notes">${esc(x.notes || '')}</textarea></div>
    <div class="row">${isNew ? '' : '<button class="btn danger" id="del">Delete</button>'}<span class="grow"></span><button class="btn ghost" data-close>Cancel</button><button class="btn" id="save">Save</button></div>`,
  (m, close) => {
    m.querySelector('#save').onclick = async () => {
      const name = m.querySelector('#f-name').value.trim();
      if (!name) return toast('Give it a name');
      const row = { name, theme: m.querySelector('#f-theme').value.trim() || null, status: m.querySelector('#f-status').value, notes: m.querySelector('#f-notes').value.trim() || null };
      let res;
      if (isNew) { row.sort = Math.max(0, ...state.buildings.map(y => y.sort || 0)) + 1; res = await sb.from('craftorio_buildings').insert(row); }
      else res = await sb.from('craftorio_buildings').update(row).eq('id', x.id);
      if (fail(res.error, 'save')) return;
      if (!isNew && x.name !== name) {
        const r = await sb.from('craftorio_items').update({ building: name }).eq('building', x.name);
        fail(r.error, 'move items to the new name');
      }
      close(); toast('Saved'); await load();
    };
    m.querySelector('#del')?.addEventListener('click', async () => {
      const n = crafted().filter(i => i.building === x.name).length;
      if (n) return toast(`${n} items are in ${x.name}. Move them first.`);
      if (!confirm(`Delete ${x.name}?`)) return;
      const { error } = await sb.from('craftorio_buildings').delete().eq('id', x.id);
      if (fail(error, 'delete')) return;
      close(); toast('Deleted'); await load();
    });
  });
}

// ---------- start ----------
// Opened from mattkrnr.github.io (?from=home): show "← Apps". Remembered for the tab so it survives sign-in redirects.
try {
  if (new URLSearchParams(location.search).get('from') === 'home') sessionStorage.setItem('fromHome', '1');
  if (sessionStorage.getItem('fromHome')) document.getElementById('homeLink').classList.remove('hidden');
} catch (_) {}
const { data } = await sb.auth.getSession();
state.session = data.session;
sb.auth.onAuthStateChange((_e, session) => {
  const changed = (session?.user?.id || null) !== (state.session?.user?.id || null);
  state.session = session;
  if (changed) { closeModals(); render(); if (session && !isAdmin()) toast('Signed in. Only Matt can edit, so this is view only.'); }
});
await load();
