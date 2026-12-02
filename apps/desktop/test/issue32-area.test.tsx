import { beforeEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  analyze,
  beamPlanOutlines,
  columnFootprint,
  createSampleProject,
  slabLoadArea,
  slabLoadTotal,
  type Project,
  type SlabLoad,
} from '@hyperframe/engine'
import { useStore } from '../src/store'
import BeamsLayer from '../src/editor2d/layers/BeamsLayer'
import SlabLoadsLayer from '../src/editor2d/layers/SlabLoadsLayer'
import { hitTest, marqueeHits } from '../src/editor2d/hittest'

/** issue #32 — carga por área na laje (ferramenta, seleção, mover) e contorno das vigas no editor */

let project: Project
beforeEach(() => {
  project = createSampleProject()
  useStore.setState({ project, results: null, analysisStatus: 'idle', dirty: false, selection: null, multi: [] })
  useStore.temporal.getState().clear()
})
const st = () => useStore.getState()
const plan = () => {
  const s = st()
  const lvl = s.project.levels.find((l) => l.id === s.activeLevelId)!
  return s.project.plans.find((p) => p.id === lvl.planId)!
}
const loads = () => plan().slabLoads ?? []
const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
]

describe('criar a carga por área', () => {
  it('região: nome CA1, CA2…, pressão padrão, selecionada e num passo de desfazer', () => {
    st().setDefaults({ slabLoadKind: 'rect', slabLoadG: 3.5, slabLoadQ: 1 })
    expect(st().addSlabAreaLoad(rect(1, 1, 3, 2.5))).toBe(true)
    expect(st().addSlabAreaLoad(rect(5, 1, 6, 2))).toBe(true)
    expect(loads().map((l) => l.name)).toEqual(['CA1', 'CA2'])
    const l = loads()[0]
    expect(l).toMatchObject({ kind: 'area', g: 3.5, q: 1, a: { x: 1, y: 1 } })
    expect(l.polygon).toEqual(rect(1, 1, 3, 2.5))
    expect(slabLoadArea(l)).toBeCloseTo(3, 9)
    expect(slabLoadTotal(l)).toEqual({ g: 10.5, q: 3 })
    expect(st().selection).toEqual({ kind: 'slabLoad', id: loads()[1].id })
    expect(st().dirty).toBe(true)
    useStore.temporal.getState().undo()
    expect(loads()).toHaveLength(1)
  })

  it('região degenerada não é criada', () => {
    expect(st().addSlabAreaLoad([{ x: 0, y: 0 }, { x: 1, y: 0 }])).toBe(false)
    expect(st().addSlabAreaLoad([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }])).toBe(false)
    expect(loads()).toEqual([])
  })

  it('laje inteira: o clique dentro da laje cria a região com o contorno dela', () => {
    const slab = plan().slabs[0]
    const c = { x: slab.polygon.reduce((n, p) => n + p.x, 0) / slab.polygon.length, y: slab.polygon.reduce((n, p) => n + p.y, 0) / slab.polygon.length }
    expect(st().addSlabLoadOnSlab(c)).toBe(true)
    expect(loads()[0].polygon).toEqual(slab.polygon)
    // a região é uma cópia: editar a carga não mexe na laje
    expect(loads()[0].polygon).not.toBe(slab.polygon)
    expect(st().addSlabLoadOnSlab({ x: -50, y: -50 })).toBe(false)
    expect(loads()).toHaveLength(1)
  })

  it('invalida a análise, e a análise seguinte aplica a carga inteira', () => {
    const ref = analyze(project)
    useStore.setState({ results: ref, analysisStatus: 'done' })
    const slab = plan().slabs[0]
    st().setDefaults({ slabLoadG: 2, slabLoadQ: 0 })
    st().addSlabAreaLoad(slab.polygon)
    expect(st().results).toBeNull()
    const r = analyze(st().project)
    const fz = (x: typeof r) => x.cases.elu.G!.reactions.reduce((n, q) => n + q.fz, 0)
    const levels = st().project.levels.filter((l) => l.planId === plan().id).length
    expect(fz(r) - fz(ref)).toBeCloseTo(2 * slabLoadArea(loads()[0]) * levels, 2)
  })
})

