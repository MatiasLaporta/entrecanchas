import {
  BALLS_PER_BONUS, BASE, CANCEL_LIMIT_HOURS, COMMISSION, DEFAULT_RULES, LEVELS, MAX_BALLS_PER_DAY,
  RECURRENCE_TARGET, REWARDS, VOUCHER_DAYS, baseBusy, clp, courtName, dateKey, fmtDateShort, monthKey,
  parseDate, slotKey, slotsFor, isWeekend, TARIFF, platformModel, type FinanceParams, signPayload, verifyPayload, cleanField,
  type Reward, type Rules, type Sport, type Tier,
} from './rules';

// ---------- Tipos ----------
export interface Profile { name: string; sport: Sport; createdAt: string; consentAt: string }
export type BookingStatus = 'pendiente' | 'validada' | 'cancelada';
export interface Booking {
  id: string; code: string; date: string; start: string; end: string; sport: Sport; court: string;
  tier: Tier; price: number; discount: number; voucherId?: string; pts: number;
  status: BookingStatus; createdAt: string; validatedAt?: string;
}
export type VoucherStatus = 'activo' | 'canjeado' | 'aplicado';
export interface Voucher {
  id: string; code: string; rewardId: number; name: string; cost: number;
  createdAt: string; expiresAt: string; status: VoucherStatus;
}
export interface Entry { id: string; at: string; title: string; desc: string; pts: number; kind: 'gain' | 'spend' | 'pending' | 'info'; ref?: string }
export type MatchLevel = 'Inicial' | 'Intermedio' | 'Avanzado';
export interface OpenMatch {
  id: string; host: string; level: MatchLevel; sport: Sport; court: string; date: string; start: string; end: string;
  createdAt: string; bookingId?: string; mine: boolean; joined: boolean;
}
export interface ClubLog { at: string; text: string }
export interface Validation { at: string; code: string; kind: 'Reserva' | 'Cupón'; detail: string; pts: number; remote: boolean }
export interface State {
  v: 1;
  uid: string;
  profile: Profile | null;
  session: boolean; // sesión de jugador abierta (los datos persisten al cerrarla)
  points: number;
  lifetime: number;
  bookings: Booking[];
  vouchers: Voucher[];
  history: Entry[];
  recycle: { at: string; balls: number }[];
  bonusMonths: string[];
  referrals: number;
  csat: { at: string; score: number }[];
  openMatches: OpenMatch[];
  notifSeen: string[];
  club: {
    rules: Rules;
    stock: Record<number, number>;
    blocks: string[]; // slotKey bloqueados por reserva presencial/telefónica
    log: ClubLog[];
    usedCodes: string[]; // códigos de otros dispositivos ya aceptados (anti doble uso)
    validations: Validation[];
    ballsBase: number;
  };
}

export interface Result<T = undefined> { ok: boolean; msg: string; data?: T }
const ok = <T,>(msg: string, data?: T): Result<T> => ({ ok: true, msg, data });
const fail = <T = undefined,>(msg: string): Result<T> => ({ ok: false, msg });

// ---------- Persistencia (localStorage + cookies, con respaldo en memoria) ----------
const KEY = 'entrecanchas:v1';
const isBrowser = typeof window !== 'undefined';
let memory: string | null = null;

function freshState(): State {
  const stock: Record<number, number> = {};
  REWARDS.forEach((r) => { if (r.stock !== null) stock[r.id] = r.stock; });
  return {
    v: 1, uid: uid('U'), profile: null, session: false, points: 0, lifetime: 0, bookings: [], vouchers: [], history: [],
    recycle: [], bonusMonths: [], referrals: 0, csat: [], openMatches: [], notifSeen: [],
    club: { rules: { ...DEFAULT_RULES }, stock, blocks: [], log: [], usedCodes: [], validations: [], ballsBase: BASE.balls },
  };
}

function uid(prefix: string): string {
  const bytes = new Uint8Array(6);
  (isBrowser ? crypto : globalThis.crypto).getRandomValues(bytes);
  return prefix + Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 8);
}
const rand = (min: number, max: number) => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return min + (a[0] % (max - min + 1));
};

