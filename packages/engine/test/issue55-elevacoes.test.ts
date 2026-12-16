import { describe, expect, it } from 'vitest'
import { createEmptyProject, createSampleProject } from '../src/model/factory'
import { buildElevationView, elevationU, ELEVATION_SIDES } from '../src/drawing/elevationView'
import type { Project } from '../src/model/types'

/**
 * issue #55, entrega 1 — vistas de elevação: a estrutura projetada num plano
 * vertical, vista de fora pelos quatro lados (+Y = norte, +X = leste).
 */

const params = {
  name: 't',
  fck: 25000,
  aggregate: 'granito' as const,
  caa: 'II' as const,
  floorHeight: 3,
  wind: { enabled: false, v0: 30, s1: 1, category: 4 as const, s3Group: 2 as const },
}

/** pórtico de 6 × 4 m, 2 pavimentos; pilares 20×40 com h ao longo de X */
const frame = (): Project => {
  const p = createEmptyProject({ ...params, numFloors: 2 })
  for (const [i, [x, y]] of [[0, 0], [6, 0], [0, 4], [6, 4]].entries())
    p.columns.push({
      id: `c${i}`,
      name: `P${i + 1}`,
      pos: { x, y },
      section: { bw: 0.2, h: 0.4 },
      rotationDeg: 0,
      baseLevelId: p.levels[0].id,
      topLevelId: p.levels[p.levels.length - 1].id,
    })
  const plan = p.plans[0]
  plan.beams.push(
    { id: 'v1', name: 'V1', path: [{ x: 0, y: 0 }, { x: 6, y: 0 }], section: { bw: 0.2, h: 0.5 } },
    { id: 'v2', name: 'V2', path: [{ x: 0, y: 4 }, { x: 6, y: 4 }], section: { bw: 0.2, h: 0.5 } },
    { id: 'v3', name: 'V3', path: [{ x: 0, y: 0 }, { x: 0, y: 4 }], section: { bw: 0.15, h: 0.4 } },
  )
  plan.slabs.push({
    id: 's1',
    name: 'L1',
    polygon: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }],
    thickness: 0.12,
    finishLoad: 1,
    liveLoad: 2,
  } as never)
  return p
}
const box = (poly: { u: number; z: number }[]) => ({
  u0: Math.min(...poly.map((q) => q.u)),
  u1: Math.max(...poly.map((q) => q.u)),
  z0: Math.min(...poly.map((q) => q.z)),
  z1: Math.max(...poly.map((q) => q.z)),
})

describe('orientação das quatro vistas', () => {
  it('u cresce para a direita de quem olha: Sul = x, Norte = −x, Leste = y, Oeste = −y', () => {
    const q = { x: 2, y: 5 }
    expect(elevationU('S', q)).toBe(2)
    expect(elevationU('N', q)).toBe(-2)
    expect(elevationU('E', q)).toBe(5)
    expect(elevationU('W', q)).toBe(-5)
  })

  it('Norte é o espelho do Sul; Oeste, do Leste', () => {
    const p = frame()
    const mirror = (a: 'S' | 'E', b: 'N' | 'W') => {
      const va = buildElevationView(p, a)
      const vb = buildElevationView(p, b)
      expect(vb.bounds.uMin).toBeCloseTo(-va.bounds.uMax, 12)
      expect(vb.bounds.uMax).toBeCloseTo(-va.bounds.uMin, 12)
      expect(vb.shapes).toHaveLength(va.shapes.length)
    }
    mirror('S', 'N')
    mirror('E', 'W')
  })
})

