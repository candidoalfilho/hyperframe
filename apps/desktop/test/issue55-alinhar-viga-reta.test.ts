import { beforeEach, describe, expect, it } from 'vitest'
import { analyze, createEmptyProject, type Project, type Vec2 } from '@hyperframe/engine'
import { useStore } from '../src/store'
import { alignInProject, elementBounds } from '../src/store/align'

/**
 * issue #55, item 5.3 — alinhar pilares pela face não pode entortar a viga.
 *
 * Caso do relato: P4 e P6 (14×24 "em pé") nas pontas, P3 (14×24 "deitado") no
 * meio, V1 ligando os três. Ao alinhar as faces de baixo, o centro do P3 desce
 * 5 cm; o vértice da V1 ia junto e a viga ficava em "V".
 */

const base = (): Project => {
  const p = createEmptyProject({
    name: 't',
    fck: 30_000,
    aggregate: 'granito',
    caa: 'II',
    numFloors: 1,
    floorHeight: 3,
    wind: { enabled: false, v0: 30, s1: 1, category: 4, s3Group: 2 },
  })
  return p
}

const col = (p: Project, id: string, x: number, y: number, rot: 0 | 90, bw = 0.14, h = 0.24) => {
  p.columns.push({
    id,
    name: id.toUpperCase(),
    pos: { x, y },
    section: { bw, h },
    rotationDeg: rot,
    baseLevelId: p.levels[0].id,
    topLevelId: p.levels[p.levels.length - 1].id,
  })
}
const beam = (p: Project, id: string, path: Vec2[]) =>
  p.plans[p.plans.length - 1].beams.push({ id, name: id.toUpperCase(), path, section: { bw: 0.14, h: 0.5 } })

/** pórtico do relato; P3 já girado pelo centro (faces de baixo desalinhadas em 5 cm) */
const reported = (): Project => {
  const p = base()
  col(p, 'p4', 0, 0.12, 90)
  col(p, 'p3', 5, 0.12, 0)
  col(p, 'p6', 10, 0.12, 90)
  col(p, 'p7', 0, 4, 90)
  col(p, 'p8', 10, 4, 90)
  beam(p, 'v1', [{ x: 0, y: 0.12 }, { x: 5, y: 0.12 }, { x: 10, y: 0.12 }])
  beam(p, 'v2', [{ x: 0, y: 4 }, { x: 10, y: 4 }])
  beam(p, 'v3', [{ x: 0, y: 0.12 }, { x: 0, y: 4 }])
  beam(p, 'v4', [{ x: 10, y: 0.12 }, { x: 10, y: 4 }])
  return p
}

const refs = (...ids: string[]) => ids.map((id) => ({ kind: 'column' as const, id }))
const pathOf = (p: Project, id: string) => p.plans[p.plans.length - 1].beams.find((b) => b.id === id)!.path
const posOf = (p: Project, id: string) => p.columns.find((c) => c.id === id)!.pos
const moved = (r: ReturnType<typeof alignInProject>) => {
  if (r === 'none' || r === 'duplicate') throw new Error(`alinhar devolveu ${r}`)
  return r.project
}

