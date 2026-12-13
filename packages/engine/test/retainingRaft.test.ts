import { describe, expect, it } from 'vitest'
import { designRaft } from '../src/geotech/raft'

const MAT = { fck: 25_000, fcd: 17_857.1, fyd: 434_782.6 }

// (muro de arrimo: test/issue36.test.ts)

// Radier 4 pilares de 1000 kN nos cantos de 6×6, balanço 1 m ⇒ 8×8:
//   pp = 0,4·25·64 = 640 → σ = 4640/64 = 72,5 kPa (centrado ⇒ e = 0)
describe('designRaft (método rígido)', () => {
  const cols = [
    { id: 'a', name: 'P1', pos: { x: 0, y: 0 }, nServ: 1000, c1: 0.3, c2: 0.3 },
    { id: 'b', name: 'P2', pos: { x: 6, y: 0 }, nServ: 1000, c1: 0.3, c2: 0.3 },
    { id: 'c', name: 'P3', pos: { x: 0, y: 6 }, nServ: 1000, c1: 0.3, c2: 0.3 },
    { id: 'd', name: 'P4', pos: { x: 6, y: 6 }, nServ: 1000, c1: 0.3, c2: 0.3 },
  ]
  const BASE = {
    columns: cols, overhang: 1, thickness: 0.4, sigmaAdm: 100,
    concreteUnitWeight: 25, cover: 0.04, gammaC: 1.4, ...MAT,
  }
  const r = designRaft(BASE)
  it('âncora: 8×8, σ = 72,5 kPa centrado, punção nos 4 pilares', () => {
    expect(r.a).toBeCloseTo(8, 6)
    expect(r.sigmaAvg).toBeCloseTo(72.5, 1)
    expect(Math.abs(r.ex) + Math.abs(r.ey)).toBeLessThan(1e-9)
    expect(r.punching).toHaveLength(4)
    expect(r.specX).toMatch(/φ/)
  })
  it('carga assimétrica gera excentricidade e σmáx > σavg', () => {
    const r2 = designRaft({ ...BASE, columns: cols.map((c, i) => ({ ...c, nServ: i === 0 ? 2000 : 1000 })) })
    expect(Math.abs(r2.ex)).toBeGreaterThan(0.1)
    expect(r2.sigmaMax).toBeGreaterThan(r2.sigmaAvg)
  })
  it('σadm apertada ⇒ falha com nota', () => {
    const r3 = designRaft({ ...BASE, sigmaAdm: 60 })
    expect(r3.status).toBe('falha')
  })
})
