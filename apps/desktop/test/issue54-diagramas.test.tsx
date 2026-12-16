import { beforeAll, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  analyze,
  comboDiagrams,
  createEmptyProject,
  createSampleProject,
  type AnalysisResults,
  type Column,
  type MemberDiagrams,
  type Project,
} from '@hyperframe/engine'
import {
  buildDiagramRibbons,
  localExtremes,
  ribbonConvention,
  ribbonExtremes,
  ribbonSide,
  type RibbonOptions,
} from '../src/viewer3d/diagramGeometry'
import { DiagramLegendView } from '../src/viewer3d/DiagramLegend'

/**
 * issue #54 — diagramas na vista 3D: momentos no lado tracionado (a mesma
 * convenção do inspetor) e "Isolar pavimento ativo" valendo para as fitas.
 */

let project: Project
let results: AnalysisResults
let dg: MemberDiagrams[]
let comboId: string
const ALL: RibbonOptions = { userScale: 1, onlyLevel: null, labelFor: [], activeLevel: 4 }

beforeAll(() => {
  project = createSampleProject()
  results = analyze(project)
  comboId = results.combos.find((c) => c.label.startsWith('ELU 1'))!.id
  dg = comboDiagrams(results, comboId)
})

/** fitas de UMA barra: pares [eixo, ponta] em coordenadas do projeto */
function ribbonOf(r: AnalysisResults, d: MemberDiagrams[], diagram: 'N' | 'My' | 'Mz', mi: number) {
  const model = { ...r.model, members: [r.model.members[mi]] }
  // a escala é global: passa o máximo do modelo inteiro pelo próprio diagrama
  const all = buildDiagramRibbons(r.model, d, diagram, ALL)!
  const one = buildDiagramRibbons(model, [d[mi]], diagram, { ...ALL, userScale: 1 })!
  const k = all.globalMax / one.globalMax // corrige a escala do recorte para a global
  const pts: { axis: [number, number, number]; tip: [number, number, number]; value: number }[] = []
  for (let i = 0; i < one.positions.length; i += 6) {
    const a: [number, number, number] = [one.positions[i], -one.positions[i + 2], one.positions[i + 1]]
    const t: [number, number, number] = [one.positions[i + 3], -one.positions[i + 5], one.positions[i + 4]]
    pts.push({
      axis: a,
      tip: [a[0] + (t[0] - a[0]) / k, a[1] + (t[1] - a[1]) / k, a[2] + (t[2] - a[2]) / k],
      value: d[mi][diagram][i / 6],
    })
  }
  return pts
}

