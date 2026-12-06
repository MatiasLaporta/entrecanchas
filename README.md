# Entre Canchas · entrecanchas.matiaslaporta.com

Prototipo interactivo del programa de fidelización de Club Los Domos (Lampa). Astro 7 + Tailwind CSS 4 + TypeScript, sitio 100 % estático.

## Comandos
- `npm run dev` · desarrollo en http://localhost:4321
- `npm run build` · valida tipos y genera `dist/`
- `npm run preview` · sirve `dist/`

## Despliegue en el subdominio
1. `npm run build` y sube el contenido de `dist/` al hosting del subdominio (Vercel, Netlify, Cloudflare Pages o cPanel).
2. En el DNS de matiaslaporta.com crea un registro CNAME `entrecanchas` hacia el hosting elegido.
3. El sitio debe servirse desde la raíz del subdominio y con HTTPS (necesario para el service worker).

## Persistencia
- `localStorage` (`entrecanchas:v1`): puntos, reservas, cupones, historial y configuración del club.
- Cookies: `ec_session` y `ec_consent` (1 año), `ec_role` (sesión del panel del club).
- Service worker (`public/sw.js`): caché de la app para uso sin conexión.
- Perfil → "Descargar mis datos" (CSV) y "Borrar todos mis datos" (Ley N.° 21.719).

## Estructura
- `src/lib/rules.ts` reglas de negocio, tarifas, canchas, premios y disponibilidad simulada.
- `src/lib/store.ts` estado, persistencia y acciones (reservar, validar, canjear, reciclar, panel del club).
- `src/pages/` ingreso, inicio, reservar, canjes, historial, perfil, club (B2B, PIN de demostración 1234).
