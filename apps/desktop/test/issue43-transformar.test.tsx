import { beforeEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { analyze, createSampleProject, polygonArea, type Beam, type Column, type Project } from '@hyperframe/engine'
import { readOsnap, useStore } from '../src/store'
import { copyInProject, copySteps, quarterTurns, rotateInProject, rotatePoint } from '../src/store/transform'
import {
  DEFAULT_SNAP_MODES,
  SNAP_KINDS,
  SNAP_LABEL,
  buildSnapData,
  computeSnap,
  type SnapModes,
} from '../src/editor2d/snap'
import {
  angleOf,
  deltaAlong,
  gestureAngle,
  isXfTool,
  parseNum,
  shiftGhosts,
  turnGhosts,
  xfPrompt,
} from '../src/editor2d/transformTool'
import TransformBar from '../src/editor2d/TransformBar'
import { OsnapMenu } from '../src/components/DraftAids'

/** issue #43 — mover, copiar e rotacionar com ponto-base; referências a objetos */

let project: Project
beforeEach(() => {
  project = createSampleProject()
  useStore.setState({ project, results: null, analysisStatus: 'idle', dirty: false, selection: null, multi: [], tool: 'select' })
  useStore.temporal.getState().clear()
})
const st = () => useStore.getState()
const plan = () => st().project.plans[0]

/** projeto mínimo: 2 pilares 20×50 e uma viga entre eles, em y = 0 */
function mini(): Project {
  const p = createSampleProject()
  const [l0, l1] = p.levels
  const col = (id: string, x: number, y: number): Column => ({
    id,
    name: id,
    pos: { x, y },
    section: { bw: 0.2, h: 0.5 },
    rotationDeg: 0,
    baseLevelId: l0.id,
    topLevelId: l1.id,
  })
  p.columns = [col('P1', 0, 0), col('P2', 4, 0)]
  const beam: Beam = { id: 'V1', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], section: { bw: 0.2, h: 0.5 } }
  p.plans = [{ ...p.plans[0], beams: [beam], slabs: [], wallLoads: [{ id: 'w1', beamId: 'V1', w: 5 }], loadRegions: [], slabLoads: [], dimensions: [] }]
  for (const l of p.levels) if (l.planId) l.planId = p.plans[0].id
  p.retainingWalls = []
  return p
}
const R = (kind: 'column' | 'beam' | 'slab' | 'slabLoad' | 'dimension' | 'loadRegion', id: string) => ({ kind, id })

describe('giro de um ponto', () => {
  it('quartos de volta são exatos; os demais ângulos, pelo seno e cosseno', () => {
    const c = { x: 1, y: 1 }
    expect(rotatePoint({ x: 3, y: 1 }, c, 90)).toEqual({ x: 1, y: 3 })
    expect(rotatePoint({ x: 3, y: 1 }, c, 180)).toEqual({ x: -1, y: 1 })
    expect(rotatePoint({ x: 3, y: 1 }, c, -90)).toEqual({ x: 1, y: -1 })
    expect(rotatePoint({ x: 3, y: 1 }, c, 360)).toEqual({ x: 3, y: 1 })
    // 45°: (2;0) → (√2; √2)
    const q = rotatePoint({ x: 2, y: 0 }, { x: 0, y: 0 }, 45)
    expect(q.x).toBeCloseTo(Math.SQRT2, 6)
    expect(q.y).toBeCloseTo(Math.SQRT2, 6)
    expect(quarterTurns(270)).toBe(3)
    expect(quarterTurns(-90)).toBe(3)
    expect(quarterTurns(720)).toBe(0)
    expect(quarterTurns(30)).toBeNull()
  })
})

