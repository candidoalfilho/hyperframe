import { describe, expect, it } from 'vitest'
import { analyze } from '../src/analyze'
import { createEmptyProject, createSampleProject } from '../src/model/factory'
import { beamAxisInfo, beamDzAt, beamIsInclined, beamSegments, normalizeBeamDz, remapBeamDz } from '../src/model/beamAxis'
import { normalizeProject } from '../src/io/serialize'
import { buildFormworkDrawing } from '../src/drawing/formwork'
import { buildSectionCutDrawing } from '../src/drawing/sectionCut'
import { buildBeamDetailDrawing } from '../src/drawing/beamDetail'
import { buildRebar3D } from '../src/design/rebar3d'
import { checkConsistency } from '../src/model/consistency'
import type { Beam, Column, Project } from '../src/model/types'

/**
 * issue #37 — vigas inclinadas (fatia 1): cada vértice da viga pode ter um
 * desnível em relação ao pavimento (`dz`). A barra entra no pórtico com o
 * comprimento real; o nó em cota intermediária fica fora do diafragma e divide
 * o pilar que passa por ele.
 */

const params = {
  name: 't',
  fck: 25000,
  aggregate: 'granito' as const,
  caa: 'II' as const,
  floorHeight: 3,
  wind: { enabled: false, v0: 30, s1: 1, category: 4 as const, s3Group: 2 as const },
}
const col = (p: Project, over: Partial<Column> & Pick<Column, 'id' | 'name' | 'pos'>): Column => ({
  section: { bw: 0.2, h: 0.4 },
  rotationDeg: 0,
  baseLevelId: p.levels[0].id,
  topLevelId: p.levels[p.levels.length - 1].id,
  ...over,
})
const beam = (over: Partial<Beam> & Pick<Beam, 'id' | 'name' | 'path'>): Beam => ({
  section: { bw: 0.2, h: 0.5 },
  ...over,
})

describe('geometria do eixo da viga', () => {
  const flat = beam({ id: 'a', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }] })
  const slope = beam({ id: 'b', name: 'V2', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }], dz: [0, -1, -1] })

  it('sem desnível a viga é plana', () => {
    expect(beamIsInclined(flat)).toBe(false)
    expect(beamIsInclined({ ...flat, dz: [0, 0] })).toBe(false)
    expect(beamIsInclined({ ...flat, dz: [0, 0.0005] })).toBe(false) // abaixo de 1 mm
    expect(beamAxisInfo(flat)).toMatchObject({ inclined: false, planLength: 4, length: 4, maxAngleDeg: 0 })
  })

  it('comprimento real, ângulo e desnível ao longo do trecho', () => {
    expect(beamIsInclined(slope)).toBe(true)
    const [s0, s1] = beamSegments(slope)
    expect(s0.length).toBeCloseTo(Math.sqrt(17), 12)
    expect(s0.angleDeg).toBeCloseTo((-Math.atan(1 / 4) * 180) / Math.PI, 9)
    expect(s0.inclined).toBe(true)
    // o segundo trecho está rebaixado 1 m, mas é horizontal
    expect(s1).toMatchObject({ inclined: false, length: 3, dzA: -1, dzB: -1 })
    expect(beamDzAt(slope, 0, 0.25)).toBeCloseTo(-0.25, 12)
    expect(beamAxisInfo(slope)).toMatchObject({ inclined: true, planLength: 7, dzMin: -1, dzMax: 0 })
    expect(beamAxisInfo(slope).length).toBeCloseTo(Math.sqrt(17) + 3, 12)
  })

  it('normalizar: completa com zeros e some quando a viga fica plana', () => {
    expect(normalizeBeamDz(flat.path, [0, 0])).toBeUndefined()
    expect(normalizeBeamDz(flat.path, undefined)).toBeUndefined()
    expect(normalizeBeamDz(slope.path, [0, -1])).toEqual([0, -1, 0])
    expect(normalizeBeamDz(flat.path, [Number.NaN, 0.5])).toEqual([0, 0.5])
  })
})

