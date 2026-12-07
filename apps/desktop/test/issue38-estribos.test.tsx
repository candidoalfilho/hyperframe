import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { analyze, createSampleProject, stirrupFieldsOf, type AnalysisResults, type Project } from '@hyperframe/engine'
import { useStore } from '../src/store'
import { BeamRebarEditor, stirrupOverrideSeed } from '../src/drawings/RebarEditors'
import { stirrupBandsText } from '../src/panels/ResultsPanel'

/** issue #38 — estribos uniformes ou por faixas: resultados e editor de armaduras */

let project: Project
let results: AnalysisResults
let uniform: AnalysisResults
beforeAll(() => {
  // sobrecarga de depósito: o cortante passa de Vc e as faixas saem diferentes
  const p = createSampleProject()
  for (const pl of p.plans) for (const s of pl.slabs) s.liveLoad = 12
  uniform = analyze(p)
  project = { ...p, settings: { ...p.settings, stirrupLayout: 'faixas' } }
  results = analyze(project)
})
beforeEach(() => {
  useStore.setState({ project, results, analysisStatus: 'done', selection: null, multi: [], dirty: false })
  useStore.temporal.getState().clear()
})
const st = () => useStore.getState()
const span = () => results.beamDesign.find((b) => (b.shear.zones?.length ?? 0) === 3)!
const key = () => ({ beamId: span().beamId, spanIndex: span().spanIndex })
const det = () => st().results!.detailing.beams.find((b) => b.beamId === span().beamId && b.spanIndex === span().spanIndex)!
const chk = () => st().results!.detailing.checks!.beams.find((b) => b.beamId === span().beamId && b.spanIndex === span().spanIndex)!

describe('tabela de resultados', () => {
  it('por faixas: a dica do estribo lista cada faixa com o cortante e o passo', () => {
    const txt = stirrupBandsText(span())!
    const lines = txt.split('\n')
    expect(lines[0]).toBe('Estribos por faixas: 3 faixas')
    expect(lines).toHaveLength(4)
    expect(lines[1]).toMatch(/^F1 · 0,00–\d,\d\d m · Vd = [\d,]+ kN · φ[\d,]+ c\/ \d+ \((armadura calculada|armadura mínima|passo máximo)\)$/)
    // a especificação da coluna traz os três passos
    expect(span().shear.spec).toMatch(/^φ[\d,]+ c\/ \d+ · \d+ · \d+$/)
  })

  it('faixas iguais reunidas: a dica diz em quantos trechos ficou', () => {
    const merged = results.beamDesign.find((b) => b.shear.bands!.length === 3 && b.shear.zones!.length === 1)!
    expect(stirrupBandsText(merged)!.split('\n')[0]).toBe('Estribos por faixas: 3 faixas, reunidas em 1 trecho')
  })

  it('uniforme: passo único, o da seção mais solicitada', () => {
    const u = uniform.beamDesign.find((b) => b.beamId === span().beamId && b.spanIndex === span().spanIndex)!
    expect(stirrupBandsText(u)).toMatch(/^Passo único no vão, o da seção mais solicitada: φ[\d,]+ c\/ \d+ — /)
    expect(u.shear.spec).toMatch(/^φ[\d,]+ c\/ \d+$/)
  })
})

describe('editor de armaduras', () => {
  it('sem ajuste, os campos partem dos trechos que o programa adotou', () => {
    const zones = det().stirrup.zones!
    expect(zones).toHaveLength(3)
    // apoio esq. = 1º trecho, central = o do meio, apoio dir. = o último
    const f = stirrupFieldsOf(zones)
    expect(f.left).toEqual({ length: zones[0].length, spacing: zones[0].spacing })
    expect(f.spacing).toBe(zones[1].spacing)
    expect(f.right).toEqual({ length: zones[2].length, spacing: zones[2].spacing })
    // o passo "central" do detalhamento é o do trecho do meio (o campo do editor)
    expect(det().stirrup.spacing).toBe(zones[1].spacing)
    // (o SSR do zustand lê o estado inicial, sem resultados: o editor não quebra)
    expect(typeof renderToStaticMarkup(<BeamRebarEditor beamId={span().beamId} />)).toBe('string')
  })

  it('a primeira edição parte das faixas: trocar a bitola não desfaz os trechos', () => {
    const auto = det().stirrup
    const seed = stirrupOverrideSeed(auto, false)
    expect(seed).toEqual(stirrupFieldsOf(auto.zones!))
    st().setRebarOverride({ ...key(), slot: 'stirrup', ...seed, phi: 0.0063 })
    expect(det().stirrup.manual).toBe(true)
    expect(det().stirrup.phi).toBe(0.0063)
    expect(det().stirrup.zones!.map((z) => [z.length, z.spacing])).toEqual(auto.zones!.map((z) => [z.length, z.spacing]))
    // bitola maior com os mesmos passos: continua atendendo
    expect(chk().items.filter((i) => i.id.startsWith('st-') && !i.ok)).toEqual([])
    // com ajuste já feito, a semente não se repete (não sobrescreve o que o engenheiro digitou)
    expect(stirrupOverrideSeed(det().stirrup, true)).toEqual({})
  })

  it('apertar demais o passo central reprova o trecho na conferência', () => {
    const seed = stirrupOverrideSeed(det().stirrup, false)
    st().setRebarOverride({ ...key(), slot: 'stirrup', ...seed, left: { length: seed.left!.length, spacing: 0.3 } })
    const bad = chk().items.filter((i) => i.id.startsWith('st-') && !i.ok)
    expect(bad.length).toBeGreaterThan(0)
    expect(bad[0].label).toMatch(/trecho 1/)
    st().clearRebarOverrides(span().beamId)
    expect(det().stirrup.manual).toBeUndefined()
    expect(det().stirrup.zones).toHaveLength(3)
  })

  it('vão sem trechos: a semente é vazia e o ajuste segue como sempre', () => {
    const u = uniform.detailing.beams[0]
    expect(u.stirrup.zones).toBeUndefined()
    expect(stirrupOverrideSeed(u.stirrup, false)).toEqual({})
  })
})

describe('configuração', () => {
  it('trocar o arranjo é mudança de projeto: invalida a análise e entra no desfazer', () => {
    st().updateSettings({ stirrupLayout: undefined })
    expect(st().project.settings.stirrupLayout).toBeUndefined()
    expect(st().results).toBeNull()
    expect(st().dirty).toBe(true)
    useStore.temporal.getState().undo()
    expect(st().project.settings.stirrupLayout).toBe('faixas')
  })
})
