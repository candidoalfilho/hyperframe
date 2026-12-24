import { beforeEach, describe, expect, it } from 'vitest'
import { createSampleProject, checkConsistency, polygonArea, slabScheme, type Project } from '@hyperframe/engine'
import { useStore } from '../src/store'
import { slabHandles } from '../src/editor2d/slabHandles'

/** issue #17 — laje pelo contorno desenhado: criar, dividir nas vigas e editar */

let project: Project
beforeEach(() => {
  project = createSampleProject()
  useStore.setState({ project, results: null, analysisStatus: 'idle', dirty: false, selection: null, multi: [] })
  useStore.temporal.getState().clear()
})
const st = () => useStore.getState()
const plan = () => {
  const lvl = st().project.levels.find((l) => l.id === st().activeLevelId)!
  return st().project.plans.find((p) => p.id === lvl.planId)!
}
const pt = (x: number, y: number) => ({ x, y })
const rect = (x0: number, y0: number, x1: number, y1: number) => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]
const ctx = () => ({
  columns: st().project.columns,
  beams: plan().beams,
  slabs: plan().slabs,
  wallLoads: [],
  loadRegions: [],
  showLoads: true,
  showSlabs: true,
  k: 60,
})

describe('laje por contorno', () => {
  it('beiral: uma laje nova, com os valores padrão, selecionada, em um passo de desfazer', () => {
    const n = plan().slabs.length
    st().setDefaults({ slabThickness: 0.12, slabFinish: 1.3 })
    expect(st().addSlabContour(rect(12.5, 0, 13.5, 4.5))).toEqual({ status: 'ok', count: 1 })
    const s = plan().slabs[n]
    expect(s).toMatchObject({ thickness: 0.12, finishLoad: 1.3 })
    expect(st().selection).toEqual({ kind: 'slab', id: s.id })
    useStore.temporal.getState().undo()
    expect(plan().slabs).toHaveLength(n)
  })
  it('contorno que cobre tudo e passa das vigas: só os beirais entram, sem dobrar carga', () => {
    const before = plan().slabs.reduce((a, s) => a + polygonArea(s.polygon), 0)
    const xs = plan().beams.flatMap((b) => b.path.map((p) => p.x))
    const ys = plan().beams.flatMap((b) => b.path.map((p) => p.y))
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const r = st().addSlabContour(rect(x0 - 1, y0 - 1, x1 + 1, y1 + 1))
    expect(r.status).toBe('ok')
    const after = plan().slabs.reduce((a, s) => a + polygonArea(s.polygon), 0)
    expect(after).toBeCloseTo((x1 - x0 + 2) * (y1 - y0 + 2), 6)
    expect(after).toBeGreaterThan(before)
    expect(checkConsistency(st().project).filter((i) => /mesma área|por dentro do contorno/.test(i.message))).toEqual([])
    expect(new Set(plan().slabs.map((s) => s.name)).size).toBe(plan().slabs.length)
    expect(st().addSlabContour(rect(x0, y0, x1, y1)).status).toBe('exists')
  })
  it('recusa contorno inválido e não muda nada', () => {
    const before = st().project
    expect(st().addSlabContour([pt(0, 0), pt(2, 2), pt(2, 0), pt(0, 2)]).status).toBe('invalid')
    const id = plan().slabs[0].id
    expect(st().setSlabPolygon(id, [pt(0, 0), pt(1, 0), pt(2, 0)])).toBe(false)
    expect(st().project).toBe(before)
  })
  it('laje cruzada por viga: avisa e divide, mantendo os dados', () => {
    st().addSlabContour(rect(12.5, 0, 13.5, 4.5))
    const id = st().selection!.id
    st().updateSlab(id, { liveLoad: 3 })
    st().setSlabPolygon(id, rect(12.5, 0, 14.5, 4.5))
    st().addBeamPath([pt(13.5, 0), pt(13.5, 4.5)])
    expect(checkConsistency(st().project).some((i) => i.message.includes('passa(m) por dentro'))).toBe(true)
    const n = plan().slabs.length
    expect(st().splitSlab(id)).toBe(2)
    expect(plan().slabs).toHaveLength(n + 1)
    expect(plan().slabs.at(-1)!.liveLoad).toBe(3)
    expect(checkConsistency(st().project).some((i) => i.message.includes('passa(m) por dentro'))).toBe(false)
  })
  it('lajes sobrepostas são apontadas', () => {
    st().addSlabContour(rect(12.5, 0, 13.5, 4.5))
    st().setSlabPolygon(st().selection!.id, rect(11.5, 0, 13.5, 4.5))
    expect(checkConsistency(st().project).some((i) => i.message.includes('ocupam a mesma área'))).toBe(true)
  })
  it('beiral é visto como balanço; alças só nas bordas livres', () => {
    st().addSlabContour(rect(12.5, 0, 13.5, 4.5))
    const s = plan().slabs.at(-1)!
    expect(slabScheme(plan(), s).cantilever).toMatchObject({ length: 1, continuous: true })
    const hs = slabHandles(s, ctx(), 60)
    expect(hs.filter((h) => !h.insert)).toHaveLength(2)
    expect(hs.every((h) => h.pos.x > 12.6)).toBe(true)
    // laje cercada de vigas não tem alça: o arrasto continua sendo da viga
    expect(slabHandles(plan().slabs[0], ctx(), 60).filter((h) => !h.insert)).toHaveLength(0)
  })
})
