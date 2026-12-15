// Reglas de negocio de Entre Canchas (fuente: Entregables PEP801 Parte I y II).

export const CLUB = {
  name: 'Club de Pádel y Tenis Los Domos',
  short: 'Los Domos',
  city: 'Lampa',
  adminPin: '1234', // PIN de demostración del panel B2B
} as const;

export const POINT_CLP = 10; // 1 punto = $10 CLP

export type Sport = 'Pádel' | 'Tenis';
export type Tier = 'valle' | 'punta';

export interface Rules {
  valle: number;
  punta: number;
  recurrencia: number;
  reciclaje: number;
  bienvenida: number;
  valleBoost: number; // "Doble Bono Valle" (contingencia A)
  boostActive: boolean;
}

export const DEFAULT_RULES: Rules = {
  valle: 250,
  punta: 100,
  recurrencia: 150,
  reciclaje: 50,
  bienvenida: 50,
  valleBoost: 350,
  boostActive: false,
};

export const TARIFF: Record<Tier, number> = { valle: 18000, punta: 24000 };
export const RECURRENCE_TARGET = 3; // partidos validados al mes
export const BALLS_PER_BONUS = 3;
export const MAX_BALLS_PER_DAY = 9;
export const CANCEL_LIMIT_HOURS = 2;
export const VOUCHER_DAYS = 30;
export const COMMISSION = 0.08;

// Línea base y metas del piloto (documento Entregable II)
export const BASE = {
  valleOccupancy: 13.9, // línea base única: ocupación del bloque valle 09:00–16:00 sin la app
  puntaOccupancy: 85,
  valleOccupancyNow: 33.5,
  digitalShare: 72,
  balls: 165,
  ballsGoal: 150,
  breakEvenBookings: 80,
  investment: 1050000,
  monthlyCost: 185000,
  subscription: 45000,
  avgTariff: 22000,
  usersGoal: 150,
};

export const COURTS: Record<Sport, { id: string; name: string }[]> = {
  Pádel: [1, 2, 3, 4].map((n) => ({ id: `P${n}`, name: `Pádel ${n}` })),
  Tenis: [1, 2].map((n) => ({ id: `T${n}`, name: `Tenis ${n}` })),
};
export const ALL_COURTS = [...COURTS['Pádel'], ...COURTS['Tenis']];
export const courtName = (id: string) => ALL_COURTS.find((c) => c.id === id)?.name ?? id;

export interface Slot { start: string; end: string; tier: Tier }

// Bloques de 90 minutos. Valle: lun–vie 09:00–16:00. Punta: lun–vie 18:00–23:00 y fines de semana.
const WEEKDAY: Slot[] = [
  { start: '09:00', end: '10:30', tier: 'valle' },
  { start: '10:30', end: '12:00', tier: 'valle' },
  { start: '12:00', end: '13:30', tier: 'valle' },
  { start: '14:30', end: '16:00', tier: 'valle' },
  { start: '18:00', end: '19:30', tier: 'punta' },
  { start: '19:30', end: '21:00', tier: 'punta' },
  { start: '21:00', end: '22:30', tier: 'punta' },
];
const WEEKEND: Slot[] = [
  { start: '10:00', end: '11:30', tier: 'punta' },
  { start: '11:30', end: '13:00', tier: 'punta' },
  { start: '15:00', end: '16:30', tier: 'punta' },
  { start: '16:30', end: '18:00', tier: 'punta' },
  { start: '18:00', end: '19:30', tier: 'punta' },
  { start: '19:30', end: '21:00', tier: 'punta' },
];

export function isWeekend(date: string): boolean {
  const d = parseDate(date).getDay();
  return d === 0 || d === 6;
}
export const slotsFor = (date: string): Slot[] => (isWeekend(date) ? WEEKEND : WEEKDAY);

export interface Reward {
  id: number;
  name: string;
  cost: number;
  desc: string;
  kind: 'discount' | 'drink' | 'balls' | 'class';
  stock: number | null; // null = sin límite (digital)
}

export const REWARDS: Reward[] = [
  { id: 5, name: 'Agua mineral 500 ml o Café espresso', cost: 50, desc: 'Retiro inmediato en la cafetería del club.', kind: 'drink', stock: 30 },
  { id: 1, name: 'Descuento $2.500 en cancha valle', cost: 250, desc: 'Se aplica al reservar de lunes a viernes entre 09:00 y 16:00 h.', kind: 'discount', stock: null },
  { id: 2, name: 'Bebida isotónica 500 ml', cost: 150, desc: 'Retiro inmediato en la cafetería del club.', kind: 'drink', stock: 24 },
  { id: 3, name: 'Tubo de 3 pelotas de pádel o tenis', cost: 450, desc: 'Retiro en la tienda. Sujeto a stock.', kind: 'balls', stock: 12 },
  { id: 4, name: 'Cupo en clínica grupal de iniciación', cost: 600, desc: 'Clase de 60 minutos con profesor del club.', kind: 'class', stock: 8 },
];

export const LEVELS = [
  { name: 'Novato', min: 0 },
  { name: 'Habitual', min: 500 },
  { name: 'Leyenda Domos', min: 1500 },
] as const;

// ---------- Fechas y formato ----------
export const pad = (n: number) => String(n).padStart(2, '0');
export const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const monthKey = (d: Date | string) => (typeof d === 'string' ? d : dateKey(d)).slice(0, 7);
export function parseDate(key: string, time = '00:00'): Date {
  const [y, m, d] = key.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm);
}
export const clp = (n: number) => '$' + Math.round(n).toLocaleString('es-CL');
export const ptsToClp = (p: number) => p * POINT_CLP;
export const fmtPts = (n: number) => n.toLocaleString('es-CL');