describe('viga em balanço inclinada (isostática: valores exatos)', () => {
  // 20×50, γ = 25 ⇒ w = 2,5 kN/m de barra; 2 m em planta descendo 0,5 m
  // L = √4,25 = 2,0616 m; cos θ = 0,9701; sen θ = 0,2425
  // peso W = 2,5·2,0616 = 5,1539 kN; parede de 10 kN/m EM PLANTA ⇒ 20 kN
  const L = Math.sqrt(4.25)
  const W = 2.5 * L + 20
  const p = createEmptyProject({ ...params, numFloors: 1 })
  p.columns.push(col(p, { id: 'c', name: 'P1', pos: { x: 0, y: 0 }, section: { bw: 0.4, h: 0.4 } }))
  p.plans[0].beams.push(beam({ id: 'v', name: 'V1', path: [{ x: 0, y: 0 }, { x: 2, y: 0 }], dz: [0, -0.5] }))
  p.plans[0].wallLoads.push({ id: 'w', beamId: 'v', w: 10 })
  const r = analyze(p)
  const g = r.cases.els.G!
  const mi = r.model.members.findIndex((m) => m.ref.kind === 'beam')
  const m = r.model.members[mi]

  it('a barra tem o comprimento real e os eixos locais da reta inclinada', () => {
    expect(m.length).toBeCloseTo(L, 12)
    expect(m.xLocal[0]).toBeCloseTo(2 / L, 12)
    expect(m.xLocal[2]).toBeCloseTo(-0.5 / L, 12)
    // y local no plano vertical da viga, para cima e perpendicular ao eixo
    expect(m.yLocal[2]).toBeCloseTo(2 / L, 12)
    expect(m.xLocal[0] * m.yLocal[0] + m.xLocal[2] * m.yLocal[2]).toBeCloseTo(0, 12)
    expect(m.zLocal).toEqual([0, -1, 0])
    expect(m.levelIndex).toBe(1)
  })

  it('a ponta fica 0,5 m abaixo do pavimento, fora do diafragma', () => {
    const tip = r.model.nodes[m.nj]
    expect(tip).toMatchObject({ x: 2, y: 0, z: 2.5, offLevel: true, levelIndex: 1 })
    expect(r.model.nodes[m.ni]).toMatchObject({ x: 0, y: 0, z: 3 })
    expect(r.model.nodes[m.ni].offLevel).toBeUndefined()
  })

  it('engaste: N = +W·sen θ (tração), V = W·cos θ, M = peso·1,0 m', () => {
    const d = g.memberDiagrams[mi]
    expect(d.N[0]).toBeCloseTo((W * 0.5) / L, 6)
    expect(Math.abs(d.Vy[0])).toBeCloseTo((W * 2) / L, 6)
    // braço em planta: metade do vão (1,0 m) para as duas cargas
    expect(d.Mz[0]).toBeCloseTo(-W * 1.0, 6)
    const last = d.x.length - 1
    expect(d.N[last]).toBeCloseTo(0, 6)
    expect(d.Vy[last]).toBeCloseTo(0, 6)
    expect(d.Mz[last]).toBeCloseTo(0, 6)
    expect(d.x[last]).toBeCloseTo(L, 9)
  })

  it('reação: o peso do pilar mais o da viga, sem força horizontal', () => {
    const re = g.reactions[0]
    expect(re.fz).toBeCloseTo(0.4 * 0.4 * 25 * 3 + W, 6)
    expect(re.fx).toBeCloseTo(0, 6)
    expect(Math.abs(re.my)).toBeCloseTo(W * 1.0, 6)
  })

  it('avisa que há viga inclinada', () => {
    expect(r.model.warnings.some((w) => /Vigas inclinadas: 1 barra/.test(w))).toBe(true)
  })
})

describe('viga inclinada entre dois pilares rígidos (biengastada)', () => {
  // 4 m em planta descendo 1 m ⇒ L = √17; parede de 10 kN/m EM PLANTA (40 kN)
  // por metro de barra: w = 10·cos θ; normal ao eixo: w⊥ = 10·cos² θ
  // M engaste = w⊥·L²/12 = 10·(16/17)·17/12 = 13,333 kN·m (= p·ℓ²/12 em planta)
  // N = ±(40/2)·sen θ = ±20/√17 = ±4,851 kN (tração em cima, compressão embaixo)
  // sem peso próprio: o encurtamento dos pilares pelo próprio peso mudaria a normal
  const L = Math.sqrt(17)
  const p = createEmptyProject({ ...params, numFloors: 1 })
  p.settings.considerSelfWeight = false
  p.columns.push(
    col(p, { id: 'a', name: 'P1', pos: { x: 0, y: 0 }, section: { bw: 4, h: 4 } }),
    col(p, { id: 'b', name: 'P2', pos: { x: 4, y: 0 }, section: { bw: 4, h: 4 } }),
  )
  p.plans[0].beams.push(
    beam({ id: 'v', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], section: { bw: 0.15, h: 0.3 }, dz: [0, -1] }),
  )
  p.plans[0].wallLoads.push({ id: 'w', beamId: 'v', w: 10 })
  const r = analyze(p)
  const g = r.cases.els.G!
  const mi = r.model.members.findIndex((m) => m.ref.kind === 'beam')

  it('o P2 é dividido na cota da viga: 2 m + 1 m, mesmo tramo', () => {
    const parts = r.model.members.filter((m) => m.ref.sourceId === 'b')
    expect(parts).toHaveLength(2)
    expect(parts.map((m) => m.length)).toEqual([2, 1])
    expect(parts.map((m) => m.ref)).toMatchObject([
      { spanIndex: 0, part: 0, parts: 2 },
      { spanIndex: 0, part: 1, parts: 2 },
    ])
    // o nó do meio é o extremo de baixo da viga
    expect(parts[0].nj).toBe(r.model.members[mi].nj)
    expect(r.model.nodes[parts[0].nj]).toMatchObject({ x: 4, y: 0, z: 2, offLevel: true })
    // o P1 não muda
    expect(r.model.members.filter((m) => m.ref.sourceId === 'a')).toHaveLength(1)
    expect(r.model.warnings.some((w) => /1 tramo\(s\) de pilar dividido/.test(w))).toBe(true)
  })

  it('a carga em planta entra por metro de barra e se decompõe nos eixos locais', () => {
    const d = g.memberDiagrams[mi]
    const last = d.x.length - 1
    // cortante: variação total = w⊥·L = 10·cos² θ·L = 40·cos θ
    expect(Math.abs(d.Vy[0] - d.Vy[last])).toBeCloseTo((40 * 4) / L, 6)
    // normal: variação total = 40·sen θ
    expect(d.N[0] - d.N[last]).toBeCloseTo(40 / L, 6)
  })

  it('momentos de engaste ≈ p·ℓ²/12 da projeção em planta e meio do vão ≈ p·ℓ²/24', () => {
    const d = g.memberDiagrams[mi]
    const last = d.x.length - 1
    const mEng = (10 * 16) / 12
    expect(d.Mz[0]).toBeLessThan(0)
    expect(Math.abs(d.Mz[0]) / mEng).toBeGreaterThan(0.99)
    expect(Math.abs(d.Mz[0]) / mEng).toBeLessThan(1.01)
    expect(Math.abs(d.Mz[last]) / mEng).toBeGreaterThan(0.99)
    expect(Math.abs(d.Mz[last]) / mEng).toBeLessThan(1.01)
    const mid = d.Mz[Math.round(last / 2)]
    expect(mid / (mEng / 2)).toBeGreaterThan(0.98)
    expect(mid / (mEng / 2)).toBeLessThan(1.02)
  })

  it('força normal: tração em cima, compressão embaixo, ±(P/2)·sen θ', () => {
    const d = g.memberDiagrams[mi]
    const last = d.x.length - 1
    expect(d.N[0] / (20 / L)).toBeGreaterThan(0.98)
    expect(d.N[0] / (20 / L)).toBeLessThan(1.02)
    expect(d.N[last] / (-20 / L)).toBeGreaterThan(0.98)
    expect(d.N[last] / (-20 / L)).toBeLessThan(1.02)
  })

  it('equilíbrio: 40 kN nas fundações, metade em cada pilar, sem empuxo', () => {
    expect(g.reactions.reduce((s, x) => s + x.fz, 0)).toBeCloseTo(40, 6)
    expect(g.reactions.reduce((s, x) => s + x.fx, 0)).toBeCloseTo(0, 6)
    expect(g.reactions[0].fz / 20).toBeGreaterThan(0.99)
    expect(g.reactions[0].fz / 20).toBeLessThan(1.01)
  })
})

