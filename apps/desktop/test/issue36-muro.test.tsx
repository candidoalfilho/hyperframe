import { beforeEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  RETAINING_DEFAULTS,
  analyze,
  createSampleProject,
  designRetainingWallOf,
  retainingWallLevelIds,
  retainingWallPlan,
  type Project,
  type RetainingWall,
} from '@hyperframe/engine'
import { useStore } from '../src/store'
import { hitTest, marqueeHits, type HitContext } from '../src/editor2d/hittest'
import RetainingWallsLayer from '../src/editor2d/layers/RetainingWallsLayer'
import { buildBoxes } from '../src/viewer3d/buildGeometry'
import { elementBounds, moveInProject } from '../src/store/align'
import {
  STATUS_LABEL,
  levelOfWall,
  retainingAutoBase,
  retainingChecks,
  retainingFileBase,
  retainingPresize,
  retainingSections,
} from '../src/panels/RetainingWall'

/** issue #36 — muro de arrimo: ferramenta, seleção, mover, painel, 3D */

let project: Project
beforeEach(() => {
  project = createSampleProject()
  useStore.setState({ project, results: null, analysisStatus: 'idle', dirty: false, selection: null, multi: [] })
  useStore.temporal.getState().clear()
})
const st = () => useStore.getState()
const walls = () => st().project.retainingWalls ?? []
const PATH = [
  { x: -6, y: -4 },
  { x: 4, y: -4 },
]
const ctxOf = (over: Partial<HitContext> = {}): HitContext => ({
  columns: [],
  beams: [],
  slabs: [],
  wallLoads: [],
  loadRegions: [],
  retainingWalls: walls(),
  showLoads: true,
  showSlabs: true,
  k: 40,
  ...over,
})

describe('lançar o muro', () => {
  it('nome MA1, MA2…, valores padrão, nasce no piso de baixo, selecionado e num passo de desfazer', () => {
    st().addRetainingWallPath(PATH)
    st().addRetainingWallPath([{ x: 0, y: 10 }, { x: 0, y: 16 }])
    expect(walls().map((w) => w.name)).toEqual(['MA1', 'MA2'])
    // a planta do nível ativo mostra o pé-direito abaixo dele: o muro nasce no piso de baixo
    const sorted = [...st().project.levels].sort((a, b) => a.elevation - b.elevation)
    const li = sorted.findIndex((l) => l.id === st().activeLevelId)
    expect(li).toBeGreaterThan(0)
    expect(walls()[0]).toMatchObject({ ...RETAINING_DEFAULTS, soilSide: 'left', elevation: sorted[li - 1].elevation, path: PATH })
    expect(retainingWallLevelIds(st().project, walls()[0])).toContain(st().activeLevelId)

    expect(st().selection).toEqual({ kind: 'retainingWall', id: walls()[1].id })
    expect(st().dirty).toBe(true)
    useStore.temporal.getState().undo()
    expect(walls()).toHaveLength(1)
  })
  it('no nível mais baixo o muro nasce nele mesmo e aparece na planta dele', () => {
    const sorted = [...st().project.levels].sort((a, b) => a.elevation - b.elevation)
    st().setActiveLevel(sorted[0].id)
    st().addRetainingWallPath(PATH)
    expect(walls()[0].elevation).toBe(sorted[0].elevation)
    expect(retainingWallLevelIds(st().project, walls()[0])).toEqual([sorted[0].id, sorted[1].id])
  })
  it('traçado com menos de 2 pontos não cria nada', () => {
    st().addRetainingWallPath([{ x: 0, y: 0 }])
    expect(walls()).toEqual([])
  })
  it('muro novo com os padrões passa em todas as verificações', () => {
    st().addRetainingWallPath(PATH)
    expect(designRetainingWallOf(st().project, walls()[0]).status).toBe('ok')
  })
})