export function setCookie(name: string, value: string, days?: number) {
  if (!isBrowser) return;
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  const exp = days ? `; Max-Age=${days * 86400}` : '';
  document.cookie = `${name}=${encodeURIComponent(value)}${exp}; Path=/; SameSite=Lax${secure}`;
}
export function getCookie(name: string): string | null {
  if (!isBrowser) return null;
  const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : null;
}
export const deleteCookie = (name: string) => { if (isBrowser) document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`; };

function readRaw(): string | null {
  try { return localStorage.getItem(KEY); } catch { return memory; }
}
function writeRaw(s: string) {
  memory = s;
  try { localStorage.setItem(KEY, s); } catch { /* almacenamiento bloqueado: queda en memoria */ }
}

function load(): State {
  const raw = readRaw();
  if (!raw) return freshState();
  try {
    const parsed = JSON.parse(raw) as Partial<State>;
    if (parsed.v !== 1) return freshState();
    const base = freshState();
    return { ...base, ...parsed, club: { ...base.club, ...parsed.club, rules: { ...base.club.rules, ...parsed.club?.rules }, stock: { ...base.club.stock, ...parsed.club?.stock } } } as State;
  } catch {
    return freshState();
  }
}

let state: State | null = null;
const listeners = new Set<() => void>();

export function getState(): State {
  if (!state) state = load();
  return state;
}
function commit() {
  const s = getState();
  writeRaw(JSON.stringify(s));
  // Cookie de sesión/consentimiento: permite saber (también en el servidor) que hay una cuenta activa.
  if (s.profile && s.session) { setCookie('ec_session', s.uid, 365); setCookie('ec_consent', '1', 365); }
  else if (!s.session) deleteCookie('ec_session');
  listeners.forEach((fn) => fn());
}
export function subscribe(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }
export interface Milestone { kind: 'bonus' | 'level'; title: string; text: string; pts: number }
function emitMilestones(ms: Milestone[]) {
  if (isBrowser) ms.forEach((detail) => window.dispatchEvent(new CustomEvent('ec:milestone', { detail })));
}
function diffMilestones(prev: State, next: State): Milestone[] {
  const out: Milestone[] = [];
  if (next.bonusMonths.length > prev.bonusMonths.length) {
    out.push({ kind: 'bonus', title: '¡Bono de recurrencia!', text: `Completaste ${RECURRENCE_TARGET} partidos validados este mes.`, pts: next.club.rules.recurrencia });
  }
  const a = levelInfo(prev.lifetime).name, b = levelInfo(next.lifetime).name;
  if (prev.lifetime < next.lifetime && a !== b) out.push({ kind: 'level', title: `¡Subiste a ${b}!`, text: `Pasaste de ${a} a ${b} con ${next.lifetime} pts acumulados.`, pts: 0 });
  return out;
}
// Sincroniza pestañas: una validación o bloqueo hecho en otra pestaña (p. ej. el panel /club/) llega por 'storage'.
if (isBrowser) {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    const prev = state;
    state = load();
    if (prev && prev.uid === state.uid) emitMilestones(diffMilestones(prev, state));
    listeners.forEach((fn) => fn());
  });
}

// ---------- Utilidades de dominio ----------
const nowIso = () => new Date().toISOString();
function addEntry(e: Omit<Entry, 'id' | 'at'>) {
  getState().history.unshift({ id: uid('H'), at: nowIso(), ...e });
}
function credit(pts: number) { const s = getState(); s.points += pts; s.lifetime += pts; }
export const bookingStart = (b: Pick<Booking, 'date' | 'start'>) => parseDate(b.date, b.start);

export function levelInfo(lifetime: number) {
  let idx = 0;
  LEVELS.forEach((l, i) => { if (lifetime >= l.min) idx = i; });
  const cur = LEVELS[idx];
  const next = LEVELS[idx + 1];
  return {
    name: cur.name,
    next: next?.name ?? null,
    progress: next ? ((lifetime - cur.min) / (next.min - cur.min)) * 100 : 100,
    missing: next ? next.min - lifetime : 0,
  };
}

export function monthlyMatches(s = getState(), month = monthKey(new Date())): number {
  return s.bookings.filter((b) => b.status === 'validada' && monthKey(b.date) === month).length;
}
export function pointsFor(tier: Tier, rules = getState().club.rules): number {
  return tier === 'valle' ? (rules.boostActive ? rules.valleBoost : rules.valle) : rules.punta;
}

// ---------- Disponibilidad ----------
export function activeBookings(s = getState()) { return s.bookings.filter((b) => b.status !== 'cancelada'); }
export function isCourtFree(date: string, start: string, courtId: string, tier: Tier, s = getState()): boolean {
  const k = slotKey(date, start, courtId);
  if (s.club.blocks.includes(k)) return false;
  if (activeBookings(s).some((b) => slotKey(b.date, b.start, b.court) === k)) return false;
  return !baseBusy(date, start, courtId, tier);
}
export function isSlotPast(date: string, start: string): boolean {
  return parseDate(date, start).getTime() < Date.now();
}

// ---------- Acciones ----------
export function register(name: string, sport: Sport): Result {
  const s = getState();
  const clean = name.trim().replace(/\s+/g, ' ').slice(0, 40);
  if (clean.length < 2) return fail('Escribe tu nombre (mínimo 2 letras).');
  if (s.profile) { s.profile.name = clean; s.profile.sport = sport; commit(); return ok('Perfil actualizado.'); }
  const t = nowIso();
  s.profile = { name: clean, sport, createdAt: t, consentAt: t };
  s.session = true;
  const w = s.club.rules.bienvenida;
  credit(w);
  addEntry({ title: 'Bono de bienvenida', desc: 'Registro en Entre Canchas', pts: w, kind: 'gain' });
  commit();
  return ok(`¡Bienvenido, ${clean}! Sumaste ${w} puntos.`);
}

/** Abre la sesión del jugador guardado en este navegador. */
export function login(): Result {
  const s = getState();
  if (!s.profile) return fail('No hay una cuenta en este navegador.');
  s.session = true; commit();
  return ok('Sesión iniciada.');
}
/** Cierra la sesión sin borrar los datos del jugador. */
export function logout() {
  getState().session = false; commit();
}

export function updateProfile(name: string, sport: Sport): Result {
  const s = getState();
  const clean = name.trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!s.profile) return fail('Primero crea tu cuenta.');
  if (clean.length < 2) return fail('Escribe tu nombre (mínimo 2 letras).');
  s.profile.name = clean; s.profile.sport = sport; commit();
  return ok('Perfil actualizado.');
}

export interface BookInput { date: string; start: string; sport: Sport; court: string; voucherId?: string }
export function book(inp: BookInput): Result<Booking> {
  const s = getState();
  if (!s.profile) return fail('Crea tu cuenta para reservar.');
  const slot = slotsFor(inp.date).find((x) => x.start === inp.start);
  if (!slot) return fail('Ese horario no existe.');
  if (isSlotPast(inp.date, inp.start)) return fail('Ese horario ya pasó. Elige otro.');
  if (!isCourtFree(inp.date, inp.start, inp.court, slot.tier, s)) return fail('Esa cancha acaba de ocuparse. Elige otra.');
  // Se permiten varias reservas (otros bloques u otras canchas): cada una suma sus puntos al validarse. isCourtFree ya impide repetir cancha y bloque.
  let price = TARIFF[slot.tier];
  let discount = 0;
  let voucher: Voucher | undefined;
  if (inp.voucherId) {
    voucher = s.vouchers.find((v) => v.id === inp.voucherId && v.status === 'activo');
    if (!voucher) return fail('Ese cupón ya no está disponible.');
    if (voucher.rewardId !== 1) return fail('Ese cupón no se aplica a reservas.');
    if (slot.tier !== 'valle' || isWeekend(inp.date)) return fail('El descuento solo vale en horario valle (lun–vie, 09:00–16:00).');
    if (parseDate(voucher.expiresAt.slice(0, 10)).getTime() + 86400000 < Date.now()) return fail('Ese cupón está vencido.');
    discount = 2500;
    price -= discount;
    voucher.status = 'aplicado';
  }
  const pts = pointsFor(slot.tier, s.club.rules);
  const b: Booking = {
    id: uid('B'), code: `LD-${rand(1000, 9999)}`, date: inp.date, start: inp.start, end: slot.end, sport: inp.sport,
    court: inp.court, tier: slot.tier, price, discount, voucherId: voucher?.id, pts, status: 'pendiente', createdAt: nowIso(),
  };
  s.bookings.unshift(b);
  addEntry({
    title: `Reserva ${courtName(b.court)}`,
    desc: `${fmtDateShort(b.date)}, ${b.start}–${b.end} h. Los puntos se acreditan al validar el QR en recepción.`,
    pts, kind: 'pending', ref: b.id,
  });
  commit();
  return ok(`Reserva confirmada: ${courtName(b.court)}, ${fmtDateShort(b.date)} ${b.start} h.`, b);
}

export function canCancel(b: Booking): boolean {
  return b.status === 'pendiente' && bookingStart(b).getTime() - Date.now() > CANCEL_LIMIT_HOURS * 3600000;
}
export function cancelBooking(id: string): Result {
  const s = getState();
  const b = s.bookings.find((x) => x.id === id);
  if (!b || b.status !== 'pendiente') return fail('Esta reserva no se puede cancelar.');
  if (!canCancel(b)) return fail(`Solo puedes cancelar hasta ${CANCEL_LIMIT_HOURS} horas antes del partido.`);
  b.status = 'cancelada';
  if (b.voucherId) { const v = s.vouchers.find((x) => x.id === b.voucherId); if (v && v.status === 'aplicado') v.status = 'activo'; }
  // Quita el registro "pendiente" de esa reserva.
  s.history = s.history.filter((h) => !(h.kind === 'pending' && h.ref === b.id));
  s.openMatches = s.openMatches.filter((m) => m.bookingId !== b.id);
  addEntry({ title: 'Reserva cancelada', desc: `${courtName(b.court)}, ${fmtDateShort(b.date)} ${b.start} h${b.voucherId ? '. Tu cupón vuelve a estar activo.' : ''}`, pts: 0, kind: 'info' });
  commit();
  return ok('Reserva cancelada.');
}

/** Recepción valida la asistencia: acredita puntos y, si corresponde, el bono de recurrencia. */
export function validateBooking(codeOrId: string): Result<{ pts: number; bonus: number }> {
  const s = getState();
  const code = codeOrId.trim().toUpperCase();
  const b = s.bookings.find((x) => x.id === codeOrId || x.code === code);
  if (!b) return fail('No encontramos esa reserva en este dispositivo.') as Result<{ pts: number; bonus: number }>;
  if (b.status === 'validada') return fail('Esa reserva ya fue validada.') as Result<{ pts: number; bonus: number }>;
  if (b.status === 'cancelada') return fail('Esa reserva fue cancelada.') as Result<{ pts: number; bonus: number }>;
  const before = { lifetime: s.lifetime, level: levelInfo(s.lifetime).name };
  b.status = 'validada';
  b.validatedAt = nowIso();
  s.history = s.history.filter((h) => !(h.kind === 'pending' && h.ref === b.id));
  credit(b.pts);
  addEntry({
    title: `${b.tier === 'valle' ? 'Partido en horario valle' : 'Partido en horario punta'}`,
    desc: `${courtName(b.court)}, ${fmtDateShort(b.date)} ${b.start} h. Asistencia validada (${b.code}).`,
    pts: b.pts, kind: 'gain',
  });
  let bonus = 0;
  const m = monthKey(b.date);
  if (monthlyMatches(s, m) >= RECURRENCE_TARGET && !s.bonusMonths.includes(m)) {
    bonus = s.club.rules.recurrencia;
    s.bonusMonths.push(m);
    credit(bonus);
    addEntry({ title: 'Bono de recurrencia mensual', desc: `Completaste ${RECURRENCE_TARGET} partidos en el mes`, pts: bonus, kind: 'gain' });
  }
  logValidation({ code: b.code, kind: 'Reserva', detail: `${courtName(b.court)} ${b.date} ${b.start}`, pts: b.pts + bonus, remote: false });
  commit();
  const ms: Milestone[] = [];
  if (bonus) ms.push({ kind: 'bonus', title: '¡Bono de recurrencia!', text: `Completaste ${RECURRENCE_TARGET} partidos validados este mes.`, pts: bonus });
  const lvl = levelInfo(s.lifetime).name;
  if (lvl !== before.level) ms.push({ kind: 'level', title: `¡Subiste a ${lvl}!`, text: `Pasaste de ${before.level} a ${lvl} con ${s.lifetime} pts acumulados.`, pts: 0 });
  emitMilestones(ms);
  return ok(bonus ? `Asistencia validada: +${b.pts} pts y bono mensual +${bonus} pts.` : `Asistencia validada: +${b.pts} pts.`, { pts: b.pts, bonus });
}

export function stockOf(r: Reward, s = getState()): number | null { return r.stock === null ? null : (s.club.stock[r.id] ?? 0); }

export function redeem(rewardId: number, opts: { substitute?: boolean } = {}): Result<Voucher> {
  const s = getState();
  let r = REWARDS.find((x) => x.id === rewardId);
  if (!r) return fail('Ese premio no existe.');
  if (!s.profile) return fail('Crea tu cuenta para canjear.');
  let stock = stockOf(r, s);
  if (stock !== null && stock <= 0) {
    // Contingencia C: cupón sustituto equivalente (descuento en cancha valle).
    if (!opts.substitute) return fail('Sin stock por ahora.');
    r = REWARDS.find((x) => x.id === 1)!;
    stock = null;
  }
  if (s.points < r.cost) return fail(`Te faltan ${r.cost - s.points} puntos para este canje.`);
  s.points -= r.cost;
  if (stock !== null) s.club.stock[r.id] = stock - 1;
  const t = new Date();
  const exp = new Date(t.getTime() + VOUCHER_DAYS * 86400000);
  const v: Voucher = {
    id: uid('V'), code: `EC-${rand(10000, 99999)}`, rewardId: r.id, name: r.name, cost: r.cost,
    createdAt: t.toISOString(), expiresAt: dateKey(exp), status: 'activo',
  };
  s.vouchers.unshift(v);
  addEntry({ title: `Canje: ${r.name}`, desc: `Cupón ${v.code}, vence el ${fmtDateShort(v.expiresAt)}`, pts: -r.cost, kind: 'spend' });
  commit();
  return ok(`Canje listo. Tu código es ${v.code}.`, v);
}

export function voucherExpired(v: Voucher) { return parseDate(v.expiresAt).getTime() + 86400000 < Date.now(); }

/** Recepción entrega el premio físico (marca el cupón como canjeado). */
export function validateVoucher(code: string): Result {
  const s = getState();
  const v = s.vouchers.find((x) => x.code === code.trim().toUpperCase());
  if (!v) return fail('No encontramos ese cupón en este dispositivo.');
  if (v.status !== 'activo') return fail('Ese cupón ya fue utilizado.');
  if (voucherExpired(v)) return fail('Ese cupón está vencido.');
  v.status = 'canjeado';
  logValidation({ code: v.code, kind: 'Cupón', detail: v.name, pts: 0, remote: false });
  commit();
  return ok(`Cupón ${v.code} entregado: ${v.name}.`);
}

export function ballsToday(s = getState()): number {
  const today = dateKey(new Date());
  return s.recycle.filter((r) => r.at.startsWith(today) || dateKey(new Date(r.at)) === today).reduce((a, r) => a + r.balls, 0);
}
export function recycleBalls(balls: number): Result<number> {
  const s = getState();
  if (!s.profile) return fail('Crea tu cuenta para sumar puntos.');
  if (balls < BALLS_PER_BONUS || balls % BALLS_PER_BONUS !== 0) return fail(`Deposita de a ${BALLS_PER_BONUS} pelotas.`);
  if (ballsToday(s) + balls > MAX_BALLS_PER_DAY) return fail(`Máximo ${MAX_BALLS_PER_DAY} pelotas por día. Vuelve mañana.`);
  const pts = (balls / BALLS_PER_BONUS) * s.club.rules.reciclaje;
  credit(pts);
  s.recycle.push({ at: nowIso(), balls });
  addEntry({ title: 'Reciclaje en el punto limpio', desc: `${balls} pelotas depositadas en ${'Los Domos'}`, pts, kind: 'gain' });
  commit();
  return ok(`QR validado: +${pts} puntos por ${balls} pelotas.`, pts);
}

// ---------- Lectura de QR (cámara) ----------
export const RECYCLE_CODE = 'EC-RECICLA-3';
export type ScanKind = 'reserva' | 'cupon' | 'reciclaje';
export interface ScanOutcome { ok: boolean; msg: string; kind?: ScanKind }
export const SCAN_UNKNOWN = 'Código QR no reconocido por Entre Canchas.';
export const SCAN_USED = 'Código ya validado anteriormente. No se puede reutilizar.';

function logValidation(v: Omit<Validation, 'at'>) {
  const s = getState();
  s.club.validations.unshift({ at: nowIso(), ...v });
  s.club.validations = s.club.validations.slice(0, 200);
}

/** Payload compacto y firmado que codifica el QR de una reserva (`EC1|R|…`) o cupón (`EC1|C|…`). */
export function qrPayload(code: string): string {
  const s = getState();
  const b = s.bookings.find((x) => x.code === code);
  if (b) return signPayload(['R', b.code, s.profile?.name ?? 'Jugador', b.sport, b.date, b.start, b.pts]);
  const v = s.vouchers.find((x) => x.code === code);
  if (v) return signPayload(['C', v.code, v.name, v.cost]);
  return code;
}

function scanLocal(code: string): ScanOutcome {
  const bad = (msg: string): ScanOutcome => ({ ok: false, msg });
  if (code === RECYCLE_CODE) {
    const r = recycleBalls(3);
    return r.ok ? { ok: true, kind: 'reciclaje', msg: `Punto Limpio validado (+${r.data} pts por reciclaje)` } : bad(r.msg);
  }
  if (/^LD-\d{4}$/.test(code)) {
    const b = getState().bookings.find((x) => x.code === code);
    if (!b || b.status === 'cancelada') return bad(SCAN_UNKNOWN);
    if (b.status === 'validada') return bad(SCAN_USED);
    const r = validateBooking(code);
    if (!r.ok) return bad(r.msg);
    return { ok: true, kind: 'reserva', msg: `Reserva #${code} validada (+${r.data!.pts + r.data!.bonus} pts acreditados)` };
  }
  if (/^EC-\d{5}$/.test(code)) {
    const v = getState().vouchers.find((x) => x.code === code);
    if (!v) return bad(SCAN_UNKNOWN);
    if (v.status !== 'activo') return bad(SCAN_USED);
    const r = validateVoucher(code);
    if (!r.ok) return bad(r.msg);
    return { ok: true, kind: 'cupon', msg: `Cupón #${code} validado — Entregar premio` };
  }
  return bad(SCAN_UNKNOWN);
}