describe('V1 do 4º pavimento, ELU 1 — o caso do relato', () => {
  const v1Central = () => {
    const { nodes, members } = results.model
    const ms = members
      .map((m, mi) => ({ m, mi }))
      .filter(({ m }) => m.ref.kind === 'beam' && m.ref.sourceName === 'V1' && nodes[m.ni].levelIndex === 4)
    expect(ms.length).toBe(3)
    return ms[1].mi
  }

  it('os valores são os do relato: +18,56 no meio e −35,48 nas duas pontas do vão central', () => {
    const mz = dg[v1Central()].Mz
    expect(Math.max(...mz)).toBeCloseTo(18.56, 1)
    expect(mz[0]).toBeCloseTo(-35.48, 1)
    expect(mz[mz.length - 1]).toBeCloseTo(-35.48, 1)
  })

  it('momento positivo fica EMBAIXO da viga e o negativo EM CIMA, como no inspetor', () => {
    const pts = ribbonOf(results, dg, 'Mz', v1Central())
    const mid = pts.reduce((a, b) => (b.value > a.value ? b : a))
    expect(mid.value).toBeGreaterThan(18)
    expect(mid.tip[2]).toBeLessThan(mid.axis[2] - 0.01) // abaixo do eixo
    for (const end of [pts[0], pts[pts.length - 1]]) {
      expect(end.value).toBeLessThan(-35)
      expect(end.tip[2]).toBeGreaterThan(end.axis[2] + 0.01) // acima do eixo
    }
    // a fita fica no plano vertical da viga
    for (const p of pts) {
      expect(p.tip[0]).toBeCloseTo(p.axis[0], 9)
      expect(p.tip[1]).toBeCloseTo(p.axis[1], 9)
    }
  })

  it('a cor segue o sinal do valor: positivo laranja (1), negativo azul (0)', () => {
    const mi = v1Central()
    const one = buildDiagramRibbons({ ...results.model, members: [results.model.members[mi]] }, [dg[mi]], 'Mz', ALL)!
    dg[mi].Mz.forEach((v, k) => {
      expect(one.positive[2 * k]).toBe(v >= 0 ? 1 : 0)
      expect(one.positive[2 * k + 1]).toBe(v >= 0 ? 1 : 0)
    })
  })

  it('em TODAS as vigas do modelo o momento sai do lado oposto ao sinal (lado tracionado)', () => {
    const all = buildDiagramRibbons(results.model, dg, 'Mz', ALL)!
    let k = 0
    let checked = 0
    results.model.members.forEach((m, mi) => {
      const n = dg[mi].x.length
      if (m.ref.kind === 'beam') {
        dg[mi].Mz.forEach((v, i) => {
          const dz = all.positions[k + 6 * i + 4] - all.positions[k + 6 * i + 1] // y do three = z do projeto
          if (Math.abs(v) > 0.5) {
            expect(Math.sign(dz)).toBe(-Math.sign(v))
            checked++
          }
        })
      }
      k += 6 * n
    })
    expect(checked).toBeGreaterThan(1000)
  })
})

describe('lado tracionado nos pilares — conferência física', () => {
  // pilar isolado, engastado na base, inclinado: o peso próprio o flete para o
  // lado da inclinação, e a fibra tracionada na base é a do lado OPOSTO
  const make = (topOffset: { x: number; y: number }, rotationDeg: 0 | 90) => {
    const p = createEmptyProject({
      name: 't',
      fck: 25000,
      aggregate: 'granito',
      caa: 'II',
      numFloors: 1,
      floorHeight: 3,
      wind: { enabled: false, v0: 30, s1: 1, category: 4, s3Group: 2 },
    })
    const c: Column = {
      id: 'c',
      name: 'P1',
      pos: { x: 0, y: 0 },
      section: { bw: 0.2, h: 0.4 },
      rotationDeg,
      baseLevelId: p.levels[0].id,
      topLevelId: p.levels[p.levels.length - 1].id,
      topOffset,
    }
    p.columns.push(c)
    const r = analyze(p)
    const d = comboDiagrams(r, r.combos.find((x) => x.type === 'ELU')!.id)
    return { r, d }
  }

  for (const rot of [0, 90] as const) {
    for (const [name, off, axis] of [
      ['+x', { x: 1, y: 0 }, 0],
      ['−y', { x: 0, y: -1 }, 1],
    ] as const) {
      it(`seção a ${rot}°, topo deslocado para ${name}: a fita na base fica do lado contrário`, () => {
        const { r, d } = make(off, rot)
        const lean = Math.sign(off.x + off.y)
        let found = 0
        for (const diagram of ['Mz', 'My'] as const) {
          const base = d[0][diagram][0]
          if (Math.abs(base) < 1e-6) continue // a flexão está toda no outro eixo
          const pts = ribbonOf(r, d, diagram, 0)
          const delta = pts[0].tip[axis] - pts[0].axis[axis]
          expect(Math.sign(delta)).toBe(-lean)
          found++
        }
        expect(found).toBe(1)
      })
    }
  }

  it('N sai para +yLocal com o sinal do valor (compressão negativa)', () => {
    expect(ribbonSide('N')).toBe(1)
    expect(ribbonSide('Mz')).toBe(-1)
    expect(ribbonSide('My')).toBe(-1)
    const mi = results.model.members.findIndex((m) => m.ref.kind === 'column')
    const m = results.model.members[mi]
    const pts = ribbonOf(results, dg, 'N', mi)
    expect(dg[mi].N[0]).toBeLessThan(0)
    const along =
      (pts[0].tip[0] - pts[0].axis[0]) * m.yLocal[0] +
      (pts[0].tip[1] - pts[0].axis[1]) * m.yLocal[1] +
      (pts[0].tip[2] - pts[0].axis[2]) * m.yLocal[2]
    expect(along).toBeLessThan(0)
  })
})