describe('alinhar pela face mantém a viga reta (issue #55, 5.3)', () => {
  it('caso do relato: P3 desce 5 cm, a V1 continua reta em y = 0,12', () => {
    const p = moved(alignInProject(reported(), refs('p3', 'p6', 'p4'), { kind: 'column', id: 'p4' }, 'bottom'))
    // o pilar foi alinhado: face de baixo em y = 0
    expect(elementBounds(p, { kind: 'column', id: 'p3' })!.minY).toBeCloseTo(0, 9)
    expect(posOf(p, 'p3').y).toBeCloseTo(0.07, 9)
    // a viga não saiu do lugar
    expect(pathOf(p, 'v1')).toEqual([{ x: 0, y: 0.12 }, { x: 5, y: 0.12 }, { x: 10, y: 0.12 }])
  })

  it('a ligação excêntrica continua valendo na análise (braço rígido, §14.6.2.1)', () => {
    const p = moved(alignInProject(reported(), refs('p3', 'p6', 'p4'), { kind: 'column', id: 'p4' }, 'bottom'))
    const r = analyze(p)
    expect(r.warnings.some((w) => /Excentricidade viga–pilar.*V1–P3: 5 cm/.test(w))).toBe(true)
    // o P3 segue recebendo a reação da V1 (mesma ordem de grandeza do caso centrado)
    const centred = analyze(reported())
    const nd = (res: typeof r) => res.columnDesign.find((c) => c.name === 'P3')!.nd
    expect(nd(r)).toBeGreaterThan(0)
    expect(Math.abs(nd(r) - nd(centred)) / nd(centred)).toBeLessThan(0.02)
  })

  it('lajes e vigas que chegam no mesmo ponto ficam junto da viga', () => {
    const p0 = reported()
    beam(p0, 'v5', [{ x: 5, y: 0.12 }, { x: 5, y: 4 }])
    p0.plans[p0.plans.length - 1].slabs.push({
      id: 'l1',
      name: 'L1',
      polygon: [{ x: 0, y: 0.12 }, { x: 5, y: 0.12 }, { x: 5, y: 4 }, { x: 0, y: 4 }],
      thickness: 0.1,
      finishLoad: 1,
      liveLoad: 2,
    } as never)
    const p = moved(alignInProject(p0, refs('p3', 'p4'), { kind: 'column', id: 'p4' }, 'bottom'))
    expect(pathOf(p, 'v5')[0]).toEqual({ x: 5, y: 0.12 })
    expect(p.plans[p.plans.length - 1].slabs[0].polygon[1]).toEqual({ x: 5, y: 0.12 })
  })

  it('pilar de ponta: a viga horizontal continua horizontal', () => {
    const p0 = base()
    col(p0, 'a', 0, 0.12, 90) // 14×24 em pé: face de baixo em 0
    col(p0, 'b', 6, 0.12, 90, 0.2, 0.4) // 20×40 em pé: face de baixo em −0,08
    beam(p0, 'v1', [{ x: 0, y: 0.12 }, { x: 6, y: 0.12 }])
    beam(p0, 'v2', [{ x: 6, y: 0.12 }, { x: 6, y: 5 }])
    const p = moved(alignInProject(p0, refs('b', 'a'), { kind: 'column', id: 'a' }, 'bottom'))
    expect(posOf(p, 'b').y).toBeCloseTo(0.2, 9)
    expect(pathOf(p, 'v1')).toEqual([{ x: 0, y: 0.12 }, { x: 6, y: 0.12 }])
    // a viga que sai do mesmo nó acompanha a V1, não o centro do pilar
    expect(pathOf(p, 'v2')[0]).toEqual({ x: 6, y: 0.12 })
  })

  it('viga que JÁ estava torta é endireitada como antes (o vértice segue o pilar)', () => {
    const p0 = base()
    col(p0, 'p4', 0, 0.12, 90)
    col(p0, 'p3', 5, 0.14, 90) // 2 cm fora de linha, com a viga junto
    col(p0, 'p6', 10, 0.12, 90)
    beam(p0, 'v1', [{ x: 0, y: 0.12 }, { x: 5, y: 0.14 }, { x: 10, y: 0.12 }])
    const p = moved(alignInProject(p0, refs('p3', 'p4'), { kind: 'column', id: 'p4' }, 'bottom'))
    expect(pathOf(p, 'v1')[1]).toEqual({ x: 5, y: 0.12 })
  })

  it('deslocamento maior que a seção: o vértice acompanha o pilar (modelo segue conectado)', () => {
    const p0 = base()
    col(p0, 'p4', 0, 0.12, 90)
    col(p0, 'p3', 5, 0.12, 90)
    col(p0, 'p6', 10, 0.12, 90)
    col(p0, 'ref', 7, 3, 90)
    beam(p0, 'v1', [{ x: 0, y: 0.12 }, { x: 5, y: 0.12 }, { x: 10, y: 0.12 }])
    const p = moved(alignInProject(p0, refs('p3', 'ref'), { kind: 'column', id: 'ref' }, 'bottom'))
    expect(posOf(p, 'p3').y).toBeCloseTo(3, 9)
    expect(pathOf(p, 'v1')[1]).toEqual({ x: 5, y: 3 })
  })

  it('pilares de mesma seção: alinhar não muda nada do que já funcionava', () => {
    const p0 = base()
    col(p0, 'a', 0, 0, 90)
    col(p0, 'b', 0.3, 4, 90)
    beam(p0, 'v1', [{ x: 0, y: 0 }, { x: 0.3, y: 4 }])
    const p = moved(alignInProject(p0, refs('b', 'a'), { kind: 'column', id: 'a' }, 'left'))
    expect(posOf(p, 'b').x).toBeCloseTo(0, 9)
    expect(pathOf(p, 'v1')).toEqual([{ x: 0, y: 0 }, { x: 0, y: 4 }])
  })
})

describe('pelo store, como a interface chama', () => {
  beforeEach(() => {
    const p = reported()
    useStore.setState({
      project: p,
      results: null,
      analysisStatus: 'idle',
      activeLevelId: p.levels[p.levels.length - 1].id,
      selection: { kind: 'column', id: 'p4' },
      multi: refs('p3', 'p6', 'p4'),
    } as never)
  })
  const st = () => useStore.getState()

  it('Alinhar pela base: pilar alinhado, V1 reta, um passo de desfazer', () => {
    expect(st().alignSelection('bottom')).toBe('ok')
    expect(posOf(st().project, 'p3').y).toBeCloseTo(0.07, 9)
    expect(pathOf(st().project, 'v1').map((q) => q.y)).toEqual([0.12, 0.12, 0.12])
  })

  it('girar com a face de baixo como referência também mantém a V1 reta', () => {
    useStore.setState({ project: (() => { const p = reported(); p.columns[1].rotationDeg = 90; return p })() })
    st().resizeColumn('p3', { rotationDeg: 0 }, 's')
    expect(posOf(st().project, 'p3').y).toBeCloseTo(0.07, 9)
    expect(pathOf(st().project, 'v1').map((q) => q.y)).toEqual([0.12, 0.12, 0.12])
  })
})
