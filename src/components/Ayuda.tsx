import { useEffect, useRef, type ReactNode } from 'react'
import { DIAS_HISTORIA, fechaMaxima } from '../config/limites'
import { hoyISO, sumarDias } from '../lib/fechas'

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="border-t border-linea pt-5">
      <h3 className="font-tablero text-2xl font-bold text-noche">{titulo}</h3>
      <div className="mt-2 space-y-2 leading-relaxed text-tinta">{children}</div>
    </section>
  )
}

// manual = false: la fuente de reservas es ATC (tabla de solo lectura, sin turnos fijos)
export default function Ayuda({ alCerrar, manual = true }: { alCerrar: () => void; manual?: boolean }) {
  const cerrar = useRef<HTMLButtonElement>(null)
  const hoy = hoyISO()
  const desde = ddmm(sumarDias(hoy, -DIAS_HISTORIA))
  const hasta = ddmm(fechaMaxima(hoy))

  // ref para no re-ejecutar el efecto en cada render (la tabla se actualiza en tiempo real)
  const alCerrarRef = useRef(alCerrar)
  alCerrarRef.current = alCerrar

  useEffect(() => {
    cerrar.current?.focus()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && alCerrarRef.current()
    document.addEventListener('keydown', esc)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', esc)
      document.body.style.overflow = ''
    }
  }, [])

  const b = (t: string) => <strong className="text-noche">{t}</strong>

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="titulo-ayuda"
      className="fixed inset-0 z-30 flex justify-center bg-noche/60 pt-[env(safe-area-inset-top,0px)]" onClick={alCerrar}>
      <div className="mt-6 flex w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:mb-6 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between bg-noche px-5 py-4 text-white">
          <h2 id="titulo-ayuda" className="font-tablero text-3xl font-extrabold">Cómo se usa</h2>
          <button ref={cerrar} onClick={alCerrar} className="rounded-full border border-white/30 px-4 py-1.5 text-sm font-semibold">Cerrar</button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] pt-5">
          <p className="leading-relaxed text-tinta">
            {manual
              ? 'Esta app reemplaza a la imagen que se iba editando a mano: todos los que toman reservas cargan en la misma tabla y la imagen para WhatsApp se arma sola.'
              : 'Las reservas se toman en ATC (atcsports.io). Esta app trae de ATC qué turnos están ocupados, los muestra en la tabla y arma sola la imagen de turnos libres para WhatsApp.'}
          </p>

          <Seccion titulo="Ingresar">
            {manual
              ? <p>Entrá con el usuario y la contraseña del complejo. En {b('Tu nombre')}, que es obligatorio, poné cómo te llaman: aparece en cada turno que marques, así se sabe quién lo tomó.</p>
              : <p>Entrá con el usuario y la contraseña del complejo.</p>}
            <p>La sesión queda abierta en ese celu o compu durante 60 días. Si la usás en un equipo compartido, tocá {b('Salir')} al terminar.</p>
          </Seccion>

          <Seccion titulo="Elegir el día">
            {manual
              ? <p>La app tiene cuatro pestañas: {b('Fijos')}, {b('Turnos')} (C1, C2 y C3), {b('Imagen')} y {b('Estadísticas')}.</p>
              : <p>La app tiene tres pestañas: {b('Turnos')} (C1, C2 y C3), {b('Imagen')} y {b('Estadísticas')}.</p>}
            <p>Con las flechas ‹ › pasás al día anterior o al siguiente. Para ir a una fecha puntual, tocá la fecha y se abre el calendario. El botón {b('Hoy')} te vuelve al día actual.</p>
          </Seccion>

          {manual && <>
          <Seccion titulo="Cargar una reserva">
            <p>En la pestaña {b('Turnos')}, tocá el horario libre en la cancha que corresponde. Se abre un cuadro que pregunta {b('¿Para quién es la reserva?')}: escribí el nombre y tocá {b('Reservar')}.</p>
            <p>Si tocás un turno ya reservado, ves para quién es, quién lo reservó y cuándo. Desde ahí lo podés liberar con {b('Liberar turno')}.</p>
            <p>Abajo aparece un aviso con {b('Deshacer')} durante unos segundos, por si te equivocaste.</p>
            <p>Cada turno reservado muestra quién lo marcó y a qué hora. Los horarios que ya pasaron se ven más claros.</p>
            <p>Si otra persona reserva o libera un turno, lo ves al instante en tu pantalla, sin recargar.</p>
          </Seccion>

          <Seccion titulo="Turnos fijos">
            <p>En la pestaña {b('Fijos')} cargás los turnos que se repiten todas las semanas: día, hora, cancha y para quién. Se reservan solos hasta fin del mes próximo, y la ventana se corre sola cada mes.</p>
            <p>Si alguna de esas fechas ya está reservada, la app te avisa cuáles son y qué otras canchas están libres ese día. Si hay una cancha libre todas las semanas, te ofrece usarla. Si guardás igual, esas fechas se saltean y no se pisa la reserva que ya estaba.</p>
            <p>En la tabla, los turnos fijos dicen {b('Fijo')}. Si un día no vienen, tocá el turno y elegí {b('Liberar solo este día')}: las otras semanas siguen reservadas.</p>
            <p>Si editás o eliminás un turno fijo, cambian sus reservas de hoy en adelante. Las pasadas quedan como historial.</p>
          </Seccion>
          </>}

          {manual ? (
          <Seccion titulo="Reservas de ATC">
            <p>NODO también toma reservas por ATC (atcsports.io). En la pestaña {b('Turnos')}, tocá {b('Actualizar')}: la app consulta ATC para el día que estás viendo y marca como {b('Ocupado - ATC')} los turnos que allá no están disponibles.</p>
            <p>ATC no informa para quién es la reserva, solo que el turno está tomado. Si un turno de ATC se cancela allá, al volver a tocar el botón se libera acá.</p>
            <p>Nunca pisa una reserva cargada en la app ni un turno fijo. Los turnos de ATC salen con pelotita en la imagen.</p>
          </Seccion>
          ) : (
          <Seccion titulo="Reservas de ATC">
            <p>Además, el sistema consulta ATC solo 5 minutos antes de cada turno, aunque nadie tenga la app abierta, así cada turno queda registrado antes de empezar.</p>
            <p>Si un turno de hoy aparece como {b('Sin dato')}, es porque ya había empezado cuando se consultó ATC por primera vez ese día: ATC no informa los turnos que ya empezaron, así que no se sabe si estuvo reservado. No cuenta en las estadísticas.</p>
            <p>Cuando el sistema actualiza (5 minutos antes de cada turno), la tabla y la hora de {b('Actualizado')} cambian solas aunque tengas la app abierta. Los días futuros solo se actualizan con el botón.</p>
            <p>Si querés actualizar en el momento (por ejemplo, justo antes de compartir la imagen), tocá {b('Actualizar')}. Al lado de {b('Actualizado')} tenés el ícono {b('i')} con esta misma explicación.</p>
            <p>Los turnos tomados en ATC se ven como {b('Ocupado · ATC')} y salen con pelotita en la imagen. ATC no informa para quién es la reserva. Si una reserva se cancela en ATC, en la próxima actualización el turno vuelve a quedar libre.</p>
            <p>Para reservar, cancelar o bloquear un turno, hacelo en ATC: esta app solo muestra lo que hay allá.</p>
          </Seccion>
          )}

          <Seccion titulo="Estadísticas">
            <p>En la pestaña {b('Estadísticas')} ves cómo viene la ocupación de las canchas en los últimos {b('7, 15 o 30 días')} (7 por defecto), comparada con el período anterior del mismo largo.</p>
            <p>Arriba tenés la ocupación promedio, los turnos reservados, el horario más pedido y el día más fuerte. Abajo, un mapa de día y horario, y el detalle por horario, por día y por cancha. Las variaciones de porcentaje van en puntos (de 52% a 58% son {b('6 pts')}).</p>
            <p>La ocupación se calcula sobre los horarios en que el club abrió en ATC: si un día abre a las 15:00, la mañana no cuenta como vacía.</p>
          </Seccion>

          <Seccion titulo="Horarios de los turnos">
            <p>En la pestaña {b('Horarios')} se cambian las horas de inicio de los turnos: editá, quitá o agregá horarios y tocá {b('Guardar horarios')}. El cambio se ve al instante en todos los dispositivos (tabla, imagen y estadísticas).</p>
            <p>Tienen que coincidir con los horarios de inicio que el club tiene en ATC. Después de un cambio, tocá {b('Actualizar')} en Turnos para traer lo de ATC.</p>
          </Seccion>

          <Seccion titulo="Compartir la imagen">
            <p>En la pestaña {b('Imagen')} está la imagen del día elegido, actualizada con la tabla. No hay que generarla: cambia sola con cada reserva.</p>
            <p>En el celu, tocá {b('Compartir por WhatsApp')} y elegí el chat o el estado. En la compu, tocá {b('Descargar imagen')} y arrastrala a WhatsApp Web.</p>
          </Seccion>

          <Seccion titulo="Contactos de la imagen">
            <p>Los teléfonos del pie de la imagen se editan en la pestaña {b('Imagen')}, tocando {b('Contactos de la imagen')}. Ahí podés agregar, editar, eliminar y cambiar el orden con las flechas ↑ ↓.</p>
            <p>Entran hasta 4 contactos. El orden de la lista es el de la imagen, y los cambios se ven al instante en todos los dispositivos.</p>
          </Seccion>

          <Seccion titulo="Qué fechas se pueden usar">
            <p>Se puede {b(manual ? 'reservar y cancelar' : 'consultar ATC')} desde hoy hasta el último día del mes próximo: hoy eso es hasta el {b(hasta)}. El primer día de cada mes se habilita un mes más.</p>
            <p>Los días anteriores a hoy son de {b('solo consulta')}: se ven los turnos y quién los reservó, pero no se pueden cambiar. El historial llega hasta {DIAS_HISTORIA} días atrás (hoy, desde el {b(desde)}).</p>
            <p>Fuera de ese rango, las flechas se desactivan y el calendario no deja elegir la fecha.</p>
          </Seccion>

          <Seccion titulo="Borrado automático">
            <p>Los turnos de más de {DIAS_HISTORIA} días se borran solos de la base, y no se pueden recuperar. Así la base no crece sin límite.</p>
            <p>Si necesitás guardar cómo quedó un día, descargá su imagen antes de que se cumpla ese plazo.</p>
          </Seccion>

          <Seccion titulo="Si algo no anda">
            <p>{b('"La sesión se cerró"')}: cambió la contraseña o pasaron los 60 días. Volvé a ingresar.</p>
            {manual
              ? <p>{b('"No se pudo guardar el cambio"')}: se cortó la conexión. El turno vuelve a como estaba; tocalo de nuevo cuando tengas señal.</p>
              : <p>{b('"No se pudo consultar ATC"')}: se cortó la conexión o ATC no respondió. La tabla queda como estaba; tocá {b('Actualizar')} en un rato.</p>}
            <p>{b('No aparece el botón de compartir')}: ese navegador no lo permite. Usá {b('Descargar imagen')} y mandala desde WhatsApp.</p>
          </Seccion>
        </div>
      </div>
    </div>
  )
}