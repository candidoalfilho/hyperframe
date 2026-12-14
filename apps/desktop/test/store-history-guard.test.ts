import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { analyze, createSampleProject, type AnalysisResults, type Project } from '@hyperframe/engine'
import { useStore } from '../src/store'
import { analysisInputChanged } from '../src/store/historyGuard'

/**
 * Desfazer/refazer devolvem só o projeto. Achado no roteiro da issue #25:
 * editar → analisar → desfazer deixava na tela os resultados do modelo desfeito.
 */

let project: Project
let results: AnalysisResults
beforeAll(() => {
  project = createSampleProject()
  results = analyze(project)
})
beforeEach(() => {
  useStore.setState({ project, results, analysisStatus: 'done', selection: null, multi: [], dirty: false })
  useStore.temporal.getState().clear()
})
const st = () => useStore.getState()

describe('o que muda o modelo de cálculo', () => {
  it('geometria, cargas e configurações mudam; documentação e ajustes de armadura não', () => {
    const p = project
    expect(analysisInputChanged(p, p)).toBe(false)
    expect(analysisInputChanged({ ...p }, p)).toBe(false)
    expect(analysisInputChanged({ ...p, columns: [...p.columns] }, p)).toBe(true)
    expect(analysisInputChanged({ ...p, settings: { ...p.settings } }, p)).toBe(true)
    expect(analysisInputChanged({ ...p, levels: [...p.levels] }, p)).toBe(true)
    for (const patch of [
      { name: 'outro' },
      { notes: 'x' },
      { rebarOverrides: [] },
      { columnRebarOverrides: [] },
      { rebarOverridesOff: true },
      { foundationOverrides: [] },
      { retainingWalls: [] },
      { sheets: [] },
      { dimStyle: undefined },
    ] as Partial<Project>[]) {
      expect(analysisInputChanged({ ...p, ...patch }, p), Object.keys(patch)[0]).toBe(false)
    }
  })

  it('na planta, só as cotas não contam', () => {
    const p = project
    const withDims = { ...p, plans: p.plans.map((pl, i) => (i === 0 ? { ...pl, dimensions: [] } : pl)) }
    expect(analysisInputChanged(withDims, p)).toBe(false)
    const withBeams = { ...p, plans: p.plans.map((pl, i) => (i === 0 ? { ...pl, beams: [...pl.beams] } : pl)) }
    expect(analysisInputChanged(withBeams, p)).toBe(true)
    expect(analysisInputChanged({ ...p, plans: p.plans.slice(1) }, p)).toBe(true)
  })
})

describe('desfazer e refazer com resultados na tela', () => {
  it('editar → analisar → desfazer: os resultados do modelo desfeito saem; refazer também', () => {
    const col = st().project.columns[0]
    st().updateColumn(col.id, { section: { ...col.section, h: (col.section as { h: number }).h + 0.2 } })
    expect(st().results).toBeNull()
    // nova análise do modelo editado
    useStore.setState({ results, analysisStatus: 'done' })
    useStore.temporal.getState().undo()
    expect(st().project.columns[0].section).toEqual(col.section)
    expect(st().results).toBeNull()
    expect(st().analysisStatus).toBe('idle')
    // analisa o modelo de volta e refaz a edição: de novo, outro modelo
    useStore.setState({ results, analysisStatus: 'done' })
    useStore.temporal.getState().redo()
    expect(st().results).toBeNull()
  })

  it('desfazer um ajuste de armadura mantém a análise e refaz o detalhamento', () => {
    const d0 = st().results!.detailing.beams[0]
    const key = { beamId: d0.beamId, spanIndex: d0.spanIndex }
    st().setRebarOverride({ ...key, slot: 'positive', n: d0.positive.n + 2, phi: d0.positive.phi })
    const det = () => st().results!.detailing.beams.find((b) => b.beamId === key.beamId && b.spanIndex === key.spanIndex)!
    expect(det().positive.n).toBe(d0.positive.n + 2)
    useStore.temporal.getState().undo()
    expect(st().results).not.toBeNull()
    expect(st().project.rebarOverrides ?? []).toEqual([])
    expect(det().positive.n).toBe(d0.positive.n)
    expect(det().positive.manual).toBeUndefined()
    useStore.temporal.getState().redo()
    expect(det().positive.n).toBe(d0.positive.n + 2)
    expect(st().results!.beamDesign).toBe(results.beamDesign)
  })

  it('desfazer uma fundação editada ou um muro de arrimo refaz só esse pedaço', () => {
    const f0 = st().results!.foundations.find((f) => f.footing)!
    const a0 = f0.footing!.a
    st().setFoundationOverride({ columnId: f0.columnId, a: a0 + 1, b: f0.footing!.b + 1 })
    const foot = () => st().results!.foundations.find((f) => f.columnId === f0.columnId)!.footing!
    expect(foot().a).toBeCloseTo(a0 + 1, 6)
    useStore.temporal.getState().undo()
    expect(st().results).not.toBeNull()
    expect(foot().a).toBeCloseTo(a0, 6)
    useStore.temporal.getState().redo()
    expect(foot().a).toBeCloseTo(a0 + 1, 6)

    const walls0 = st().results!.retainingWalls?.length ?? 0
    st().addRetainingWallPath([
      { x: -6, y: -6 },
      { x: -1, y: -6 },
    ])
    expect(st().results!.retainingWalls).toHaveLength(walls0 + 1)
    useStore.temporal.getState().undo()
    expect(st().results).not.toBeNull()
    expect(st().results!.retainingWalls ?? []).toHaveLength(walls0)
    expect(st().results!.model).toBe(results.model)
  })
})
