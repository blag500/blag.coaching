import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'

/* Областите на бележките: седем вградени + добавените (160, tablo_note_areas).
 *
 * Добавената има id „c_…“ — то отива в tablo_notes.area, а името и цветът
 * се сменят без да се пипат бележките. Ако таблицата я няма (миграцията не
 * е пусната) или не се чете, добавените живеят в localStorage на телефона —
 * страницата не спира да работи. Непозната стойност в area (Claude е
 * написал нещо свое) се показва с името си, в сиво. */

export const BUILTIN = [
  { id: 'si', label: 'Си', color: '#FF7A70' },
  { id: 'body', label: 'Тяло', color: '#5AB8FF' },
  { id: 'home', label: 'Дом', color: '#4CC38A' },
  { id: 'moto', label: 'Мотор', color: '#F29A4A' },
  { id: 'money', label: 'Пари', color: '#F2B45A' },
  { id: 'study', label: 'Учене', color: '#A594FF' },
  { id: 'life', label: 'Друго', color: '#8A90A0' },
]
export const PALETTE = ['#FF7A70', '#F29A4A', '#F2B45A', '#4CC38A', '#7FD3D3', '#5AB8FF', '#6C8CFF', '#A594FF', '#E58BD0', '#C9A27A', '#8A90A0']
const LOCAL = 'belezhki_areas'
const newId = () => `c_${Math.random().toString(36).slice(2, 10).replace(/[^a-z0-9]/g, '') || 'x0000'}`.slice(0, 18)

export function useAreaStore() {
  const [custom, setCustom] = useState(() => { try { return JSON.parse(localStorage.getItem(LOCAL) || '[]') } catch { return [] } })
  const [remote, setRemote] = useState(null) // null — още не се знае; true — таблицата; false — само телефонът

  useEffect(() => {
    supabase.from('tablo_note_areas').select('*').order('sort').order('created_at').then(({ data, error }) => {
      if (error) { setRemote(false); return }
      setRemote(true)
      // каквото е било само на телефона, докато таблицата я нямаше — качва се
      const local = JSON.parse(localStorage.getItem(LOCAL) || '[]')
      const missing = local.filter((l) => !data.some((d) => d.id === l.id))
      if (missing.length) supabase.from('tablo_note_areas').insert(missing.map(({ id, label, color }) => ({ id, label, color }))).then(() => {})
      setCustom([...data, ...missing])
    })
  }, [])
  useEffect(() => { localStorage.setItem(LOCAL, JSON.stringify(custom.map(({ id, label, color }) => ({ id, label, color })))) }, [custom])

  const add = useCallback((label, color) => {
    const row = { id: newId(), label: label.trim().slice(0, 24), color }
    setCustom((all) => [...all, row])
    if (remote) supabase.from('tablo_note_areas').insert({ ...row, sort: Date.now() % 1e9 }).then(() => {})
    return row
  }, [remote])
  const update = useCallback((id, patch) => {
    setCustom((all) => all.map((a) => (a.id === id ? { ...a, ...patch } : a)))
    if (remote) supabase.from('tablo_note_areas').update(patch).eq('id', id).then(() => {})
  }, [remote])
  const remove = useCallback(async (id) => {
    setCustom((all) => all.filter((a) => a.id !== id))
    if (remote) await supabase.from('tablo_note_areas').delete().eq('id', id)
    await supabase.from('tablo_notes').update({ area: null }).eq('area', id)
  }, [remote])

  const areas = useMemo(() => [...BUILTIN, ...custom], [custom])
  return { areas, custom, add, update, remove, remote }
}

export const AreasContext = createContext({ areas: BUILTIN, custom: [], add: () => null, update: () => {}, remove: async () => {}, remote: null })
export const useAreas = () => useContext(AreasContext)

export function findArea(areas, id) {
  if (!id) return null
  return areas.find((a) => a.id === id) || { id, label: id, color: '#8A90A0', unknown: true }
}