/** QR firmado de otro dispositivo: se acepta una sola vez por código (usedCodes). */
function scanSigned(raw: string): ScanOutcome {
  const bad = (msg: string): ScanOutcome => ({ ok: false, msg });
  const f = verifyPayload(raw);
  if (!f) return bad(SCAN_UNKNOWN);
  const s = getState();
  const [type, code] = f;
  const isR = type === 'R' && f.length === 7 && /^LD-\d{4}$/.test(code);
  const isC = type === 'C' && f.length === 4 && /^EC-\d{5}$/.test(code);
  if (!isR && !isC) return bad(SCAN_UNKNOWN);
  // Si el código existe en este dispositivo, manda el estado local.
  if (s.bookings.some((x) => x.code === code) || s.vouchers.some((x) => x.code === code)) return scanLocal(code);
  if (s.club.usedCodes.includes(code)) return bad(SCAN_USED);
  s.club.usedCodes.push(code);
  if (isR) {
    const [, , name, sport, date, start, pts] = f;
    logValidation({ code, kind: 'Reserva', detail: `${name} · ${sport} · ${date} ${start}`, pts: Number(pts) || 0, remote: true });
    clubLog(`Reserva ${code} de otro dispositivo validada (${name}, ${sport}, ${date} ${start}, +${pts} pts)`);
    commit();
    return { ok: true, kind: 'reserva', msg: `Reserva #${code} validada — Jugador: ${name} · ${sport} · ${date} ${start} h (+${pts} pts acreditados)` };
  }
  const [, , name, cost] = f;
  logValidation({ code, kind: 'Cupón', detail: name, pts: 0, remote: true });
  clubLog(`Cupón ${code} de otro dispositivo validado (${name}, ${cost} pts)`);
  commit();
  return { ok: true, kind: 'cupon', msg: `Cupón #${code} validado — Entregar premio: ${name} (${cost} pts)` };
}