describe('o muro é isolado: não derruba a análise do edifício', () => {
  it('criar, editar, mover e excluir mantêm os resultados e atualizam a lista de muros neles', () => {
    const results = analyze(project)
    useStore.setState({ results, analysisStatus: 'done' })
    st().addRetainingWallPath(PATH)
    expect(st().results).not.toBeNull()
    expect(st().results!.retainingWalls).toHaveLength(1)
    const id = walls()[0].id
    st().updateRetainingWall(id, { height: 3.2 })
    expect(st().results!.retainingWalls![0].input.hStem).toBe(3.2)
    expect(st().moveElements([{ kind: 'retainingWall', id }], { x: 1, y: 2 })).toBe('ok')
    expect(st().results).not.toBeNull()
    expect(walls()[0].path[0]).toEqual({ x: -5, y: -2 })
    st().deleteElement({ kind: 'retainingWall', id })
    expect(walls()).toEqual([])
    expect(st().results!.retainingWalls).toEqual([])
    expect(st().results!.model).toBe(results.model)
  })
  it('editar um pilar continua invalidando a análise', () => {
    useStore.setState({ results: analyze(project), analysisStatus: 'done' })
    st().addRetainingWallPath(PATH)
    st().moveElements([{ kind: 'column', id: project.columns[0].id }], { x: 0.5, y: 0 })
    expect(st().results).toBeNull()
  })
  it('excluir em grupo: só muros mantém a análise; muro + viga invalida', () => {
    useStore.setState({ results: analyze(project), analysisStatus: 'done' })
    st().addRetainingWallPath(PATH)
    st().addRetainingWallPath([{ x: 0, y: 10 }, { x: 0, y: 16 }])
    const [a, b] = walls()
    st().deleteElements([{ kind: 'retainingWall', id: a.id }])
    expect(walls().map((w) => w.id)).toEqual([b.id])
    expect(st().results).not.toBeNull()
    expect(st().results!.retainingWalls!.map((r) => r.wallId)).toEqual([b.id])
    const beam = st().project.plans[0].beams[0]
    st().deleteElements([{ kind: 'retainingWall', id: b.id }, { kind: 'beam', id: beam.id }])
    expect(walls()).toEqual([])
    expect(st().results).toBeNull()
  })
  it('Selecionar tudo inclui os muros', () => {
    st().addRetainingWallPath(PATH)
    st().selectAll()
    expect(st().multi.some((r) => r.kind === 'retainingWall')).toBe(true)
  })
})