describe('rotacionar no projeto', () => {
  it('90° em torno do P1: a viga fica vertical, o P2 vai para (0; 4) e a seção gira', () => {
    const p = mini()
    const r = rotateInProject(p, [R('column', 'P1'), R('column', 'P2'), R('beam', 'V1')], { x: 0, y: 0 }, 90)
    if (r === 'none' || r === 'duplicate') throw new Error(r)
    expect(r.columnsNotTurned).toBe(0)
    const [c1, c2] = r.project.columns
    expect(c1.pos).toEqual({ x: 0, y: 0 })
    expect(c2.pos).toEqual({ x: 0, y: 4 })
    expect(c1.rotationDeg).toBe(90)
    expect(c2.rotationDeg).toBe(90)
    expect(r.project.plans[0].beams[0].path).toEqual([{ x: 0, y: 0 }, { x: 0, y: 4 }])
    // o original não muda (função pura)
    expect(p.columns[1].pos).toEqual({ x: 4, y: 0 })
  })

  it('girar só o pilar leva junto a ponta da viga que chega nele (o modelo continua ligado)', () => {
    const r = rotateInProject(mini(), [R('column', 'P2')], { x: 0, y: 0 }, 90)
    if (r === 'none' || r === 'duplicate') throw new Error(r)
    expect(r.project.plans[0].beams[0].path).toEqual([{ x: 0, y: 0 }, { x: 0, y: 4 }])
  })

  it('ângulo qualquer: o comprimento da viga se conserva e a seção do pilar não gira', () => {
    const r = rotateInProject(mini(), [R('column', 'P1'), R('column', 'P2'), R('beam', 'V1')], { x: 2, y: 0 }, 30)
    if (r === 'none' || r === 'duplicate') throw new Error(r)
    expect(r.columnsNotTurned).toBe(2)
    const [a, b] = r.project.plans[0].beams[0].path
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(4, 5)
    // ponta direita: 2 m do centro a 30° ⇒ (2 + 2·cos30; 2·sen30) = (3,732; 1,000)
    expect(b.x).toBeCloseTo(2 + Math.sqrt(3), 5)
    expect(b.y).toBeCloseTo(1, 5)
    expect(r.project.columns.every((c) => c.rotationDeg === 0)).toBe(true)
  })

  it('recusa o giro que põe um pilar sobre outro que fica parado', () => {
    const p = mini()
    p.columns.push({ ...p.columns[0], id: 'P3', name: 'P3', pos: { x: 0, y: 4 } })
    expect(rotateInProject(p, [R('column', 'P2')], { x: 0, y: 0 }, 90)).toBe('duplicate')
  })

  it('volta completa e conjunto vazio: nada a fazer', () => {
    expect(rotateInProject(mini(), [R('beam', 'V1')], { x: 0, y: 0 }, 360)).toBe('none')
    expect(rotateInProject(mini(), [], { x: 0, y: 0 }, 90)).toBe('none')
    expect(rotateInProject(mini(), [R('beam', 'nao-existe')], { x: 0, y: 0 }, 90)).toBe('none')
  })

  it('laje: a área se conserva e as nervuras numa direção trocam x ↔ y no quarto de volta', () => {
    const p = mini()
    p.plans[0].slabs = [
      {
        id: 'L1',
        name: 'L1',
        polygon: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }],
        thickness: 0.12,
        finishLoad: 1,
        liveLoad: 2,
        ribbed: { dirs: 'x' } as never,
      },
    ]
    const r = rotateInProject(p, [R('slab', 'L1')], { x: 0, y: 0 }, 90)
    if (r === 'none' || r === 'duplicate') throw new Error(r)
    const s = r.project.plans[0].slabs[0]
    expect(polygonArea(s.polygon)).toBeCloseTo(12, 9)
    expect(s.polygon[2]).toEqual({ x: -3, y: 4 })
    expect(s.ribbed!.dirs).toBe('y')
    const half = rotateInProject(p, [R('slab', 'L1')], { x: 0, y: 0 }, 180)
    if (half === 'none' || half === 'duplicate') throw new Error(half)
    expect(half.project.plans[0].slabs[0].ribbed!.dirs).toBe('x')
  })

  it('carga sobre laje e cota livre giram; a cota horizontal vira vertical', () => {
    const p = mini()
    p.plans[0].slabLoads = [{ id: 'c1', name: 'CL1', kind: 'line', a: { x: 1, y: 0 }, b: { x: 3, y: 0 }, g: 5, q: 0 }]
    p.plans[0].dimensions = [
      { id: 'd1', name: 'Cota 1', dir: 'h', form: 'chain', points: [{ p: { x: 0, y: 0 } }, { p: { x: 4, y: 0 } }], offset: 0.8 },
    ]
    const r = rotateInProject(p, [R('slabLoad', 'c1'), R('dimension', 'd1')], { x: 0, y: 0 }, 90)
    if (r === 'none' || r === 'duplicate') throw new Error(r)
    const l = r.project.plans[0].slabLoads![0]
    expect(l.a).toEqual({ x: 0, y: 1 })
    expect(l.b).toEqual({ x: 0, y: 3 })
    const d = r.project.plans[0].dimensions![0]
    expect(d.dir).toBe('v')
    expect(d.offset).toBe(0.8)
    expect(d.points.map((q) => q.p)).toEqual([{ x: 0, y: 0 }, { x: 0, y: 4 }])
    // meia-volta: continua horizontal, com a linha de cota do outro lado
    const h = rotateInProject(p, [R('dimension', 'd1')], { x: 0, y: 0 }, 180)
    if (h === 'none' || h === 'duplicate') throw new Error(h)
    expect(h.project.plans[0].dimensions![0]).toMatchObject({ dir: 'h', offset: -0.8 })
  })
})

