import { describe, expect, it } from 'vitest'
import { beamPlanOutlines, offsetPolyline, type OutlineSeg } from '../src/geometry/beamOutline'
import { buildFormworkDrawing } from '../src/drawing/formwork'
import { createSampleProject } from '../src/model/factory'
import { arcPoints } from '../src/geometry/arc'
import type { Beam, Vec2 } from '../src/model/types'

/** issue #32 — fechamento gráfico dos encontros de vigas (e da viga com o pilar) */

const beam = (id: string, path: Vec2[], bw = 0.2): Beam => ({ id, name: id.toUpperCase(), path, section: { bw, h: 0.5 } })
const r4 = (v: number) => Math.round(v * 1e4) / 1e4
/** segmentos normalizados (ponta menor primeiro), para comparar sem depender da ordem */
const norm = (segs: OutlineSeg[]) =>
  segs
    .map(([x1, y1, x2, y2]) => (x1 < x2 - 1e-9 || (Math.abs(x1 - x2) < 1e-9 && y1 <= y2) ? [x1, y1, x2, y2] : [x2, y2, x1, y1]).map(r4).join(' '))
    .sort()
const has = (segs: OutlineSeg[], x1: number, y1: number, x2: number, y2: number) => norm(segs).includes(norm([[x1, y1, x2, y2]])[0])
const total = (segs: OutlineSeg[]) => segs.reduce((n, [x1, y1, x2, y2]) => n + Math.hypot(x2 - x1, y2 - y1), 0)
/** algum segmento passa por dentro do retângulo (estritamente)? */
const crosses = (segs: OutlineSeg[], x0: number, y0: number, x1: number, y1: number) =>
  segs.some(([ax, ay, bx, by]) => {
    const mx = (ax + bx) / 2
    const my = (ay + by) / 2
    return mx > x0 + 1e-6 && mx < x1 - 1e-6 && my > y0 + 1e-6 && my < y1 - 1e-6
  })

describe('viga sozinha', () => {
  it('retângulo completo: duas faces e os dois topos', () => {
    const o = beamPlanOutlines([beam('a', [{ x: 0, y: 0 }, { x: 4, y: 0 }])]).get('a')!
    expect(o).toHaveLength(4)
    expect(has(o, 0, 0.1, 4, 0.1)).toBe(true)
    expect(has(o, 0, -0.1, 4, -0.1)).toBe(true)
    expect(has(o, 0, -0.1, 0, 0.1)).toBe(true)
    expect(has(o, 4, -0.1, 4, 0.1)).toBe(true)
    expect(total(o)).toBeCloseTo(2 * 4 + 2 * 0.2, 9)
  })

  it('o offset com esquadria continua o mesmo da planta de forma', () => {
    const p = offsetPolyline([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }], 0.1)
    expect(p[0]).toEqual({ x: 0, y: 0.1 })
    expect(p[1].x).toBeCloseTo(1.9, 9)
    expect(p[1].y).toBeCloseTo(0.1, 9)
    expect(p[2].x).toBeCloseTo(1.9, 9)
  })
})

describe('canto em L (o caso do relato)', () => {
  // V17 horizontal no topo, V15 descendo da ponta esquerda — as duas de 20 cm
  const v17 = beam('v17', [{ x: 0, y: 3 }, { x: 5, y: 3 }])
  const v15 = beam('v15', [{ x: 0, y: 0 }, { x: 0, y: 3 }])
  const o = beamPlanOutlines([v17, v15])
  const a = o.get('v17')!
  const b = o.get('v15')!

  it('as faces de fora se encontram no canto de fora', () => {
    // face de cima da V17 vai até x = −0,10 (face de fora da V15)
    expect(has(a, -0.1, 3.1, 5, 3.1)).toBe(true)
    // face de fora da V15 sobe até y = 3,10 (face de cima da V17)
    expect(has(b, -0.1, 0, -0.1, 3.1)).toBe(true)
  })

  it('as faces de dentro param no canto de dentro, sem atravessar a outra viga', () => {
    expect(has(a, 0.1, 2.9, 5, 2.9)).toBe(true)
    expect(has(b, 0.1, 0, 0.1, 2.9)).toBe(true)
    // nada desenhado dentro do quadrado do nó
    expect(crosses([...a, ...b], -0.1, 2.9, 0.1, 3.1)).toBe(false)
  })

  it('o contorno do conjunto é o de um L: perímetro exato, sem sobras', () => {
    // L de braços 5,10 × 3,10 com 0,20 de largura: perímetro = 2·(5,1 + 3,1) = 16,4
    // (os topos que coincidem com a face da outra viga aparecem nas duas: +0,2 +0,2)
    const all = [...a, ...b]
    expect(total(all)).toBeCloseTo(16.4 + 0.4, 6)
    // antes: cada viga de eixo a eixo, com as faces passando por dentro do nó
    expect(total(all)).not.toBeCloseTo(2 * 5 + 2 * 3, 1)
  })
})

