import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { analyze, createSampleProject, type AnalysisResults, type BarEndAnchorage, type Project } from '@hyperframe/engine'
import { useStore } from '../src/store'
import { AnchorRowView, anchorStatus, anchorSummary, anchorTargets } from '../src/drawings/AnchorEditor'
import { rebarAnchorSlot } from '../src/viewer3d/RebarCard'

/** issue #25 — ancoragens editáveis no editor de armaduras e no cartão do 3D */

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
/** viga de mais de um vão com negativa no apoio de extremidade */
const beamId = () =>
  results.detailing.beams.find(
    (b) => b.spanIndex === 0 && b.negLeft?.anchorStart && results.detailing.beams.some((x) => x.beamId === b.beamId && x.spanIndex === 2),
  )!.beamId
const spans = () => st().results!.detailing.beams.filter((b) => b.beamId === beamId())
const span0 = () => spans().find((b) => b.spanIndex === 0)!
const chk0 = () => st().results!.detailing.checks!.beams.find((c) => c.beamId === beamId() && c.spanIndex === 0)!

describe('onde mora o ajuste de cada ponta', () => {
  it('positiva: as duas pontas, no próprio vão', () => {
    const t = anchorTargets(spans(), 1, 'positive')
    expect(t.map((x) => [x.side, x.spanIndex, x.slot, x.field])).toEqual([
      ['start', 1, 'positive', 'anchorStart'],
      ['end', 1, 'positive', 'anchorEnd'],
    ])
    expect(t.every((x) => x.anchor.support === 'intermediario')).toBe(true)
  })

  it('negativa: só a ponta que chega ao apoio de extremidade; apoio interno não tem', () => {
    const edge = anchorTargets(spans(), 0, 'negLeft')
    expect(edge.map((x) => [x.side, x.spanIndex, x.slot, x.field])).toEqual([['start', 0, 'negLeft', 'anchorStart']])
    expect(edge[0].anchor.support).toBe('extremo')
    // a negativa do apoio interno (registrada no 'neg. dir.' do 1º vão) não ancora em ponta de viga
    expect(anchorTargets(spans(), 0, 'negRight')).toEqual([])
    // a referência no outro lado do apoio não é barra
    expect(anchorTargets(spans(), 1, 'negLeft')).toEqual([])
    // última ponta da viga: o ajuste fica no 'neg. dir.' do último vão
    const last = Math.max(...spans().map((s) => s.spanIndex))
    expect(anchorTargets(spans(), last, 'negRight').map((x) => [x.side, x.spanIndex, x.slot, x.field])).toEqual([
      ['end', last, 'negRight', 'anchorEnd'],
    ])
  })

  it('barra corrida de ponta a ponta: as duas pontas, cada ajuste no seu vão de extremidade', () => {
    const last = Math.max(...spans().map((s) => s.spanIndex))
    for (const s of spans()) {
      if (s.spanIndex > 0) st().setRebarOverride({ beamId: beamId(), spanIndex: s.spanIndex, slot: 'negLeft', through: true })
      if (s.spanIndex < last) st().setRebarOverride({ beamId: beamId(), spanIndex: s.spanIndex, slot: 'negRight', through: true })
    }
    const home = spans().flatMap((s) =>
      (['negLeft', 'negRight'] as const).filter((k) => s[k] && !s[k]!.shared).map((k) => [s.spanIndex, k] as const),
    )
    expect(home).toHaveLength(1)
    const t = anchorTargets(spans(), home[0][0], home[0][1])
    expect(t.map((x) => [x.side, x.spanIndex, x.slot, x.field])).toEqual([
      ['start', 0, 'negLeft', 'anchorStart'],
      ['end', last, 'negRight', 'anchorEnd'],
    ])
  })

  it('no 3D, só a positiva e as negativas de viga abrem a edição de ancoragem', () => {
    expect(rebarAnchorSlot({ elementKind: 'beam', id: 'b:x:0:positive' })).toBe('positive')
    expect(rebarAnchorSlot({ elementKind: 'beam', id: 'b:x:2:negRight-cut' })).toBe('negRight')
    expect(rebarAnchorSlot({ elementKind: 'beam', id: 'b:x:0:top' })).toBeNull()
    expect(rebarAnchorSlot({ elementKind: 'beam', id: 'b:x:0:stirrup' })).toBeNull()
    expect(rebarAnchorSlot({ elementKind: 'column', id: 'c:x:0:positive' })).toBeNull()
  })
})

