import { beforeEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { analyze, beamPlanOutlines, createSampleProject, type Beam, type BeamTopBar, type Project } from '@hyperframe/engine'
import { useStore } from '../src/store'
import { BeamAlignView, beamOverhangText, outerFaceOffsets } from '../src/panels/BeamAlign'
import { sharedBarText } from '../src/drawings/RebarEditors'
import BeamsLayer from '../src/editor2d/layers/BeamsLayer'
import { buildBoxes } from '../src/viewer3d/buildGeometry'
import { REBAR_COLOR } from '../src/viewer3d/rebarGeometry'

/** issue #42 — viga alinhada pela face do pilar e barras superiores no editor de armaduras */

let project: Project
beforeEach(() => {
  project = createSampleProject()
  useStore.setState({ project, results: null, analysisStatus: 'idle', dirty: false, selection: null, multi: [] })
  useStore.temporal.getState().clear()
})
const st = () => useStore.getState()
const plan = () => st().project.plans[0]
const beamOf = (id: string) => plan().beams.find((b) => b.id === id)!

/** viga 14×40 de 5 m sobre dois pilares 20×50 (50 ao longo de Y), no eixo y = 0 */
const small = (): { project: Pick<Project, 'levels' | 'columns'>; beam: Beam } => {
  const p = createSampleProject()
  const [l0, l1] = p.levels
  const columns = [0, 5].map((x, i) => ({
    id: `c${i}`,
    name: `P${i + 1}`,
    pos: { x, y: 0 },
    section: { bw: 0.2, h: 0.5 },
    rotationDeg: 90 as const,
    baseLevelId: l0.id,
    topLevelId: l1.id,
  }))
  const beam: Beam = { id: 'b', name: 'V1', path: [{ x: 0, y: 0 }, { x: 5, y: 0 }], section: { bw: 0.14, h: 0.4 } }
  return { project: { levels: p.levels, columns }, beam }
}

describe('painel de alinhamento da viga', () => {
  it('oferece as duas faces com o nome do lado na planta, e o eixo', () => {
    const { project: p, beam } = small()
    const html = renderToStaticMarkup(<BeamAlignView beam={beam} project={p} planId="x" onOffset={() => {}} />)
    expect(html).toContain('Face de cima')
    expect(html).toContain('Face de baixo')
    expect(html).toContain('Eixo')
    expect(html.indexOf('Face de cima')).toBeLessThan(html.indexOf('Face de baixo'))
    expect(html).toContain('Deslocamento do eixo (cm)')
    expect(html).toContain('A largura da viga fica dentro da seção dos pilares.')
  })

  it('viga vertical: faces esquerda e direita', () => {
    const { project: p, beam } = small()
    const cols = p.columns.map((c, i) => ({ ...c, pos: { x: 0, y: i * 5 } }))
    const vert: Beam = { ...beam, path: [{ x: 0, y: 0 }, { x: 0, y: 5 }] }
    const html = renderToStaticMarkup(
      <BeamAlignView beam={vert} project={{ ...p, columns: cols }} planId="x" onOffset={() => {}} />,
    )
    expect(html.indexOf('Face esquerda')).toBeGreaterThan(-1)
    expect(html.indexOf('Face esquerda')).toBeLessThan(html.indexOf('Face direita'))
  })

  it('avisa quanto a viga passa da face do pilar, e de que lado', () => {
    const { project: p, beam } = small()
    // pilar com 50 cm em Y: faces em ±25. Viga de 14 deslocada 20 cm: face em 27 ⇒ 2 cm para fora
    expect(beamOverhangText(p, 'x', { ...beam, offset: 0.2 })).toBe(
      'Passa da face do pilar — P1: 2 cm (de cima) · P2: 2 cm (de cima).',
    )
    expect(beamOverhangText(p, 'x', { ...beam, path: [{ x: 1, y: 3 }, { x: 4, y: 3 }] })).toBe(
      'A viga não cruza nenhum pilar.',
    )
  })

  it('sem pilar sob a viga, os botões de face ficam desligados', () => {
    const { project: p, beam } = small()
    const html = renderToStaticMarkup(
      <BeamAlignView beam={{ ...beam, path: [{ x: 1, y: 3 }, { x: 4, y: 3 }] }} project={p} planId="x" onOffset={() => {}} />,
    )
    expect(html.match(/disabled=""/g)?.length).toBe(2)
  })
})

describe('deslocamento do eixo no projeto', () => {
  it('grava o deslocamento, invalida a análise e volta ao eixo sem deixar o campo', () => {
    const id = plan().beams[0].id
    useStore.setState({ results: analyze(project), analysisStatus: 'done' })
    st().setBeamOffsets([{ id, offset: 0.05 }])
    expect(beamOf(id).offset).toBe(0.05)
    expect(st().results).toBeNull()
    expect(st().dirty).toBe(true)
    st().setBeamOffsets([{ id, offset: 0 }])
    expect('offset' in beamOf(id)).toBe(false)
    useStore.temporal.getState().undo()
    expect(beamOf(id).offset).toBe(0.05)
  })

  it('várias vigas de uma vez: um passo só de desfazer', () => {
    const ids = plan().beams.slice(0, 3).map((b) => b.id)
    st().setBeamOffsets(ids.map((id) => ({ id, offset: 0.04 })))
    for (const id of ids) expect(beamOf(id).offset).toBe(0.04)
    useStore.temporal.getState().undo()
    for (const id of ids) expect(beamOf(id).offset).toBeUndefined()
  })

  it('face externa: as vigas do contorno do exemplo vão cada uma para o seu lado de fora', () => {
    const p = st().project
    const ids = p.plans[0].beams.map((b) => b.id)
    const offs = outerFaceOffsets(p, ids)
    expect(offs.length).toBeGreaterThan(0)
    // pilares 25×60 e vigas de 20: o deslocamento é sempre para FORA do centro da planta
    const xs = p.columns.map((c) => c.pos.x)
    const ys = p.columns.map((c) => c.pos.y)
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2
    let outward = 0
    for (const o of offs) {
      const b = p.plans[0].beams.find((x) => x.id === o.id)!
      const a = b.path[0]
      const z = b.path[b.path.length - 1]
      const L = Math.hypot(z.x - a.x, z.y - a.y)
      const n = { x: -(z.y - a.y) / L, y: (z.x - a.x) / L }
      const mid = { x: (a.x + z.x) / 2, y: (a.y + z.y) / 2 }
      const away = (mid.x - cx) * n.x * o.offset + (mid.y - cy) * n.y * o.offset
      if (Math.abs(o.offset) > 1e-9 && away > 1e-9) outward++
      expect(away).toBeGreaterThanOrEqual(-1e-9)
    }
    expect(outward).toBeGreaterThan(0)
  })
})

describe('planta e 3D com a viga deslocada', () => {
  it('3D: a caixa da viga sai do traçado pelo deslocamento', () => {
    const b0 = plan().beams[0]
    const before = buildBoxes(st().project, null).find((x) => x.kind === 'beam' && x.id === b0.id)!
    st().setBeamOffsets([{ id: b0.id, offset: 0.05 }])
    const after = buildBoxes(st().project, null).find((x) => x.kind === 'beam' && x.id === b0.id)!
    const d = Math.hypot(after.position[0] - before.position[0], after.position[2] - before.position[2])
    expect(d).toBeCloseTo(0.05, 9)
    expect(after.position[1]).toBe(before.position[1])
    expect(after.size).toEqual(before.size)
  })

  it('editor: o tracejado fica no traçado; o realce da seleção acompanha o corpo', () => {
    const beam: Beam = { id: 'b', name: 'V1', path: [{ x: 0, y: 0 }, { x: 5, y: 0 }], section: { bw: 0.2, h: 0.5 }, offset: 0.1 }
    const html = renderToStaticMarkup(
      <svg>
        <BeamsLayer beams={[beam]} outlines={beamPlanOutlines([beam])} k={100} showNames={false} selectedId="b" hoveredId={null} />
      </svg>,
    )
    // realce: 10 cm acima do traçado (y de tela = −10 px)
    expect(html).toMatch(/y1="-10" x2="500" y2="-10"/)
    // eixo tracejado no traçado
    expect(html).toMatch(/x1="0" y1="0" x2="500" y2="0"[^>]*stroke-dasharray="4 2"/)
  })
})

describe('editor de armaduras', () => {
  it('linha da negativa que é a mesma barra de outro apoio', () => {
    const bar: BeamTopBar = { n: 3, phi: 0.0063, length: 2.55, pos: 3, shared: true, home: { spanIndex: 0, slot: 'negRight' } }
    expect(sharedBarText(bar)).toBe('N3 · 3 φ 6,3 — mesma barra do vão 1, neg. dir.')
    expect(sharedBarText({ ...bar, pos: undefined, home: undefined })).toBe('3 φ 6,3')
  })

  it('porta-estribo: o ajuste entra no detalhamento sem refazer a análise', () => {
    const results = analyze(project)
    useStore.setState({ results, analysisStatus: 'done' })
    const sp = results.detailing.beams.find((b) => b.top)!
    expect(sp.top).toMatchObject({ n: 2 })
    st().setRebarOverride({ beamId: sp.beamId, spanIndex: sp.spanIndex, slot: 'top', n: 3, phi: 0.008 })
    const after = st().results!.detailing.beams.find((b) => b.beamId === sp.beamId && b.spanIndex === sp.spanIndex)!
    expect(after.top).toMatchObject({ n: 3, phi: 0.008, manual: true })
    expect(st().analysisStatus).toBe('done')
  })

  it('prolongar a negativa do apoio interno: os dois vãos passam a apontar para a mesma barra', () => {
    const results = analyze(project)
    useStore.setState({ results, analysisStatus: 'done' })
    // um apoio interno: o vão seguinte guarda a referência
    const ref = results.detailing.beams.find((b) => b.negLeft?.shared)!
    const home = ref.negLeft!.home!
    st().setRebarOverride({ beamId: ref.beamId, spanIndex: home.spanIndex, slot: home.slot, through: true })
    const spans = st().results!.detailing.beams.filter((b) => b.beamId === ref.beamId)
    const owner = spans.find((b) => b.spanIndex === home.spanIndex)![home.slot]!
    expect(owner.through).toBe(true)
    expect(owner.shared).toBeUndefined()
    // a barra agora cobre o vão anterior inteiro: começa antes do apoio esquerdo dele
    expect(owner.x0!).toBeLessThan(0.01)
  })

  it('3D: os porta-estribos têm cor própria', () => {
    expect(REBAR_COLOR['viga-montagem']).toBeDefined()
    expect(st().d3.rebarCats['viga-montagem']).toBe(true)
  })
})

describe('editor de armaduras do pilar', () => {
  it('trocar a bitola longitudinal: o estribo acompanha (passo ≤ 12φ) e a verificação do estribo passa', () => {
    const results = analyze(project)
    useStore.setState({ results, analysisStatus: 'done' })
    const cd = results.columnDesign.find((c) => c.barsN > 0 && c.barsPhi > 0.01)!
    st().setColumnRebarOverride({ columnId: cd.columnId, n: cd.barsN + 2, phi: 0.01 })
    const det = st().results!.detailing.columns.find((c) => c.columnId === cd.columnId)!
    expect(det.barsPhi).toBe(0.01)
    expect(det.stirrupSpacing).toBeCloseTo(0.12, 9)
    const ck = st().results!.detailing.checks!.columns.find((c) => c.columnId === cd.columnId)!
    expect(ck.items.find((i) => i.id === 'st-s')!.ok).toBe(true)
    expect(ck.items.find((i) => i.id === 'st-phi')!.ok).toBe(true)
    expect(st().analysisStatus).toBe('done')
  })
})