describe('duas águas: cumeeira livre entre dois pilares', () => {
  // 8 m de vão, cumeeira 1,5 m acima do pavimento; 10 kN/m em planta ⇒ 80 kN
  const build = (rise: number) => {
    const p = createEmptyProject({ ...params, numFloors: 1 })
    p.settings.considerSelfWeight = false
    p.columns.push(
      col(p, { id: 'a', name: 'P1', pos: { x: 0, y: 0 } }),
      col(p, { id: 'b', name: 'P2', pos: { x: 8, y: 0 } }),
    )
    p.plans[0].beams.push(
      beam({
        id: 'v',
        name: 'V1',
        path: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 8, y: 0 }],
        ...(rise ? { dz: [0, rise, 0] } : {}),
      }),
    )
    p.plans[0].wallLoads.push({ id: 'w', beamId: 'v', w: 10 })
    return p
  }
  const r = analyze(build(1.5))
  const g = r.cases.els.G!

  it('as duas águas se encontram num nó 1,5 m acima do pavimento', () => {
    const beams = r.model.members.filter((m) => m.ref.kind === 'beam')
    expect(beams).toHaveLength(2)
    expect(beams[0].nj).toBe(beams[1].ni)
    expect(r.model.nodes[beams[0].nj]).toMatchObject({ x: 4, y: 0, z: 4.5, offLevel: true })
    expect(beams[0].length).toBeCloseTo(Math.hypot(4, 1.5), 12)
    // nenhum pilar é dividido: o nó não está sobre pilar
    expect(r.model.members.filter((m) => m.ref.kind === 'column')).toHaveLength(2)
  })

  it('equilíbrio: 80 kN, metade em cada base; empuxos iguais e opostos, para fora', () => {
    const left = g.reactions.find((x) => r.model.nodes[x.nodeId].x < 1)!
    const right = g.reactions.find((x) => r.model.nodes[x.nodeId].x > 1)!
    expect(left.fz + right.fz).toBeCloseTo(80, 6)
    expect(left.fz).toBeCloseTo(40, 6)
    expect(left.fx + right.fx).toBeCloseTo(0, 6)
    // as águas empurram os topos para fora; a fundação segura para dentro
    expect(left.fx).toBeGreaterThan(0.5)
  })

  it('as águas trabalham comprimidas: N = −(H·cos θ + R·sen θ) no beiral e −H·cos θ na cumeeira', () => {
    const bi = r.model.members.findIndex((m) => m.ref.kind === 'beam')
    expect(g.memberDiagrams[bi].N.every((n) => n < 0)).toBe(true)
    // no beiral a normal equilibra o empuxo e a reação: N = −(H·cos θ + R·sen θ)
    const left = g.reactions.find((x) => r.model.nodes[x.nodeId].x < 1)!
    const Lr = Math.hypot(4, 1.5)
    expect(g.memberDiagrams[bi].N[0]).toBeCloseTo(-((left.fx * 4) / Lr + (left.fz * 1.5) / Lr), 6)
    // e na cumeeira só resta o empuxo: N = −H·cos θ
    const dN = g.memberDiagrams[bi].N
    expect(dN[dN.length - 1]).toBeCloseTo(-(left.fx * 4) / Lr, 6)
    const flat = analyze(build(0))
    expect(flat.model.nodes.some((n) => n.offLevel)).toBe(false)
    expect(flat.model.members.every((m) => m.levelIndex === undefined)).toBe(true)
  })
})