describe('isolar pavimento ativo', () => {
  it('só as barras que tocam o nível: as vigas dele e os tramos de pilar acima e abaixo', () => {
    const all = buildDiagramRibbons(results.model, dg, 'Mz', ALL)!
    const iso = buildDiagramRibbons(results.model, dg, 'Mz', { ...ALL, onlyLevel: 4 })!
    const { nodes, members } = results.model
    const expected = members.filter((m) => nodes[m.ni].levelIndex === 4 || nodes[m.nj].levelIndex === 4)
    expect(all.memberCount).toBe(members.length)
    expect(iso.memberCount).toBe(expected.length)
    expect(iso.memberCount).toBeLessThan(all.memberCount / 3)
    expect(expected.filter((m) => m.ref.kind === 'beam').every((m) => nodes[m.ni].levelIndex === 4)).toBe(true)
    // nenhum eixo desenhado fora da faixa entre o nível de baixo e o de cima
    const z3 = project.levels[3].elevation
    const z5 = project.levels[5].elevation
    for (let i = 1; i < iso.axisPositions.length; i += 3) {
      expect(iso.axisPositions[i]).toBeGreaterThanOrEqual(z3 - 1e-9)
      expect(iso.axisPositions[i]).toBeLessThanOrEqual(z5 + 1e-9)
    }
    // nenhuma viga de outro andar
    const beamZ = new Set<number>()
    members.forEach((m) => {
      if (m.ref.kind === 'beam' && (nodes[m.ni].levelIndex === 4 || nodes[m.nj].levelIndex === 4)) beamZ.add(nodes[m.ni].z)
    })
    expect([...beamZ]).toEqual([project.levels[4].elevation])
  })

  it('a escala não muda ao isolar (andares continuam comparáveis) e desligar restaura tudo', () => {
    const all = buildDiagramRibbons(results.model, dg, 'Mz', ALL)!
    const iso = buildDiagramRibbons(results.model, dg, 'Mz', { ...ALL, onlyLevel: 4 })!
    expect(iso.globalMax).toBe(all.globalMax)
    const again = buildDiagramRibbons(results.model, dg, 'Mz', { ...ALL, onlyLevel: null })!
    expect(again.positions).toEqual(all.positions)
    // os extremos da legenda passam a ser os do pavimento
    const eAll = ribbonExtremes(results.model, dg, 'Mz', null)
    const eIso = ribbonExtremes(results.model, dg, 'Mz', 4)
    expect(eAll.max).toBeCloseTo(all.globalMax > -eAll.min ? all.globalMax : eAll.max, 9)
    expect(eIso.max).toBeLessThanOrEqual(eAll.max)
    expect(eIso.min).toBeGreaterThanOrEqual(eAll.min)
    expect(eIso.max).toBeGreaterThan(0)
  })
})

