# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Qué es
Prototipo interactivo (PEP801) del programa de fidelización de Club Los Domos, Lampa. Astro 7 + Tailwind CSS 4 + TypeScript, sitio 100 % estático, sin backend. Producción: https://entrecanchas.matiaslaporta.com/ (GitHub Pages, `public/CNAME`). La UI y los textos están en español de Chile. Los documentos fuente del negocio están en `../Referencia/` (PDF/DOCX de los entregables).

## Comandos
- `npm run dev` — desarrollo en http://localhost:4321 (la cámara solo funciona en `localhost` o HTTPS)
- `npm run build` — `astro check && astro build`; es la única verificación (no hay tests ni linter). Los errores de tipos rompen el build.
- `npm run preview` — sirve `dist/`
- Un push a `main` despliega solo (`.github/workflows/deploy.yml`).
- Para probar lógica pura sin navegador: `npx tsx` sobre un `.ts` temporal en `app/` que importe `src/lib/rules.ts` (el resto de `lib/` toca `window`/`localStorage`).

## Arquitectura
No hay servidor: todo el estado vive en el navegador y las páginas `.astro` solo aportan el HTML estático más un `<script>` de cliente que renderiza con `innerHTML`. Rutas: jugador (`/inicio/`, `/reservar/`, `/canjes/`, `/historial/`, `/perfil/`), `/club/` (panel B2B del recinto, PIN `1234`), `/entrecanchas/` (panel financiero de la startup, PIN `9999`), `/totem/` (pantalla del punto limpio) y `/` (alta/entrada).

- `src/lib/rules.ts` — fuente única de reglas: puntos (1 pt = $10), tarifas, bloques de 90 min, canchas, `REWARDS`, niveles, `BASE` (cifras base: ocupación valle 13,9 % sin app / 33,5 % con piloto, inversión, costo mensual, SaaS, equilibrio 80), disponibilidad simulada determinista, firma de QR (`signPayload`/`verifyPayload`) y `platformModel(reservas, clubes, params)` + `FASES` (modelo financiero de la startup; por defecto Fase 1: ticket $22.000, comisión 8 %, SaaS $45.000 por club, costo fijo $185.000).
- `src/lib/store.ts` — estado (`State`) en `localStorage` clave `entrecanchas:v1` con respaldo en memoria, más cookies `ec_session`/`ec_consent`/`ec_role` (club) y `ec_platform` (panel Entre Canchas). Toda acción muta el estado y llama `commit()`, que persiste y notifica a los `subscribe`. El evento `storage` sincroniza pestañas. Hitos (bono de recurrencia, nivel) salen como evento `ec:milestone`. Además aloja: `scanCode` (validación estricta de lo leído por QR), partidos abiertos, ranking, notificaciones/racha, CSAT, CSV de cierre del club (`settlementCsv`) y de la plataforma (`adminCsv`).
- `src/lib/ui.ts` — helpers de cliente: `boot()` (guarda de sesión, cabecera, campana de notificaciones, tour, re-render al cambiar el estado), toast, `openSheet` (único `<dialog id="sheet">`), `qrSvg`/`qrSheet`/`qrFullscreen`, `openScanner` (cámara real), `.ics` y enlaces `wa.me`, comprobante imprimible, y el **Tour completo de 10 pasos** (`TOUR`, estado en `sessionStorage` `ec:tour`; los pasos de club/plataforma activan la sesión sin pedir PIN).
- `src/lib/map.ts` — plano SVG de las 6 canchas con estado real por bloque (`courtState`); modo `interactive` (reservar) y `manage` (club: bloquear/liberar).
- `src/layouts/AppLayout.astro` — carcasa móvil (max 440 px), cabecera con campana y puntos, navegación inferior, toast, diálogo y barra del tour.
- `public/sw.js` — service worker: precachea la lista `ROUTES` (agrega ahí toda ruta nueva) y usa red primero para navegación.

## Flujo de negocio clave (anti-no-show)
Reservar crea la reserva `pendiente` con código `LD-XXXX` **sin** sumar puntos (se permiten varias reservas; solo se impide repetir cancha+bloque). Solo la validación en `/club/` → Recepción (código manual, cámara o QR) la pasa a `validada`, acredita puntos y dispara el bono de recurrencia (≥ 3 validadas/mes, una vez por mes).

**QR:** reservas y cupones codifican un payload firmado `EC1|R|…|<checksum>` / `EC1|C|…` (`qrPayload` en store); en pantalla se ve el código corto. `scanCode` resuelve: código local → flujo normal; payload firmado de otro dispositivo → se acepta una vez y se registra en `club.usedCodes`; ya usado → "Código ya validado…"; todo lo demás → "Código QR no reconocido…". `EC-RECICLA-3` (tótem) acredita el reciclaje. La firma detecta alteraciones pero **no es segura** (la sal está en el cliente).

## Convenciones y trampas
- Rutas con barra final (`trailingSlash: 'always'`, enlaces `/inicio/`…); `base: '/'`.
- Paleta cerrada: `#F5FBF9` mist, `#1A2B56` navy, `#1C2143`, `#2E7D32` pitch, `#F3CD74` sun, `#E8F0EE` shell, `#2F5972`/`#5DCAD1`. Prohibido blanco y negro puros: en `global.css` `white`/`black` de Tailwind están reasignados, así que `bg-white` da `#F5FBF9`. No escribas `#fff` ni `#000`.
- Los datos nuevos del `State` deben tener valor por defecto en `freshState()`; `load()` mezcla con él (incluido `club.stock`) para no romper navegadores con datos viejos.
- `REWARDS` no debe asumir posición: el descuento sustituto es el premio de `id: 1` (el catálogo empieza con el de 50 pts, `id: 5`).
- La línea base de ocupación valle vive solo en `BASE.valleOccupancy` (13,9); `valleVsBase` son puntos porcentuales. El 0,28 de `baseBusy` es solo ocupación simulada del plano.
- El panel `/entrecanchas/` usa `FASES` (Fase 1: 8 % + $45.000 SaaS; Fase 2: 10 % + $55.000 + $250.000 de auspicios) y calcula el equilibrio con los parámetros editados; con los valores de Fase 1 da 80 reservas ($185.800 vs $185.000). El club sigue usando `COMMISSION` (8 %).
- Impresión/PDF: reglas `@media print` en `global.css`; ocultan navegación y botones, y usan `.print-only`/`.no-print`.
- Al editar con scripts, cuidado con barras invertidas en regex/strings al pasar por la shell: verifica el archivo resultante.
- `git commit` aquí necesita identidad; si falta, usa `git -c user.name=... -c user.email=...` (p. ej. del último commit) sin tocar la config global.
- "Restablecer datos demo" (pie de `index.astro` y perfil) deja 450 pts y 2/3 partidos.
