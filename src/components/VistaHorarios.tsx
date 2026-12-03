import { useEffect, useRef, useState } from 'react'
import type { Complejo } from '../config/complejos'
import { textoActualizado } from '../lib/fechas'
import {
  DURACION_TURNO, MAX_HORARIOS, franja, guardarHorarios, reservasEnHorarios, sumarMinutos, validarHorarios, esHora,
} from '../lib/horarios'
import { SesionVencida } from '../lib/turnos'

interface Props {
  complejo: Complejo // ya trae los horarios vigentes
  actualizado: string | null
  actualizadoPor: string | null
  token: string
  recargar: () => void
  alVencerSesion: () => void
}

interface Fila {
  id: number
  hora: string // '' mientras se está completando
}

// La lista NO se reordena mientras se edita (si las filas se movieran al salir de un campo, un toque en "Quitar"
// podría caer en otra fila). Se ordena al guardar: las horas se mandan ordenadas y la lista se arma de nuevo desde la base.
const ordenar = (filas: Fila[]) => [...filas].sort((a, b) => (a.hora === '' ? 1 : b.hora === '' ? -1 : a.hora.localeCompare(b.hora)))
const horasDe = (filas: Fila[]) => ordenar(filas).map((f) => f.hora)

export default function VistaHorarios({ complejo, actualizado, actualizadoPor, token, recargar, alVencerSesion }: Props) {
  const contador = useRef(0)
  const aFilas = (horas: string[]): Fila[] => horas.map((hora) => ({ id: ++contador.current, hora }))

  const vigentes = complejo.horarios
  const [filas, setFilas] = useState<Fila[]>(() => aFilas(vigentes))
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [guardado, setGuardado] = useState(false)
  const [cambioAjeno, setCambioAjeno] = useState(false)

  // Con lo que se armó el borrador. Si otra persona cambia los horarios mientras tanto:
  // sin ediciones, se actualiza la lista sola; con ediciones, se conserva lo que se está escribiendo y se avisa.
  const base = useRef(vigentes.join())
  const filasRef = useRef(filas)
  filasRef.current = filas
  useEffect(() => {
    const nuevo = vigentes.join()
    if (nuevo === base.current) return
    const sinEditar = horasDe(filasRef.current).join() === base.current
    base.current = nuevo
    if (sinEditar) setFilas(aFilas(vigentes))
    else setCambioAjeno(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vigentes])

  const borrador = horasDe(filas)
  const hayCambios = borrador.join() !== vigentes.join()
  const problema = validarHorarios(borrador)
  const completas = borrador.filter(esHora)
  const agregadas = completas.filter((h) => !vigentes.includes(h))
  const quitadas = vigentes.filter((h) => !completas.includes(h))
  const repetida = (f: Fila) => f.hora !== '' && filas.filter((x) => x.hora === f.hora).length > 1

  function cambiar(id: number, hora: string) {
    setGuardado(false)
    setError(null)
    setFilas((fs) => fs.map((f) => (f.id === id ? { ...f, hora } : f)))
  }

  function agregar() {
    setGuardado(false)
    setError(null)
    // propone el turno que sigue al último (cada turno dura 90 minutos)
    const ultimo = [...completas].pop()
    const sugerida = (ultimo && sumarMinutos(ultimo, DURACION_TURNO)) || ''
    setFilas((fs) => [...fs, { id: ++contador.current, hora: sugerida }])
  }

  function quitar(id: number) {
    setGuardado(false)
    setError(null)
    setFilas((fs) => fs.filter((f) => f.id !== id))
  }

  function descartar() {
    setFilas(aFilas(vigentes))
    setError(null)
    setCambioAjeno(false)
  }

  async function guardar() {
    if (problema || !hayCambios) return
    setError(null)
    setGuardado(false)
    setOcupado(true)
    try {
      // avisa cuántas reservas quedan en horarios que se sacan (dejan de verse en la tabla)
      const afectadas = quitadas.length ? await reservasEnHorarios(complejo.id, quitadas) : 0
      const lineas = [`Vas a cambiar los horarios de ${complejo.nombre}.`, '']
      if (agregadas.length) lineas.push(`Se agregan: ${agregadas.join(', ')}`)
      if (quitadas.length) lineas.push(`Se sacan: ${quitadas.join(', ')}`)
      if (afectadas) {
        lineas.push('', `Hay ${afectadas} reserva${afectadas === 1 ? '' : 's'} de hoy en adelante en los horarios que se sacan: dejan de verse en la tabla.`)
      } else if (afectadas === null) {
        lineas.push('', 'No pude verificar si hay reservas en los horarios que se sacan.')
      }
      lineas.push('', 'El cambio se ve al instante en todos los dispositivos. ¿Guardar?')
      if (!window.confirm(lineas.join('\n'))) return

      const guardados = await guardarHorarios(token, complejo.id, completas)
      base.current = guardados.join()
      setFilas(aFilas(guardados))
      setCambioAjeno(false)
      setGuardado(true)
      recargar()
    } catch (e) {
      if (e instanceof SesionVencida) alVencerSesion()
      else setError((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  const chico = 'h-10 rounded-lg border border-linea px-3 text-sm font-semibold disabled:opacity-40'

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-linea bg-white p-4">
        <h2 className="font-tablero text-2xl font-bold">Horarios de los turnos</h2>
        <p className="mt-1 text-sm leading-relaxed text-tinta">
          Son las horas en que <strong className="text-noche">empieza</strong> cada turno (dura {DURACION_TURNO} minutos).
          Se usan en la tabla, en la imagen para WhatsApp, en las estadísticas y para saber qué turnos están ocupados en ATC.
        </p>
        {complejo.atc && (
          <p className="mt-2 rounded-lg bg-pelota/25 px-3 py-2 text-sm text-noche">
            Tienen que ser <strong>los mismos horarios de inicio que tiene el club en ATC</strong>: si cargás uno que en ATC no existe,
            la tabla lo muestra como ocupado.
          </p>
        )}
        {actualizado && (
          <p className="mt-2 text-xs text-tinta">Último cambio: <strong className="font-semibold text-noche">{textoActualizado(actualizado, actualizadoPor)}</strong></p>
        )}
      </div>

      {cambioAjeno && (
        <p className="rounded-xl bg-pelota/25 px-4 py-3 text-sm text-noche">
          Otra persona cambió los horarios mientras editabas. Lo que ves abajo es tu borrador; si lo guardás, reemplaza esos cambios.{' '}
          <button onClick={descartar} className="font-bold underline">Descartar el borrador y ver lo guardado</button>
        </p>
      )}

      <div className="rounded-2xl border border-linea bg-white p-4">
        <ul className="space-y-2">
          {filas.map((f) => {
            const fin = esHora(f.hora) ? sumarMinutos(f.hora, DURACION_TURNO) : null
            const dup = repetida(f)
            return (
              <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <SelectorHora hora={f.hora} deshabilitado={ocupado} error={dup} onCambio={(h) => cambiar(f.id, h)} />
                <span className="min-w-0 flex-1 text-sm text-tinta">
                  {dup ? <span className="font-semibold text-rojo">Repetido</span>
                    : esHora(f.hora) ? <>{franja(f.hora)}{fin ? ` · termina ${fin}` : ''}</>
                    : 'Elegí la hora'}
                </span>
                <button className={`${chico} text-rojo`} disabled={ocupado} onClick={() => quitar(f.id)}
                  aria-label={f.hora ? `Quitar el horario ${f.hora}` : 'Quitar este horario'}>Quitar</button>
              </li>
            )
          })}
        </ul>

        {filas.length === 0 && <p className="text-sm font-medium text-rojo">No hay horarios: agregá al menos uno.</p>}

        <button onClick={agregar} disabled={ocupado || filas.length >= MAX_HORARIOS}
          className="mt-3 w-full rounded-lg border-2 border-dashed border-escudo/50 py-2.5 font-semibold text-escudo disabled:opacity-40">
          Agregar horario
        </button>

        {hayCambios && (
          <div className="mt-4 space-y-2 border-t border-linea pt-4">
            <p className="text-sm text-tinta">
              {agregadas.length > 0 && <>Se agregan: <strong className="text-noche">{agregadas.join(', ')}</strong>. </>}
              {quitadas.length > 0 && <>Se sacan: <strong className="text-noche">{quitadas.join(', ')}</strong>.</>}
            </p>
            {problema && <p className="rounded-lg bg-rojo/10 px-3 py-2 text-sm font-medium text-rojo">{problema}</p>}
            <div className="flex gap-2">
              <button onClick={guardar} disabled={ocupado || problema !== null}
                className="flex-1 rounded-lg bg-escudo py-3 font-tablero text-xl font-bold text-white disabled:opacity-50">
                {ocupado ? 'Guardando…' : 'Guardar horarios'}
              </button>
              <button onClick={descartar} disabled={ocupado} className="rounded-lg border border-linea px-4 font-semibold disabled:opacity-50">
                Descartar
              </button>
            </div>
          </div>
        )}

        {error && <p className="mt-3 rounded-lg bg-rojo/10 px-3 py-2 text-sm font-medium text-rojo">{error}</p>}
        {guardado && !hayCambios && (
          <p role="status" className="mt-3 rounded-lg bg-cesped/10 px-3 py-2 text-sm text-noche">
            <strong>Horarios guardados.</strong> Ya se ven en todos los dispositivos.
            {complejo.atc && <> Para traer lo de ATC con los horarios nuevos, andá a <strong>Turnos</strong> y tocá <strong>Actualizar</strong>:
            hoy se actualiza solo 5 minutos antes de cada turno, y los otros días hay que actualizarlos a mano.</>}
          </p>
        )}
      </div>
    </div>
  )
}

const HORAS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTOS = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'))

/** Hora en formato 24 hs con minutos de 5 en 5 (no depende del idioma del dispositivo, no deja cargar minutos inválidos) */
function SelectorHora({ hora, onCambio, deshabilitado, error }: { hora: string; onCambio: (h: string) => void; deshabilitado: boolean; error: boolean }) {
  const hh = hora.slice(0, 2)
  const mm = hora.slice(3, 5)
  const campo = `rounded-lg border bg-white px-2 py-2 font-tablero text-2xl font-bold tabular-nums focus:border-escudo focus:outline-none ${error ? 'border-rojo' : 'border-linea'}`
  return (
    <span className="flex items-center gap-1">
      <select className={campo} value={hh} disabled={deshabilitado} aria-label="Hora de inicio del turno: hora"
        onChange={(e) => onCambio(`${e.target.value}:${mm || '00'}`)}>
        {hh === '' && <option value="">--</option>}
        {HORAS.map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
      <span className="font-tablero text-2xl font-bold">:</span>
      <select className={campo} value={mm} disabled={deshabilitado} aria-label="Hora de inicio del turno: minutos"
        onChange={(e) => onCambio(`${hh || '07'}:${e.target.value}`)}>
        {mm === '' && <option value="">--</option>}
        {MINUTOS.map((m) => <option key={m} value={m}>{m}</option>)}
      </select>
    </span>
  )
}
