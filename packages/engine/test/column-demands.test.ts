import { describe, expect, it } from 'vitest'
import { selectColumnDemands } from '../src/design/columnRun'
import {
  evaluateArrangement,
  placeBars,
  type BarArrangement,
  type ColumnDemandPoint,
  type ColumnSectionDef,
} from '../src/nbr/nbr6118/columnDesign'
import { columnSectionInfo } from '../src/model/columnSection'
import { analyze } from '../src/analyze'
import { createSampleProject } from '../src/model/factory'

/**
 * Solicitações que o dimensionamento do pilar verifica (NBR 6118 §11.8.2 /
 * NBR 8681 §4.3.3: a segurança vale para CADA combinação última). A seleção
 * pode descartar só o que é dominado; a utilização tem de ser a de todas.
 */

const bars = (sec: ColumnSectionDef, n: number, phi: number): BarArrangement => ({
  n,
  phi,
  positions: placeBars(sec, n, phi)!,
  as: (n * Math.PI * phi * phi) / 4,
  spec: '',
})
// 25×60, C30 (fcd = 30/1,4 MPa), CA-50, cobrimento 3 cm, 6 φ 12,5
const rect: ColumnSectionDef = { bw: 0.25, h: 0.6, cover: 0.03, fcd: 21428.57, fyd: 434782.6, es: 210_000_000 }

describe('caso real: empate de momento entre duas combinações', () => {
  // P8 do edifício de exemplo com todos os pilares a 0°. As sete escolhas
  // antigas (maior Nd, menor Nd, maior Mu, maior Mv…) ficavam com a combinação
  // de Nd = 1210 kN e deixavam de fora a de Nd = 807 kN com o MESMO Mu: abaixo
  // do ponto balanceado, menos normal é pior.
  const demands: ColumnDemandPoint[] = [
    { label: 'ELU 2: 1,40G + 1,40Q + 0,84Wx+', nd: 1331.52, mu: 52.047, mv: 43.94 },
    { label: 'ELU 4: 1,00G + 1,40Wx−', nd: 74.84, mu: 2.925, mv: 19.738 },
    { label: 'ELU 3: 1,40G + 1,40Wy+ + 0,70Q', nd: 1209.93, mu: 57.4174, mv: 39.928 },
    { label: 'ELU 3: 1,40G + 1,40Wx+ + 0,70Q', nd: 1278.94, mu: 49.992, mv: 45.761 },
    { label: 'ELU 4: 1,00G + 1,40Wy+', nd: 284.7, mu: 24.544, mv: 14.968 },
    { label: 'ELU 2: 1,40G + 1,40Q + 0,84Wx+ (topo)', nd: 121.05, mu: 4.732, mv: 41.505 },
    { label: 'ELU 4: 1,00G + 1,40Wy−', nd: 806.98, mu: 57.4169, mv: 26.63 },
  ]

  it('a combinação de menor normal entra e governa: 64,6%, não 60,5%', () => {
    const arr = bars(rect, 6, 0.0125)
    const without = evaluateArrangement(rect, arr, demands.slice(0, 6))
    expect(without.utilization).toBeCloseTo(0.6053, 3)
    const picked = selectColumnDemands(demands, true)
    expect(picked.map((d) => d.label)).toContain('ELU 4: 1,00G + 1,40Wy−')
    const ev = evaluateArrangement(rect, arr, picked)
    expect(ev.utilization).toBeCloseTo(0.6458, 3)
    expect(ev.governing).toBe('ELU 4: 1,00G + 1,40Wy−')
  })
})