describe('elevação Sul do pórtico', () => {
  const p = frame()
  const v = buildElevationView(p, 'S')
  const byId = (id: string) => v.shapes.filter((s) => s.id === id)

  it('níveis de baixo para cima, com cota, pé-direito e planta', () => {
    expect(v.levels.map((l) => l.elevation)).toEqual([0, 3, 6])
    expect(v.levels.map((l) => l.storyHeight)).toEqual([null, 3, 3])
    expect(v.levels[0].planName).toBeNull()
    expect(v.levels[1].planName).toBe(p.plans[0].name)
  })

  it('pilares: da base ao topo, com a dimensão da seção que aparece (h = 40 cm em X)', () => {
    const c0 = byId('c0')
    expect(c0).toHaveLength(1)
    expect(box(c0[0].polygon)).toEqual({ u0: -0.2, u1: 0.2, z0: 0, z1: 6 })
    expect(c0[0].levelIndex).toBe(2)
    // visto de leste, o mesmo pilar mostra bw = 20 cm
    const e = buildElevationView(p, 'E').shapes.find((s) => s.id === 'c0')!
    expect(box(e.polygon)).toEqual({ u0: -0.1, u1: 0.1, z0: 0, z1: 6 })
  })

  it('viga paralela à vista: comprimento inteiro, topo no pavimento, altura para baixo', () => {
    const v1 = byId('v1')
    // uma por pavimento que usa a planta
    expect(v1.map((s) => s.levelIndex)).toEqual(expect.arrayContaining([1, 2]))
    const b = box(v1.find((s) => s.levelIndex === 1)!.polygon)
    expect(b).toEqual({ u0: 0, u1: 6, z0: 2.5, z1: 3 })
  })

  it('viga vista de topo: só a largura da seção', () => {
    const b = box(byId('v3').find((s) => s.levelIndex === 1)!.polygon)
    expect(b.u0).toBeCloseTo(-0.075, 12)
    expect(b.u1).toBeCloseTo(0.075, 12)
    expect(b.z0).toBeCloseTo(2.6, 12)
    expect(b.z1).toBe(3)
  })

  it('laje: faixa da espessura na largura do contorno', () => {
    const b = box(byId('s1').find((s) => s.levelIndex === 2)!.polygon)
    expect(b).toEqual({ u0: 0, u1: 6, z0: 5.88, z1: 6 })
  })

  it('profundidade: a fachada sul fica na frente (0 m), a norte a 4 m; desenha do fundo para a frente', () => {
    expect(byId('v1')[0].depth).toBe(0)
    expect(byId('v2')[0].depth).toBe(4)
    expect(byId('c2')[0].depth).toBe(4)
    const depths = v.shapes.map((s) => s.depth)
    expect([...depths].sort((a, b) => b - a)).toEqual(depths)
    // na elevação Norte a ordem se inverte
    const n = buildElevationView(p, 'N')
    expect(n.shapes.find((s) => s.id === 'v2')!.depth).toBe(0)
    expect(n.shapes.find((s) => s.id === 'v1')!.depth).toBe(4)
  })

  it('limites: toda a estrutura e todos os níveis', () => {
    expect(v.bounds).toEqual({ uMin: -0.2, uMax: 6.2, zMin: 0, zMax: 6 })
  })
})

describe('elementos inclinados', () => {
  it('viga inclinada: paralelogramo com a altura medida na vertical (h / cos θ)', () => {
    const p = frame()
    p.plans[0].beams[0].dz = [0, -1.5]
    const s = buildElevationView(p, 'S').shapes.find((x) => x.id === 'v1' && x.levelIndex === 1)!
    const hv = 0.5 * Math.hypot(1, 1.5 / 6)
    expect(s.polygon).toEqual([
      { u: 0, z: 3 - hv },
      { u: 6, z: 1.5 - hv },
      { u: 6, z: 1.5 },
      { u: 0, z: 3 },
    ])
  })

  it('pilar inclinado: o topo sai da vertical da base', () => {
    const p = frame()
    p.columns[0].topOffset = { x: 1, y: 0 }
    const s = buildElevationView(p, 'S').shapes.find((x) => x.id === 'c0')!
    expect(s.polygon.map((q) => q.u)).toEqual([-0.2, 0.2, 1.2, 0.8])
    // de leste, o afastamento em X não aparece
    const e = buildElevationView(p, 'E').shapes.find((x) => x.id === 'c0')!
    expect(e.polygon.map((q) => q.u)).toEqual([-0.1, 0.1, 0.1, -0.1])
  })
})

describe('edifício de exemplo e projeto vazio', () => {
  it('as quatro vistas trazem os mesmos elementos e cotas', () => {
    const p = createSampleProject()
    const views = ELEVATION_SIDES.map((s) => buildElevationView(p, s))
    for (const v of views) {
      expect(v.shapes.filter((s) => s.kind === 'column')).toHaveLength(p.columns.length)
      expect(v.shapes.length).toBe(views[0].shapes.length)
      expect(v.bounds.zMin).toBe(views[0].bounds.zMin)
      expect(v.bounds.zMax).toBe(views[0].bounds.zMax)
      expect(v.shapes.every((s) => s.polygon.every((q) => Number.isFinite(q.u) && Number.isFinite(q.z)))).toBe(true)
    }
    expect(views[0].levels).toHaveLength(p.levels.length)
  })

  it('projeto sem elementos: só os níveis, com limites válidos', () => {
    const v = buildElevationView(createEmptyProject({ ...params, numFloors: 1 }), 'N')
    expect(v.shapes).toEqual([])
    expect(v.levels).toHaveLength(2)
    expect(v.bounds).toEqual({ uMin: 0, uMax: 1, zMin: 0, zMax: 3 })
  })
})