/** Valida estrictamente el texto leído de un QR: LD-XXXX, EC-XXXXX, EC-RECICLA-3 o un payload firmado `EC1|…`. */
export function scanCode(raw: string): ScanOutcome {
  const t = String(raw ?? '').trim();
  return t.toUpperCase().startsWith('EC1|') ? scanSigned(t.replace(/^ec1\|/i, 'EC1|')) : scanLocal(t.toUpperCase());
}

// ---------- Referidos ----------
export function referralCode(): string {
  const n = getState().profile?.name ?? '';
  const first = cleanField(n).split(' ')[0].replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return `${first || 'JUGADOR'}-EC`;
}
export function simulateReferral(): Result<number> {
  const s = getState();
  if (!s.profile) return fail('Crea tu cuenta para invitar.');
  credit(100);
  s.referrals += 1;
  addEntry({ title: 'Bono referido: partner validado', desc: `Tu partner jugó su 1er partido con tu código ${referralCode()}`, pts: 100, kind: 'gain' });
  commit();
  return ok('Bono referido: +100 pts.', 100);
}

// ---------- Partidos abiertos ("falta 1 para jugar") ----------
export const OPEN_MATCH_PTS = 50;
function demoMatch(): OpenMatch {
  const d = new Date(Date.now() + 86400000);
  const date = dateKey(d);
  const slot = slotsFor(date)[1];
  return { id: 'OM-DEMO', host: 'Camila R.', level: 'Intermedio', sport: 'Pádel', court: 'P3', date, start: slot.start, end: slot.end, createdAt: nowIso(), mine: false, joined: false };
}
/** Partidas vigentes: las publicadas aquí, más una demo precargada si no hay otras abiertas. */
export function openMatchList(s = getState()): OpenMatch[] {
  const live = s.openMatches.filter((m) => parseDate(m.date, m.start).getTime() + 5400000 > Date.now());
  const list = live.slice();
  if (!live.some((m) => !m.joined) && !s.openMatches.some((m) => m.id === 'OM-DEMO')) list.push(demoMatch());
  return list.sort((a, b) => parseDate(a.date, a.start).getTime() - parseDate(b.date, b.start).getTime());
}
export function publishOpenMatch(bookingId: string, level: MatchLevel): Result {
  const s = getState();
  const b = s.bookings.find((x) => x.id === bookingId && x.status === 'pendiente');
  if (!b || !s.profile) return fail('Primero reserva una cancha.');
  if (s.openMatches.some((m) => m.bookingId === bookingId)) return fail('Esa reserva ya está publicada.');
  s.openMatches.unshift({ id: uid('M'), host: s.profile.name, level, sport: b.sport, court: b.court, date: b.date, start: b.start, end: b.end, createdAt: nowIso(), bookingId, mine: true, joined: false });
  commit();
  return ok('Publicamos tu partido en Partidos Abiertos.');
}
export function joinOpenMatch(id: string): Result<number> {
  const s = getState();
  if (!s.profile) return fail('Crea tu cuenta para unirte.');
  const m = openMatchList(s).find((x) => x.id === id);
  if (!m) return fail('Esa partida ya no está disponible.');
  if (m.mine) return fail('Esa partida es tuya: espera a que se una alguien.');
  if (m.joined) return fail('Ya tienes cupo en esa partida.');
  const stored = s.openMatches.find((x) => x.id === id);
  if (stored) stored.joined = true; else s.openMatches.push({ ...m, joined: true });
  credit(OPEN_MATCH_PTS);
  addEntry({ title: 'Partido abierto completado', desc: `Cupo con ${m.host}: ${courtName(m.court)}, ${fmtDateShort(m.date)} ${m.start} h`, pts: OPEN_MATCH_PTS, kind: 'gain' });
  commit();
  return ok(`Cupo confirmado con ${m.host}: +${OPEN_MATCH_PTS} pts.`, OPEN_MATCH_PTS);
}