const DAY = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DAY_LONG = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTH = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const dayShort = (key: string) => DAY[parseDate(key).getDay()];
export const fmtDateLong = (key: string) => {
  const d = parseDate(key);
  return `${DAY_LONG[d.getDay()]} ${d.getDate()} de ${MONTH[d.getMonth()]}`;
};
export const fmtDateShort = (key: string) => {
  const d = parseDate(key);
  return `${DAY[d.getDay()]} ${d.getDate()} ${MONTH[d.getMonth()]}`;
};

// ---------- Disponibilidad simulada (determinista) ----------
// Reproduce la ocupación observada en Los Domos: ~28 % valle y ~85 % punta.
function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}
export const slotKey = (date: string, start: string, courtId: string) => `${date}|${start}|${courtId}`;
export function baseBusy(date: string, start: string, courtId: string, tier: Tier): boolean {
  return hash01(slotKey(date, start, courtId)) < (tier === 'valle' ? 0.28 : 0.85);
}

// ---------- Firma de integridad de los QR portables ----------
// No es criptografía de seguridad: detecta QR alterados o mal copiados. La sal vive en el cliente (demo sin backend).
const SIGN_SALT = 'entrecanchas-v1';
export function checksum(text: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x9e3779b9;
  const t = text + SIGN_SALT;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
    h2 ^= h2 >>> 13;
  }
  return (h1.toString(36) + h2.toString(36)).toUpperCase().slice(0, 10);
}
/** Quita tildes y separadores para que ningún campo rompa el formato `EC1|...`. */
export const cleanField = (v: string | number) => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[|\s]+/g, ' ').trim();
export function signPayload(parts: (string | number)[]): string {
  const body = ['EC1', ...parts].map(cleanField).join('|');
  return `${body}|${checksum(body)}`;
}
/** Devuelve los campos (sin 'EC1' ni firma) si la firma es válida; si no, null. */
export function verifyPayload(raw: string): string[] | null {
  const p = raw.trim().split('|');
  if (p.length < 4 || p[0] !== 'EC1') return null;
  const chk = p.pop()!;
  return checksum(p.join('|')) === chk ? p.slice(1) : null;
}

// ---------- Modelo financiero de la plataforma (informe final PEP801, dos fases) ----------
// Inversión $1.050.000 · ticket mixto $22.000. Fase 1 con 80 reservas/mes: $1.760.000 brutos ⇒ $140.800 (8 %)
// + $45.000 SaaS = $185.800, que cubre los costos fijos de $185.000.
// Solo alimenta el panel /entrecanchas/: la comisión que ve el club sigue siendo COMMISSION.
export type Fase = 1 | 2;
export const FASES: Record<Fase, { nombre: string; comision: number; saasClub: number; auspicios: number }> = {
  1: { nombre: 'Fase 1 · Piloto Año 1', comision: COMMISSION, saasClub: BASE.subscription, auspicios: 0 },
  2: { nombre: 'Fase 2 · Escala Año 2', comision: 0.1, saasClub: 55000, auspicios: 250000 },
};

export interface FinanceParams {
  comisionRate: number; // fracción: 0.08 = 8 %
  saasClub: number;     // suscripción mensual por club
  auspicios: number;    // ingresos complementarios mensuales
  ticket: number;
  costoMensual: number;
}
export const DEFAULT_FINANCE: FinanceParams = {
  comisionRate: FASES[1].comision, saasClub: FASES[1].saasClub, auspicios: FASES[1].auspicios,
  ticket: BASE.avgTariff, costoMensual: BASE.monthlyCost,
};

export interface PlatformModel extends FinanceParams {
  reservas: number; clubes: number; facturacionBruta: number; comision: number; saas: number; ingresoPlataforma: number;
  resultadoMensual: number; margenPlataforma: string; equilibrioPorClub: number; equilibrioTotal: number;
  reservasPorClub: number; paybackMeses: string;
}
export function platformModel(reservas: number, clubes = 1, params: FinanceParams = DEFAULT_FINANCE): PlatformModel {
  const { comisionRate, saasClub, auspicios, ticket, costoMensual } = params;
  const facturacionBruta = reservas * ticket;
  const comision = Math.round(facturacionBruta * comisionRate);
  const saas = saasClub * clubes;
  const ingresoPlataforma = comision + saas + auspicios;
  const resultadoMensual = ingresoPlataforma - costoMensual;
  // Reservas necesarias para cubrir lo que no pagan SaaS y auspicios (Infinity si no hay cómo cubrirlo).
  const porCubrir = Math.max(0, costoMensual - saas - auspicios);
  const porReserva = ticket * comisionRate;
  const equilibrioTotal = porCubrir === 0 ? 0 : porReserva > 0 ? Math.ceil(porCubrir / porReserva - 1e-9) : Infinity;
  return {
    comisionRate, saasClub, auspicios, ticket, costoMensual,
    reservas, clubes, facturacionBruta, comision, saas, ingresoPlataforma, resultadoMensual,
    margenPlataforma: (ingresoPlataforma > 0 ? (resultadoMensual / ingresoPlataforma) * 100 : 0).toFixed(1),
    equilibrioTotal, equilibrioPorClub: Math.ceil(equilibrioTotal / clubes),
    reservasPorClub: reservas / clubes,
    paybackMeses: resultadoMensual <= 0 ? 'No recupera (bajo equilibrio)' : (BASE.investment / resultadoMensual).toFixed(1) + ' meses',
  };
}
