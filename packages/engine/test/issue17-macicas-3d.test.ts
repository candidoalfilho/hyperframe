import { describe, expect, it } from 'vitest'
import { analyze, buildSlabRebarDrawing, createSampleProject, pointInPolygon, projectOnSegment } from '../src/index'
import { slabOpenings } from '../src/analysis/buildModel'
import type { Project, Slab, Vec2 } from '../src/index'
import { buildRebar3D, type RebarGroup3D } from '../src/design/rebar3d'
import { parseSlabSpec } from '../src/design/solidSlabRebar'

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
]
const beiral: Slab = { id: 'BE', name: 'LB', polygon: rect(12.5, 0, 13.5, 4.5), thickness: 0.1, finishLoad: 1, liveLoad: 1.5 }
const run = (metodo: 'marcus' | 'grelha', change?: (p: Project) => void) => {
  const p = structuredClone(createSampleProject())
  p.settings.slabMethod = metodo
  p.plans[0].slabs.push(structuredClone(beiral))
  change?.(p)
  const r = analyze(p)
  return { p, r, g: buildRebar3D(p, r, { levels: [1] }).filter((x) => x.elementKind === 'slab') }
}
const pts = (path: number[]) =>
  Array.from({ length: path.length / 3 }, (_, i) => ({ x: path[3 * i], y: path[3 * i + 1], z: path[3 * i + 2] }))
const inOrOn = (q: Vec2, poly: Vec2[]) =>
  pointInPolygon(q, poly) || poly.some((a, i) => projectOnSegment(q, a, poly[(i + 1) % poly.length]).d < 1e-6)

describe('leitura da especificação', () => {
  it('bitola e passo em metros', () => {
    expect(parseSlabSpec('φ8 c/ 15')).toEqual({ phi: 0.008, spacing: 0.15 })
    expect(parseSlabSpec('φ12.5 c/ 10 (adensar/aumentar h)')).toEqual({ phi: 0.0125, spacing: 0.1 })
    expect(parseSlabSpec('—')).toBeNull()
  })
})

for (const metodo of ['marcus', 'grelha'] as const) {
  describe(`armaduras das lajes maciças no 3D — ${metodo}`, () => {
    const { p, g } = run(metodo)
    const slab = (g0: RebarGroup3D) => p.plans[0].slabs.find((s) => s.id === g0.elementId)!
    const zTop = p.levels[1].elevation
    it('cada laje tem malha inferior nas duas direções e as barras não se cruzam na mesma cota', () => {
      for (const s of p.plans[0].slabs) {
        const pos = g.filter((x) => x.elementId === s.id && x.category === 'laje-macica-positiva')
        expect(pos, s.name).toHaveLength(2)
        const z = pos.map((x) => x.paths[0][2]).sort((a, b) => a - b)
        expect(z[1] - z[0]).toBeGreaterThanOrEqual((pos[0].phi + pos[1].phi) / 2 - 1e-9)
      }
    })
    it('todas ficam dentro do concreto e fora dos vazios', () => {
      for (const x of g) {
        const s = slab(x)
        for (const path of x.paths)
          for (const q of pts(path)) {
            expect(q.z, x.label).toBeLessThan(zTop - 0.015)
            expect(q.z, x.label).toBeGreaterThan(zTop - s.thickness + 0.005)
            expect(p.plans[0].slabs.some((y) => inOrOn(q, y.polygon)), x.label).toBe(true)
            for (const y of p.plans[0].slabs)
              for (const o of slabOpenings(p.plans[0], y)) {
                const strict = pointInPolygon(q, o.polygon) && !o.polygon.some((a, i) => projectOnSegment(q, a, o.polygon[(i + 1) % o.polygon.length]).d < 0.01)
                expect(strict, x.label).toBe(false)
              }
          }
      }
    })
    it('passo desenhado nunca maior que o especificado', () => {
      const x = g.find((k) => k.elementId === 'BE' && k.label.includes('principal'))!
      const sp = parseSlabSpec(x.label)!.spacing
      // borda de 4,50 m
      expect(4.5 / x.n).toBeLessThanOrEqual(sp + 1e-9)
      expect(4.5 / (x.n - 1)).toBeGreaterThan(sp)
    })
    it('principal do balanço: da ponta livre até max(1,5·L; 0,25·ℓ) na vizinha, no topo', () => {
      const x = g.find((k) => k.elementId === 'BE' && k.label.includes('principal'))!
      const xs = pts(x.paths[0]).map((q) => q.x)
      expect(Math.max(...xs)).toBeCloseTo(13.47, 6)
      expect(Math.min(...xs)).toBeCloseTo(12.5 - 1.5, 6)
      expect(g.filter((k) => k.elementId === 'BE' && k.category === 'laje-macica-negativa')).toHaveLength(1)
    })
  })
}

it('negativa só no trecho em que há laje dos dois lados', () => {
  const { g } = run('marcus', (p) => (p.plans[0].slabs.at(-1)!.polygon = rect(12.5, 1, 13.5, 3)))
  const x = g.find((k) => k.label.includes('principal'))!
  const ys = x.paths.flatMap((q) => pts(q).map((v) => v.y))
  expect(Math.min(...ys)).toBeGreaterThan(1)
  expect(Math.max(...ys)).toBeLessThan(3)
  // bordas externas sem laje do outro lado: nenhuma barra negativa
  const neg = g.filter((k) => k.category === 'laje-macica-negativa')
  expect(neg.every((k) => /sobre o apoio/.test(k.label))).toBe(true)
})

it('as negativas do 3D são as da prancha (mesmas especificações)', () => {
  const { p, r, g } = run('marcus')
  const texts = buildSlabRebarDrawing(p, p.plans[0].id, r.slabDesign).primitives.flatMap((k) =>
    k.kind === 'text' && k.text.startsWith('sup. ') ? [/φ[\d.]+ c\/ \d+/.exec(k.text)![0]] : [],
  )
  const from3d = g.filter((k) => k.category === 'laje-macica-negativa').map((k) => /φ[\d.]+ c\/ \d+/.exec(k.label)![0])
  expect(from3d.sort()).toEqual(texts.sort())
})