// ---------- Liga Los Domos (ranking mensual) ----------
export const LEAGUE_PRIZE = '1 bloque Valle gratis + Tubo de pelotas';
const LEAGUE_BASE = [
  { name: 'Camila R.', pts: 1280 }, { name: 'Diego M.', pts: 940 }, { name: 'Sofía P.', pts: 720 }, { name: 'Andrés V.', pts: 560 },
];
export interface LeagueRow { name: string; pts: number; me: boolean; pos: number }
/** Top 5: 4 jugadores simulados + el usuario actual según sus puntos acumulados; se reordena al sumar puntos. */
export function leaderboard(s = getState()): LeagueRow[] {
  const rows = LEAGUE_BASE.map((r) => ({ ...r, me: false }));
  if (s.profile) rows.push({ name: s.profile.name, pts: s.lifetime, me: true });
  rows.sort((a, b) => b.pts - a.pts || Number(a.me) - Number(b.me));
  return rows.slice(0, 5).map((r, i) => ({ ...r, pos: i + 1 }));
}

// ---------- Notificaciones y racha ----------
export interface Notif { id: string; title: string; text: string; kind: 'info' | 'pending' | 'gain' | 'bonus' }
export function notifications(s = getState()): Notif[] {
  if (!s.profile) return [];
  const out: Notif[] = [];
  const pend = s.bookings.filter((b) => b.status === 'pendiente').sort((a, b) => bookingStart(a).getTime() - bookingStart(b).getTime());
  pend.forEach((b) => out.push({ id: `pend-${b.id}`, kind: 'pending', title: `Reserva ${b.code} pendiente de QR`, text: `${courtName(b.court)}, ${fmtDateShort(b.date)} ${b.start} h. Muestra tu QR en recepción para sumar ${b.pts} pts.` }));
  const m = monthlyMatches(s);
  if (m < RECURRENCE_TARGET) {
    out.push({ id: `bonus-${monthKey(new Date())}-${m}`, kind: 'bonus', title: 'Bono mensual en juego', text: `Te ${RECURRENCE_TARGET - m === 1 ? 'falta 1 partido' : `faltan ${RECURRENCE_TARGET - m} partidos`} validados este mes para ganar +${s.club.rules.recurrencia} pts.` });
  }
  s.history.filter((h) => h.kind === 'gain' && h.pts > 0).slice(0, 4).forEach((h) => out.push({ id: `h-${h.id}`, kind: 'gain', title: `+${h.pts} pts acreditados`, text: `${h.title}. ${h.desc}` }));
  out.push({ id: 'welcome', kind: 'info', title: `¡Bienvenido, ${s.profile.name}!`, text: 'Reserva en horario valle, valida tu QR en recepción y canjea tus puntos por premios.' });
  return out;
}
export const unreadNotifs = (s = getState()) => notifications(s).filter((n) => !s.notifSeen.includes(n.id));
export function markNotifsSeen() {
  const s = getState();
  const ids = notifications(s).map((n) => n.id);
  if (ids.every((i) => s.notifSeen.includes(i))) return;
  s.notifSeen = Array.from(new Set([...s.notifSeen, ...ids])).slice(-80);
  commit();
}

