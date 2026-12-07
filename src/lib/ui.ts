import qrcode from 'qrcode-generator';
import { getState, subscribe, levelInfo, isClubSession } from './store';
import { fmtPts, clp, ptsToClp } from './rules';
import { icon } from './icons';

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel);
export const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => Array.from(root.querySelectorAll<T>(sel));

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// ---------- Toast ----------
let toastTimer: number | undefined;
export function toast(msg: string, kind: 'ok' | 'error' | 'info' = 'ok') {
  const t = $('#toast');
  if (!t) return;
  const ico = kind === 'ok' ? 'checkCircle' : kind === 'error' ? 'info' : 'info';
  t.innerHTML = `${icon(ico, 'size-4 ' + (kind === 'error' ? 'text-red-300' : 'text-sun'))}<span>${esc(msg)}</span>`;
  t.classList.remove('hidden', 'toast-in');
  void t.offsetWidth;
  t.classList.add('toast-in', 'flex');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { t.classList.add('hidden'); t.classList.remove('flex'); }, 3600);
}

// ---------- Hoja modal (dialog nativo) ----------
export function openSheet(title: string, html: string, onMount?: (root: HTMLElement, close: () => void) => void) {
  const d = $<HTMLDialogElement>('#sheet');
  if (!d) return;
  const body = $('#sheet-body')!;
  $('#sheet-title')!.textContent = title;
  body.innerHTML = html;
  const close = () => d.close();
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  onMount?.(body, close);
}
export const closeSheet = () => { const d = $<HTMLDialogElement>('#sheet'); if (d?.open) d.close(); };

// ---------- Visor QR simulado y celebración de hitos ----------
export const viewfinderHtml = (hint: string) => `
  <div class="on-dark relative mx-auto grid aspect-square w-52 place-items-center overflow-hidden rounded-2xl bg-navy" aria-hidden="true">
    <span class="absolute left-3 top-3 size-8 rounded-tl-xl border-l-4 border-t-4 border-sun"></span>
    <span class="absolute right-3 top-3 size-8 rounded-tr-xl border-r-4 border-t-4 border-sun"></span>
    <span class="absolute bottom-3 left-3 size-8 rounded-bl-xl border-b-4 border-l-4 border-sun"></span>
    <span class="absolute bottom-3 right-3 size-8 rounded-br-xl border-b-4 border-r-4 border-sun"></span>
    ${icon('qr', 'size-20 text-mist/25')}
    <span id="laser" class="laser absolute inset-x-6 h-1 rounded-full bg-pitch"></span>
  </div>
  <p id="scan-status" class="mt-3 text-center text-sm font-semibold" role="status" aria-live="polite">${esc(hint)}</p>`;

/** Corre la animación del visor 1,2 s, cierra el modal y ejecuta la acción de lectura. */
export function runScan(root: HTMLElement, close: () => void, action: () => { ok: boolean; msg: string }, btn?: HTMLButtonElement) {
  if (btn) btn.disabled = true;
  const st = root.querySelector('#scan-status');
  if (st) st.textContent = 'Leyendo código…';
  setTimeout(() => {
    const done = root.querySelector('#scan-status');
    if (done) done.textContent = 'Código leído';
    close();
    const r = action();
    toast(r.msg, r.ok ? 'ok' : 'error');
  }, 1200);
}

export function celebrate(m: { kind: string; title: string; text: string; pts: number }) {
  openSheet('¡Logro desbloqueado!', `
    <div class="pop space-y-3 text-center">
      <span class="mx-auto grid size-16 place-items-center rounded-full bg-sun text-navy">${icon('trophy', 'size-8')}</span>
      <h3 class="text-xl font-extrabold">${esc(m.title)}</h3>
      <p class="text-sm muted">${esc(m.text)}</p>
      ${m.pts ? `<p class="text-3xl font-extrabold text-pitch tnum">+${fmtPts(m.pts)} pts</p>` : ''}
      <button type="button" id="cel-ok" class="btn-navy w-full">¡Genial!</button>
    </div>`, (root, close) => root.querySelector('#cel-ok')!.addEventListener('click', close));
}
if (typeof window !== 'undefined') {
  window.addEventListener('ec:milestone', (e) => celebrate((e as CustomEvent).detail));
}