describe('copiar no projeto', () => {
  it('copia pilares e viga com nome novo; a carga de parede vai junto; os originais ficam', () => {
    const p = mini()
    const r = copyInProject(p, [R('column', 'P1'), R('column', 'P2'), R('beam', 'V1')], [{ x: 0, y: 3 }])
    if (r === 'none' || r === 'duplicate') throw new Error(r)
    expect(r.project.columns.map((c) => c.name)).toEqual(['P1', 'P2', 'P3', 'P4'])
    expect(r.project.columns[2].pos).toEqual({ x: 0, y: 3 })
    expect(r.project.columns[3].pos).toEqual({ x: 4, y: 3 })
    const beams = r.project.plans[0].beams
    expect(beams.map((b) => b.name)).toEqual(['V1', 'V2'])
    expect(beams[1].path).toEqual([{ x: 0, y: 3 }, { x: 4, y: 3 }])
    expect(beams[1].id).not.toBe('V1')
    const wl = r.project.plans[0].wallLoads
    expect(wl.length).toBe(2)
    expect(wl[1]).toMatchObject({ beamId: beams[1].id, w: 5 })
    expect(new Set(wl.map((w) => w.id)).size).toBe(2)
    expect(r.created.map((c) => c.kind)).toEqual(['column', 'column', 'beam'])
    // função pura
    expect(p.columns.length).toBe(2)
    expect(p.plans[0].beams.length).toBe(1)
  })

  it('várias cópias em fila: δ, 2δ, 3δ', () => {
    expect(copySteps({ x: 0, y: 2.5 }, 3)).toEqual([{ x: 0, y: 2.5 }, { x: 0, y: 5 }, { x: 0, y: 7.5 }])
    expect(copySteps({ x: 1, y: 0 }, 0).length).toBe(1)
    expect(copySteps({ x: 1, y: 0 }, 999).length).toBe(50)
    const r = copyInProject(mini(), [R('beam', 'V1')], copySteps({ x: 0, y: 2 }, 3))
    if (r === 'none' || r === 'duplicate') throw new Error(r)
    expect(r.project.plans[0].beams.map((b) => `${b.name}@${b.path[0].y}`)).toEqual(['V1@0', 'V2@2', 'V3@4', 'V4@6'])
  })

  it('recusa a cópia de pilar que cai sobre pilar existente — inclusive sobre outra cópia', () => {
    expect(copyInProject(mini(), [R('column', 'P1')], [{ x: 4, y: 0 }])).toBe('duplicate')
    expect(copyInProject(mini(), [R('column', 'P1')], [{ x: 0, y: 3 }, { x: 0, y: 3 }])).toBe('duplicate')
  })

  it('deslocamento nulo ou sem elementos: nada a fazer', () => {
    expect(copyInProject(mini(), [R('beam', 'V1')], [{ x: 0, y: 0 }])).toBe('none')
    expect(copyInProject(mini(), [], [{ x: 1, y: 0 }])).toBe('none')
  })

  it('laje, carga e cota: nomes livres e pontos deslocados; a cota copiada nasce solta', () => {
    const p = mini()
    p.plans[0].slabs = [{ id: 'L1', name: 'L1', polygon: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }], thickness: 0.12, finishLoad: 1, liveLoad: 2 }]
    p.plans[0].slabLoads = [{ id: 'c1', name: 'CP1', kind: 'point', a: { x: 1, y: 1 }, g: 10, q: 0 }]
    p.plans[0].dimensions = [
      { id: 'd1', name: 'Cota 1', dir: 'h', form: 'chain', offset: 0.8, points: [{ p: { x: 0, y: 0 }, ref: { kind: 'column', id: 'P1', at: 'c' } as never }, { p: { x: 4, y: 0 } }] },
    ]
    const r = copyInProject(p, [R('slab', 'L1'), R('slabLoad', 'c1'), R('dimension', 'd1')], [{ x: 5, y: 0 }])
    if (r === 'none' || r === 'duplicate') throw new Error(r)
    const pl = r.project.plans[0]
    expect(pl.slabs.map((s) => s.name)).toEqual(['L1', 'L2'])
    expect(pl.slabs[1].polygon[0]).toEqual({ x: 5, y: 0 })
    expect(pl.slabLoads!.map((l) => l.name)).toEqual(['CP1', 'CP2'])
    expect(pl.slabLoads![1].a).toEqual({ x: 6, y: 1 })
    expect(pl.dimensions!.map((d) => d.name)).toEqual(['Cota 1', 'Cota 2'])
    expect(pl.dimensions![1].points).toEqual([{ p: { x: 5, y: 0 } }, { p: { x: 9, y: 0 } }])
  })
})

