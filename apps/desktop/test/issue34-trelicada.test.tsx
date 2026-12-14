import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  LATTICE_DEFAULTS,
  REBAR_CATEGORIES,
  REBAR_OUTLINE_CATEGORIES,
  analyze,
  buildRebar3D,
  createSampleProject,
  latticeRibbed,
  type Project,
} from '@hyperframe/engine'
import { LatticeSteelListView, latticePlanLists } from '../src/panels/LatticeSteelList'
import { REBAR_COLOR, filterRebar, rebarSegments } from '../src/viewer3d/rebarGeometry'
import { rebarElementLabel, rebarSpecLabel } from '../src/viewer3d/RebarCard'
import { useStore } from '../src/store'

/** issue #34 — lajes treliçadas: armaduras por função no painel e na vista 3D */

function sample(): Project {
  const p = createSampleProject()
  for (const pl of p.plans) {
    pl.slabs = pl.slabs.map((s, i) => {
      const { ribbed, thickness } = latticeRibbed({ ...LATTICE_DEFAULTS, continuous: i % 2 === 0 }, 0.04, i < 3 ? 'x' : 'y')
      return { ...s, ribbed, thickness }
    })
  }
  return p
}
const project = sample()
const results = analyze(project)

describe('lista de armaduras por função', () => {
  const lists = latticePlanLists(project, results)

  it('uma lista por planta de forma, com os pavimentos que a repetem', () => {
    expect(lists.length).toBe(project.plans.length)
    expect(lists[0].layouts.length).toBe(6)
    expect(lists[0].levels.length).toBe(project.levels.filter((l) => l.planId === project.plans[0].id).length)
  })

  it('mostra função, direção, armadura e posição na seção de cada linha', () => {
    const html = renderToStaticMarkup(<LatticeSteelListView lists={lists} />)
    expect(html).toContain('Lajes treliçadas — armaduras por função')
    expect(html).toContain('Armação treliçada TR 12645')
    expect(html).toContain('Positiva adicional')
    expect(html).toContain('Negativa de borda — apoio inicial')
    expect(html).toContain('Distribuição — tela Q-61')
    expect(html).toContain('Nervura de travamento — inferior')
    expect(html).toContain('longitudinal')
    expect(html).toContain('transversal')
    expect(html).toContain('duas direções')
    expect(html).toContain('meio da capa')
    expect(html).toContain('sapata da vigota')
    // bitola com Ø e vírgula decimal
    expect(html).toContain('Ø 6,3 c/ 20')
    // apoio comum: a negativa está no vizinho
    expect(html).toContain('está na L1: a barra cavalga o apoio comum')
    expect(html).toContain('kg/m²')
  })

  it('projeto sem treliçada: nada a mostrar', () => {
    const p0 = createSampleProject()
    expect(latticePlanLists(p0, analyze(p0))).toEqual([])
    expect(renderToStaticMarkup(<LatticeSteelListView lists={[]} />)).toBe('')
  })
})

describe('armaduras da laje na vista 3D', () => {
  const groups = buildRebar3D(project, results, { levels: [1] })
  const slabs = groups.filter((g) => g.elementKind === 'slab')

  it('toda categoria tem cor e chave no filtro do store', () => {
    for (const c of REBAR_CATEGORIES) {
      expect(REBAR_COLOR[c.id]).toMatch(/^#[0-9a-f]{6}$/)
      expect(useStore.getState().d3.rebarCats[c.id]).toBe(true)
    }
    // nenhuma cor repetida, nem entre laje e viga/pilar (as negativas se cruzam no apoio)
    const cores = REBAR_CATEGORIES.map((c) => REBAR_COLOR[c.id])
    expect(new Set(cores).size).toBe(cores.length)
  })

  it('filtro por categoria e por laje', () => {
    const cats = { ...useStore.getState().d3.rebarCats }
    expect(filterRebar(groups, { cats, element: null }).length).toBe(groups.length)
    const semTela = filterRebar(groups, { cats: { ...cats, 'laje-distribuicao': false }, element: null })
    expect(semTela.some((g) => g.category === 'laje-distribuicao')).toBe(false)
    const id = slabs[0].elementId
    const so = filterRebar(groups, { cats, element: { kind: 'slab', id } })
    expect(so.length).toBeGreaterThan(4)
    expect(so.every((g) => g.elementKind === 'slab' && g.elementId === id)).toBe(true)
  })

  it('segmentos: as diagonais viram muitos trechos; o contorno fica fora da escolha', () => {
    const diag = slabs.find((g) => g.id.endsWith(':tdiag'))!
    const seg = rebarSegments([diag])
    // 11 vigotas × 2 sinusoides × 40 meios passos (vão de 4 m)
    expect(seg.count).toBe(11 * 2 * 40)
    const pick = rebarSegments(slabs, (g) => !REBAR_OUTLINE_CATEGORIES.includes(g.category))
    expect(pick.count).toBeLessThan(rebarSegments(slabs).count)
  })

  it('cartão da barra: laje treliçada, e contorno sem bitola', () => {
    const neg = slabs.find((g) => g.category === 'laje-negativa')!
    expect(rebarElementLabel(neg)).toBe(`Laje treliçada ${neg.elementName}`)
    expect(rebarSpecLabel(neg)).toMatch(/^\d+ Ø 6,3 · C = \d+ cm$/)
    const vig = slabs.find((g) => g.category === 'laje-vigota')!
    expect(rebarSpecLabel(vig)).toBe('11 peças · C = 400 cm')
  })
})