describe('rampa de um pavimento ao outro', () => {
  // dois pavimentos com a mesma planta; a viga desce 3 m (um pé-direito)
  const p = createEmptyProject({ ...params, numFloors: 2 })
  p.settings.considerSelfWeight = false
  p.columns.push(col(p, { id: 'a', name: 'P1', pos: { x: 0, y: 0 } }), col(p, { id: 'b', name: 'P2', pos: { x: 5, y: 0 } }))
  for (const pl of p.plans) {
    pl.beams.push(beam({ id: `v-${pl.id}`, name: 'V1', path: [{ x: 0, y: 0 }, { x: 5, y: 0 }], dz: [0, -3] }))
    pl.wallLoads.push({ id: `w-${pl.id}`, beamId: `v-${pl.id}`, w: 10 })
  }
  const r = analyze(p)
  const g = r.cases.els.G!

  it('o extremo de baixo é o nó do pilar no pavimento inferior (sem nó extra, sem dividir pilar)', () => {
    expect(r.model.nodes.some((n) => n.offLevel)).toBe(false)
    const beams = r.model.members.filter((m) => m.ref.kind === 'beam')
    const levelsUsed = p.levels.filter((l) => l.planId).length
    expect(beams).toHaveLength(levelsUsed)
    for (const b of beams) {
      expect(r.model.nodes[b.ni].z - r.model.nodes[b.nj].z).toBeCloseTo(3, 9)
      expect(b.length).toBeCloseTo(Math.hypot(5, 3), 12)
      // a viga continua pertencendo ao pavimento em que foi lançada
      expect(b.levelIndex).toBe(r.model.nodes[b.ni].levelIndex)
    }
    expect(r.model.members.filter((m) => m.ref.kind === 'column').every((m) => m.ref.parts === undefined)).toBe(true)
  })

  it('equilíbrio: 50 kN por pavimento com a viga', () => {
    const n = p.levels.filter((l) => l.planId).length
    expect(g.reactions.reduce((s, x) => s + x.fz, 0)).toBeCloseTo(50 * n, 6)
    expect(g.reactions.reduce((s, x) => s + x.fx, 0)).toBeCloseTo(0, 6)
  })
})

describe('ligações que não viram nó no pilar', () => {
  it('desnível pequeno (< 20 cm): fica no nó do pavimento, com braço rígido vertical, sem aviso', () => {
    const p = createEmptyProject({ ...params, numFloors: 1 })
    p.columns.push(col(p, { id: 'a', name: 'P1', pos: { x: 0, y: 0 } }), col(p, { id: 'b', name: 'P2', pos: { x: 4, y: 0 } }))
    p.plans[0].beams.push(beam({ id: 'v', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], dz: [0, -0.1] }))
    const r = analyze(p)
    const b = r.model.members.find((m) => m.ref.kind === 'beam')!
    expect(r.model.nodes.some((n) => n.offLevel)).toBe(false)
    expect(r.model.nodes[b.nj].z).toBe(3)
    expect(b.offJ).toEqual([0, 0, expect.closeTo(-0.1, 9)])
    expect(b.length).toBeCloseTo(Math.hypot(4, 0.1), 12)
    expect(r.model.members.filter((m) => m.ref.kind === 'column')).toHaveLength(2)
    expect(r.model.warnings.some((w) => /braço rígido vertical/.test(w))).toBe(false)
  })

  it('acima do topo do pilar: braço rígido a partir do topo, com aviso', () => {
    const p = createEmptyProject({ ...params, numFloors: 1 })
    p.columns.push(col(p, { id: 'a', name: 'P1', pos: { x: 0, y: 0 } }), col(p, { id: 'b', name: 'P2', pos: { x: 4, y: 0 } }))
    p.plans[0].beams.push(beam({ id: 'v', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], dz: [0, 0.8] }))
    const r = analyze(p)
    const b = r.model.members.find((m) => m.ref.kind === 'beam')!
    expect(r.model.nodes[b.nj].z).toBe(3)
    expect(b.offJ).toEqual([0, 0, expect.closeTo(0.8, 9)])
    expect(r.model.warnings.some((w) => /braço rígido vertical em 1 ligação.*V1–P2: 0,80 m acima do topo do pilar/.test(w))).toBe(true)
    // estável: a reação total é o peso
    const fz = r.cases.els.G!.reactions.reduce((s, x) => s + x.fz, 0)
    expect(fz).toBeCloseTo(2 * 0.2 * 0.4 * 25 * 3 + 0.2 * 0.5 * 25 * Math.hypot(4, 0.8), 6)
  })

  it('vigas que se cruzam em planta em cotas diferentes não se ligam', () => {
    const p = createEmptyProject({ ...params, numFloors: 1 })
    p.settings.considerSelfWeight = false
    for (const [i, [x, y]] of [[0, 2], [4, 2], [2, 0], [2, 4]].entries())
      p.columns.push(col(p, { id: `c${i}`, name: `P${i + 1}`, pos: { x, y } }))
    p.plans[0].beams.push(
      beam({ id: 'h', name: 'V1', path: [{ x: 0, y: 2 }, { x: 4, y: 2 }] }),
      beam({ id: 'v', name: 'V2', path: [{ x: 2, y: 0 }, { x: 2, y: 4 }], dz: [-1, -1] }),
    )
    p.plans[0].wallLoads.push({ id: 'w', beamId: 'v', w: 10 })
    const r = analyze(p)
    const g = r.cases.els.G!
    // a V2 (rebaixada 1 m) passa por baixo da V1: toda a carga vai para P3 e P4
    const at = (x: number, y: number) =>
      g.reactions.find((re) => Math.abs(r.model.nodes[re.nodeId].x - x) < 1e-6 && Math.abs(r.model.nodes[re.nodeId].y - y) < 1e-6)!
    expect(at(2, 0).fz + at(2, 4).fz).toBeCloseTo(40, 6)
    expect(at(0, 2).fz).toBeCloseTo(0, 6)
    // com as duas no mesmo plano, a V1 ajuda a carregar
    p.plans[0].beams[1].dz = undefined
    const r2 = analyze(p)
    const g2 = r2.cases.els.G!
    const at2 = (x: number, y: number) =>
      g2.reactions.find((re) => Math.abs(r2.model.nodes[re.nodeId].x - x) < 1e-6 && Math.abs(r2.model.nodes[re.nodeId].y - y) < 1e-6)!
    expect(at2(0, 2).fz).toBeGreaterThan(1)
  })
})