describe('ações do store', () => {
  it('copiar: um passo de desfazer, análise invalidada, originais continuam selecionados', () => {
    useStore.setState({ results: analyze(project), analysisStatus: 'done' })
    const b = plan().beams[0]
    st().select({ kind: 'beam', id: b.id })
    const n0 = plan().beams.length
    expect(st().copyElements([{ kind: 'beam', id: b.id }], [{ x: 0.5, y: 0.5 }, { x: 1, y: 1 }])).toEqual({ created: 2 })
    expect(plan().beams.length).toBe(n0 + 2)
    expect(st().results).toBeNull()
    expect(st().dirty).toBe(true)
    expect(st().selection).toEqual({ kind: 'beam', id: b.id })
    useStore.temporal.getState().undo()
    expect(plan().beams.length).toBe(n0)
  })

  it('rotacionar: todos os pilares e vigas 90° em torno da origem; desfazer volta', () => {
    const refs = [
      ...st().project.columns.map((c) => ({ kind: 'column' as const, id: c.id })),
      ...plan().beams.map((b) => ({ kind: 'beam' as const, id: b.id })),
    ]
    const before = st().project.columns.map((c) => ({ ...c.pos }))
    expect(st().rotateElements(refs, { x: 0, y: 0 }, 90)).toEqual({ columnsNotTurned: 0 })
    st().project.columns.forEach((c, i) => {
      expect(c.pos.x).toBeCloseTo(-before[i].y, 6)
      expect(c.pos.y).toBeCloseTo(before[i].x, 6)
    })
    useStore.temporal.getState().undo()
    st().project.columns.forEach((c, i) => expect(c.pos).toEqual(before[i]))
  })

  it('o prédio inteiro girado 90° dá a mesma soma de reações (o equilíbrio não depende da orientação)', () => {
    const sum = (p: Project, c: 'G' | 'Q') => analyze(p).cases.elu[c]!.reactions.reduce((a, r) => a + r.fz, 0)
    const g0 = sum(st().project, 'G')
    const q0 = sum(st().project, 'Q')
    // a seleção vale por planta: aqui vão os elementos de TODAS as plantas
    const refs = [
      ...st().project.columns.map((c) => ({ kind: 'column' as const, id: c.id })),
      ...st().project.plans.flatMap((pl) => [
        ...pl.beams.map((b) => ({ kind: 'beam' as const, id: b.id })),
        ...pl.slabs.map((x) => ({ kind: 'slab' as const, id: x.id })),
        ...pl.loadRegions.map((r) => ({ kind: 'loadRegion' as const, id: r.id })),
      ]),
    ]
    expect(st().rotateElements(refs, { x: 0, y: 0 }, 90)).toEqual({ columnsNotTurned: 0 })
    expect(sum(st().project, 'G')).toBeCloseTo(g0, 3)
    expect(sum(st().project, 'Q')).toBeCloseTo(q0, 3)
  })

  it('referências a objetos: liga/desliga e modos, sem perder os outros', () => {
    st().setOsnap({ on: false })
    expect(st().osnap.on).toBe(false)
    st().setOsnap({ modes: { extension: true } })
    expect(st().osnap.modes.extension).toBe(true)
    expect(st().osnap.modes.endpoint).toBe(true)
    expect(st().osnap.on).toBe(false)
    st().setOsnap({ on: true, modes: { extension: false } })
    st().setOrtho(true)
    expect(st().ortho).toBe(true)
    st().setOrtho(false)
  })

  it('preferência guardada: aceita o que é válido e ignora o resto', () => {
    expect(readOsnap(null)).toEqual({ on: true, modes: DEFAULT_SNAP_MODES })
    expect(readOsnap('{{{').on).toBe(true)
    const v = readOsnap(JSON.stringify({ on: false, modes: { parallel: true, endpoint: 'sim', inventado: true } }))
    expect(v.on).toBe(false)
    expect(v.modes.parallel).toBe(true)
    expect(v.modes.endpoint).toBe(true)
    expect(Object.keys(v.modes).sort()).toEqual([...SNAP_KINDS].sort())
  })
})

