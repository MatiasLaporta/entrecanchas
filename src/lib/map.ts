import { ALL_COURTS, fmtPts, slotKey, slotsFor, type Tier } from './rules';
import { activeBookings, getState, isCourtFree, pointsFor, type State } from './store';
import { esc } from './ui';

export type CourtState = Tier | 'pending' | 'busy' | 'blocked';

/** Estado real de una cancha en un bloque: libre valle/punta, pendiente de QR (reserva de este jugador) u ocupada/bloqueada. */
export function courtState(date: string, start: string, courtId: string, s: State = getState()): CourtState {
  const slot = slotsFor(date).find((x) => x.start === start);
  if (!slot) return 'busy';
  const k = slotKey(date, start, courtId);
  if (s.club.blocks.includes(k)) return 'blocked';
  if (activeBookings(s).some((b) => b.status === 'pendiente' && slotKey(b.date, b.start, b.court) === k)) return 'pending';
  return isCourtFree(date, start, courtId, slot.tier, s) ? slot.tier : 'busy';
}

const FILL: Record<CourtState, { bg: string; fg: string; label: string }> = {
  valle: { bg: '#2E7D32', fg: '#F5FBF9', label: 'Libre valle' },
  punta: { bg: '#1A2B56', fg: '#F5FBF9', label: 'Libre punta' },
  pending: { bg: '#F3CD74', fg: '#1A2B56', label: 'Pendiente QR' },
  busy: { bg: '#C5D0CC', fg: '#1A2B56', label: 'Ocupada' },
  blocked: { bg: '#9AA8B5', fg: '#1A2B56', label: 'Bloqueada por el club' },
};

// Plano esquemático: 4 canchas de pádel (2×2) y 2 de tenis.
const POS: Record<string, [number, number, number, number]> = {
  P1: [10, 10, 150, 70], P2: [180, 10, 150, 70], P3: [10, 94, 150, 70], P4: [180, 94, 150, 70],
  T1: [10, 178, 150, 70], T2: [180, 178, 150, 70],
};

export function courtMapSvg(date: string, start: string, opts: { interactive?: boolean; manage?: boolean } = {}): string {
  const s = getState();
  const slot = slotsFor(date).find((x) => x.start === start);
  const pts = slot ? pointsFor(slot.tier, s.club.rules) : 0;
  const courts = ALL_COURTS.map((c) => {
    const [x, y, w, h] = POS[c.id];
    const st = courtState(date, start, c.id, s);
    const f = FILL[st];
    const free = st === 'valle' || st === 'punta';
    const sub = free ? `${f.label} +${fmtPts(pts)} pts` : f.label;
    const act = (!!opts.interactive && free) || (!!opts.manage && (free || st === 'blocked'));
    const aria = `${c.name}: ${sub}${act ? (opts.manage ? (st === 'blocked' ? '. Toca para desbloquear' : '. Toca para bloquear') : '. Toca para reservar') : ''}`;
    const line = `stroke="${f.fg}" stroke-opacity=".55" fill="none"`;
    return `<g data-map-court="${c.id}" data-state="${st}" ${act ? 'role="button" tabindex="0" style="cursor:pointer"' : 'role="img"'} aria-label="${esc(aria)}">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${f.bg}"/>
      <rect x="${x + 8}" y="${y + 8}" width="${w - 16}" height="${h - 16}" rx="5" ${line} stroke-width="1.5"/>
      <line x1="${x + w / 2}" x2="${x + w / 2}" y1="${y + 8}" y2="${y + h - 8}" ${line} stroke-width="1.5" stroke-dasharray="3 3"/>
      <text x="${x + w / 2}" y="${y + h / 2 - 3}" text-anchor="middle" font-size="14" font-weight="800" fill="${f.fg}" style="paint-order:stroke" stroke="${f.bg}" stroke-width="4">${esc(c.name)}</text>
      <text x="${x + w / 2}" y="${y + h / 2 + 14}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${f.fg}" stroke="${f.bg}" stroke-width="3" style="paint-order:stroke">${esc(sub)}</text>
    </g>`;
  }).join('');
  return `<svg viewBox="0 0 340 258" class="w-full" role="group" aria-label="Plano de canchas del Club Los Domos">${courts}</svg>`;
}

export const mapLegend = () => `<ul class="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-semibold">${(Object.keys(FILL) as CourtState[]).map((k) =>
  `<li class="flex items-center gap-1.5"><span class="size-3 rounded" style="background:${FILL[k].bg}"></span>${FILL[k].label}</li>`).join('')}</ul>`;