describe('dimensionamento', () => {
  // duas águas com 10 kN/m em planta (ver acima): vão 1 sobe 1,5 m em 4 m
  const p = createEmptyProject({ ...params, numFloors: 1 })
  p.settings.considerSelfWeight = false
  p.columns.push(col(p, { id: 'a', name: 'P1', pos: { x: 0, y: 0 } }), col(p, { id: 'b', name: 'P2', pos: { x: 8, y: 0 } }))
  p.plans[0].beams.push(beam({ id: 'v', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 8, y: 0 }], dz: [0, 1.5, 0] }))
  p.plans[0].wallLoads.push({ id: 'w', beamId: 'v', w: 10 })
  const r = analyze(p)

  it('vão com o comprimento real, o ângulo e a força normal de cálculo', () => {
    expect(r.beamDesign).toHaveLength(1)
    const b = r.beamDesign[0]
    // sem pilar na cumeeira, as duas águas formam um vão só
    expect(b.length).toBeCloseTo(2 * Math.hypot(4, 1.5), 9)
    expect(b.inclined).toBeDefined()
    expect(b.inclined!.planLength).toBeCloseTo(8, 9)
    expect(b.inclined!.dzStart).toBeCloseTo(0, 9)
    expect(b.inclined!.dzEnd).toBeCloseTo(0, 9)
    // comprimida em todo o vão; ELU = 1,4·G ⇒ Nd,mín = 1,4·(−31,876)
    expect(b.inclined!.ndMax).toBeLessThan(0)
    expect(b.inclined!.ndMin).toBeCloseTo(1.4 * r.cases.elu.G!.memberDiagrams[r.model.members.findIndex((m) => m.ref.kind === 'beam')].N[0], 6)
    expect(b.inclined!.nu).toBeCloseTo(Math.abs(b.inclined!.ndMin) / (0.2 * 0.5 * (25000 / 1.4)), 9)
    expect(b.inclined!.asTension).toBe(0)
  })

  it('avisa que a normal não entra na armadura quando ν > 0,02', () => {
    expect(r.beamDesign[0].inclined!.nu).toBeGreaterThan(0.02)
    expect(r.model.warnings.some((w) => /flexão simples.*V1 vão 1: Nd = \d+,\d kN de compressão/.test(w))).toBe(true)
  })

  it('viga plana não ganha o campo', () => {
    p.plans[0].beams[0].dz = undefined
    expect(analyze(p).beamDesign[0].inclined).toBeUndefined()
  })

  it('pilar dividido: flambagem pelo tramo inteiro (3 m), não pela parte', () => {
    const q = createEmptyProject({ ...params, numFloors: 1 })
    q.columns.push(col(q, { id: 'a', name: 'P1', pos: { x: 0, y: 0 } }), col(q, { id: 'b', name: 'P2', pos: { x: 4, y: 0 } }))
    q.plans[0].beams.push(beam({ id: 'v', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], dz: [0, -1.5] }))
    q.plans[0].wallLoads.push({ id: 'w', beamId: 'v', w: 30 })
    const rq = analyze(q)
    expect(rq.model.members.filter((m) => m.ref.sourceId === 'b')).toHaveLength(2)
    const p1 = rq.columnDesign.find((c) => c.name === 'P1')!
    const p2 = rq.columnDesign.find((c) => c.name === 'P2')!
    // λ = 3,46·ℓe/h na direção de 20 cm: 3,46·3/0,2 = 51,9 nos dois pilares
    expect(Math.max(p2.lambdaU, p2.lambdaV)).toBeCloseTo(Math.max(p1.lambdaU, p1.lambdaV), 6)
    expect(Math.max(p2.lambdaU, p2.lambdaV)).toBeCloseTo((Math.sqrt(12) * 3) / 0.2, 6)
  })
})