describe('referências a objetos', () => {
  const grid = { xAxes: [{ id: 'a', label: 'A', pos: 0 }], yAxes: [{ id: '1', label: '1', pos: 0 }] }
  // V1 horizontal em y = 2 (de x = 1 a 5); V2 vertical em x = 3 (de y = 1 a 4); V3 inclinada a 45°
  const beam = (id: string, pts: [number, number][]): Beam => ({ id, name: id, path: pts.map(([x, y]) => ({ x, y })), section: { bw: 0.2, h: 0.5 } })
  const beams = [beam('V1', [[1, 2], [5, 2]]), beam('V2', [[3, 1], [3, 4]]), beam('V3', [[6, 0], [8, 2]])]
  const data = buildSnapData(grid, [], beams, {
    polygons: [[{ x: 10, y: 0 }, { x: 14, y: 0 }, { x: 14, y: 2 }, { x: 10, y: 2 }]],
    points: [{ x: 20, y: 20 }],
  })
  const only = (...k: (keyof SnapModes)[]): SnapModes =>
    Object.fromEntries(SNAP_KINDS.map((x) => [x, k.includes(x)])) as SnapModes
  const all = only(...SNAP_KINDS)
  const at = (x: number, y: number, modes = all, from?: { x: number; y: number }) =>
    computeSnap({ x, y }, data, 0.15, { modes, from })

  it('todos os modos têm nome e explicação', () => {
    expect(SNAP_KINDS.length).toBe(11)
    for (const k of SNAP_KINDS) {
      expect(SNAP_LABEL[k].name.length).toBeGreaterThan(1)
      expect(SNAP_LABEL[k].hint.length).toBeGreaterThan(5)
      expect(typeof DEFAULT_SNAP_MODES[k]).toBe('boolean')
    }
  })

  it('nó: cruzamento de eixos e carga pontual', () => {
    expect(at(0.05, 0.05)).toEqual({ kind: 'node', point: { x: 0, y: 0 } })
    expect(at(20.05, 20)).toEqual({ kind: 'node', point: { x: 20, y: 20 } })
  })

  it('extremidade: ponta de viga e vértice de laje', () => {
    expect(at(5.05, 2.05)).toEqual({ kind: 'endpoint', point: { x: 5, y: 2 } })
    expect(at(14.05, 2.05)).toEqual({ kind: 'endpoint', point: { x: 14, y: 2 } })
  })

  it('interseção: cruzamento de duas vigas, e de viga com linha de eixo', () => {
    expect(at(3.05, 2.05)).toEqual({ kind: 'intersection', point: { x: 3, y: 2 } })
    // V3 (de (6;0) a (8;2)) não cruza eixo no meio; uma viga que cruza o eixo y = 0:
    const d2 = buildSnapData(grid, [], [beam('V', [[2, -1], [2, 3]])])
    expect(computeSnap({ x: 2.05, y: 0.02 }, d2, 0.15, { modes: all })).toEqual({ kind: 'intersection', point: { x: 2, y: 0 } })
    // vértice comum de duas vigas é extremidade, não interseção
    const d3 = buildSnapData({ xAxes: [], yAxes: [] }, [], [beam('A', [[0, 0], [2, 0]]), beam('B', [[2, 0], [2, 2]])])
    expect(d3.crossings).toEqual([])
  })

  it('ponto médio: de trecho de viga e de lado de laje', () => {
    // longe do meio (x = 3) não é ponto médio — aí quem prende é "sobre a viga"
    expect(at(3.9, 2.05, only('midpoint'))).toBeNull()
    expect(at(3.9, 2.05, only('midpoint', 'online'))!.kind).toBe('online')
    expect(at(3.0, 2.05, only('midpoint'))).toEqual({ kind: 'midpoint', point: { x: 3, y: 2 } })
    expect(at(12, 0.05, only('midpoint'))).toEqual({ kind: 'midpoint', point: { x: 12, y: 0 } })
  })

  it('centro geométrico da laje', () => {
    expect(at(12.05, 1.05, only('gcenter'))).toEqual({ kind: 'gcenter', point: { x: 12, y: 1 } })
    expect(at(12.05, 1.05, only('endpoint'))).toBeNull()
  })

  it('perpendicular: o pé a partir do ponto anterior — sobre a viga e sobre o eixo', () => {
    // de (4; 3,5) sobre V1 (y = 2): pé em (4; 2)
    expect(at(4.05, 2.1, only('perpendicular'), { x: 4, y: 3.5 })).toEqual({ kind: 'perpendicular', point: { x: 4, y: 2 } })
    // sobre a inclinada V3 (reta y = x − 6) a partir de (8; 0): pé em (7; 1)
    const r = at(7.05, 1.0, only('perpendicular'), { x: 8, y: 0 })!
    expect(r.kind).toBe('perpendicular')
    expect(r.point.x).toBeCloseTo(7, 9)
    expect(r.point.y).toBeCloseTo(1, 9)
    // eixo x = 0 a partir de (2; 7): pé em (0; 7)
    expect(at(0.05, 7.05, only('perpendicular'), { x: 2, y: 7 })).toEqual({ kind: 'perpendicular', point: { x: 0, y: 7 } })
    // sem ponto anterior não há perpendicular
    expect(at(4.05, 2.1, only('perpendicular'))).toBeNull()
  })

  it('sobre o eixo e sobre a viga (ponto mais próximo)', () => {
    expect(at(0.05, 7.33, only('axis'))).toEqual({ kind: 'axis', point: { x: 0, y: 7.35 } })
    const r = at(4.2, 2.08, only('online'))!
    expect(r.kind).toBe('online')
    expect(r.point).toEqual({ x: 4.2, y: 2 })
  })

  it('extensão: no prolongamento da viga, além da ponta', () => {
    const r = at(6.2, 2.05, only('extension'))!
    expect(r).toEqual({ kind: 'extension', point: { x: 6.2, y: 2 } })
    // dentro do trecho não é extensão
    expect(at(4, 2.05, only('extension'))).toBeNull()
    // muito além (mais de 3 m da ponta)
    expect(at(9, 2.05, only('extension'))).toBeNull()
  })

  it('paralela: a partir do ponto anterior, na direção de uma viga inclinada', () => {
    // V3 a 45°; de (0; 5), cursor a ~43°: prende na reta a 45°
    const r = at(2.05, 6.95, only('parallel'), { x: 0, y: 5 })!
    expect(r.kind).toBe('parallel')
    expect(r.point.x - 0).toBeCloseTo(r.point.y - 5, 9)
    expect(r.point.x).toBeCloseTo(2, 9)
    // a 30° não prende; direções X e Y ficam com a trava ortogonal
    expect(at(3, 6.73, only('parallel'), { x: 0, y: 5 })).toBeNull()
    expect(at(3, 5.02, only('parallel'), { x: 0, y: 5 })).toBeNull()
  })

  it('prioridade: nó > extremidade > interseção > meio > sobre a viga', () => {
    // (3; 2) é interseção E ponto médio de V1: ganha a interseção
    expect(at(3, 2)!.kind).toBe('intersection')
    expect(at(3, 2, only('midpoint', 'online'))!.kind).toBe('midpoint')
    expect(at(3, 2, only('online'))!.kind).toBe('online')
  })

  it('modo desligado não prende; tudo desligado devolve nulo', () => {
    expect(at(5.05, 2.05, only('midpoint'))).toBeNull()
    expect(at(5.05, 2.05, only())).toBeNull()
  })

  it('padrão: o que o editor já tinha mais interseção e perpendicular', () => {
    expect(computeSnap({ x: 3.05, y: 2.05 }, data, 0.15)!.kind).toBe('intersection')
    expect(DEFAULT_SNAP_MODES).toMatchObject({ extension: false, parallel: false, gcenter: false, endpoint: true, midpoint: true })
  })
})