describe('T e cruzamento', () => {
  it('viga que chega numa viga que passa: o lado em que ela chega abre, o outro fica inteiro', () => {
    const passa = beam('p', [{ x: 0, y: 0 }, { x: 6, y: 0 }])
    const chega = beam('c', [{ x: 3, y: -4 }, { x: 3, y: 0 }], 0.14)
    const o = beamPlanOutlines([passa, chega])
    const p = o.get('p')!
    const c = o.get('c')!
    // face de cima da que passa: inteira
    expect(has(p, 0, 0.1, 6, 0.1)).toBe(true)
    // face de baixo: aberta na largura da que chega
    expect(has(p, 0, -0.1, 2.93, -0.1)).toBe(true)
    expect(has(p, 3.07, -0.1, 6, -0.1)).toBe(true)
    expect(has(p, 0, -0.1, 6, -0.1)).toBe(false)
    // a que chega para na face da que passa
    expect(has(c, 2.93, -4, 2.93, -0.1)).toBe(true)
    expect(has(c, 3.07, -4, 3.07, -0.1)).toBe(true)
    expect(crosses(c, 2.93, -0.1, 3.07, 0.1)).toBe(false)
  })

  it('cruzamento: nenhuma linha dentro do quadrado do nó', () => {
    const h = beam('h', [{ x: 0, y: 0 }, { x: 6, y: 0 }])
    const v = beam('v', [{ x: 3, y: -3 }, { x: 3, y: 3 }])
    const o = beamPlanOutlines([h, v])
    const all = [...o.get('h')!, ...o.get('v')!]
    expect(crosses(all, 2.9, -0.1, 3.1, 0.1)).toBe(false)
    // cada face fica em dois pedaços, um de cada lado do nó
    expect(has(o.get('h')!, 0, 0.1, 2.9, 0.1)).toBe(true)
    expect(has(o.get('h')!, 3.1, 0.1, 6, 0.1)).toBe(true)
    expect(has(o.get('v')!, 2.9, 0.1, 2.9, 3)).toBe(true)
    // perímetro da cruz: 4 braços de 2,9 × 2 faces + 4 topos de 0,2
    expect(total(all)).toBeCloseTo(4 * 2 * 2.9 + 4 * 0.2, 6)
  })

  it('encontro oblíquo: a ponta vai até a face de fora, medida na direção da viga', () => {
    const h = beam('h', [{ x: 0, y: 0 }, { x: 6, y: 0 }])
    const d = beam('d', [{ x: 1, y: -2 }, { x: 3, y: 0 }]) // 45°
    const o = beamPlanOutlines([h, d]).get('d')!
    // nada da diagonal acima da face de cima da horizontal, nada dentro dela
    for (const [, y1, , y2] of o) expect(Math.max(y1, y2)).toBeLessThanOrEqual(0.1 + 1e-6)
    // o topo fica rente à face de cima da horizontal: um trecho em y = 0,10 com a
    // largura da viga medida ao longo dessa face (0,20/sen 45° = 0,283)
    const topo = o.filter(([, y1, , y2]) => Math.abs(y1 - 0.1) < 1e-6 && Math.abs(y2 - 0.1) < 1e-6)
    expect(topo.reduce((n, [x1, , x2]) => n + Math.abs(x2 - x1), 0)).toBeCloseTo(0.2 / Math.SQRT1_2, 6)
    expect(o.some(([x1, y1, x2, y2]) => (y1 + y2) / 2 > -0.1 + 1e-6 && (y1 + y2) / 2 < 0.1 - 1e-6 && Math.hypot(x2 - x1, y2 - y1) > 0.02)).toBe(false)
  })
})