describe('planta: projeção, clique e janela', () => {
  const wall = (over: Partial<RetainingWall> = {}): RetainingWall => ({
    id: 'w',
    name: 'MA1',
    path: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ],
    soilSide: 'left',
    elevation: 0,
    ...RETAINING_DEFAULTS,
    ...over,
  })
  it('terrapleno à esquerda do traçado: talão para +y, ponta para −y', () => {
    const [sg] = retainingWallPlan(wall())
    expect(sg.n).toEqual({ x: -0, y: 1 })
    // base 2,40 = ponta 0,40 + fuste 0,25 + talão 1,75, a partir do eixo do fuste
    expect(sg.baseOff[0]).toBeCloseTo(-0.525, 9)
    expect(sg.baseOff[1]).toBeCloseTo(1.875, 9)
    expect(Math.min(...sg.base.map((p) => p.y))).toBeCloseTo(-0.525, 9)
    expect(Math.max(...sg.base.map((p) => p.y))).toBeCloseTo(1.875, 9)
    const [inv] = retainingWallPlan(wall({ soilSide: 'right' }))
    expect(Math.min(...inv.base.map((p) => p.y))).toBeCloseTo(-1.875, 9)
  })
  it('dente: sob o fuste por padrão, ou na posição informada', () => {
    const [a] = retainingWallPlan(wall({ key: { depth: 0.4, width: 0.3 } }))
    expect(a.keyOff![0]).toBeCloseTo(-0.125, 9)
    expect(a.keyOff![1]).toBeCloseTo(0.175, 9)
    const [b] = retainingWallPlan(wall({ key: { depth: 0.4, width: 0.3, x: 0 } }))
    expect(b.keyOff![0]).toBeCloseTo(-0.525, 9)
  })
  it('clique em qualquer ponto da base pega o muro; fora dela não', () => {
    const ctx = ctxOf({ retainingWalls: [wall()] })
    expect(hitTest({ x: 5, y: 0 }, ctx)).toEqual({ kind: 'retainingWall', id: 'w' })
    expect(hitTest({ x: 5, y: 1.7 }, ctx)).toEqual({ kind: 'retainingWall', id: 'w' })
    expect(hitTest({ x: 5, y: -0.5 }, ctx)).toEqual({ kind: 'retainingWall', id: 'w' })
    expect(hitTest({ x: 5, y: 2 }, ctx)).toBeNull()
    expect(hitTest({ x: 5, y: -0.6 }, ctx)).toBeNull()
    expect(hitTest({ x: 10.2, y: 0 }, ctx)).toBeNull()
  })
  it('viga sobre o muro tem prioridade; a laje fica por baixo', () => {
    const plan = project.plans[0]
    const beam = plan.beams[0]
    const p = { x: (beam.path[0].x + beam.path[1].x) / 2, y: (beam.path[0].y + beam.path[1].y) / 2 }
    const over = wall({ path: [beam.path[0], beam.path[1]] })
    const ctx = ctxOf({ beams: plan.beams, slabs: plan.slabs, retainingWalls: [over] })
    expect(hitTest(p, ctx)?.kind).toBe('beam')
    const [sg] = retainingWallPlan(over)
    const q = { x: p.x + sg.n.x * 1.2, y: p.y + sg.n.y * 1.2 }
    expect(hitTest(q, { ...ctx, beams: [] })).toEqual({ kind: 'retainingWall', id: 'w' })
  })
  it('janela: inteira só com a base toda dentro; tocando pega se a janela cruza', () => {
    const ctx = ctxOf({ retainingWalls: [wall()] })
    const all = { x0: -1, y0: -1, x1: 11, y1: 3 }
    const part = { x0: 4, y0: -1, x1: 6, y1: 3 }
    expect(marqueeHits(all, false, ctx)).toEqual([{ kind: 'retainingWall', id: 'w' }])
    expect(marqueeHits(part, false, ctx)).toEqual([])
    expect(marqueeHits(part, true, ctx)).toEqual([{ kind: 'retainingWall', id: 'w' }])
  })
  it('mover leva só o muro selecionado; limites pelo traçado', () => {
    const p: Project = { ...project, retainingWalls: [wall(), wall({ id: 'z', name: 'MA2' })] }
    const moved = moveInProject(p, [{ kind: 'retainingWall', id: 'w' }], { x: 2, y: -1 }) as Project
    expect(moved.retainingWalls![0].path).toEqual([
      { x: 2, y: -1 },
      { x: 12, y: -1 },
    ])
    expect(moved.retainingWalls![1].path).toEqual(p.retainingWalls![1].path)
    expect(moved.columns).toEqual(p.columns)
    expect(elementBounds(moved, { kind: 'retainingWall', id: 'w' })).toEqual({ minX: 2, maxX: 12, minY: -1, maxY: -1 })
    expect(elementBounds(moved, { kind: 'retainingWall', id: 'nao' })).toBeNull()
  })
  it('camada da planta: base tracejada, fuste cheio, terreno e nome; seleção muda a cor', () => {
    const html = renderToStaticMarkup(
      <svg>
        <RetainingWallsLayer walls={[wall({ key: { depth: 0.4, width: 0.3 } })]} k={40} showNames selectedIds={[]} hoveredId={null} />
      </svg>,
    )
    expect(html.match(/<polygon/g)).toHaveLength(3)
    expect(html).toContain('stroke-dasharray="6 4"')
    expect(html).toContain('>MA1<')
    expect(html).toMatch(/<path d="M[^"]+" stroke="#c98a4b"/)
    const sel = renderToStaticMarkup(
      <svg>
        <RetainingWallsLayer walls={[wall()]} k={40} showNames={false} selectedIds={['w']} hoveredId={null} />
      </svg>,
    )
    expect(sel).toContain('var(--sel)')
    expect(sel).not.toContain('>MA1<')
  })
})

describe('3D', () => {
  it('fuste, base e dente por trecho, nas cotas certas', () => {
    st().addRetainingWallPath(PATH)
    const id = walls()[0].id
    st().updateRetainingWall(id, { elevation: 1, key: { depth: 0.4, width: 0.3 } })
    const boxes = buildBoxes(st().project).filter((b) => b.kind === 'retainingWall')
    expect(boxes.map((b) => b.key)).toEqual([`rw:${id}:0:fuste`, `rw:${id}:0:base`, `rw:${id}:0:dente`])
    const [stem, base, key] = boxes
    expect(stem.size).toEqual([10, 2.5, 0.25])
    expect(stem.position[1]).toBeCloseTo(1 + 1.25, 9)
    expect(base.size[0]).toBe(10)
    expect(base.size[1]).toBe(0.3)
    expect(base.size[2]).toBeCloseTo(2.4, 9)
    expect(base.position[1]).toBeCloseTo(1 - 0.15, 9)
    // base deslocada p/ o terrapleno (+y do mundo = −z do three): (1,875 − 0,525)/2 = 0,675
    expect(base.position[2]).toBeCloseTo(-(-4 + 0.675), 9)
    expect(key.position[1]).toBeCloseTo(1 - 0.3 - 0.2, 9)
    expect(boxes.every((b) => b.id === id)).toBe(true)
  })
  it('traçado em L vira dois trechos', () => {
    st().addRetainingWallPath([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }])
    expect(buildBoxes(st().project).filter((b) => b.kind === 'retainingWall')).toHaveLength(4)
  })
})

