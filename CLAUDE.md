# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Qué es
Prototipo interactivo (PEP801) del programa de fidelización de Club Los Domos, Lampa. Astro 7 + Tailwind CSS 4 + TypeScript, sitio 100 % estático, sin backend. Producción: https://entrecanchas.matiaslaporta.com/ (GitHub Pages, `public/CNAME`). La UI y los textos están en español de Chile. Los documentos fuente del negocio están en `../Referencia/` (PDF/DOCX de los entregables).

## Comandos
- `npm run dev` — desarrollo en http://localhost:4321
- `npm run build` — `astro check && astro build`; es la única verificación (no hay tests ni linter). Los errores de tipos rompen el build.
- `npm run preview` — sirve `dist/`
- Un push a `main` despliega solo (`.github/workflows/deploy.yml`).

## Arquitectura
No hay servidor: todo el estado vive en el navegador y las páginas `.astro` solo aportan el HTML estático más un `<script>` de cliente que renderiza con `innerHTML`.

- `src/lib/rules.ts` — fuente única de reglas: puntos (1 pt = $10), tarifas valle/punta, bloques horarios de 90 min, canchas (Pádel 1–4, Tenis 1–2), premios, niveles, `BASE` (cifras base del tablero B2B) y disponibilidad simulada determinista (hash).
- `src/lib/store.ts` — estado (`State`) en `localStorage` clave `entrecanchas:v1` con respaldo en memoria, más cookies `ec_session`/`ec_consent`/`ec_role`. Toda acción (`book`, `validateBooking`, `redeem`, `recycleBalls`, `setRules`, `blockSlot`, `resetDemo`…) muta el estado y llama `commit()`, que persiste y notifica a los `subscribe`. El evento `storage` recarga el estado y sincroniza pestañas (jugador ↔ panel `/club/`). Los hitos (bono de recurrencia, subida de nivel) se emiten como el evento `ec:milestone`, que `ui.ts` convierte en modal.
- `src/lib/ui.ts` — helpers de cliente: `boot()` (arranque común: guarda de sesión, cabecera, re-render al cambiar el estado, service worker), toast, `openSheet` (único `<dialog id="sheet">` del layout), QR SVG, visor QR simulado (`viewfinderHtml`/`runScan`), `celebrate`.
- `src/layouts/AppLayout.astro` — carcasa móvil (max 440 px), cabecera con puntos, navegación inferior, toast y diálogo. Las páginas se renderizan dentro con `<slot />`.
- `public/sw.js` — service worker: precachea las rutas y usa red primero para navegación.

## Flujo de negocio clave (anti-no-show)
Reservar crea la reserva `pendiente` con código `LD-XXXX` y una entrada de historial `kind: 'pending'` **sin** sumar puntos. Solo `validateBooking` (panel `/club/`, pestaña Recepción, por código, botón o escaneo simulado) la pasa a `validada`, acredita los puntos y dispara el bono de recurrencia (≥ 3 validadas/mes, una vez por mes vía `bonusMonths`). `kpis()` deriva el tablero B2B sumando lo validado sobre cifras base de `BASE` (33,5 % valle, 72 % digital, 165 pelotas, $1.619.200).

## Convenciones
- Rutas con barra final (`trailingSlash: 'always'`, enlaces `/inicio/`, `/reservar/`…); sitio servido desde la raíz del subdominio (`base: '/'`).
- Paleta cerrada: `#F5FBF9` mist, `#1A2B56` navy, `#1C2143`, `#2E7D32` pitch, `#F3CD74` sun, `#E8F0EE` shell (fondo exterior), `#2F5972`/`#5DCAD1`. Prohibido blanco y negro puros: en `global.css` `white`/`black` de Tailwind están reasignados a mist/`#1C2143`, así que `bg-white` da `#F5FBF9`. No escribas `#fff` ni `#000`.
- PIN de demostración del panel del club: `1234`.
- "Restablecer datos demo" (perfil y pie de `index.astro`) deja 450 pts y 2/3 partidos.
- `git commit` aquí necesita identidad; si falta, usa `git -c user.name=... -c user.email=...` sin tocar la config global.