/** Semanas consecutivas (lun–dom) con al menos un partido validado; la semana en curso cuenta si ya jugaste. */
export function weeklyStreak(s = getState()): number {
  const wk = (d: Date) => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000 + 3) / 7);
  const weeks = new Set(s.bookings.filter((b) => b.status === 'validada').map((b) => wk(parseDate(b.date))));
  let w = wk(new Date());
  if (!weeks.has(w)) w -= 1;
  let n = 0;
  while (weeks.has(w)) { n++; w--; }
  return n;
}

// ---------- Encuesta CSAT ----------
/** La tarjeta se ofrece si hay una reserva validada o un canje y aún no se respondió. */
export function csatPending(s = getState()): boolean {
  return s.csat.length === 0 && (s.bookings.some((b) => b.status === 'validada') || s.vouchers.length > 0);
}
export function rateCsat(score: number): Result {
  if (!Number.isInteger(score) || score < 1 || score > 5) return fail('Elige una calificación de 1 a 5.');
  getState().csat.push({ at: nowIso(), score });
  commit();
  return ok('¡Gracias por tu opinión!');
}
export function csatAvg(s = getState()): { avg: number; n: number } | null {
  const n = s.csat.length;
  return n ? { avg: s.csat.reduce((a, c) => a + c.score, 0) / n, n } : null;
}