describe('caminho das cargas', () => {
  it('fecha com viga inclinada, nó intermediário e pilar dividido', async () => {
    const { computeLoadPath } = await import('../src/analysis/loadPath')
    const p = createEmptyProject({ ...params, numFloors: 1 })
    p.columns.push(col(p, { id: 'a', name: 'P1', pos: { x: 0, y: 0 } }), col(p, { id: 'b', name: 'P2', pos: { x: 4, y: 0 } }))
    p.plans[0].beams.push(beam({ id: 'v', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], dz: [0, -1.5] }))
    p.plans[0].wallLoads.push({ id: 'w', beamId: 'v', w: 30 })
    const r = analyze(p)
    const lp = computeLoadPath(p, r, { label: 'G', factors: { G: 1 }, stiffness: 'els' })
    expect(lp.check.applied).toBeCloseTo(lp.check.reactions, 6)
    expect(Math.abs(lp.check.residual)).toBeLessThan(1e-6)
    // P2: um passo só para o tramo dividido, com a viga chegando no meio
    const p2 = lp.columns.find((c) => c.name === 'P2')!
    expect(p2.steps).toHaveLength(1)
    const wBeam = 0.2 * 0.5 * 25 * Math.hypot(4, 1.5) + 30 * 4
    const wCol = 0.2 * 0.4 * 25 * 3
    expect(p2.steps[0].own).toBeCloseTo(wCol, 6)
    expect(p2.steps[0].nBase).toBeCloseTo(p2.steps[0].fromBeams + wCol, 6)
    const p1 = lp.columns.find((c) => c.name === 'P1')!
    expect(p1.steps[0].fromBeams + p2.steps[0].fromBeams).toBeCloseTo(wBeam, 6)
    expect(p2.foundation).toBeCloseTo(p2.steps[0].nBase, 6)
  })
})

describe('consistência', () => {
  const base = () => {
    const p = createEmptyProject({ ...params, numFloors: 1 })
    for (const [i, [x, y]] of [[0, 0], [4, 0], [0, 4], [4, 4]].entries())
      p.columns.push(col(p, { id: `c${i}`, name: `P${i + 1}`, pos: { x, y } }))
    return p
  }
  const msgs = (p: Project) => checkConsistency(p).map((i) => `${i.severity}: ${i.message}`)

  it('viga plana e viga inclinada bem ligada não geram aviso de viga inclinada', () => {
    const p = base()
    p.plans[0].beams.push(beam({ id: 'v', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], dz: [0, -1] }))
    expect(msgs(p).filter((m) => /Viga V1/.test(m))).toEqual([])
  })

  it('trecho vertical é erro grave; acima de 45° é aviso', () => {
    const p = base()
    p.plans[0].beams.push(
      beam({ id: 'a', name: 'V1', path: [{ x: 0, y: 0 }, { x: 0.03, y: 0 }], dz: [0, -1] }),
      beam({ id: 'b', name: 'V2', path: [{ x: 0, y: 4 }, { x: 1, y: 4 }], dz: [0, -2] }),
    )
    const m = msgs(p)
    expect(m.some((x) => /^grave: Viga V1: trecho 1 com desnível de −1,00 m em menos de 5 cm/.test(x))).toBe(true)
    expect(m.some((x) => /^media: Viga V2: trecho 1 inclinado 63°/.test(x))).toBe(true)
  })

  it('viga que encontra outra em planta, em cota diferente, avisa que não ficam ligadas', () => {
    const p = base()
    p.plans[0].beams.push(
      beam({ id: 'a', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], dz: [0, -1] }),
      beam({ id: 'b', name: 'V2', path: [{ x: 2, y: 0 }, { x: 2, y: 4 }] }),
    )
    const m = msgs(p)
    expect(m.some((x) => /Viga V2 encontra a V1 em planta, mas em cotas diferentes \(\+0,00 m e −0,50 m/.test(x))).toBe(true)
    // igualando o desnível da ponta, o aviso some
    p.plans[0].beams[1].dz = [-0.5, 0]
    expect(msgs(p).some((x) => /encontra a V1/.test(x))).toBe(false)
  })

  it('laje apoiada em viga em desnível: avisa que é calculada plana', () => {
    const p = base()
    p.plans[0].beams.push(
      beam({ id: 'a', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], dz: [-0.5, -0.5] }),
      beam({ id: 'b', name: 'V2', path: [{ x: 4, y: 0 }, { x: 4, y: 4 }] }),
      beam({ id: 'c', name: 'V3', path: [{ x: 4, y: 4 }, { x: 0, y: 4 }] }),
      beam({ id: 'd', name: 'V4', path: [{ x: 0, y: 4 }, { x: 0, y: 0 }] }),
    )
    p.plans[0].slabs.push({
      id: 's',
      name: 'L1',
      polygon: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }],
      thickness: 0.1,
      finishLoad: 1,
      liveLoad: 2,
    } as never)
    expect(msgs(p).some((x) => /Viga V1 está em desnível e apoia L1: a laje é calculada plana/.test(x))).toBe(true)
  })

  it('desnível que leva a viga abaixo da fundação', () => {
    const p = base()
    p.plans[0].beams.push(beam({ id: 'a', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], dz: [0, -3.5] }))
    expect(msgs(p).some((x) => /Viga V1 no .*: desnível de −3,50 m leva a viga abaixo do nível/.test(x))).toBe(true)
  })
})