// ---------- QR ----------
export function qrSvg(text: string, cls = 'w-full h-auto'): string {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  const size = n + 8;
  return `<svg class="${cls}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Código QR ${esc(text)}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#F5FBF9"/><path d="${d}" fill="#1a2b56"/></svg>`;
}

export function qrSheet(title: string, code: string, subtitle: string, payload: string) {
  openSheet(title, `
    <div class="mx-auto w-56 rounded-2xl border border-line bg-white p-3">${qrSvg(payload)}</div>
    <p class="mt-3 text-center text-2xl font-extrabold tracking-wider tnum">${esc(code)}</p>
    <p class="mx-auto mt-1 max-w-xs text-center text-sm muted">${esc(subtitle)}</p>
    <p class="mx-auto mt-3 max-w-xs rounded-xl bg-sun/40 px-3 py-2 text-center text-xs font-semibold">Si falla la lectura, recepción puede registrar este código a mano. Tus puntos se acreditan igual.</p>
  `);
}

// ---------- Cabecera, navegación y arranque común ----------
export function fillHeader() {
  const s = getState();
  $$('[data-bind="points"]').forEach((el) => (el.textContent = `${fmtPts(s.points)} pts`));
  $$('[data-bind="clp"]').forEach((el) => (el.textContent = clp(ptsToClp(s.points))));
  $$('[data-bind="name"]').forEach((el) => (el.textContent = s.profile?.name ?? ''));
  $$('[data-bind="initial"]').forEach((el) => (el.textContent = (s.profile?.name ?? '?').trim().charAt(0).toUpperCase()));
  $$('[data-bind="level"]').forEach((el) => (el.textContent = levelInfo(s.lifetime).name));
}

export function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* sin caché offline: la app sigue funcionando */ });
  }
}

interface BootOpts { auth?: 'player' | 'none' | 'club'; render: () => void }
/** Arranque común: control de acceso, cabecera, diálogo y re-render al cambiar el estado. */
export function boot({ auth = 'player', render }: BootOpts) {
  registerServiceWorker();
  const s = getState();
  if (auth === 'player' && (!s.profile || !s.session)) { location.replace('/'); return; }
  if (auth === 'club' && !isClubSession()) { /* la página muestra el PIN */ }
  document.documentElement.classList.remove('opacity-0');

  const d = $<HTMLDialogElement>('#sheet');
  d?.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  $('#sheet-close')?.addEventListener('click', () => d?.close());

  const run = () => { fillHeader(); render(); };
  run();
  subscribe(run);
  const flash = sessionStorage.getItem('ec:flash');
  if (flash) { sessionStorage.removeItem('ec:flash'); toast(flash); }
}

/** Pequeño atajo: delegación de eventos por data-action. */
export function onAction(root: HTMLElement | Document, handler: (action: string, el: HTMLElement, e: Event) => void) {
  root.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (el && !(el as HTMLButtonElement).disabled) handler(el.dataset.action!, el, e);
  });
}

export function downloadFile(name: string, text: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const entryRow = (h: { title: string; desc: string; pts: number; kind: string }) => {
  const sign = h.pts > 0 ? '+' : h.pts < 0 ? '−' : '';
  const color = h.kind === 'spend' ? 'text-clay' : h.kind === 'pending' ? 'text-navy/60' : 'text-pitch';
  const label = h.kind === 'pending' ? `${fmtPts(Math.abs(h.pts))} pts por acreditar en recepción` : h.pts === 0 ? '' : `${sign}${fmtPts(Math.abs(h.pts))} pts`;
  return `<li class="flex items-center justify-between gap-3 rounded-xl border border-line bg-white p-3"><div class="min-w-0"><p class="text-sm font-bold">${esc(h.title)}</p><p class="text-xs muted">${esc(h.desc)}</p></div><span class="shrink-0 text-sm font-extrabold tnum ${color}">${label}</span></li>`;
};