// ---------- Cierre y liquidación B2B ----------
export function settlementFigures() {
  const k = kpis();
  const net = k.netIncome;
  const gross = net / (1 - COMMISSION);
  return { bookings: k.bookingsMonth, gross, commission: gross - net, net };
}
export function settlementCsv(): string {
  const s = getState();
  const k = kpis();
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const { gross, commission, net } = settlementFigures();
  const rows: (string | number)[][] = [
    ['Cierre y liquidación — Club Los Domos / Entre Canchas'],
    ['Generado', new Date().toLocaleString('es-CL')],
    [],
    ['Concepto', 'Valor'],
    ['Reservas totales del mes', k.bookingsMonth],
    ['Ingreso bruto (CLP)', Math.round(gross)],
    [`Comisión Entre Canchas ${Math.round(COMMISSION * 100)} % (CLP)`, Math.round(commission)],
    ['Ingreso neto Club Los Domos (CLP)', Math.round(net)],
    ['Satisfacción CSAT promedio (1-5)', csatAvg(s) ? `${csatAvg(s)!.avg.toFixed(1).replace('.', ',')} (${csatAvg(s)!.n} respuestas)` : 'Sin respuestas'],
    [],
    ['Códigos validados', 'Tipo', 'Detalle', 'Puntos', 'Origen', 'Fecha'],
    ...s.club.validations.slice().reverse().map((v) => [v.code, v.kind, v.detail, v.pts, v.remote ? 'Otro dispositivo' : 'Este dispositivo', new Date(v.at).toLocaleString('es-CL')]),
  ];
  return '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\n');
}

// ---------- Panel del club ----------
export function setRules(patch: Partial<Rules>): Result {
  const s = getState();
  const r = { ...s.club.rules, ...patch };
  for (const k of ['valle', 'punta', 'recurrencia', 'reciclaje', 'valleBoost'] as const) {
    if (!Number.isFinite(r[k]) || r[k] < 0 || r[k] > 2000) return fail('Los puntos deben estar entre 0 y 2.000.');
  }
  s.club.rules = r;
  clubLog(patch.boostActive !== undefined ? `Doble Bono Valle ${r.boostActive ? 'activado' : 'desactivado'} (${r.valleBoost} pts)` : 'Reglas de puntos actualizadas');
  commit();
  return ok('Reglas guardadas.');
}
export function clubLog(text: string) {
  const s = getState();
  s.club.log.unshift({ at: nowIso(), text });
  s.club.log = s.club.log.slice(0, 30);
}
export function setStock(id: number, qty: number): Result {
  const s = getState();
  s.club.stock[id] = Math.max(0, Math.min(999, qty));
  const r = REWARDS.find((x) => x.id === id);
  clubLog(`Stock de "${r?.name}" ajustado a ${s.club.stock[id]}`);
  commit();
  return ok('Stock actualizado.');
}
export function blockSlot(date: string, start: string, court: string): Result {
  const s = getState();
  const slot = slotsFor(date).find((x) => x.start === start);
  if (!slot) return fail('Ese horario no existe en la fecha elegida.');
  const k = slotKey(date, start, court);
  if (activeBookings(s).some((b) => slotKey(b.date, b.start, b.court) === k)) return fail('Esa cancha ya tiene una reserva de la app.');
  if (s.club.blocks.includes(k)) return fail('Ese bloque ya estaba bloqueado.');
  s.club.blocks.push(k);
  clubLog(`Bloqueo por reserva presencial: ${courtName(court)}, ${fmtDateShort(date)} ${start} h`);
  commit();
  return ok('Horario bloqueado en la app.');
}
export function unblockSlot(k: string) {
  const s = getState();
  s.club.blocks = s.club.blocks.filter((x) => x !== k);
  clubLog('Bloqueo horario liberado');
  commit();
}

export interface Kpis {
  valleOcc: number; valleVsBase: number; digital: number; recurrence: number; redemption: number;
  balls: number; netIncome: number; bookingsMonth: number; platformIncome: number; margin: number; users: number;
}
export function kpis(): Kpis {
  const s = getState();
  const mine = s.bookings.filter((b) => b.status === 'validada');
  const mineValle = mine.filter((b) => b.tier === 'valle').length;
  const valleOcc = Math.min(100, BASE.valleOccupancyNow + mineValle * 0.4);
  const bookingsMonth = 80 + mine.length;
  const digital = ((BASE.digitalShare / 100) * 125 + mine.length) / (125 + mine.length) * 100;
  const myBalls = s.recycle.reduce((a, r) => a + r.balls, 0);
  const netIncome = 1619200 + mine.reduce((a, b) => a + (b.price) * (1 - COMMISSION), 0);
  const platformIncome = bookingsMonth * BASE.avgTariff * COMMISSION + BASE.subscription;
  const redeemed = s.vouchers.length;
  const redemption = ((16 + (redeemed > 0 ? 1 : 0)) / (50 + 1)) * 100;
  return {
    valleOcc, valleVsBase: valleOcc - BASE.valleOccupancy, digital, /* pp sobre la línea base */
    recurrence: 41 + (monthlyMatches(s) >= 2 ? 1 : 0), redemption,
    balls: s.club.ballsBase + myBalls, netIncome, bookingsMonth, platformIncome,
    margin: ((platformIncome - BASE.monthlyCost) / platformIncome) * 100, users: 112 + (s.profile ? 1 : 0),
  };
}

