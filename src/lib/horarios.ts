import { useCallback, useEffect, useMemo, useState } from 'react'
import { CLAVE_HORARIOS, RPC, TABLA } from '../config/db'
import type { Complejo, ComplejoId } from '../config/complejos'
import { hoyISO } from './fechas'
import { supabase } from './supabase'
import { SesionVencida } from './turnos'

/** Duración de cada turno: la usan ATC y las estadísticas para saber si un horario entra en el horario del club */
export const DURACION_TURNO = 90
export const MAX_HORARIOS = 24

const FORMATO = /^([01][0-9]|2[0-3]):[0-5][0-9]$/

export const esHora = (h: string) => FORMATO.test(h)
export const aMinutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5))

export function deMinutos(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** Suma minutos a una hora; null si se pasa de las 23:59 */
export function sumarMinutos(h: string, minutos: number): string | null {
  const m = aMinutos(h) + minutos
  return m >= 24 * 60 ? null : deMinutos(m)
}

/** Solo horas válidas, sin repetir y de menor a mayor (el orden de la tabla y de la imagen) */
export function normalizarHorarios(horas: string[]): string[] {
  return [...new Set(horas.filter(esHora))].sort()
}

/** Mismas reglas que reservas_nodo_horarios_guardar en la base. Devuelve el mensaje de error, o null si está bien. */
export function validarHorarios(horas: string[]): string | null {
  if (horas.length === 0) return 'Tiene que haber al menos un horario.'
  if (horas.length > MAX_HORARIOS) return `Como máximo puede haber ${MAX_HORARIOS} horarios.`
  if (horas.some((h) => !esHora(h))) return 'Hay horarios sin completar. Completalos o quitalos.'
  if (horas.some((h) => aMinutos(h) % 5 !== 0)) return 'Los minutos tienen que ser múltiplos de 5 (por ejemplo 07:30, no 07:32).'
  if (new Set(horas).size !== horas.length) return 'Hay horarios repetidos.'
  return null
}

/** Franja del día, solo para ayudar a leer la lista (mismos cortes que las estadísticas) */
export function franja(h: string): 'Mañana' | 'Tarde' | 'Noche' {
  return h < '13:30' ? 'Mañana' : h < '18:00' ? 'Tarde' : 'Noche'
}

interface Guardado {
  horas: string[]
  actualizado: string | null
  actualizado_por: string | null
}

function leerCache(id: ComplejoId): string[] | null {
  try {
    const raw = localStorage.getItem(`${CLAVE_HORARIOS}:${id}`)
    const horas = raw ? normalizarHorarios(JSON.parse(raw) as string[]) : []
    return horas.length ? horas : null
  } catch {
    return null
  }
}

function guardarCache(id: ComplejoId, horas: string[]) {
  try {
    localStorage.setItem(`${CLAVE_HORARIOS}:${id}`, JSON.stringify(horas))
  } catch {
    /* sin storage: no pasa nada, se vuelve a leer de la base */
  }
}

/**
 * Horarios vigentes de un complejo, siempre sincronizados con la base (tiempo real + al volver a la pestaña).
 * Devuelve el complejo con sus horarios ya puestos: toda la app (tabla, imagen, estadísticas, ATC) usa ese.
 * `listo` es false solo mientras no hay ni un valor guardado en el dispositivo ni respuesta de la base.
 */
export function useHorarios(base: Complejo) {
  const id = base.id
  const [guardado, setGuardado] = useState<Guardado | null>(() => {
    const horas = leerCache(id)
    return horas ? { horas, actualizado: null, actualizado_por: null } : null
  })
  const [intentado, setIntentado] = useState(false)

  const recargar = useCallback(async () => {
    const { data, error } = await supabase
      .from(TABLA.horarios)
      .select('horas, actualizado, actualizado_por')
      .eq('complejo', id)
      .maybeSingle()
    setIntentado(true)
    if (error || !data) return // sin conexión (o todavía sin cargar): se sigue con lo que hay
    const fila = data as Guardado
    const horas = normalizarHorarios(fila.horas)
    if (horas.length === 0) return
    guardarCache(id, horas)
    // si no cambió nada se conserva el mismo objeto, así no se regenera la imagen ni se re-renderiza todo
    setGuardado((prev) =>
      prev && prev.horas.join() === horas.join() && prev.actualizado === fila.actualizado
        ? prev
        : { horas, actualizado: fila.actualizado, actualizado_por: fila.actualizado_por })
  }, [id])

  useEffect(() => {
    recargar()
    const canal = supabase
      .channel(`horarios:${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: TABLA.horarios }, () => recargar())
      .subscribe()
    const alVolver = () => document.visibilityState === 'visible' && recargar()
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('online', recargar)
    return () => {
      supabase.removeChannel(canal)
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('online', recargar)
    }
  }, [id, recargar])

  const horas = guardado?.horas
  const complejo = useMemo<Complejo>(() => (horas ? { ...base, horarios: horas } : base), [base, horas])
  return {
    complejo,
    listo: guardado !== null || intentado,
    actualizado: guardado?.actualizado ?? null,
    actualizadoPor: guardado?.actualizado_por ?? null,
    recargar,
  }
}

/** Guarda la lista completa de horarios. Devuelve la lista como quedó en la base (ordenada). */
export async function guardarHorarios(token: string, complejo: ComplejoId, horas: string[]): Promise<string[]> {
  const { data, error } = await supabase.rpc(RPC.horariosGuardar, { p_token: token, p_complejo: complejo, p_horas: horas })
  if (error) {
    if (error.code === '28000') throw new SesionVencida(error.message)
    if (error.code === '22023') throw new Error(error.message)
    if (error.code === 'PGRST202') throw new Error('Falta correr la migración 010 en Supabase (no existe reservas_nodo_horarios_guardar).')
    throw new Error('No se pudo guardar el cambio. Revisá la conexión.')
  }
  return normalizarHorarios((data as string[] | null) ?? horas)
}

/** Cuántos turnos reservados, de hoy en adelante, quedan en horarios que se van a sacar. null si no se pudo consultar. */
export async function reservasEnHorarios(complejo: ComplejoId, horas: string[]): Promise<number | null> {
  if (horas.length === 0) return 0
  const { count, error } = await supabase
    .from(TABLA.turnos)
    .select('*', { count: 'exact', head: true })
    .eq('complejo', complejo)
    .eq('estado', 'reservada')
    .gte('fecha', hoyISO())
    .in('hora', horas)
  return error ? null : count ?? 0
}