describe('traçado editado e projeto aberto de arquivo', () => {
  const path = [{ x: 0, y: 0 }, { x: 4, y: 0 }]
  it('vértice inserido no meio herda o desnível do eixo; inverter o traçado inverte os desníveis', () => {
    expect(remapBeamDz(path, [0, -1], [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 4, y: 0 }])).toEqual([0, -0.25, -1])
    expect(remapBeamDz(path, [0, -1], [{ x: 4, y: 0 }, { x: 0, y: 0 }])).toEqual([-1, 0])
    expect(remapBeamDz(path, undefined, path)).toBeUndefined()
    expect(remapBeamDz(path, [0, 0], path)).toBeUndefined()
  })

  it('normalizeProject: completa, limpa valores inválidos e remove o campo da viga plana', () => {
    const p = createEmptyProject({ ...params, numFloors: 1 })
    p.plans[0].beams.push(
      beam({ id: 'a', name: 'V1', path, dz: [0, 0] }),
      beam({ id: 'b', name: 'V2', path, dz: [-1] }),
      beam({ id: 'c', name: 'V3', path, dz: 'x' as never }),
    )
    normalizeProject(p)
    expect(p.plans[0].beams.map((b) => b.dz)).toEqual([undefined, [-1, 0], undefined])
  })
})

describe('desenhos e armaduras no 3D', () => {
  const build = () => {
    const p = createEmptyProject({ ...params, numFloors: 1 })
    for (const [i, [x, y]] of [[0, 0], [4, 0], [0, 3], [4, 3]].entries())
      p.columns.push(col(p, { id: `c${i}`, name: `P${i + 1}`, pos: { x, y } }))
    p.plans[0].beams.push(
      beam({ id: 'v', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], dz: [0, -1] }),
      beam({ id: 'h', name: 'V2', path: [{ x: 0, y: 3 }, { x: 4, y: 3 }] }),
    )
    p.plans[0].wallLoads.push({ id: 'w', beamId: 'v', w: 20 })
    return p
  }
  const p = build()
  const r = analyze(p)
  const texts = (d: { primitives: { kind: string }[] }) =>
    d.primitives.filter((q): q is { kind: 'text'; text: string; x: number; y: number } => q.kind === 'text')

  it('planta de forma: rótulo "(inclinada)" e o desnível de cada vértice', () => {
    const d = buildFormworkDrawing(p, p.plans[0].id)
    const t = texts(d).map((q) => q.text)
    expect(t.some((x) => /^V1 20x50 \(inclinada\)$/.test(x))).toBe(true)
    expect(t).toContain('(±0)')
    expect(t).toContain('(−100)')
    // a viga plana não muda
    expect(t.some((x) => x === 'V2 20x50')).toBe(true)
  })

  it('corte ao longo da viga: a elevação sai inclinada, de z = 3 a z = 2', () => {
    const d = buildSectionCutDrawing(p, { dir: 'y', pos: 0 })
    const longLabel = texts(d).find((q) => q.text === 'V1 (long.)')
    expect(longLabel).toBeDefined()
    const poly = d.primitives.find(
      (q) => q.kind === 'polyline' && q.layer === 'VIGAS' && q.points.some((pt) => Math.abs(pt.y - 2) < 1e-9),
    ) as { kind: 'polyline'; points: { x: number; y: number }[] }
    expect(poly).toBeDefined()
    const top = poly.points.filter((pt) => Math.abs(pt.y - 3) < 1e-9 || Math.abs(pt.y - 2) < 1e-9)
    expect(top.map((pt) => [pt.x, pt.y]).sort((a, b) => a[0] - b[0])).toEqual([[0, 3], [4, 2]])
    // altura da seção medida na vertical: h/cos θ = 0,5·√17/4
    const bottomAt0 = poly.points.find((pt) => pt.x === 0 && pt.y < 3)!
    expect(3 - bottomAt0.y).toBeCloseTo((0.5 * Math.sqrt(17)) / 4, 9)
  })

  it('corte que atravessa a viga: a seção aparece na cota em que ela cruza o plano', () => {
    const d = buildSectionCutDrawing(p, { dir: 'x', pos: 1 })
    const label = texts(d).find((q) => q.text === 'V1 20x50')!
    // em x = 1 a viga desceu 0,25 m: topo em 2,75, fundo em 2,25
    expect(label.y).toBeCloseTo(2.75 - 0.5 - 0.22, 9)
  })

  it('detalhe da viga: nota de elevação rebatida com o ângulo e o comprimento em planta', () => {
    const spans = r.detailing.beams.filter((b) => b.beamName === 'V1')
    expect(spans[0].inclined).toMatchObject({ planLength: expect.closeTo(4, 9), dzStart: expect.closeTo(0, 9), dzEnd: expect.closeTo(-1, 9) })
    expect(spans[0].length).toBeCloseTo(Math.sqrt(17), 2)
    const d = buildBeamDetailDrawing('V1', spans)
    const note = texts(d).find((q) => /VIGA INCLINADA/.test(q.text))!
    expect(note.text).toMatch(/Vão 1: 14,0° \(±0 a −100 cm do pavimento; 4,00 m em planta\)/)
    // a viga plana não leva a nota
    const flat = buildBeamDetailDrawing('V2', r.detailing.beams.filter((b) => b.beamName === 'V2'))
    expect(texts(flat).some((q) => /VIGA INCLINADA/.test(q.text))).toBe(false)
  })

  it('3D: as barras da viga inclinada descem com o eixo; as da plana ficam no pavimento', () => {
    const groups = buildRebar3D(p, r)
    const zRange = (id: string) => {
      const zs = groups.filter((g) => g.elementId === id && !/estribo/.test(g.category)).flatMap((g) => g.paths.flatMap((pa) => pa.filter((_, k) => k % 3 === 2)))
      return [Math.min(...zs), Math.max(...zs)]
    }
    const [zMinV, zMaxV] = zRange('v')
    const [zMinH, zMaxH] = zRange('h')
    // plana: tudo entre o fundo (2,5) e o topo (3,0)
    expect(zMinH).toBeGreaterThan(2.5)
    expect(zMaxH).toBeLessThan(3)
    // inclinada: a ponta de baixo chega perto de 2,0 − 0,5 = 1,5
    expect(zMinV).toBeLessThan(1.75)
    expect(zMinV).toBeGreaterThan(1.5)
    expect(zMaxV).toBeLessThan(3)
  })
})