describe('contas do gesto', () => {
  it('número digitado em pt-BR', () => {
    expect(parseNum('1,5')).toBe(1.5)
    expect(parseNum(' -2.30 ')).toBe(-2.3)
    expect(parseNum('+3')).toBe(3)
    expect(parseNum(',5')).toBe(0.5)
    expect(parseNum('')).toBeNull()
    expect(parseNum('1,2,3')).toBeNull()
    expect(parseNum('abc')).toBeNull()
    expect(parseNum('-')).toBeNull()
  })

  it('ângulo do gesto: exato no ponto do modelo, de grau em grau solto, de 90 em 90 com ORTO', () => {
    const o = { x: 0, y: 0 }
    expect(angleOf(o, { x: 0, y: 2 })).toBe(90)
    expect(angleOf(o, { x: -1, y: 0 })).toBe(180)
    expect(angleOf(o, { x: 1, y: -1 })).toBe(-45)
    expect(gestureAngle(o, { x: 2, y: 1.2 }, false, false)).toBe(31) // 30,96°
    expect(gestureAngle(o, { x: 2, y: 1.2 }, true, false)).toBeCloseTo(30.9638, 4)
    expect(gestureAngle(o, { x: 2, y: 1.2 }, false, true)).toBe(0)
    expect(gestureAngle(o, { x: 0.5, y: 2 }, false, true)).toBe(90)
    expect(gestureAngle(o, { x: -2, y: -0.3 }, false, true)).toBe(180)
    expect(gestureAngle(o, { x: 0.2, y: -3 }, false, true)).toBe(-90)
  })

  it('distância digitada vai na direção do cursor; sem cursor, em +X', () => {
    expect(deltaAlong({ x: 1, y: 1 }, { x: 4, y: 5 }, 10)).toEqual({ x: 6, y: 8 })
    expect(deltaAlong({ x: 0, y: 0 }, { x: 0, y: -3 }, 2.5)).toEqual({ x: 0, y: -2.5 })
    expect(deltaAlong(null, null, 2)).toEqual({ x: 2, y: 0 })
    expect(deltaAlong({ x: 1, y: 1 }, { x: 1, y: 1 }, 2)).toEqual({ x: 2, y: 0 })
  })

  it('fantasmas acompanham a translação e o giro', () => {
    const g = [{ kind: 'beam' as const, pts: [{ x: 0, y: 0 }, { x: 2, y: 0 }], mode: 'add' as const, label: '' }]
    expect(shiftGhosts(g, { x: 1, y: 1 }, 'mover')[0]).toMatchObject({ label: 'mover', pts: [{ x: 1, y: 1 }, { x: 3, y: 1 }] })
    expect(turnGhosts(g, { x: 0, y: 0 }, 90, 'girar')[0].pts).toEqual([{ x: 0, y: 0 }, { x: 0, y: 2 }])
  })

  it('o que cada etapa pede', () => {
    expect(isXfTool('move') && isXfTool('copy') && isXfTool('rotate')).toBe(true)
    expect(isXfTool('beam')).toBe(false)
    expect(xfPrompt('move', 'pick', 0)).toContain('clique nos elementos')
    expect(xfPrompt('move', 'pick', 3)).toBe('3 elementos — Enter para continuar')
    expect(xfPrompt('rotate', 'base', 2)).toBe('clique o centro de rotação')
    expect(xfPrompt('copy', 'dest', 2)).toContain('Enter encerra')
  })
})