describe('rótulos de máximo e mínimo do elemento selecionado', () => {
  const v1 = () => ({ id: results.model.members.find((m) => m.ref.kind === 'beam' && m.ref.sourceName === 'V1')!.ref.sourceId })

  it('sem seleção não há rótulos', () => {
    expect(buildDiagramRibbons(results.model, dg, 'Mz', ALL)!.labels).toEqual([])
  })

  it('V1 selecionada: máximos dos três vãos e mínimos nos apoios, só no pavimento ativo', () => {
    const r = buildDiagramRibbons(results.model, dg, 'Mz', { ...ALL, labelFor: [{ kind: 'beam', id: v1().id }] })!
    const max = r.labels.filter((l) => l.kind === 'max').map((l) => l.value)
    const min = r.labels.filter((l) => l.kind === 'min').map((l) => l.value)
    expect(max).toHaveLength(3)
    expect(max.some((v) => Math.abs(v - 18.56) < 0.05)).toBe(true)
    // quatro apoios, um rótulo em cada: nos dois internos chegam dois vãos e
    // fica o maior momento, o −35,48 do vão central — como no inspetor
    expect(min).toHaveLength(4)
    expect(min.filter((v) => Math.abs(v + 35.48) < 0.05)).toHaveLength(2)
    // todos na cota do 4º pavimento ± a altura da fita
    const z = project.levels[4].elevation
    for (const l of r.labels) expect(Math.abs(l.at[1] - z)).toBeLessThan(1.3)
    // positivo embaixo, negativo em cima
    for (const l of r.labels) expect(Math.sign(l.at[1] - z)).toBe(l.kind === 'max' ? -1 : 1)
  })

  it('outro pavimento ativo leva os rótulos para ele', () => {
    const r = buildDiagramRibbons(results.model, dg, 'Mz', {
      ...ALL,
      activeLevel: 2,
      labelFor: [{ kind: 'beam', id: v1().id }],
    })!
    const z = project.levels[2].elevation
    expect(r.labels.length).toBeGreaterThan(3)
    for (const l of r.labels) expect(Math.abs(l.at[1] - z)).toBeLessThan(1.3)
  })

  it('extremos locais: apoios negativos, vão positivo, patamar e valores desprezíveis', () => {
    expect(localExtremes([-30, -5, 12, 18, 11, -6, -35], 0.1)).toEqual([
      { k: 0, kind: 'min' },
      { k: 3, kind: 'max' },
      { k: 6, kind: 'min' },
    ])
    // linear (pilar): só as pontas, cada uma com o seu sinal
    expect(localExtremes([-20, -10, 0, 10, 20], 0.1)).toEqual([
      { k: 0, kind: 'min' },
      { k: 4, kind: 'max' },
    ])
    // mesmo sinal: só o extremo de fato
    expect(localExtremes([-5, -10, -20], 0.1)).toEqual([{ k: 2, kind: 'min' }])
    // constante: um rótulo só, no meio
    expect(localExtremes([-80, -80, -80, -80, -80], 0.1)).toEqual([{ k: 2, kind: 'min' }])
    // nada relevante
    expect(localExtremes([0.01, -0.02, 0.01], 0.1)).toEqual([])
    expect(localExtremes([], 0.1)).toEqual([])
  })

  it('pilar selecionado: rótulos em todos os tramos', () => {
    const c = project.columns[0]
    const r = buildDiagramRibbons(results.model, dg, 'N', { ...ALL, labelFor: [{ kind: 'column', id: c.id }] })!
    const tramos = results.model.members.filter((m) => m.ref.kind === 'column' && m.ref.sourceId === c.id).length
    expect(r.labels.length).toBe(tramos)
    expect(r.labels.every((l) => l.kind === 'min' && l.value < 0)).toBe(true)
  })
})

describe('legenda', () => {
  const view = (isolatedLevel: string | null, level: number | null) =>
    renderToStaticMarkup(
      <DiagramLegendView
        diagram="Mz"
        comboLabel={results.combos.find((c) => c.id === comboId)!.label}
        extremes={ribbonExtremes(results.model, dg, 'Mz', level)}
        isolatedLevel={isolatedLevel}
      />,
    )

  it('diz o esforço, a combinação, as cores e a convenção do lado tracionado', () => {
    const html = view(null, null)
    expect(html).toContain('Mz (kN·m)')
    expect(html).toContain('ELU 1')
    expect(html).toContain('positivo')
    expect(html).toContain('negativo')
    expect(html).toContain('lado tracionado')
    expect(html).toContain(ribbonConvention('Mz'))
    expect(html).not.toContain('Só as barras do pavimento ativo')
  })

  it('com o pavimento isolado, avisa de qual pavimento são as barras', () => {
    const html = view(project.levels[4].name, 4)
    expect(html).toContain(`Só as barras do pavimento ativo (${project.levels[4].name})`)
  })

  it('N: tração positiva, compressão negativa', () => {
    expect(ribbonConvention('N')).toContain('tração')
    expect(ribbonConvention('My')).toContain('lado tracionado')
  })
})
