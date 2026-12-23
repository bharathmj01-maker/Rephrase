import { Wllama } from './wllama.js';
import { british, compare, currency, names, reminders } from './checks.js';
import * as model from './model.js';

const $ = id => document.getElementById(id), status = t => { $('status').textContent = t; };
const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
let prompts, guide = readGuide(), engine, loading, running, checked = '', idle;

function readGuide() { try { return parseGuide(get('guide')); } catch { return null; } }
function parseGuide(text) {
  const g = JSON.parse(text), str = s => typeof s === 'string' && s.trim();
  if (!g) return null;
  if (!str(g.notes) || !(g.terms ?? []).every(str) || !(g.examples ?? []).every(e => str(e?.input) && str(e.output) && ['Friendly', 'Professional'].includes(e.style))) throw new Error('not a guide');
  reminders('', g.reminders); // a mistake in a pattern stops here
  if (!(g.reminders?.items ?? []).every(i => str(i?.message) && str(i.pattern) && new RegExp(i.pattern))) throw new Error('not a guide');
  return g;
}
const showGuide = () => { $('guideName').hidden = $('noGuide').hidden = !guide; remind(); };
function remind() {
  const notes = reminders($('input').value, guide?.reminders);
  $('reminder').firstElementChild.textContent = `Only you see this. ${guide?.reminders?.title ?? ''}`;
  $('reminder').lastElementChild.textContent = notes.join('\n'); $('reminder').hidden = !notes.length;
}

// ---- the AI model: 20 parts, so a broken download carries on where it stopped
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(model.name, { create: true });
const partSize = i => Math.min(model.part, model.size - i * model.part);
async function parts() {
  const dir = await folder();
  return Promise.all(model.hashes.map(async (_, i) => { try { const f = await (await dir.getFileHandle('part' + i)).getFile(); return f.size === partSize(i) ? f : null; } catch { return null; } }));
}
async function download() {
  const dir = await folder(), have = await parts(), todo = have.flatMap((f, i) => f ? [] : [i]);
  const need = todo.reduce((n, i) => n + partSize(i), 0), space = await navigator.storage.estimate();
  if (space.quota - space.usage < need + 2e8) throw new Error(`This browser has too little space. Free up about ${Math.ceil((need + 2e8) / 1e9)} GB on this PC and try again`);
  await navigator.storage.persist?.();
  const got = {}; let shown = 0;
  const show = () => {
    const done = model.size - need + Object.values(got).reduce((a, b) => a + b, 0);
    $('progress').value = done / model.size;
    if (Date.now() - shown > 500) { shown = Date.now(); status(`Downloading the AI model: ${(done / 1e9).toFixed(2)} of ${(model.size / 1e9).toFixed(2)} GB. Keep this tab open`); }
  };
  $('progress').hidden = false;
  const one = async i => {
    const from = i * model.part, r = await fetch(model.url, { headers: { Range: `bytes=${from}-${from + partSize(i) - 1}` }, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(900000) });
    if (r.status !== 206) throw new Error(`The download was refused (${r.status}). Your network may block it`);
    const data = new Uint8Array(partSize(i)); let at = 0;
    for (const reader = r.body.getReader(); ;) { const { done, value } = await reader.read(); if (done) break; data.set(value, at); got[i] = at += value.length; show(); }
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join('');
    if (at !== data.length || hash !== model.hashes[i]) throw new Error('Part of the download was damaged');
    const w = await (await dir.getFileHandle('part' + i, { create: true })).createWritable(); await w.write(data); await w.close();
  };
  let failed;
  const worker = async () => {
    while (todo.length && !failed) {
      const i = todo.shift();
      for (let tries = 1; ; tries++) try { await one(i); break; } catch (e) { got[i] = 0; if (tries === 3) { failed ??= e; return; } await new Promise(r => setTimeout(r, 2000 * tries)); }
    }
  };
  try { await Promise.all([worker(), worker()]); } finally { $('progress').hidden = true; }
  if (failed) throw failed instanceof TypeError || failed.name === 'TimeoutError' ? new Error('The download stopped. Check your internet, or your network may block huggingface.co') : failed;
}

