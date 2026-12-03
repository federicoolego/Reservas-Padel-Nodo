# Turnos · NODO Club de Pádel

App para gestionar las reservas de canchas de **NODO** (C1, C2 y C3) y generar la imagen de turnos
libres para compartir por WhatsApp.

- Varias personas cargan reservas a la vez desde el celu o la compu: los cambios se ven al instante en todos los dispositivos (Supabase Realtime).
- Tres pestañas: **Fijos** (turnos que se repiten todas las semanas), **Turnos** (tabla Libre / Reservada, con "¿para quién es la reserva?"; es la que abre al entrar) e **Imagen** (se arma sola con el estado de la tabla; los turnos reservados llevan una pelotita).
- Login genérico: usuario **NODO**. La contraseña se guarda hasheada (bcrypt) en la base, no en el código.

Stack: Vite + React + TypeScript + Tailwind + Supabase. Publicada con GitHub Pages.

## 1. Base de datos

Usa la misma base de Supabase que El Clásico, Defensores y la app de torneos. Todo lleva el prefijo `reservas_nodo_`,
así que no toca nada existente.

En **SQL Editor**:

1. Corré `supabase/reservas-nodo.sql`. Crea tablas, funciones, permisos y tiempo real. Los contactos de la imagen se cargan desde la app. Se puede volver a correr sin romper nada.
2. Corré `crear-usuario-nodo.sql`, después de poner la contraseña en `v_clave` (se entrega aparte y **no se sube al repo**).

Tablas: `reservas_nodo_acceso`, `_sesiones`, `_turnos`, `_contactos`, `_fijos`, `_fijos_excepciones` y `_horarios`.

Si la base ya estaba armada, corré además `supabase/migracion-nodo-010-horarios-editables.sql` (horarios editables desde la app) y **volvé a publicar la Edge Function `atc-nodo`**.

Los nombres de tablas y funciones que usa el front están todos en `src/config/db.ts`.

## 2. Publicar

1. **Settings → Environments → github-pages → Environment variables**: cargá `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (los mismos valores que El Clásico).
2. **Settings → Pages → Source**: elegí **GitHub Actions**.
3. Push a `main`: el workflow compila y publica en `https://federicoolego.github.io/<nombre-del-repo>/`.

## Turnos fijos

Cada fijo se materializa como reservas reales en `reservas_nodo_turnos` (columna `fijo_id`) hasta el último día del
mes próximo; nunca pisa un turno ya reservado. La app llama a `reservas_nodo_fijos_sincronizar()` al abrir, y así la
ventana se corre sola (el día 1 de cada mes se suma un mes). Si querés que pase aunque nadie abra la app, programalo con
pg_cron (comentado al final del script).

## Reservas de ATC

En NODO **la fuente de reservas es ATC** (atcsports.io). La app consulta la disponibilidad pública de NODO en ATC
para el día que se está viendo y marca **Ocupado - ATC** los turnos que allá no están libres (columna `origen = 'atc'`).
ATC no informa para quién es la reserva.

- La app **no consulta ATC sola** (ni al abrir, ni al cambiar de día, ni cada x tiempo): solo con el botón
  **Actualizar** (`src/lib/useATC.ts`). Al abrir / cambiar de día lee de `reservas_nodo_atc_consultas` la última
  actualización del día y la muestra en "Actualizado: ...". Los días futuros solo se actualizan con el botón.
- Las apps abiertas se enteran solas de cada sincronización (cron o botón) por **Realtime**: los turnos por
  `reservas_nodo_turnos` y la hora de "Actualizado" por `reservas_nodo_atc_consultas`
  (`supabase/migracion-nodo-009-realtime-atc-consultas.sql`). Sin polling.
- **Sincronización automática** (Supabase Cron → Edge Function `atc-nodo`): corre **5 minutos antes de cada turno**
  (jobs `nodo-atc-pre-turno-55` y `nodo-atc-pre-turno-25`, ver `supabase/migracion-nodo-008-cron-pre-turno.sql`).
  Desde la migración 010 hay un solo job (`nodo-atc-pre-turno`) que corre cada 5 minutos y solo llama a la Edge Function cuando
  falta 5 minutos para un turno de la lista vigente, así que **seguirá sola los horarios que se carguen en la app**.
  La Edge Function lee los horarios de `reservas_nodo_horarios`.
- La tabla es de **solo lectura** y la pestaña **Fijos** no se muestra: `reservasManuales: false` en
  `src/config/complejos.ts`. Con `true` vuelve todo (reservar/liberar a mano y turnos fijos); el código está intacto.

- La consulta la hace la Edge Function `supabase/functions/atc-nodo` (el navegador no puede leer ATC directo por CORS).
  Solo lee datos públicos: no usa credenciales.
- La base (`reservas_nodo_atc_sincronizar`) marca lo ocupado y libera lo que ATC volvió a habilitar. Nunca pisa
  reservas cargadas en la app ni fijos.
- Las canchas de ATC se mapean en `src/config/complejos.ts` (`atc.canchas`: 6261 → C1, 6262 → C2, 6263 → C3).

**Publicar la Edge Function** (una vez, y cada vez que se cambie):

- Desde el panel: **Edge Functions → Deploy a new function → Via Editor**, nombre `atc-nodo`, pegar
  `supabase/functions/atc-nodo/index.ts` y **Deploy**. En los detalles de la función, desactivar **Verify JWT**
  (lee datos públicos, y así funciona con cualquier tipo de anon key).
- O con la CLI: `supabase functions deploy atc-nodo --no-verify-jwt`.

## Fechas

- **Reservar / cancelar**: desde hoy hasta el último día del mes próximo.
- **Días anteriores a hoy**: solo consulta. La app avisa "Solo se puede reservar/cancelar turnos del día o posteriores." y la base rechaza cualquier cambio.
- **Historial**: se ven los últimos 90 días; lo más viejo se borra solo cada vez que alguien cambia un turno.

Las reglas están en dos lugares: `src/config/limites.ts` (la app) y `reservas_nodo__dias_historia()` /
`reservas_nodo__fecha_maxima()` en el script (la base).

## Cambiar canchas, horarios o teléfonos

Los **horarios** de los turnos se editan desde la app (pestaña **Horarios**) y quedan en `reservas_nodo_horarios`; no hay que tocar
código ni volver a publicar. Tienen que coincidir con los horarios de inicio que el club tiene en ATC. Los de
`src/config/complejos.ts` y `HORARIOS_RESPALDO` en la Edge Function son solo un respaldo.
Las canchas están en `src/config/complejos.ts`. Los teléfonos de la imagen se editan desde la app
(pestaña Imagen → Contactos de la imagen).

## Cambiar la contraseña

```sql
update public.reservas_nodo_acceso
   set clave_hash = extensions.crypt('ClaveNueva', extensions.gen_salt('bf', 10))
 where usuario = 'NODO';
delete from public.reservas_nodo_sesiones where usuario = 'NODO'; -- cierra las sesiones abiertas
```

No hace falta volver a publicar la app.

## Correr local

```bash
cp .env.example .env   # completar URL y anon key
npm install
npm run dev
```