describe('faixa da transformação e lista de referências', () => {
  const noop = () => {}
  const bar = (p: Partial<Parameters<typeof TransformBar>[0]>) =>
    renderToStaticMarkup(
      <TransformBar tool="move" stage="dest" count={2} delta={null} angle={null} onConfirmPick={noop} onDelta={noop} onDistance={noop} onAngle={noop} onCancel={noop} {...p} />,
    )

  it('mover, destino: Δx, Δy e distância, com a proposta do cursor de sugestão', () => {
    const html = bar({ delta: { x: 1.25, y: -0.5 } })
    expect(html).toContain('Mover')
    expect(html).toContain('placeholder="1,25"')
    expect(html).toContain('placeholder="-0,50"')
    expect(html).toContain('ou distância')
    expect(html).not.toContain('cópias')
    // um só campo principal por etapa: é nele que cai o número digitado na planta
    expect(html.match(/data-xf-main/g)!.length).toBe(1)
    expect(bar({ stage: 'base' }).match(/data-xf-main/g)!.length).toBe(1)
    expect(bar({ tool: 'rotate', stage: 'dest' }).match(/data-xf-main/g)!.length).toBe(1)
    expect(bar({ tool: 'rotate', stage: 'base' })).not.toContain('data-xf-main')
  })

  it('copiar: campo do número de cópias; no ponto-base ainda não há distância', () => {
    const html = bar({ tool: 'copy', stage: 'base' })
    expect(html).toContain('cópias')
    expect(html).not.toContain('ou distância')
    expect(html).toContain('Aplicar')
  })

  it('rotacionar: o ângulo só depois do centro; atalhos de ±90° e 180°', () => {
    const base = bar({ tool: 'rotate', stage: 'base' })
    expect(base).toContain('clique o centro de rotação')
    expect(base).not.toContain('Aplicar')
    const dest = bar({ tool: 'rotate', stage: 'dest', angle: 37.5 })
    expect(dest).toContain('placeholder="37,5"')
    expect(dest).toContain('+90°')
    expect(dest).toContain('−90°')
    expect(dest).toContain('>180°<')
  })

  it('escolhendo os elementos: Continuar só com algo selecionado', () => {
    expect(bar({ stage: 'pick', count: 0 })).toMatch(/<button[^>]*disabled=""[^>]*>Continuar/)
    expect(bar({ stage: 'pick', count: 1 })).not.toMatch(/disabled=""[^>]*>Continuar/)
  })

  it('lista de referências: 11 modos com a marcação do que está ligado', () => {
    const html = renderToStaticMarkup(
      <OsnapMenu osnap={{ on: true, modes: DEFAULT_SNAP_MODES }} onToggle={noop} onAll={noop} />,
    )
    expect(html.match(/type="checkbox"/g)!.length).toBe(11)
    expect(html.match(/checked=""/g)!.length).toBe(8)
    expect(html).toContain('Extremidade')
    expect(html).toContain('Paralela')
    expect(html).toContain('8 de 11')
  })
})
