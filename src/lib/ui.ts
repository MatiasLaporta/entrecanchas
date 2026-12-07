import qrcode from 'qrcode-generator';
import jsQR from 'jsqr';
import { getState, subscribe, levelInfo, isClubSession, qrPayload, referralCode, notifications, unreadNotifs, markNotifsSeen, addMemberRole, setAdminRole, type Booking } from './store';
import { fmtPts, clp, ptsToClp, courtName, fmtDateLong } from './rules';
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

// ---------- Escáner QR con cámara real ----------
type Milestone = { kind: string; title: string; text: string; pts: number };
let heldMilestones: Milestone[] | null = null;

export interface ScanResult { ok: boolean; msg: string }
export interface ScannerOpts {
  title: string;
  hint: string;
  /** Procesa el texto leído (o ingresado a mano) y devuelve el resultado a mostrar. */
  onCode: (code: string) => ScanResult;
  /** Código que usa el botón "Simular lectura demo"; null si no hay nada que simular. */
  demoCode: () => string | null;
}

/** Abre la cámara trasera en un modal, decodifica QR con jsQR y apaga la cámara al leer o al cerrar. */
export function openScanner(o: ScannerOpts) {
  const d = $<HTMLDialogElement>('#sheet');
  if (!d) return;
  let stream: MediaStream | null = null;
  let raf = 0;
  let handled = false;
  const stop = () => {
    cancelAnimationFrame(raf);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    const v = $<HTMLVideoElement>('#scan-video');
    if (v) v.srcObject = null;
  };
  d.addEventListener('close', stop, { once: true });
  window.addEventListener('pagehide', stop, { once: true });

  const view = () => `
    <div id="scan-frame" class="relative mx-auto aspect-square w-60 overflow-hidden rounded-2xl border-4 border-navy bg-navy">
      <video id="scan-video" class="absolute inset-0 size-full object-cover" playsinline muted></video>
      <span class="absolute left-2 top-2 size-8 rounded-tl-xl border-l-4 border-t-4 border-navy"></span>
      <span class="absolute right-2 top-2 size-8 rounded-tr-xl border-r-4 border-t-4 border-navy"></span>
      <span class="absolute bottom-2 left-2 size-8 rounded-bl-xl border-b-4 border-l-4 border-navy"></span>
      <span class="absolute bottom-2 right-2 size-8 rounded-br-xl border-b-4 border-r-4 border-navy"></span>
      <span id="laser" class="laser absolute inset-x-6 h-1 rounded-full bg-pitch"></span>
    </div>
    <canvas id="scan-canvas" class="hidden"></canvas>
    <p id="scan-status" class="mt-3 text-center text-sm font-semibold" role="status" aria-live="polite">${esc(o.hint)}</p>
    <details class="mt-3 text-center">
      <summary class="mx-auto inline-block min-h-11 cursor-pointer py-2.5 text-xs font-bold underline underline-offset-2">¿Sin cámara? Otras opciones</summary>
      <form id="scan-manual" class="mt-2 flex gap-2" novalidate>
        <label for="scan-code" class="sr-only">Código</label>
        <input id="scan-code" class="field uppercase" placeholder="LD-1234, EC-12345 o EC1|…" autocomplete="off" />
        <button type="submit" class="btn-navy shrink-0">Validar</button>
      </form>
      <button type="button" id="scan-demo" class="mt-2 min-h-11 text-xs font-bold underline underline-offset-2">Simular lectura demo</button>
    </details>`;

  const finish = (raw: string) => {
    if (handled) return;
    handled = true;
    stop();
    heldMilestones = [];
    const r = o.onCode(raw);
    const queued = heldMilestones;
    heldMilestones = null;
    const body = $('#sheet-body')!;
    body.innerHTML = `
      <div class="space-y-4 text-center" role="alert">
        <div class="on-dark rounded-2xl px-4 py-5 ${r.ok ? 'bg-pitch' : 'bg-red-700'} text-mist">
          <span class="mx-auto grid size-12 place-items-center rounded-full bg-mist/20">${icon(r.ok ? 'checkCircle' : 'x', 'size-7')}</span>
          <p class="mt-2 text-base font-extrabold leading-snug">${esc(r.msg)}</p>
        </div>
        <div class="grid grid-cols-2 gap-2.5"><button type="button" id="scan-again" class="btn-ghost">Escanear otro</button><button type="button" id="scan-done" class="btn-navy">Listo</button></div>
      </div>`;
    toast(r.msg, r.ok ? 'ok' : 'error');
    $('#scan-again')!.addEventListener('click', () => { handled = false; start(); });
    $('#scan-done')!.addEventListener('click', () => { d.close(); queued.forEach(celebrate); });
  };

  const wire = () => {
    $<HTMLFormElement>('#scan-manual')!.addEventListener('submit', (e) => { e.preventDefault(); finish($<HTMLInputElement>('#scan-code')!.value); });
    $('#scan-demo')!.addEventListener('click', () => {
      const c = o.demoCode();
      if (!c) { toast('No hay nada pendiente para simular.', 'error'); return; }
      finish(c);
    });
  };

  const setStatus = (t: string) => { const el = $('#scan-status'); if (el) el.textContent = t; };

  const start = async () => {
    openSheet(o.title, view());
    wire();
    const video = $<HTMLVideoElement>('#scan-video')!;
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('Este navegador no permite usar la cámara (requiere HTTPS). Ingresa el código manualmente.');
      $('#laser')?.classList.add('hidden');
      $<HTMLDetailsElement>('details')!.open = true;
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch {
      setStatus('No pudimos abrir la cámara (permiso rechazado o sin cámara). Ingresa el código manualmente.');
      $('#laser')?.classList.add('hidden');
      const det = $<HTMLDetailsElement>('details'); if (det) det.open = true;
      return;
    }
    if (!d.open || handled || !video.isConnected) { stop(); return; }
    video.srcObject = stream;
    await video.play().catch(() => {});
    const canvas = $<HTMLCanvasElement>('#scan-canvas')!;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    let last = 0;
    const tick = (t: number) => {
      if (!stream || !video.isConnected) { stop(); return; }
      if (t - last > 120 && video.readyState >= 2 && video.videoWidth) {
        last = t;
        const k = Math.min(1, 480 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
        if (hit?.data) { finish(hit.data); return; }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };
  start();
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
  window.addEventListener('ec:milestone', (e) => {
    const m = (e as CustomEvent).detail as Milestone;
    if (heldMilestones) heldMilestones.push(m); else celebrate(m);
  });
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

/** Muestra el QR a pantalla completa (fondo claro, tamaño máximo) para escanearlo desde otro dispositivo. */
export function qrFullscreen(code: string) {
  document.getElementById('qr-full')?.remove();
  const o = document.createElement('div');
  o.id = 'qr-full';
  o.className = 'fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-mist p-6';
  o.setAttribute('role', 'dialog'); o.setAttribute('aria-label', `Código QR ${code}`);
  o.innerHTML = `<div class="w-full max-w-[min(90vw,70vh)]">${qrSvg(qrPayload(code))}</div>
    <p class="text-3xl font-extrabold tracking-wider tnum">${esc(code)}</p>
    <button type="button" class="btn-navy min-h-11 px-6">Cerrar</button>`;
  const close = () => { o.remove(); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); document.removeEventListener('keydown', onKey); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  o.querySelector('button')!.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  document.body.appendChild(o);
  o.requestFullscreen?.().catch(() => {});
}
export const qrFullBtn = (code: string, cls = 'btn-ghost min-h-11 text-xs') =>
  `<button type="button" class="${cls}" data-action="qr-full" data-code="${esc(code)}">${icon('qr', 'size-4')} Ver QR en pantalla completa</button>`;

// ---------- Agendar (.ics) y compartir por WhatsApp ----------
const LOCATION = 'Club de Pádel y Tenis Los Domos, Lampa';
const icsEsc = (t: string) => t.replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => '\\' + c).replace(/\r?\n/g, '\\n');
const icsFold = (l: string) => l.replace(/(.{70})(?=.)/g, '$1\r\n ');
const icsLocal = (date: string, time: string) => date.replace(/-/g, '') + 'T' + time.replace(':', '') + '00';

export function bookingIcs(b: Booking): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Entre Canchas//Club Los Domos//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:${b.code}-${b.id}@entrecanchas.matiaslaporta.com`, `DTSTAMP:${stamp}`,
    `DTSTART:${icsLocal(b.date, b.start)}`, `DTEND:${icsLocal(b.date, b.end)}`,
    `SUMMARY:${icsEsc(`Partido en Club Los Domos - ${courtName(b.court)}`)}`,
    `LOCATION:${icsEsc(LOCATION)}`,
    `DESCRIPTION:${icsEsc(`Muestra el código #${b.code} en recepción para validar tu asistencia y sumar ${b.pts} puntos.`)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Tu partido empieza en 1 hora', 'TRIGGER:-PT1H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(icsFold).join('\r\n') + '\r\n';
}
export function bookingWhatsappUrl(b: Booking): string {
  const text = `¡Juguemos en Club Los Domos, Lampa! ${fmtDateLong(b.date)}, ${b.start}–${b.end} h, ${courtName(b.court)}. ` +
    `Usa mi código de referido ${referralCode()} en Entre Canchas y suma puntos en tu primer partido: ${location.origin}/?ref=${encodeURIComponent(referralCode())}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
/** Cuota por jugador: tarifa ÷ 4 en Pádel, ÷ 2 en Tenis. */
export const splitParts = (b: Pick<Booking, 'sport'>) => (b.sport === 'Pádel' ? 4 : 2);
export const splitAmount = (b: Pick<Booking, 'sport' | 'price'>) => Math.round(b.price / splitParts(b));
export const splitLine = (b: Booking) => `<p class="rounded-xl bg-sun/40 px-3 py-2 text-center text-xs font-bold tnum">Cuota por jugador (${splitParts(b)}): ${clp(splitAmount(b))} c/u</p>`;
export function splitWhatsappUrl(b: Booking): string {
  const code = referralCode();
  const text = `¡Hola! Reservé ${courtName(b.court)} en Club Los Domos (Lampa) el ${fmtDateLong(b.date)} a las ${b.start} h. `
    + `La cuota por persona es ${clp(splitAmount(b))} (${clp(b.price)} entre ${splitParts(b)} jugadores). Transfiérela y listo. `
    + `Súmate a Entre Canchas con mi código ${code} y gana puntos por jugar: ${location.origin}/?ref=${encodeURIComponent(code)}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
export const shareBtns = (code: string, cls = 'btn-ghost min-h-11 text-xs') => {
  const b = getState().bookings.find((x) => x.code === code);
  return `<div class="space-y-2">${b ? splitLine(b) : ''}<div class="grid grid-cols-2 gap-2"><button type="button" class="${cls}" data-action="ics" data-code="${esc(code)}">Agendar (.ics)</button>`
    + `<button type="button" class="${cls}" data-action="wa" data-code="${esc(code)}">Enviar a mi partner (WhatsApp)</button></div>`
    + `<button type="button" class="${cls} w-full" data-action="split" data-code="${esc(code)}">Cobrar cuota por WhatsApp</button></div>`;
};

/** El QR codifica un payload firmado (reserva/cupón) o el código del tótem; en pantalla se ve el código corto. */
export function qrSheet(title: string, code: string, subtitle: string, extra = '') {
  openSheet(title, `
    <div class="mx-auto w-56 rounded-2xl border border-line bg-white p-3">${qrSvg(qrPayload(code))}</div>
    <p class="mt-3 text-center text-2xl font-extrabold tracking-wider tnum">${esc(code)}</p>
    <p class="mx-auto mt-1 max-w-xs text-center text-sm muted">${esc(subtitle)}</p>
    <div class="mt-3 grid gap-2">${qrFullBtn(code, 'btn-navy min-h-11')}${extra}</div>
    <p class="mx-auto mt-3 max-w-xs rounded-xl bg-sun/40 px-3 py-2 text-center text-xs font-semibold">Si falla la lectura, recepción puede registrar este código a mano. Tus puntos se acreditan igual.</p>
  `);
}

// ---------- Comprobante imprimible (PDF) ----------
export const LOGO_SVG = `<svg class="size-12" viewBox="0 0 48 48" role="img" aria-label="Entre Canchas"><rect width="48" height="48" rx="12" fill="#1A2B56"/><rect x="1.5" y="1.5" width="45" height="45" rx="10.5" fill="none" stroke="#F3CD74" stroke-width="2"/><circle cx="24" cy="24" r="12" fill="#F3CD74"/><path d="M13.5 18.5c6 1.5 10.5 6.3 10.5 12.5M34.5 29.5C28.5 28 24 23.2 24 17" fill="none" stroke="#1A2B56" stroke-width="2.2" stroke-linecap="round"/></svg>`;

/** Vista limpia del comprobante: se imprime o se guarda como PDF desde el diálogo del navegador. */
export function printReceipt(b: Booking) {
  document.getElementById('print-receipt')?.remove();
  const s = getState();
  const row = (k: string, v: string) => `<div class="flex justify-between gap-4 border-b border-line py-2"><dt class="font-semibold">${esc(k)}</dt><dd class="text-right font-bold tnum">${esc(v)}</dd></div>`;
  const status = b.status === 'validada' ? 'Asistencia validada' : 'Pendiente de validación QR';
  const o = document.createElement('div');
  o.id = 'print-receipt';
  o.className = 'fixed inset-0 z-[90] overflow-auto bg-shell p-4';
  o.innerHTML = `<div class="no-print mx-auto mb-3 flex max-w-xl gap-2"><button type="button" class="btn-navy flex-1" data-r="print">Imprimir / Guardar PDF</button><button type="button" class="btn-ghost" data-r="close">Cerrar</button></div>
    <article class="receipt mx-auto max-w-xl rounded-2xl border border-line bg-white p-6">
      <header class="flex items-center gap-3 border-b-4 border-navy pb-4">${LOGO_SVG}<div><p class="text-xs font-bold text-pitch">Club de Pádel y Tenis Los Domos, Lampa</p><h1 class="text-2xl font-extrabold">Comprobante de reserva</h1></div></header>
      <dl class="mt-4 text-sm">
        ${row('Código', `#${b.code}`)}${row('Jugador', s.profile?.name ?? '')}${row('Deporte', b.sport)}${row('Cancha', courtName(b.court))}
        ${row('Fecha', fmtDateLong(b.date))}${row('Horario', `${b.start} – ${b.end} h`)}${row('Total a pagar en el club', clp(b.price))}
        ${row('Puntos al validar', `${fmtPts(b.pts)} pts`)}${row('Estado', status)}${row('Emitido', new Date().toLocaleString('es-CL'))}
      </dl>
      <div class="mx-auto mt-5 w-48">${qrSvg(qrPayload(b.code))}</div>
      <p class="mt-2 text-center text-2xl font-extrabold tracking-wider tnum">#${esc(b.code)}</p>
      <p class="mt-1 text-center text-xs muted">Presenta este código en recepción. Entre Canchas · entrecanchas.matiaslaporta.com</p>
    </article>`;
  const close = () => { o.remove(); document.body.classList.remove('printing-receipt'); };
  o.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-r]');
    if (t?.dataset.r === 'close') close();
    if (t?.dataset.r === 'print') window.print();
  });
  document.body.appendChild(o);
  document.body.classList.add('printing-receipt');
}

// ---------- Cabecera, navegación y arranque común ----------
export function fillHeader() {
  const s = getState();
  $$('[data-bind="points"]').forEach((el) => (el.textContent = `${fmtPts(s.points)} pts`));
  $$('[data-bind="clp"]').forEach((el) => (el.textContent = clp(ptsToClp(s.points))));
  $$('[data-bind="name"]').forEach((el) => (el.textContent = s.profile?.name ?? ''));
  $$('[data-bind="initial"]').forEach((el) => (el.textContent = (s.profile?.name ?? '?').trim().charAt(0).toUpperCase()));
  $$('[data-bind="level"]').forEach((el) => (el.textContent = levelInfo(s.lifetime).name));
  const unread = unreadNotifs(s).length;
  $$('[data-bind="notif-count"]').forEach((el) => { el.textContent = unread > 9 ? '9+' : String(unread); el.classList.toggle('hidden', !unread); });
  $('#bell')?.setAttribute('aria-label', unread ? `Notificaciones, ${unread} sin leer` : 'Notificaciones');
}

export function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* sin caché offline: la app sigue funcionando */ });
  }
}

// ---------- Campana de notificaciones ----------
function initBell() {
  const bell = $('#bell'), panel = $('#notif-panel');
  if (!bell || !panel) return;
  const close = () => { panel.classList.add('hidden'); bell.setAttribute('aria-expanded', 'false'); };
  bell.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!panel.classList.contains('hidden')) { close(); return; }
    const s = getState();
    const fresh = new Set(unreadNotifs(s).map((n) => n.id));
    const list = notifications(s);
    const ico: Record<string, string> = { info: 'info', pending: 'qr', gain: 'checkCircle', bonus: 'trophy' };
    panel.innerHTML = `<h2 class="px-1 pb-2 text-sm font-extrabold">Notificaciones</h2>` + (list.length
      ? `<ul class="space-y-2">${list.map((n) => `<li class="flex gap-3 rounded-xl p-2.5 ${fresh.has(n.id) ? 'bg-sun/30' : 'bg-shell'}"><span class="mt-0.5 text-pitch">${icon(ico[n.kind], 'size-5')}</span><span class="min-w-0"><span class="block text-sm font-bold">${esc(n.title)}${fresh.has(n.id) ? ' <span class="badge bg-sun text-navy">Nueva</span>' : ''}</span><span class="block text-xs muted">${esc(n.text)}</span></span></li>`).join('')}</ul>`
      : '<p class="p-2 text-sm muted">Aún no tienes notificaciones.</p>');
    panel.classList.remove('hidden');
    bell.setAttribute('aria-expanded', 'true');
    markNotifsSeen();
  });
  document.addEventListener('click', (e) => { if (!panel.contains(e.target as Node)) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
}

// ---------- Tour completo guiado (10 pasos) ----------
interface TourStep { title: string; path: string; line: string; tab?: 'resumen' | 'recepcion' | 'operacion'; club?: boolean; platform?: boolean; anchor?: string }
export const TOUR: TourStep[] = [
  { title: 'Onboarding sin fricción', path: '/', line: 'Registro rápido con bono de bienvenida de +50 pts ($500 CLP) y control de privacidad.' },
  { title: 'Billetera y Gamificación', path: '/inicio/', line: 'Saldo en vivo, puntos en tránsito, racha semanal y meta de recurrencia (+150 pts al 3er partido).' },
  { title: 'Mapa y Horario Valle', path: '/reservar/', line: 'Plano interactivo de 6 canchas con +250 pts en bloque valle (09:00–16:00) para descongestionar horario punta.' },
  { title: 'Matchmaking y Referidos', path: '/inicio/', anchor: 'om-h', line: "Tablón 'Falta 1 para jugar' (+50 pts), división de pago Split Pay y viralización por WhatsApp." },
  { title: 'Catálogo de Canjes', path: '/canjes/', line: 'Premios desde 50 pts (1 pt = $10 CLP) con generación de cupón QR vinculado al stock real del recinto.' },
  { title: 'Punto Limpio Ecológico', path: '/totem/', line: 'Vista tótem en cancha que acredita +50 pts por reciclar 3 pelotas usadas mediante escaneo QR.' },
  { title: 'Trazabilidad y Comprobantes', path: '/historial/', line: 'Historial de movimientos, descarga de datos CSV, agenda .ics y comprobante PDF imprimible.' },
  { title: 'Validación QR Anti-No-Show', path: '/club/', tab: 'recepcion', club: true, line: 'Escáner con cámara web real y QR portable entre dispositivos; acredita puntos solo al asistir.' },
  { title: 'Operación del Recinto', path: '/club/', tab: 'operacion', club: true, line: 'Plano semanal interactivo para bloquear reservas telefónicas y gestionar inventario físico del club.' },
  { title: 'Viabilidad Financiera Startup', path: '/entrecanchas/', platform: true, line: 'Punto de equilibrio documentado en 80 reservas/mes ($185.800) y recuperación de inversión.' },
];
const TOUR_KEY = 'ec:tour';
export const tourStep = (): number => { const n = Number(sessionStorage.getItem(TOUR_KEY)); return n >= 1 && n <= TOUR.length ? n : 0; };
export function currentTour(): TourStep | null { const n = tourStep(); return n ? TOUR[n - 1] : null; }
export function startTour() { goTour(1); }
function goTour(n: number) {
  const t = TOUR[n - 1];
  sessionStorage.setItem(TOUR_KEY, String(n));
  if (t.club) addMemberRole('club');
  if (t.platform) setAdminRole(true);
  if (location.pathname === t.path) {
    window.dispatchEvent(new CustomEvent('ec:tour', { detail: t }));
    renderTour();
    if (t.anchor) document.getElementById(t.anchor)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  } else location.assign(t.path + (t.anchor ? `#${t.anchor}` : ''));
}
function endTour() { sessionStorage.removeItem(TOUR_KEY); renderTour(); }
function renderTour() {
  const bar = $('#tour-bar');
  if (!bar) return;
  const n = tourStep();
  if (!n) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
  const t = TOUR[n - 1];
  bar.classList.remove('hidden');
  bar.innerHTML = `<div class="flex items-start justify-between gap-2"><p class="text-xs font-extrabold text-sun">Tour demo · paso ${n} de ${TOUR.length}: ${esc(t.title)}</p>
      <button type="button" data-tour="end" class="-m-2 grid size-11 place-items-center rounded-full" aria-label="Cerrar tour">${icon('x', 'size-4')}</button></div>
    <p class="mt-0.5 text-xs leading-snug text-mist/90">${esc(t.line)}</p>
    <div class="mt-2 grid grid-cols-2 gap-2"><button type="button" data-tour="prev" class="btn-ghost min-h-11 text-xs" ${n === 1 ? 'disabled' : ''}>Anterior</button>
      <button type="button" data-tour="next" class="btn-sun min-h-11 text-xs">${n === TOUR.length ? 'Finalizar' : 'Siguiente'}</button></div>`;
}
function initTour() {
  const bar = $('#tour-bar');
  if (!bar) return;
  bar.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tour]');
    if (!b || (b as HTMLButtonElement).disabled) return;
    const n = tourStep();
    if (b.dataset.tour === 'end') endTour();
    else if (b.dataset.tour === 'prev') goTour(n - 1);
    else if (n >= TOUR.length) endTour(); else goTour(n + 1);
  });
  renderTour();
  const t = currentTour();
  if (t?.anchor && location.pathname === t.path) setTimeout(() => document.getElementById(t.anchor!)?.scrollIntoView({ block: 'center' }), 200);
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

  initBell();
  initTour();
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


if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action="qr-full"],[data-action="ics"],[data-action="wa"],[data-action="split"]');
    const code = t?.dataset.code;
    if (!t || !code) return;
    if (t.dataset.action === 'qr-full') { qrFullscreen(code); return; }
    const b = getState().bookings.find((x) => x.code === code);
    if (!b) return;
    if (t.dataset.action === 'ics') { downloadFile(`partido-${b.code}.ics`, bookingIcs(b), 'text/calendar;charset=utf-8'); toast('Descargamos el evento para tu calendario.'); }
    else if (t.dataset.action === 'split') window.open(splitWhatsappUrl(b), '_blank', 'noopener');
    else window.open(bookingWhatsappUrl(b), '_blank', 'noopener');
  });
}
