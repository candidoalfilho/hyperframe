import { describe, expect, it } from 'vitest'
import { analyze } from '../src/analyze'
import { createEmptyProject, createSampleProject } from '../src/model/factory'
import {
  columnAxisInfo,
  columnFrame,
  columnFramePoint,
  columnIsInclined,
  columnPosAtLevel,
  columnsAtLevel,
  planLevelId,
  projectAtLevel,
  projectAtPlan,
} from '../src/model/columnAxis'
import { checkConsistency } from '../src/model/consistency'
import { computeLoadPath } from '../src/analysis/loadPath'
import { buildRebar3D } from '../src/design/rebar3d'
import { buildFormworkDrawing } from '../src/drawing/formwork'
import { buildColumnElevationDrawing } from '../src/drawing/columnElevation'
import { buildSectionCutDrawing } from '../src/drawing/sectionCut'
import type { Column, Project } from '../src/model/types'

/**
 * issue #37 — pilares inclinados (fatia 1): o eixo é uma reta da base ao topo
 * (`topOffset`), a barra entra inclinada no pórtico e tudo o que é por
 * pavimento usa a posição em que o eixo cruza o nível.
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

describe('geometria do eixo', () => {
  const p = createEmptyProject({ ...params, numFloors: 2 })
  const c = col(p, { id: 'c', name: 'P1', pos: { x: 1, y: 2 }, topOffset: { x: 1.5, y: 0 } })
  const v = col(p, { id: 'v', name: 'P2', pos: { x: 5, y: 2 } })

  it('vertical: tudo devolve a própria posição (mesmo objeto)', () => {
    expect(columnIsInclined(v)).toBe(false)
    expect(columnIsInclined({ topOffset: { x: 0, y: 0 } })).toBe(false)
    expect(columnPosAtLevel(v, p.levels, p.levels[1].id)).toBe(v.pos)
    const proj = { ...p, columns: [v] }
    expect(columnsAtLevel(proj, p.levels[1].id)).toBe(proj.columns)
    expect(projectAtLevel(proj, p.levels[1].id)).toBe(proj)
    expect(projectAtPlan(proj, p.plans[0].id)).toBe(proj)
    expect(columnAxisInfo(v, p.levels)).toMatchObject({ inclined: false, height: 6, length: 6, angleDeg: 0, lengthFactor: 1 })
    const f = columnFrame(v, p.levels)
    expect(f.length).toBe(6)
    ;[f.x, f.y, f.z].forEach((u, i) =>
      u.forEach((n, j) => expect(n).toBeCloseTo([[0, 0, 1], [1, 0, 0], [0, 1, 0]][i][j], 12)),
    )
  })

  it('inclinado: posição em cada nível, comprimento real e ângulo', () => {
    // 1,5 m de afastamento em 6 m de altura: meio caminho no nível do meio
    expect(columnPosAtLevel(c, p.levels, p.levels[0].id)).toEqual({ x: 1, y: 2 })
    expect(columnPosAtLevel(c, p.levels, p.levels[1].id)).toEqual({ x: 1.75, y: 2 })
    expect(columnPosAtLevel(c, p.levels, p.levels[2].id)).toEqual({ x: 2.5, y: 2 })
    const a = columnAxisInfo(c, p.levels)
    expect(a.length).toBeCloseTo(Math.hypot(6, 1.5), 12) // 6,1847 m
    expect(a.angleDeg).toBeCloseTo(14.0362, 3) // atan(1,5/6)
    expect(a.lengthFactor).toBeCloseTo(1.030776, 5)
  })

  it('referencial: x no eixo, y e z perpendiculares (triedro direto); a seção é normal ao eixo', () => {
    const f = columnFrame(c, p.levels)
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    expect(f.x[0]).toBeCloseTo(1.5 / Math.hypot(6, 1.5), 12)
    expect(f.x[2]).toBeCloseTo(6 / Math.hypot(6, 1.5), 12)
    for (const [u, w] of [[f.x, f.y], [f.x, f.z], [f.y, f.z]]) expect(dot(u, w)).toBeCloseTo(0, 12)
    for (const u of [f.x, f.y, f.z]) expect(dot(u, u)).toBeCloseTo(1, 12)
    // y × z = x
    expect(f.y[1] * f.z[2] - f.y[2] * f.z[1]).toBeCloseTo(f.x[0], 12)
    // h (direção y da seção) continua no plano vertical do afastamento; bw fica horizontal
    ;[0, 1, 0].forEach((n, j) => expect(f.z[j]).toBeCloseTo(n, 12))
    expect(f.y[1]).toBeCloseTo(0, 12)
    // topo do eixo
    const top = columnFramePoint(f, { x: 0, y: 0 }, f.length)
    expect(top[0]).toBeCloseTo(2.5, 12)
    expect(top[1]).toBeCloseTo(2, 12)
    expect(top[2]).toBeCloseTo(6, 12)
  })

  it('projeto visto de um nível e de uma planta', () => {
    const proj = { ...p, columns: [c, v] }
    const at1 = projectAtLevel(proj, p.levels[1].id)
    expect(at1).not.toBe(proj)
    expect(at1.columns[0].pos).toEqual({ x: 1.75, y: 2 })
    expect(at1.columns[1]).toBe(v)
    // a planta "tipo" serve os níveis 1 e 2: vale o mais baixo
    expect(planLevelId(proj, p.plans[0].id)).toBe(p.levels[1].id)
    expect(projectAtPlan(proj, p.plans[0].id).columns[0].pos).toEqual({ x: 1.75, y: 2 })
  })
})

describe('pórtico: pilar inclinado isolado, em balanço, só com o peso próprio', () => {
  // 20×40, γ = 25 kN/m³ ⇒ w = 2 kN/m; topo 1 m fora em 3 m de altura
  // L = √10 = 3,1623 m; W = 6,3246 kN; cos θ = 0,9487; sen θ = 0,3162
  const p = createEmptyProject({ ...params, numFloors: 1 })
  p.columns.push(col(p, { id: 'c', name: 'P1', pos: { x: 0, y: 0 }, topOffset: { x: 1, y: 0 } }))
  const r = analyze(p)
  const m = r.model.members[0]
  const g = r.cases.els.G!

  it('a barra vai da base ao topo deslocado, com o comprimento real', () => {
    expect(r.model.members).toHaveLength(1)
    expect(m.length).toBeCloseTo(Math.sqrt(10), 12)
    expect(r.model.nodes[m.nj]).toMatchObject({ x: 1, y: 0, z: 3 })
  })

  it('reações: todo o peso na vertical e o momento W·(afastamento/2)', () => {
    const re = g.reactions[0]
    expect(re.fz).toBeCloseTo(2 * Math.sqrt(10), 6)
    expect(re.fx).toBeCloseTo(0, 6)
    expect(Math.abs(re.my)).toBeCloseTo(2 * Math.sqrt(10) * 0.5, 6)
  })

  it('esforços nos eixos da barra: N = −W·cos θ, V = W·sen θ, M = W·e/2 na base; nulos no topo', () => {
    const d = g.memberDiagrams[0]
    const last = d.x.length - 1
    expect(d.N[0]).toBeCloseTo(-6, 6)
    expect(Math.abs(d.Vy[0])).toBeCloseTo(2, 6)
    expect(Math.abs(d.Mz[0])).toBeCloseTo(3.16228, 4)
    expect(d.N[last]).toBeCloseTo(0, 6)
    expect(d.Mz[last]).toBeCloseTo(0, 6)
    // a flexão fica toda no plano do afastamento (em torno do eixo de bw)
    expect(d.My.every((v) => Math.abs(v) < 1e-6)).toBe(true)
  })

  it('dimensionamento: esbeltez pelo comprimento real e nota do pilar inclinado', () => {
    const cd = r.columnDesign[0]
    expect(cd.lambdaV).toBeCloseTo((Math.sqrt(10) * Math.sqrt(12)) / 0.4, 4) // 27,39
    expect(cd.lambdaU).toBeCloseTo((Math.sqrt(10) * Math.sqrt(12)) / 0.2, 4) // 54,77
    expect(cd.inclination).toMatchObject({ run: 1, dirDeg: 0 })
    expect(cd.inclination!.angleDeg).toBeCloseTo(18.4349, 3)
    expect(cd.notes.join(' ')).toContain('Pilar inclinado 18,4° com a vertical')
    // quantitativos e aço pelo comprimento real
    expect(r.detailing.columns[0].storyLengths![0]).toBeCloseTo(Math.sqrt(10), 12)
    expect(r.detailing.columns[0].inclinationDeg).toBeCloseTo(18.4349, 3)
    expect(r.quantities.concrete.columns).toBeCloseTo(0.08 * Math.sqrt(10), 6)
  })
})

describe('pórtico em trapézio: dois pilares inclinados para dentro e uma viga carregada', () => {
  // bases em x = 0 e 6, topos em x = 1 e 5 (1 m em 3 m ⇒ sen θ = 0,3162); viga de 4 m com 20 kN/m
  const build = () => {
    const p = createEmptyProject({ ...params, numFloors: 1 })
    p.settings.considerSelfWeight = false
    p.columns.push(
      col(p, { id: 'a', name: 'P1', pos: { x: 0, y: 0 }, topOffset: { x: 1, y: 0 } }),
      col(p, { id: 'b', name: 'P2', pos: { x: 6, y: 0 }, topOffset: { x: -1, y: 0 } }),
    )
    p.plans[0].beams.push({ id: 'v', name: 'V1', path: [{ x: 1, y: 0 }, { x: 5, y: 0 }], section: { bw: 0.2, h: 0.5 } })
    p.plans[0].wallLoads.push({ id: 'w', beamId: 'v', w: 20 })
    return p
  }
  const p = build()
  const r = analyze(p)
  const g = r.cases.els.G!

  it('a viga encontra os pilares onde eles cruzam o pavimento', () => {
    const beams = r.model.members.filter((m) => m.ref.kind === 'beam')
    expect(beams).toHaveLength(1)
    expect(beams[0].length).toBeCloseTo(4, 9)
    const cols = r.model.members.filter((m) => m.ref.kind === 'column')
    expect(cols).toHaveLength(2)
    // a viga e os dois pilares dividem os mesmos dois nós do topo
    expect(new Set(cols.map((m) => m.nj))).toEqual(new Set([beams[0].ni, beams[0].nj]))
    expect(r.model.warnings.join(' ')).not.toContain('SEM apoio')
  })

  it('equilíbrio: 80 kN na vertical, metade em cada base; empuxos horizontais iguais e opostos', () => {
    const fz = g.reactions.map((x) => x.fz)
    expect(fz[0] + fz[1]).toBeCloseTo(80, 6)
    expect(fz[0]).toBeCloseTo(40, 6)
    expect(g.reactions[0].fx + g.reactions[1].fx).toBeCloseTo(0, 6)
    // pilares inclinados para dentro empurram as bases para fora
    const left = g.reactions.find((x) => r.model.nodes[x.nodeId].x < 1)!
    expect(left.fx).toBeGreaterThan(0)
  })

  it('normal do pilar = reações projetadas no eixo (N = −(Rz·cos θ + Rx·sen θ))', () => {
    const mi = r.model.members.findIndex((m) => m.ref.sourceId === 'a')
    const left = g.reactions.find((x) => r.model.nodes[x.nodeId].x < 1)!
    const cos = 3 / Math.sqrt(10)
    const sin = 1 / Math.sqrt(10)
    expect(g.memberDiagrams[mi].N[0]).toBeCloseTo(-(left.fz * cos + left.fx * sin), 6)
  })

  it('empuxo no topo e na base: ΔNd·sen θ, com o sentido e o tirante equivalente', () => {
    const cd = r.columnDesign.find((c) => c.columnId === 'a')!
    const inc = cd.inclination!
    expect(inc.thrusts.map((t) => t.where)).toEqual(['base', 'topo'])
    const [base, top] = inc.thrusts
    expect(top.hd).toBeCloseTo(Math.abs(top.dNd) / Math.sqrt(10), 9)
    expect(base.hd).toBeCloseTo(Math.abs(base.dNd) / Math.sqrt(10), 9)
    // sem peso próprio a normal é constante no pilar
    expect(top.dNd).toBeCloseTo(base.dNd, 6)
    // Nd de cálculo: 1,4 × a normal característica do passe de rigidez do ELU (§15.7.3)
    const mi = r.model.members.findIndex((m) => m.ref.sourceId === 'a')
    expect(top.dNd).toBeCloseTo(-1.4 * r.cases.elu.G!.memberDiagrams[mi].N[0], 3)
    // o pilar empurra o pavimento para o lado em que o topo se afasta; a fundação, para o oposto
    expect(top.sense).toBe(1)
    expect(base.sense).toBe(-1)
    expect(top.asTie).toBeCloseTo(top.hd / (500000 / 1.15), 12)
    expect(cd.notes.join(' ')).toMatch(/Empuxo horizontal de até [\d,]+ kN no nível Cobertura/)
  })

  it('com os pilares na vertical (mesmos topos) a normal é menor e não há empuxo registrado', () => {
    const q = build()
    q.columns = [
      col(q, { id: 'a', name: 'P1', pos: { x: 1, y: 0 } }),
      col(q, { id: 'b', name: 'P2', pos: { x: 5, y: 0 } }),
    ]
    const rv = analyze(q)
    expect(rv.columnDesign[0].inclination).toBeUndefined()
    expect(rv.cases.els.G!.reactions[0].fz).toBeCloseTo(40, 6)
  })
})

describe('tramos empilhados: a inclinação muda de um pavimento para o outro', () => {
  const p = createEmptyProject({ ...params, numFloors: 2 })
  const [l0, l1, l2] = p.levels
  p.columns.push(
    col(p, { id: 'a', name: 'P1', pos: { x: 0, y: 0 }, topOffset: { x: 1, y: 0 }, topLevelId: l1.id }),
    col(p, { id: 'b', name: 'P2', pos: { x: 1, y: 0 }, baseLevelId: l1.id, topLevelId: l2.id }),
  )

  it('o de cima nasce no nó do topo do de baixo, sem aviso de falta de apoio nem de sobreposição', () => {
    const r = analyze(p)
    const [ma, mb] = r.model.members
    expect(ma.nj).toBe(mb.ni)
    expect(r.model.warnings.join(' ')).not.toContain('SEM apoio')
    expect(checkConsistency(p).some((i) => i.message.includes('sobrepostos'))).toBe(false)
    expect(l0.id).not.toBe(l1.id)
  })

  it('dois pilares no mesmo lugar e no mesmo tramo continuam sendo sobreposição', () => {
    const q = { ...p, columns: [p.columns[0], { ...p.columns[0], id: 'x', name: 'P9' }] }
    expect(checkConsistency(q).some((i) => i.message.includes('sobrepostos'))).toBe(true)
    // inclinados que só se encontram no topo também
    const w = { ...p, columns: [p.columns[0], col(p, { id: 'y', name: 'P8', pos: { x: 2, y: 0 }, topOffset: { x: -1, y: 0 }, topLevelId: l1.id })] }
    expect(checkConsistency(w).some((i) => i.message.includes('sobrepostos'))).toBe(true)
  })
})

describe('desenhos e armaduras no 3D', () => {
  const p = createEmptyProject({ ...params, numFloors: 1 })
  p.columns.push(col(p, { id: 'c', name: 'P1', pos: { x: 0, y: 0 }, topOffset: { x: 1, y: 0 } }))
  p.plans[0].beams.push({ id: 'v', name: 'V1', path: [{ x: 1, y: 0 }, { x: 5, y: 0 }], section: { bw: 0.2, h: 0.5 } })
  p.columns.push(col(p, { id: 'd', name: 'P2', pos: { x: 5, y: 0 } }))
  const r = analyze(p)

  it('planta de forma: o pilar aparece onde cruza o pavimento (x = 1), não na base', () => {
    const d = buildFormworkDrawing(p, p.plans[0].id)
    const label = d.primitives.find((q) => q.kind === 'text' && q.text.startsWith('P1'))
    expect(label && label.kind === 'text' && Math.abs(label.x - 1)).toBeLessThan(0.6)
  })

  it('planta de forma: projeção tracejada do eixo e ângulo no rótulo', () => {
    const d = buildFormworkDrawing(p, p.plans[0].id)
    const proj = d.primitives.find((q) => q.kind === 'line' && q.layer === 'PILARES' && q.dashed)
    expect(proj && proj.kind === 'line' && [proj.x1, proj.y1, proj.x2, proj.y2]).toEqual([0, 0, 1, 0])
    const texts = d.primitives.flatMap((q) => (q.kind === 'text' ? [q.text] : []))
    // θ = atan(1/3) = 18,43°
    expect(texts).toContain('P1 20x40 (inclinado 18,4°)')
    expect(texts).toContain('P2 20x40')
  })

  it('planta de forma: tramos empilhados dividem o rótulo em vez de sobrepor', () => {
    const q = createEmptyProject({ ...params, numFloors: 2 })
    q.columns.push(
      col(q, { id: 'a', name: 'P1', pos: { x: 0, y: 0 }, topOffset: { x: 1, y: 0 }, topLevelId: q.levels[1].id }),
      col(q, { id: 'b', name: 'P2', pos: { x: 1, y: 0 }, baseLevelId: q.levels[1].id }),
      col(q, { id: 'c', name: 'P3', pos: { x: 5, y: 0 }, topLevelId: q.levels[1].id }),
      col(q, { id: 'd', name: 'P4', pos: { x: 5, y: 0 }, baseLevelId: q.levels[1].id }),
    )
    const d = buildFormworkDrawing(q, q.plans[0].id)
    const texts = d.primitives.flatMap((t) => (t.kind === 'text' ? [t] : []))
    const p1 = texts.find((t) => t.text === 'P1 20x40 (inclinado 18,4°)')!
    const p2 = texts.find((t) => t.text === 'P2 20x40')!
    // mesmo canto, linhas diferentes
    expect(p1.x).toBeCloseTo(p2.x, 9)
    expect(Math.abs(p1.y - p2.y)).toBeCloseTo(0.22, 9)
    // verticais no mesmo ponto e com a mesma seção: um rótulo só
    expect(texts.some((t) => t.text === 'P3/P4 20x40')).toBe(true)
    expect(checkConsistency(q).some((i) => i.message.includes('sobrepostos'))).toBe(false)
  })

  it('elevação: nota de pilar inclinado e comprimento real no quadro', () => {
    const det = r.detailing.columns.find((c) => c.columnId === 'c')!
    const texts = buildColumnElevationDrawing(p, det).primitives.flatMap((q) => (q.kind === 'text' ? [q.text] : []))
    // L = √(1² + 3²) = 3,162 m
    expect(texts.some((t) => t.startsWith('PILAR INCLINADO 18,4° COM A VERTICAL') && t.includes('(316 cm)'))).toBe(true)
    expect(texts.some((t) => /^T1: .* × C=316 /.test(t))).toBe(true)
    const vert = r.detailing.columns.find((c) => c.columnId === 'd')!
    expect(buildColumnElevationDrawing(p, vert).primitives.some((q) => q.kind === 'text' && q.text.includes('INCLINADO'))).toBe(false)
  })

  it('corte: o pilar inclinado é desenhado com a inclinação', () => {
    const d = buildSectionCutDrawing(p, { dir: 'y', pos: 0.01 })
    const poly = d.primitives.filter((q) => q.kind === 'polyline' && q.layer === 'PILARES')
    const xs = poly.map((q) => (q.kind === 'polyline' ? q.points.map((pt) => pt.x) : []))
    // P1: base em 0 ± 0,2 e topo em 1 ± 0,2
    expect(xs.some((a) => Math.min(...a) < -0.15 && Math.max(...a) > 1.15)).toBe(true)
  })

  it('3D: as barras seguem o eixo real e os estribos ficam perpendiculares a ele', () => {
    const groups = buildRebar3D(p, r).filter((g) => g.elementId === 'c')
    const bars = groups.find((g) => g.category === 'pilar-barra')!
    const f = columnFrame(p.columns[0], p.levels)
    for (const path of bars.paths) {
      const d = [path[3] - path[0], path[4] - path[1], path[5] - path[2]]
      const n = Math.hypot(d[0], d[1], d[2])
      // direção da barra = eixo do pilar
      d.forEach((v, i) => expect(v / n).toBeCloseTo(f.x[i], 9))
    }
    const st = groups.find((g) => g.category === 'pilar-estribo')!
    const ring = st.paths[0]
    for (let i = 0; i + 5 < ring.length; i += 3) {
      const e = [ring[i + 3] - ring[i], ring[i + 4] - ring[i + 1], ring[i + 5] - ring[i + 2]]
      expect(e[0] * f.x[0] + e[1] * f.x[1] + e[2] * f.x[2]).toBeCloseTo(0, 9)
    }
    // quadro de ferros: comprimento real do tramo + traspasse/arredondamento
    expect(bars.unitLength).toBeGreaterThanOrEqual(Math.sqrt(10))
  })

  it('edifício de exemplo, todo vertical: nada muda (nenhum pilar ganha inclinação)', () => {
    const s = createSampleProject()
    const rs = analyze(s)
    expect(rs.columnDesign.every((c) => c.inclination === undefined)).toBe(true)
    expect(rs.detailing.columns.every((c) => c.storyLengths === undefined)).toBe(true)
  })
})

describe('avisos de consistência e memorial', () => {
  it('pilar inclinado atravessando níveis da mesma planta e inclinação exagerada', () => {
    const p = createEmptyProject({ ...params, numFloors: 2 })
    p.columns.push(col(p, { id: 'c', name: 'P1', pos: { x: 0, y: 0 }, topOffset: { x: 1, y: 0 } }))
    const msgs = checkConsistency(p).map((i) => i.message)
    expect(msgs.some((m) => m.includes('atravessa 2 níveis que usam a planta "Pavimento Tipo"'))).toBe(true)
    expect(msgs.some((m) => m.includes('acima de 45°'))).toBe(false)
    p.columns[0].topOffset = { x: 7, y: 0 }
    expect(checkConsistency(p).some((i) => i.message.includes('inclinação de 49° com a vertical'))).toBe(true)
    // vertical: nenhum dos dois
    p.columns[0].topOffset = undefined
    expect(checkConsistency(p).some((i) => i.message.includes('inclinad'))).toBe(false)
  })

  it('memorial: seção 8.1 com o empuxo, só quando há pilar inclinado', async () => {
    const { buildMemorialPdf } = await import('../src/report/memorial')
    const text = (pr: Project) =>
      new TextDecoder('latin1').decode(buildMemorialPdf(pr, analyze(pr), { generatedAt: 'x' }))
    const p = createEmptyProject({ ...params, numFloors: 1 })
    p.columns.push(
      col(p, { id: 'a', name: 'P1', pos: { x: 0, y: 0 }, topOffset: { x: 1, y: 0 } }),
      col(p, { id: 'b', name: 'P2', pos: { x: 6, y: 0 }, topOffset: { x: -1, y: 0 } }),
    )
    p.plans[0].beams.push({ id: 'v', name: 'V1', path: [{ x: 1, y: 0 }, { x: 5, y: 0 }], section: { bw: 0.2, h: 0.5 } })
    p.plans[0].wallLoads.push({ id: 'w', beamId: 'v', w: 20 })
    const pdf = text(p)
    expect(pdf).toContain('8.1 Pilares inclinados')
    expect(pdf).toContain('Cobertura \\(topo\\)')
    expect(pdf).toContain('18,4\\260')
    const q = createEmptyProject({ ...params, numFloors: 1 })
    q.columns.push(col(q, { id: 'a', name: 'P1', pos: { x: 0, y: 0 } }))
    expect(text(q)).not.toContain('8.1 Pilares inclinados')
  })
})

describe('caminho das cargas com pilar inclinado', () => {
  // dois pilares inclinados para dentro, um em cada direção da seção, e um vertical
  const p = createEmptyProject({ ...params, numFloors: 2 })
  p.columns.push(
    col(p, { id: 'a', name: 'P1', pos: { x: 0, y: 0 }, topOffset: { x: 1, y: 0 } }),
    col(p, { id: 'b', name: 'P2', pos: { x: 6, y: 0 }, topOffset: { x: 0, y: 0.6 }, rotationDeg: 90 }),
    col(p, { id: 'c', name: 'P3', pos: { x: 3, y: 5 } }),
  )
  const r = analyze(p)

  it('fecha: aplicado = reações e nenhum nó desequilibrado', () => {
    for (const sel of [
      { label: 'G', factors: { G: 1 }, stiffness: 'els' as const },
      { label: 'G+Q', factors: { G: 1, Q: 1 }, stiffness: 'els' as const },
    ]) {
      const lp = computeLoadPath(p, r, sel)
      expect(lp.check.applied).toBeGreaterThan(10)
      expect(Math.abs(lp.check.applied - lp.check.reactions)).toBeLessThan(1e-6)
      // antes da correção o tramo entrava com a normal da barra no lugar da
      // carga vertical e o nó não fechava
      expect(lp.check.residual).toBeLessThan(1e-6)
    }
  })

  it('o tramo inclinado desce a carga VERTICAL: na base, a reação da fundação', () => {
    const lp = computeLoadPath(p, r, { label: 'G', factors: { G: 1 }, stiffness: 'els' })
    for (const id of ['a', 'b', 'c']) {
      const c = lp.columns.find((x) => x.columnId === id)!
      const last = c.steps[c.steps.length - 1]
      expect(last.nBase).toBeCloseTo(c.foundation!, 6)
    }
    const el = lp.elements.find((e) => e.kind === 'column' && e.id === 'a')!
    expect(el.inclined).toBe(true)
    expect(lp.elements.find((e) => e.kind === 'column' && e.id === 'c')!.inclined).toBeUndefined()
    // pilar isolado: a carga vertical na base é o peso próprio, W = 25·0,08·√37 = 12,166 kN
    // (a normal da barra é W·cos θ = 12,000 kN — era ela que entrava antes)
    const w = 25 * 0.08 * Math.hypot(6, 1)
    expect(lp.columns.find((x) => x.columnId === 'a')!.foundation!).toBeCloseTo(w, 6)
  })
})