// ---------- Datos personales (Ley N.° 21.719) ----------
export function exportCsv(): string {
  const s = getState();
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['fecha', 'movimiento', 'detalle', 'puntos'].map(q).join(',')];
  s.history.slice().reverse().forEach((h) => rows.push([new Date(h.at).toLocaleString('es-CL'), h.title, h.desc, h.pts].map(q).join(',')));
  rows.push('');
  rows.push(['reserva', 'fecha', 'horario', 'cancha', 'precio', 'estado'].map(q).join(','));
  s.bookings.forEach((b) => rows.push([b.code, b.date, `${b.start}-${b.end}`, courtName(b.court), clp(b.price), b.status].map(q).join(',')));
  return '﻿' + rows.join('\n');
}

export function resetAll() {
  state = freshState();
  try { localStorage.removeItem(KEY); } catch { /* noop */ }
  memory = null;
  deleteCookie('ec_session'); deleteCookie('ec_consent'); deleteCookie('ec_role'); deleteCookie('ec_platform');
  listeners.forEach((fn) => fn());
}

/** Carga el escenario del mockup original (450 pts, 2 partidos del mes) para explorar la app. */
export function loadDemo(): Result {
  const s = getState();
  if (!s.profile) return fail('Primero crea tu cuenta.');
  const today = new Date();
  const mk = (daysAgo: number, start: string, end: string, court: string, tier: Tier, sport: Sport): Booking => {
    const d = new Date(today.getTime() - daysAgo * 86400000);
    const price = TARIFF[tier];
    return { id: uid('B'), code: `LD-${rand(1000, 9999)}`, date: dateKey(d), start, end, sport, court, tier, price, discount: 0,
      pts: tier === 'valle' ? 250 : 100, status: 'validada', createdAt: d.toISOString(), validatedAt: d.toISOString() };
  };
  const a = mk(3, '10:30', '12:00', 'P2', 'valle', 'Pádel');
  const b = mk(9, '19:30', '21:00', 'P1', 'punta', 'Pádel');
  const keep = s.bookings.filter((x) => x.status !== 'validada');
  s.bookings = [...keep, a, b];
  credit(250 + 100 + 50);
  s.recycle.push({ at: new Date(today.getTime() - 5 * 86400000).toISOString(), balls: 3 });
  addEntry({ title: 'Partido en horario valle', desc: `Pádel 2, ${fmtDateShort(a.date)} 10:30 h. Asistencia validada (${a.code}).`, pts: 250, kind: 'gain' });
  addEntry({ title: 'Reciclaje en el punto limpio', desc: '3 pelotas depositadas en Los Domos', pts: 50, kind: 'gain' });
  addEntry({ title: 'Partido en horario punta', desc: `Pádel 1, ${fmtDateShort(b.date)} 19:30 h. Asistencia validada (${b.code}).`, pts: 100, kind: 'gain' });
  commit();
  return ok('Cargamos datos de ejemplo: ya tienes partidos y puntos para explorar.');
}

/** Restablece el estado base de demostración: 450 pts y 2/3 partidos del mes. */
export function resetDemo(): Result {
  const prev = getState().profile;
  resetAll();
  register(prev?.name ?? 'Matías', prev?.sport ?? 'Pádel');
  return loadDemo();
}

export function addMemberRole(role: 'club' | null) {
  if (role) setCookie('ec_role', role); else deleteCookie('ec_role');
}
export const isClubSession = () => getCookie('ec_role') === 'club';
export function setAdminRole(on: boolean) { if (on) setCookie('ec_platform', '1'); else deleteCookie('ec_platform'); }
export const isAdminSession = () => getCookie('ec_platform') === '1';

/** Reporte financiero de la startup: refleja exactamente la simulación activa en pantalla. */
export function adminCsv(reservas: number, clubes: number, params: FinanceParams, fase: string): string {
  const m = platformModel(reservas, clubes, params);
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows: (string | number)[][] = [
    ['Reporte financiero — Entre Canchas'], ['Generado', new Date().toLocaleString('es-CL')], [],
    ['Parámetros de la simulación', 'Valor'],
    ['Etapa comercial', fase],
    ['Reservas mensuales', m.reservas],
    ['Clubes', m.clubes],
    ['Ticket promedio mixto por reserva (CLP)', m.ticket],
    ['Comisión por reserva (%)', String(+(m.comisionRate * 100).toFixed(2)).replace('.', ',')],
    ['Suscripción SaaS mensual por club (CLP)', m.saasClub], [],
    ['Concepto', 'Valor'],
    ['Inversión inicial (CLP)', BASE.investment],
    ['Facturación bruta de reservas (CLP)', m.facturacionBruta],
    [`Comisión ${String(+(m.comisionRate * 100).toFixed(2)).replace('.', ',')} % (CLP)`, m.comision],
    [`Suscripción SaaS (${m.clubes} ${m.clubes === 1 ? 'club' : 'clubes'}) (CLP)`, m.saas],
    ['Auspicios e ingresos complementarios (CLP)', m.auspicios],
    ['Ingreso mensual plataforma (CLP)', m.ingresoPlataforma],
    ['Costo mensual de operación (CLP)', m.costoMensual],
    ['Resultado mensual (CLP)', m.resultadoMensual],
    ['Margen de plataforma (%)', m.margenPlataforma.replace('.', ',')],
    ['Punto de equilibrio (reservas/mes por club)', Number.isFinite(m.equilibrioPorClub) ? m.equilibrioPorClub : 'Sin equilibrio'],
    ['Recuperación de inversión', m.paybackMeses.replace('.', ',')],
  ];
  return '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\n');
}