describe('ajuste de ancoragem no store', () => {
  it('trocar o tipo refaz o detalhamento na hora, sem invalidar a análise; desfazer devolve', () => {
    const len0 = span0().positive.length
    st().setRebarOverride({ beamId: beamId(), spanIndex: 0, slot: 'positive', anchorStart: { kind: 'g90' } })
    expect(st().results).not.toBeNull()
    expect(span0().positive.anchorStart).toMatchObject({ kind: 'g90', manual: true })
    expect(span0().positive.length).toBeGreaterThan(len0)
    expect(chk0().manual).toBe(true)
    expect(chk0().items.some((i) => i.id === 'pos-ancS-hook')).toBe(true)
    useStore.temporal.getState().undo()
    expect(st().project.rebarOverrides ?? []).toEqual([])
  })

  it('voltar à solução do programa remove só a ancoragem; os outros campos da posição ficam', () => {
    const k = { beamId: beamId(), spanIndex: 0, slot: 'positive' as const }
    st().setRebarOverride({ ...k, n: 4, phi: 0.01 })
    st().setRebarOverride({ ...k, anchorEnd: { kind: 'g180', tail: 0.05 } })
    expect(st().project.rebarOverrides).toEqual([{ ...k, n: 4, phi: 0.01, anchorEnd: { kind: 'g180', tail: 0.05 } }])
    st().setRebarOverride({ ...k, anchorEnd: undefined })
    expect(st().project.rebarOverrides).toEqual([{ ...k, n: 4, phi: 0.01 }])
    st().setRebarOverride({ ...k, n: undefined, phi: undefined })
    expect(st().project.rebarOverrides).toEqual([])
  })

  it('ancoragem que não cabe reprova o vão', () => {
    st().setRebarOverride({ beamId: beamId(), spanIndex: 0, slot: 'positive', anchorStart: { kind: 'reta', embed: 0.8 } })
    expect(chk0().status).toBe('falha')
    expect(chk0().items.find((i) => i.id === 'pos-ancS-anc')!.detail).toContain('passa do apoio')
  })

  it('negativa de extremidade: o ajuste entra pelo 1º vão e muda a perna', () => {
    const leg0 = span0().negLeft!.legStart!
    st().setRebarOverride({ beamId: beamId(), spanIndex: 0, slot: 'negLeft', anchorStart: { kind: 'g90', tail: 0.15 } })
    expect(span0().negLeft!.anchorStart).toMatchObject({ kind: 'g90', manual: true })
    expect(span0().negLeft!.legStart!).toBeLessThan(leg0)
    // quantidade e bitola continuam as do programa
    expect(span0().negLeft!.n).toBe(results.detailing.beams.find((b) => b.beamId === beamId() && b.spanIndex === 0)!.negLeft!.n)
  })
})

describe('linha de edição de uma ponta', () => {
  const anchor = (): BarEndAnchorage => span0().positive.anchorStart!
  const html = (a: BarEndAnchorage, override?: { kind: BarEndAnchorage['kind'] }) =>
    renderToStaticMarkup(<AnchorRowView label="esq." testId="row" anchor={a} override={override} onChange={() => {}} />)

  it('solução do programa: apoio, tipo, comprimento e o exigido × o que cabe', () => {
    const a = anchor()
    const h = html(a)
    expect(h).toContain('data-manual="0"')
    expect(h).toContain(`anc. esq. · ${a.supportName}`)
    expect(h).toContain('do programa (reta)')
    expect(h).toContain('aria-label="Ancoragem — esq."')
    for (const t of ['gancho 90°', 'gancho 135°', 'gancho 180°']) expect(h).toContain(t)
    // barra reta: sem o campo da ponta do gancho
    expect(h).not.toContain('Ponta reta do gancho')
    expect(anchorSummary(a)).toMatch(/^exigido \d+(,\d)? cm · cabem \d+(,\d)? cm$/)
    expect(h).toContain(anchorSummary(a))
  })

  it('com gancho aparece a ponta reta; o que não atende fica destacado', () => {
    st().setRebarOverride({ beamId: beamId(), spanIndex: 0, slot: 'positive', anchorStart: { kind: 'g90', embed: 0.8 } })
    const a = anchor()
    const h = html(a, { kind: 'g90' })
    expect(h).toContain('data-manual="1"')
    expect(h).toContain('data-kind="g90"')
    expect(h).toContain('Ponta reta do gancho')
    expect(h).toContain('passa do apoio')
    expect(h).toContain('var(--danger')
  })

  it('negativa de extremidade do programa: o reto não basta, a perna completa — e a linha NÃO fica vermelha', () => {
    const a = span0().negLeft!.anchorStart!
    expect(a.embed).toBeLessThan(a.required)
    expect(anchorStatus(a, true)).toEqual({ ok: true, note: ' — completa na perna da dobra' })
    const h = renderToStaticMarkup(<AnchorRowView label="no início" anchor={a} top onChange={() => {}} />)
    expect(h).toContain('data-ok="1"')
    expect(h).toContain('completa na perna da dobra')
    expect(h).not.toContain('var(--danger')
    // a mesma ponta lida como barra inferior não teria a perna para completar
    expect(anchorStatus(a, false).ok).toBe(false)
    // e o que a tela diz é o que a lista de verificações diz
    expect(chk0().items.find((i) => i.id === 'negL-ancS-anc')!.ok).toBe(true)
  })

  it('negativa reta no pilar estreito e ponta de gancho curta: vermelho com o motivo', () => {
    st().setRebarOverride({ beamId: beamId(), spanIndex: 0, slot: 'negLeft', anchorStart: { kind: 'reta' } })
    const reta = span0().negLeft!.anchorStart!
    expect(anchorStatus(reta, true)).toEqual({ ok: false, note: ' — não atende' })
    expect(chk0().items.find((i) => i.id === 'negL-ancS-anc')!.ok).toBe(false)
    st().setRebarOverride({ beamId: beamId(), spanIndex: 0, slot: 'positive', anchorStart: { kind: 'g90', tail: 0.03 } })
    const curta = span0().positive.anchorStart!
    expect(anchorStatus(curta, false).ok).toBe(false)
    expect(anchorStatus(curta, false).note).toMatch(/^ — ponta menor que \d+(,\d)? cm$/)
  })

  it('resumo das outras situações', () => {
    const mid = spans().find((s) => s.spanIndex === 1)!.positive.anchorStart!
    expect(anchorSummary(mid)).toMatch(/^mín\. 10φ = \d+(,\d)? cm além da face$/)
    expect(anchorSummary({ ...mid, support: 'livre' })).toBe('ponta livre (balanço)')
  })
})
