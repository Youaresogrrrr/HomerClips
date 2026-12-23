// Controls a real HomerClips window through the DevTools protocol. Data stays in a separate folder.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function launch({ data, exe = path.resolve('node_modules/electron/dist/electron.exe'), args = ['.'], port = 9333 }) {
  const child = spawn(exe, [...args, `--remote-debugging-port=${port}`], { env: { ...process.env, HOMERCLIPS_DATA: data } });
  let log = '';
  child.stderr.on('data', (d) => { log += d; }); child.stdout.on('data', (d) => { log += d; });
  let page;
  for (let i = 0; i < 60 && !page; i++) { await wait(250); try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((p) => p.url.includes('index.html')); } catch { /* starting */ } }
  if (!page) { child.kill(); throw new Error(`Fenêtre introuvable\n${log}`); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let n = 0; const pending = new Map(); const consoleErrors = [];
  ws.onmessage = ({ data: raw }) => { const m = JSON.parse(raw); if (m.id) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') consoleErrors.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`); };
  const cdp = (method, params = {}) => new Promise((r) => { pending.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable');
  const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (!r.result) throw new Error(r.error.message); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'JS'); return r.result.result.value; };
  const until = async (expression, ms = 15000, label = expression) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await js(`Promise.resolve(${expression}).then((v) => !!v)`).catch((e) => { if (/context|navigat/i.test(e.message)) return null; throw e; }); if (v) return v; await wait(150); } throw new Error(`Délai dépassé : ${label}\n${log.slice(-1500)}`); };
  return {
    js, until, cdp, consoleErrors, log: () => log, pid: child.pid,
    api: (name, ...a) => js(`hc.call(${JSON.stringify(name)}, ...${JSON.stringify(a)})`),
    click: (text) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => (x.getAttribute('aria-label') || x.textContent).trim().startsWith(${JSON.stringify(text)})); if (!b) throw new Error('Bouton absent : ' + ${JSON.stringify(text)}); if (b.disabled) throw new Error('Bouton désactivé : ' + ${JSON.stringify(text)}); b.click(); return true; })()`),
    size: (width, height, scale = 1) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false }),
    shot: async (file) => { const r = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.result.data, 'base64')); },
    close: async () => { try { ws.close(); } catch { /* closed */ } child.kill(); await wait(500); },
  };
}