describe('memorial', () => {
  it('seção 6.1 com a geometria e a força normal, só quando há viga inclinada', async () => {
    const { buildMemorialPdf } = await import('../src/report/memorial')
    const text = (pr: Project) =>
      new TextDecoder('latin1').decode(buildMemorialPdf(pr, analyze(pr), { generatedAt: 'x' }))
    const p = createEmptyProject({ ...params, numFloors: 1 })
    p.columns.push(col(p, { id: 'a', name: 'P1', pos: { x: 0, y: 0 } }), col(p, { id: 'b', name: 'P2', pos: { x: 4, y: 0 } }))
    p.plans[0].beams.push(beam({ id: 'v', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], dz: [0, -1] }))
    p.plans[0].wallLoads.push({ id: 'w', beamId: 'v', w: 20 })
    const pdf = text(p)
    expect(pdf).toContain('6.1 Vigas inclinadas')
    expect(pdf).toContain('14,0\\260')
    expect(pdf).toContain('4,12')
    p.plans[0].beams[0].dz = undefined
    expect(text(p)).not.toContain('6.1 Vigas inclinadas')
  })
})

describe('edifício de exemplo com a V1 inclinada (lajes, paredes, 7 pavimentos)', () => {
  const flat = analyze(createSampleProject())
  const p = createSampleProject()
  p.plans[0].beams.find((b) => b.name === 'V1')!.dz = [0, -1.5]
  const r = analyze(p)
  const sumFz = (x: typeof r) => x.cases.els.G!.reactions.reduce((s, re) => s + re.fz, 0)

  it('a carga total só muda pelo peso do comprimento a mais da V1', () => {
    // 20×50, γ = 25: 2,5 kN/m × (√(12,5² + 1,5²) − 12,5) m × 7 pavimentos = 1,569 kN
    const n = p.levels.filter((l) => l.planId === p.plans[0].id).length
    expect(n).toBe(7)
    const extra = 2.5 * (Math.hypot(12.5, 1.5) - 12.5) * n
    expect(sumFz(r) - sumFz(flat)).toBeCloseTo(extra, 6)
  })

  it('caminho das cargas fecha: aplicado = reações', async () => {
    const { computeLoadPath } = await import('../src/analysis/loadPath')
    const lp = computeLoadPath(p, r, { label: 'G', factors: { G: 1 }, stiffness: 'els' })
    expect(lp.check.applied).toBeCloseTo(lp.check.reactions, 6)
    expect(lp.check.lost).toBeCloseTo(0, 9)
  })

  it('cada pilar sob a V1 é dividido em todos os pavimentos; os outros não', () => {
    const split = new Set(r.model.members.filter((m) => m.ref.parts).map((m) => m.ref.sourceName))
    expect(split.size).toBe(3)
    expect(r.model.nodes.filter((n) => n.offLevel)).toHaveLength(21)
    // nenhum nó fora do pavimento entra no diafragma: deslocamentos finitos e pequenos
    const uz = r.cases.els.G!.displacements.map((u) => Math.abs(u[2]))
    expect(Math.max(...uz)).toBeLessThan(0.02)
  })

  it('dimensionamento conclui: vãos da V1 com o comprimento real e pilares verificados', () => {
    const spans = r.beamDesign.filter((b) => b.beamName === 'V1')
    expect(spans.filter((b) => b.inclined).map((b) => +b.length.toFixed(3))).toEqual([4.029, 4.532, 4.029])
    expect(r.columnDesign.every((c) => Number.isFinite(c.utilization))).toBe(true)
    expect(flat.beamDesign.every((b) => b.inclined === undefined)).toBe(true)
  })
})