describe('seleção = todas as combinações', () => {
  // gerador determinístico (sem Math.random: o teste é reproduzível)
  let seed = 12345
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
  const cloud = (n: number, nMax: number, mMaxU: number, mMaxV: number): ColumnDemandPoint[] =>
    Array.from({ length: n }, (_, i) => ({
      label: `c${i}`,
      // normais em poucos patamares (como combinações × tramos) + ruído
      nd: Math.round(rnd() * 8) * (nMax / 8) + rnd() * 20 + 5,
      mu: rnd() * mMaxU,
      mv: rnd() * mMaxV,
    }))

  const circleInfo = columnSectionInfo({ shape: 'circle', d: 0.5 })
  const circle: ColumnSectionDef = {
    ...rect,
    bw: circleInfo.bu,
    h: circleInfo.bv,
    shape: 'circle',
    polygon: circleInfo.polygon,
    ac: circleInfo.A,
    minDim: circleInfo.minDim,
  }
  const lInfo = columnSectionInfo({ shape: 'L', b: 0.6, h: 0.6, tb: 0.2, th: 0.2 })
  const lsec: ColumnSectionDef = {
    ...rect,
    bw: lInfo.bu,
    h: lInfo.bv,
    shape: 'L',
    polygon: lInfo.polygon,
    ac: lInfo.A,
    minDim: lInfo.minDim,
  }

  const cases: [string, ColumnSectionDef, BarArrangement, boolean, number, number, number][] = [
    ['retangular 25×60, 6 φ 12,5', rect, bars(rect, 6, 0.0125), true, 2200, 70, 160],
    ['retangular 25×60, 10 φ 20', rect, bars(rect, 10, 0.02), true, 3000, 120, 300],
    ['circular ø50, 8 φ 16', circle, bars(circle, 8, 0.016), true, 3000, 180, 180],
    ['L 60×60 t20, 6 φ 16 (sem descarte)', lsec, bars(lsec, 6, 0.016), false, 2500, 150, 150],
  ]
  for (const [name, sec, arr, symmetric, nMax, mu, mv] of cases) {
    it(`${name}: mesma utilização e mesma combinação governante, em 40 nuvens de 120 solicitações`, () => {
      let dropped = 0
      for (let k = 0; k < 40; k++) {
        const all = cloud(120, nMax, mu, mv)
        const picked = selectColumnDemands(all, symmetric)
        dropped += all.length - picked.length
        const a = evaluateArrangement(sec, arr, all)
        const b = evaluateArrangement(sec, arr, picked)
        expect(b.feasible).toBe(a.feasible)
        if (!a.feasible) continue
        expect(b.utilization).toBeCloseTo(a.utilization, 12)
        expect(b.governing).toBe(a.governing)
      }
      // simétrica: o descarte existe (é o que mantém a conta barata); L: nenhum
      if (symmetric) expect(dropped).toBeGreaterThan(40 * 60)
      else expect(dropped).toBe(0)
    })
  }

  it('lista vazia e solicitação única', () => {
    expect(selectColumnDemands([], true)).toEqual([])
    const one = [{ label: 'a', nd: 100, mu: 1, mv: 2 }]
    expect(selectColumnDemands(one, true)).toEqual(one)
  })

  it('duas solicitações iguais: fica uma só', () => {
    const d = { nd: 500, mu: 30, mv: 40 }
    expect(selectColumnDemands([{ label: 'a', ...d }, { label: 'b', ...d }], true)).toHaveLength(1)
  })
})

describe('edifício de exemplo', () => {
  it('pilar quase vertical dá o mesmo resultado do vertical, em qualquer rotação da seção', () => {
    // antes: P8 saía com 60,5% vertical e 64,6% com o topo deslocado 0,1 mm,
    // porque um empate de momento mudava a combinação escolhida
    for (const rot of [0, 90] as const) {
      const a = createSampleProject()
      const b = createSampleProject()
      for (const c of a.columns) c.rotationDeg = rot
      b.columns.forEach((c, i) => {
        c.id = a.columns[i].id
        c.rotationDeg = rot
        c.topOffset = { x: 1e-4, y: -1e-4 }
      })
      const ra = analyze(a)
      const rb = analyze(b)
      for (const ca of ra.columnDesign) {
        const cb = rb.columnDesign.find((x) => x.name === ca.name)!
        expect(cb.bars).toBe(ca.bars)
        expect(Math.abs(cb.utilization - ca.utilization)).toBeLessThan(2e-3)
        expect(Math.abs(cb.nd - ca.nd) / ca.nd).toBeLessThan(1e-3)
      }
    }
  })
})