// ---- the engine
function messages(style, text) {
  const m = [{ role: 'system', content: prompts.system + (guide ? '\n\n' + guide.notes : '') }];
  for (const e of [...prompts.examples, ...(guide?.examples ?? [])]) m.push({ role: 'user', content: `${prompts.styles[e.style]}:\n\n${e.input}` }, { role: 'assistant', content: e.output });
  return [...m, { role: 'user', content: `${prompts.styles[style]}:\n\n${text}` }];
}
const ask = (w, style, text, max, signal) => w.createChatCompletion({ messages: messages(style, text), stream: true, temperature: 0.2, max_tokens: max, cache_prompt: true, chat_template_kwargs: { enable_thinking: false }, abortSignal: signal });

function ready() { return loading ??= load().catch(e => { loading = null; engine?.exit().catch(() => {}); engine = null; throw e; }); }
async function load() {
  const files = await parts();
  if (files.includes(null)) throw new Error('The AI model is not complete. Reload this page to download the rest');
  status('Opening the AI model…');
  const wasm = await fetch('wllama.wasm.gz').then(r => { if (!r.ok) throw new Error('Part of this page could not be loaded. Reload it'); return new Response(r.body.pipeThrough(new DecompressionStream('gzip')), { headers: { 'Content-Type': 'application/wasm' } }).blob(); });
  const link = URL.createObjectURL(wasm);
  const w = engine = new Wllama({ default: link }, { suppressNativeLog: true }); w.setCompat(null);
  await w.loadModel([new Blob(files)], { n_ctx: 4096, n_parallel: 1, n_gpu_layers: 0, n_threads: Math.min(6, Math.max(2, navigator.hardwareConcurrency >> 1)), reasoning: false });
  URL.revokeObjectURL(link);
  // Reading the instructions takes a while, so the result is kept in this browser.
  const dir = await folder(), text = new TextEncoder().encode(JSON.stringify(messages('Friendly', '')) + '4.1.0');
  const key = 'warm-' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', text))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
  try { await w.restoreSlotState(new Uint8Array(await (await (await dir.getFileHandle(key)).getFile()).arrayBuffer())); }
  catch {
    status('Getting ready. This can take a minute the first time…');
    for await (const _ of await ask(w, 'Friendly', 'hello', 1)) { }
    try {
      const old = []; for await (const k of dir.keys()) if (k.startsWith('warm-')) old.push(k);
      for (const k of old) await dir.removeEntry(k);
      const f = await (await dir.getFileHandle(key, { create: true })).createWritable(); await f.write(await w.saveSlotState()); await f.close();
    } catch { /* it only means getting ready again next time */ }
  }
  status('Ready');
  rest();
  return w;
}
// Gives the memory back when Rephrase has not been used for a while.
function rest() { clearTimeout(idle); idle = setTimeout(unload, 20 * 60000); }
async function unload() { if (running) return rest(); const w = engine; engine = loading = null; await w?.exit().catch(() => {}); status('Resting to save memory. It wakes up when you use it'); }

