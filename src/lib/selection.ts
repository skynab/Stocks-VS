/**
 * Selected assets with their color slot. A slot stays with its asset while it's selected, so
 * adding or removing other assets never repaints the survivors.
 */
export type Selection = { id: string; slot: number }[]

export function toggleSelection(sel: Selection, id: string, maxSlots: number): Selection {
  if (sel.some((s) => s.id === id)) return sel.filter((s) => s.id !== id)
  if (sel.length >= maxSlots) return sel
  const used = new Set(sel.map((s) => s.slot))
  let slot = 0
  while (used.has(slot)) slot++
  return [...sel, { id, slot }]
}

export function initialSelection(ids: string[]): Selection {
  return ids.map((id, slot) => ({ id, slot }))
}