describe('painel do muro', () => {
  const wallOf = (over: Partial<RetainingWall> = {}): RetainingWall => ({
    id: 'w',
    name: 'MA1',
    path: PATH,
    soilSide: 'left',
    elevation: 0,
    ...RETAINING_DEFAULTS,
    ...over,
  })
  it('verificações com o tom de cada uma', () => {
    const ok = retainingChecks(designRetainingWallOf(project, wallOf()))
    expect(ok.map((c) => c.name)).toEqual(['Tombamento', 'Deslizamento', 'Tensão máxima na base', 'Base comprimida'])
    expect(ok.every((c) => c.tone === 'ok')).toBe(true)
    const bad = retainingChecks(designRetainingWallOf(project, wallOf({ baseB: 1.2, toe: 0.2 })))
    expect(bad.some((c) => c.tone === 'err')).toBe(true)
    expect(STATUS_LABEL.falha).toBe('Não atende')
  })
  it('seções: fuste, talão e ponta; o dente entra quando existe', () => {
    expect(retainingSections(designRetainingWallOf(project, wallOf())).map((s) => s.name)).toEqual([
      'Fuste (pé)',
      'Talão',
      'Ponta',
    ])
    const k = designRetainingWallOf(project, wallOf({ key: { depth: 0.4, width: 0.3 }, passive: 'dente' }))
    expect(retainingSections(k).map((s) => s.name)).toContain('Dente')
  })
  it('“Dimensionar base” conserta um muro curto demais', () => {
    const short = wallOf({ baseB: 1.2, toe: 0.2 })
    expect(designRetainingWallOf(project, short).status).toBe('falha')
    const patch = retainingAutoBase(project, short)!
    expect(patch.baseB).toBeGreaterThan(1.2)
    const fixed = designRetainingWallOf(project, { ...short, ...patch })
    expect(fixed.design.fsOverturn).toBeGreaterThanOrEqual(2)
    expect(fixed.design.fsSliding).toBeGreaterThanOrEqual(1.5)
    expect(fixed.design.insideKern).toBe(true)
  })
  it('sem solução: devolve null (solo ruim demais)', () => {
    expect(retainingAutoBase(project, wallOf({ height: 6, sigmaAdm: 30, phiDeg: 20 }))).toBeNull()
  })
  it('“Pré-dimensionar”: muro de 4 m sai com espessuras maiores e estável', () => {
    const tall = wallOf({ height: 4 })
    const patch = retainingPresize(project, tall)
    expect(patch.stemT).toBeGreaterThan(RETAINING_DEFAULTS.stemT)
    expect(patch.baseH).toBeGreaterThanOrEqual(0.4)
    expect(designRetainingWallOf(project, { ...tall, ...patch }).status).not.toBe('falha')
  })
  it('nome de arquivo e nível em que o muro aparece', () => {
    expect(retainingFileBase({ ...project, name: 'Ed. Aurora / Bloco A' }, { name: 'MA1' })).toBe(
      'Ed Aurora  Bloco A — muro MA1',
    )
    const sorted = [...project.levels].sort((a, b) => a.elevation - b.elevation)
    const p: Project = { ...project, retainingWalls: [wallOf({ elevation: sorted[0].elevation })] }
    expect(levelOfWall(p, 'w')).toBe(sorted[0].id)
    // muro no 2º pé-direito: aparece só na planta do nível de cima dele
    const up: Project = { ...project, retainingWalls: [wallOf({ elevation: sorted[1].elevation + 0.3 })] }
    expect(levelOfWall(up, 'w')).toBe(sorted[2].id)
    // muro abaixo de todos os níveis: nível mais baixo; acima de todos: o mais alto
    const deep: Project = { ...project, retainingWalls: [wallOf({ elevation: sorted[0].elevation - 20 })] }
    expect(levelOfWall(deep, 'w')).toBe(sorted[0].id)
    const high: Project = { ...project, retainingWalls: [wallOf({ elevation: sorted[sorted.length - 1].elevation + 5 })] }
    expect(levelOfWall(high, 'w')).toBe(sorted[sorted.length - 1].id)
    expect(levelOfWall(p, 'nao')).toBeNull()
  })
})