// ---- the page
async function rephrase() {
  if (running) { running.abort(); return; }
  const text = $('input').value.trim(), style = document.querySelector('[name=style]:checked').value;
  if (!text) { status('Type a message first'); return; }
  const run = running = new AbortController(); let out = '', cut = false, note;
  $('go').textContent = 'Stop'; $('output').value = ''; $('copy').disabled = true; $('warning').hidden = true;
  try {
    const w = await ready(); clearTimeout(idle);
    if (run.signal.aborted) throw new DOMException('', 'AbortError');
    status('Rephrasing…'); const t = performance.now();
    for await (const c of await ask(w, style, text, 2000, run.signal)) {
      const choice = c.choices?.[0]; if (choice?.delta?.content) $('output').value = out += choice.delta.content;
      if (choice?.finish_reason === 'length') cut = true;
    }
    if (run.signal.aborted) throw new DOMException('', 'AbortError');
    $('output').value = names(british(currency(text, out.trim())), guide?.terms ?? []);
    note = cut ? 'The message was too long, so the result is cut off. Try a shorter piece' : out.trim() ? `Done in ${((performance.now() - t) / 1000).toFixed(1)} s. Check it before you send` : 'No result. Try again';
  } catch (e) { note = run.signal.aborted ? 'Stopped' : /context|too (long|large)/i.test(e.message) ? 'That message is too long. Try a shorter piece' : e.message; }
  running = null; checked = text; $('go').textContent = 'Rephrase (Enter)'; $('copy').disabled = !$('output').value.trim(); status(note); check(); if (engine) rest();
}
function check() {
  const { missing, added } = $('output').value.trim() ? compare(checked, $('output').value) : { missing: [], added: [] };
  const t = [missing.length && 'Missing from the result: ' + missing.join(', '), added.length && 'Not in your message: ' + added.join(', ')].filter(Boolean);
  $('warning').textContent = '⚠ ' + t.join('. '); $('warning').hidden = !t.length;
}
async function changeGuide(text) {
  if (running) { status('Wait for the current message to finish'); return; }
  try { const g = text ? parseGuide(text) : null; text ? localStorage.setItem('guide', text) : localStorage.removeItem('guide'); guide = g; }
  catch { status('That file is not a Rephrase team guide, or it is damaged'); return; }
  showGuide(); $('go').disabled = true;
  try { await loading?.catch(() => {}); if (engine) { const w = engine; engine = loading = null; await w.exit().catch(() => {}); await ready(); } status(text ? 'Team guide loaded' : 'Team guide removed'); }
  catch (e) { status(e.message); } finally { $('go').disabled = false; }
}
$('go').onclick = rephrase;
$('input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!running) rephrase(); } };
$('input').oninput = remind;
$('output').oninput = () => { if (!running) { check(); $('copy').disabled = !$('output').value.trim(); } };
$('copy').onclick = async () => {
  let done = true;
  try { await navigator.clipboard.writeText($('output').value.trim()); }
  catch { $('output').focus(); $('output').select(); done = document.execCommand('copy'); } // some browsers block the first way
  if (!done) { status('Press Ctrl+C to copy'); return; }
  status('Copied'); getSelection().removeAllRanges();
  // Empties the top box for the next message. The result stays, and so does a new message already being typed.
  if ($('input').value.trim() === checked) $('input').value = '';
  remind(); $('input').focus();
};
$('guide').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await changeGuide(f.size < 1e6 ? await f.text() : 'too big'); };
$('noGuide').onclick = () => changeGuide(null);
for (const r of document.querySelectorAll('[name=style]')) { r.checked = r.value === (get('style') ?? 'Friendly'); r.onchange = () => { try { localStorage.setItem('style', r.value); } catch { } }; }
$('clear').onclick = async () => {
  if (!confirm('Delete the AI model and your team guide from this browser? You would need to download the model again.')) return;
  running?.abort(); await engine?.exit().catch(() => {});
  try { await (await navigator.storage.getDirectory()).removeEntry(model.name, { recursive: true }); } catch { }
  localStorage.clear(); for (const k of await caches.keys()) if (k.startsWith('rephrase-')) await caches.delete(k);
  for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
  document.querySelector('main').textContent = 'Everything was deleted from this browser. You can close this tab.';
};
async function open() {
  $('welcome').hidden = true; $('tool').hidden = false; $('input').focus();
  try { await ready(); } catch (e) { status(e.message); }
}
$('start').onclick = async () => {
  $('start').disabled = true; status('Starting the download…');
  try { await download(); await open(); } catch (e) { status(e.message); $('start').disabled = false; $('start').textContent = 'Try again'; }
};
async function begin() {
  showGuide();
  if (!('serviceWorker' in navigator && navigator.storage?.getDirectory && 'DecompressionStream' in window && 'Suspending' in WebAssembly)) { status('This browser is too old for Rephrase. Please use an up-to-date Chrome or Edge'); return; }
  await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }); await navigator.serviceWorker.ready;
  if (!crossOriginIsolated && !sessionStorage.getItem('reloaded')) { sessionStorage.setItem('reloaded', '1'); location.reload(); return; }
  sessionStorage.removeItem('reloaded');
  prompts = await fetch('prompts.json').then(r => r.json());
  navigator.locks.request('rephrase', { ifAvailable: true }, async lock => {
    if (!lock) { status('Rephrase is already open in another tab. Use that one, or close it and reload this page'); return; }
    if ((await parts()).includes(null)) $('welcome').hidden = false; else open();
    await new Promise(() => { }); // keeps the lock while this tab is open
  });
}
begin().catch(e => status('Rephrase could not start: ' + e.message));