describe('mover e selecionar', () => {
  const area: SlabLoad = { id: 'a1', name: 'CA1', kind: 'area', a: { x: 1, y: 1 }, polygon: rect(1, 1, 3, 2.5), g: 2, q: 0 }
  const ctx = (extra: object = {}) => ({
    columns: [],
    beams: [],
    slabs: [],
    wallLoads: [],
    loadRegions: [],
    slabLoads: [area],
    showLoads: true,
    showSlabs: true,
    k: 50,
    ...extra,
  })

  it('mover leva a região inteira junto', () => {
    st().addSlabAreaLoad(rect(1, 1, 3, 2.5))
    const id = loads()[0].id
    st().moveSlabLoad(id, { x: 0.5, y: -0.25 })
    expect(loads()[0].polygon).toEqual(rect(1.5, 0.75, 3.5, 2.25))
    expect(loads()[0].a).toEqual({ x: 1.5, y: 0.75 })
  })

  it('pega pela borda da região; o miolo fica livre para a laje de baixo', () => {
    expect(hitTest({ x: 1.02, y: 1.8 }, ctx() as never)).toEqual({ kind: 'slabLoad', id: 'a1' })
    expect(hitTest({ x: 2, y: 2.52 }, ctx() as never)).toEqual({ kind: 'slabLoad', id: 'a1' })
    expect(hitTest({ x: 2, y: 1.75 }, ctx() as never)).toBeNull()
    // cargas ocultas não são pegas
    expect(hitTest({ x: 1.02, y: 1.8 }, ctx({ showLoads: false }) as never)).toBeNull()
  })

  it('janela de seleção: inteira dentro, ou tocada na janela cruzada', () => {
    const whole = { x0: 0, y0: 0, x1: 4, y1: 3 }
    const part = { x0: 2, y0: 0, x1: 4, y1: 3 }
    expect(marqueeHits(whole as never, false, ctx() as never)).toContainEqual({ kind: 'slabLoad', id: 'a1' })
    expect(marqueeHits(part as never, false, ctx() as never)).not.toContainEqual({ kind: 'slabLoad', id: 'a1' })
    expect(marqueeHits(part as never, true, ctx() as never)).toContainEqual({ kind: 'slabLoad', id: 'a1' })
  })
})

describe('desenho no editor', () => {
  it('a região aparece preenchida, com o nome e a pressão em kN/m²', () => {
    const area: SlabLoad = { id: 'a1', name: 'CA1', kind: 'area', a: { x: 1, y: 1 }, polygon: rect(1, 1, 3, 2.5), g: 2, q: 1.5 }
    const point: SlabLoad = { id: 'p1', name: 'CP1', kind: 'point', a: { x: 5, y: 5 }, g: 10, q: 0 }
    const html = renderToStaticMarkup(
      <svg>
        <SlabLoadsLayer loads={[area, point]} k={50} selectedId={null} hoveredId={null} />
      </svg>,
    )
    expect(html).toContain('data-testid="slab-area-load"')
    expect(html).toContain('points="50,-50 150,-50 150,-125 50,-125"')
    expect(html).toContain('CA1 · 3,50 kN/m²')
    expect(html).toContain('CP1 · 10,0 kN')
  })

  it('as vigas saem com o contorno fechado: uma linha por trecho visível', () => {
    const p = plan()
    const outlines = beamPlanOutlines(p.beams, project.columns.map((c) => columnFootprint(c)))
    const html = renderToStaticMarkup(
      <svg>
        <BeamsLayer beams={p.beams} outlines={outlines} k={50} showNames selectedId={null} hoveredId={null} />
      </svg>,
    )
    const total = [...outlines.values()].reduce((n, s) => n + s.length, 0)
    expect(total).toBeGreaterThan(p.beams.length * 2)
    expect(html.match(/data-testid="beam-face"/g)).toHaveLength(total)
    // sem o contorno calculado, o desenho antigo (duas faces por trecho) continua funcionando
    const old = renderToStaticMarkup(
      <svg>
        <BeamsLayer beams={p.beams.slice(0, 1)} outlines={new Map()} k={50} showNames selectedId={null} hoveredId={null} />
      </svg>,
    )
    expect(old).not.toContain('data-testid="beam-face"')
    expect(old.match(/<line /g)!.length).toBe(3 * (p.beams[0].path.length - 1))
  })
})