describe('outros casos', () => {
  it('duas vigas em linha: continuam separadas pelo topo, sem prolongar', () => {
    const a = beam('a', [{ x: 0, y: 0 }, { x: 3, y: 0 }])
    const b = beam('b', [{ x: 3, y: 0 }, { x: 7, y: 0 }])
    const o = beamPlanOutlines([a, b])
    expect(has(o.get('a')!, 0, 0.1, 3, 0.1)).toBe(true)
    expect(has(o.get('b')!, 3, 0.1, 7, 0.1)).toBe(true)
    expect(total([...o.get('a')!, ...o.get('b')!])).toBeCloseTo(2 * 7 + 4 * 0.2, 6)
  })

  it('pilar esconde o que passa por dentro dele: a viga para na face', () => {
    const v = beam('v', [{ x: 0, y: 0 }, { x: 5, y: 0 }])
    const pilar = [{ x: -0.15, y: -0.3 }, { x: 0.15, y: -0.3 }, { x: 0.15, y: 0.3 }, { x: -0.15, y: 0.3 }]
    const meio = [{ x: 2.3, y: -0.125 }, { x: 2.7, y: -0.125 }, { x: 2.7, y: 0.125 }, { x: 2.3, y: 0.125 }]
    const o = beamPlanOutlines([v], [pilar, meio]).get('v')!
    // começa na face do pilar de ponta (x = 0,15), não no eixo
    expect(has(o, 0.15, 0.1, 2.3, 0.1)).toBe(true)
    expect(has(o, 2.7, 0.1, 5, 0.1)).toBe(true)
    // o topo da ponta que está dentro do pilar some; o da ponta livre fica
    expect(has(o, 0, -0.1, 0, 0.1)).toBe(false)
    expect(has(o, 5, -0.1, 5, 0.1)).toBe(true)
    expect(crosses(o, -0.15, -0.3, 0.15, 0.3)).toBe(false)
    expect(crosses(o, 2.3, -0.125, 2.7, 0.125)).toBe(false)
  })

  it('larguras diferentes e seção por trecho: o degrau aparece', () => {
    const b: Beam = { ...beam('b', [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }]), segmentSections: [null, { bw: 0.3, h: 0.5 }] }
    const o = beamPlanOutlines([b]).get('b')!
    expect(has(o, 0, 0.1, 2, 0.1)).toBe(true)
    expect(has(o, 2, 0.15, 4, 0.15)).toBe(true)
    // a mudança de seção fica marcada: o topo da peça mais larga, em x = 2
    expect(has(o, 2, -0.15, 2, 0.15)).toBe(true)
  })

  it('viga curva: o contorno acompanha a curva e fecha no canto com outra viga', () => {
    const arc = arcPoints({ x: 0, y: 0 }, { x: 4, y: 0 }, 0.8)
    const curva = beam('c', arc)
    const outra = beam('o', [{ x: 0, y: 0 }, { x: 0, y: -3 }])
    const o = beamPlanOutlines([curva, outra])
    const c = o.get('c')!
    expect(c.length).toBeGreaterThan(2 * (arc.length - 2))
    // todos os pontos do contorno a meia largura do eixo (na ponta prolongada, até um pouco mais)
    for (const [x1, y1] of c) {
      let d = Infinity
      for (let i = 0; i + 1 < arc.length; i++) {
        const a = arc[i]
        const b = arc[i + 1]
        const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
        const t = Math.min(1, Math.max(0, ((x1 - a.x) * (b.x - a.x) + (y1 - a.y) * (b.y - a.y)) / L2))
        d = Math.min(d, Math.hypot(x1 - a.x - (b.x - a.x) * t, y1 - a.y - (b.y - a.y) * t))
      }
      expect(d).toBeLessThan(0.25)
      expect(d).toBeGreaterThan(0.099)
    }
    expect(o.get('o')!.length).toBeGreaterThanOrEqual(3)
  })

  it('sem vigas, vigas degeneradas e pontos repetidos não quebram', () => {
    expect(beamPlanOutlines([]).size).toBe(0)
    expect(beamPlanOutlines([beam('x', [{ x: 1, y: 1 }, { x: 1, y: 1 }])]).has('x')).toBe(false)
    const rep = beamPlanOutlines([beam('r', [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 2, y: 0 }])]).get('r')!
    expect(total(rep)).toBeCloseTo(2 * 2 + 0.4, 9)
  })
})

describe('planta de forma', () => {
  const project = createSampleProject()
  const plan = project.plans[0]
  const d = buildFormworkDrawing(project, plan.id)
  const lines = d.primitives.filter((p) => p.kind === 'line' && p.layer === 'VIGAS') as { x1: number; y1: number; x2: number; y2: number }[]

  it('as vigas saem com o contorno fechado, em linhas', () => {
    expect(lines.length).toBeGreaterThan(plan.beams.length * 2)
    // o eixo tracejado continua (uma polilinha por viga)
    expect(d.primitives.filter((p) => p.kind === 'polyline' && p.layer === 'VIGAS' && p.dashed).length).toBe(plan.beams.length)
  })

  it('nenhuma face de viga passa por dentro de um pilar', () => {
    for (const c of project.columns) {
      const hx = c.rotationDeg === 0 || c.rotationDeg === 180 ? (c.section as { h: number }).h / 2 : (c.section as { bw: number }).bw / 2
      const hy = c.rotationDeg === 0 || c.rotationDeg === 180 ? (c.section as { bw: number }).bw / 2 : (c.section as { h: number }).h / 2
      const inside = lines.filter((l) => {
        const mx = (l.x1 + l.x2) / 2
        const my = (l.y1 + l.y2) / 2
        return Math.abs(mx - c.pos.x) < hx - 1e-6 && Math.abs(my - c.pos.y) < hy - 1e-6
      })
      expect(inside, c.name).toEqual([])
    }
  })
})
