import { describe, expect, it } from 'vitest'
import { analyze, createSampleProject, type Beam, type Column, type Grid, type Project } from '@hyperframe/engine'
import {
  beamTempDims,
  columnTempDims,
  parseTempDim,
  straightDir,
  tempDimText,
  type TempDim,
} from '../src/editor2d/tempDims'
import { tempDimLabel, tempDimLabelPos } from '../src/editor2d/layers/TempDimsLayer'
import { applyTempDim, lengthEditSide, shiftPointsInProject } from '../src/store/tempDimEdit'
import { readTempDims, useStore } from '../src/store'

/** issue #44 — cotas temporárias editáveis na planta */

const grid: Grid = {
  xAxes: [
    { id: 'xa', label: 'A', pos: 0 },
    { id: 'xb', label: 'B', pos: 4 },
    { id: 'xc', label: 'C', pos: 9 },
  ],
  yAxes: [
    { id: 'y1', label: '1', pos: 0 },
    { id: 'y2', label: '2', pos: 5 },
  ],
}
/** pilar 20×40 (bw×h); rotação 0 = h ao longo de X */
const col = (id: string, x: number, y: number, rot: Column['rotationDeg'] = 0): Column => ({
  id,
  name: id.toUpperCase(),
  pos: { x, y },
  section: { bw: 0.2, h: 0.4 },
  rotationDeg: rot,
  baseLevelId: 'l0',
  topLevelId: 'l1',
})
const beam = (id: string, path: [number, number][], bw = 0.2, offset?: number): Beam => ({
  id,
  name: id.toUpperCase(),
  path: path.map(([x, y]) => ({ x, y })),
  section: { bw, h: 0.5 },
  ...(offset !== undefined ? { offset } : {}),
})
const get = (dims: TempDim[], id: string) => dims.find((d) => d.id === id)!

describe('pilar: distância até a referência mais próxima de cada lado', () => {
  // P1 fora dos eixos, em (1,5; 2,0); P2 na mesma faixa, em (3,0; 2,1)
  const p1 = col('p1', 1.5, 2)
  const p2 = col('p2', 3, 2.1)
  const longe = col('p3', 2.5, 4.5) // fora da faixa horizontal e da vertical de P1
  const cols = [p1, p2, longe]

  it('entre eixos e centros', () => {
    const d = columnTempDims(p1, cols, grid, 'centro')
    expect(get(d, 'x-').value).toBeCloseTo(1.5, 9) // eixo A
    expect(get(d, 'x-').title).toBe('até o eixo A')
    expect(get(d, 'x+').value).toBeCloseTo(1.5, 9) // centro do P2 (3,0), antes do eixo B (4,0)
    expect(get(d, 'x+').title).toBe('até o centro do P2')
    expect(get(d, 'y-').value).toBeCloseTo(2, 9) // eixo 1
    expect(get(d, 'y+').value).toBeCloseTo(3, 9) // eixo 2 (o P3 não está na faixa)
    expect(get(d, 'y+').title).toBe('até o eixo 2')
    // a linha sai do centro e vai até a referência
    expect(get(d, 'x+').a).toEqual({ x: 1.5, y: 2 })
    expect(get(d, 'x+').b).toEqual({ x: 3, y: 2 })
    expect(get(d, 'x+').edit).toEqual({ type: 'move', dir: { x: 1, y: 0 } })
  })

  it('entre faces: desconta meia seção de cada pilar', () => {
    const d = columnTempDims(p1, cols, grid, 'face')
    // face esquerda em 1,30 até o eixo A
    expect(get(d, 'x-').value).toBeCloseTo(1.3, 9)
    // face direita 1,70 até a face esquerda do P2 (2,80)
    expect(get(d, 'x+').value).toBeCloseTo(1.1, 9)
    expect(get(d, 'x+').title).toBe('até a face do P2')
    // face de baixo 1,90 até o eixo 1; face de cima 2,10 até o eixo 2
    expect(get(d, 'y-').value).toBeCloseTo(1.9, 9)
    expect(get(d, 'y+').value).toBeCloseTo(2.9, 9)
  })

  it('pilar sobre o eixo: mede até o eixo SEGUINTE, não até o que passa por ele', () => {
    const d = columnTempDims(col('p', 4, 0), [], grid, 'centro')
    expect(get(d, 'x-').value).toBeCloseTo(4, 9) // A
    expect(get(d, 'x+').value).toBeCloseTo(5, 9) // C
    expect(get(d, 'y+').value).toBeCloseTo(5, 9) // 2
    expect(d.some((x) => x.id === 'y-')).toBe(false) // nada abaixo do eixo 1
  })

  it('seção: a rotação troca qual lado é h e qual é bw', () => {
    const d0 = columnTempDims(col('p', 1, 1, 0), [], grid, 'centro')
    expect(get(d0, 'sec-x').value).toBeCloseTo(0.4, 9)
    expect(get(d0, 'sec-x').edit).toEqual({ type: 'column-section', key: 'h' })
    expect(get(d0, 'sec-y').value).toBeCloseTo(0.2, 9)
    expect(get(d0, 'sec-y').edit).toEqual({ type: 'column-section', key: 'bw' })
    expect(get(d0, 'sec-x').unit).toBe('cm')
    const d90 = columnTempDims(col('p', 1, 1, 90), [], grid, 'centro')
    expect(get(d90, 'sec-x').value).toBeCloseTo(0.2, 9)
    expect(get(d90, 'sec-x').edit).toEqual({ type: 'column-section', key: 'bw' })
    expect(get(d90, 'sec-y').edit).toEqual({ type: 'column-section', key: 'h' })
  })

  it('circular mostra o diâmetro; em L e na prévia de inserção não há cota de seção', () => {
    const circ = { ...col('p', 1, 1), section: { shape: 'circle' as const, d: 0.5 } }
    const d = columnTempDims(circ, [], grid, 'face')
    expect(get(d, 'sec-d').value).toBe(0.5)
    expect(get(d, 'x-').value).toBeCloseTo(0.75, 9)
    const L = { ...col('p', 1, 1), section: { shape: 'L' as const, b: 0.6, h: 0.6, tb: 0.2, th: 0.2 } }
    expect(columnTempDims(L, [], grid, 'centro').some((x) => x.id.startsWith('sec'))).toBe(false)
    expect(columnTempDims(col('p', 1, 1), [], grid, 'centro', { section: false }).map((x) => x.id)).toEqual([
      'x-',
      'x+',
      'y-',
      'y+',
    ])
  })
})

describe('viga: comprimento, largura e posição', () => {
  // V1 horizontal em y = 2, de x = 0 a 4; V2 paralela em y = 3,5; V3 perpendicular
  const v1 = beam('v1', [[0, 2], [4, 2]])
  const v2 = beam('v2', [[1, 3.5], [6, 3.5]], 0.14)
  const v3 = beam('v3', [[2, 0], [2, 5]])
  const fora = beam('v4', [[5, 2.6], [8, 2.6]]) // paralela, mas não corre ao lado
  const plan = { beams: [v1, v2, v3, fora] }

  it('comprimento por trecho e largura', () => {
    const d = beamTempDims(v1, plan, grid, 'centro')
    expect(get(d, 'len:0').value).toBeCloseTo(4, 9)
    expect(get(d, 'len:0').title).toBe('comprimento')
    expect(get(d, 'len:0').edit).toEqual({ type: 'beam-length', seg: 0 })
    expect(get(d, 'bw').value).toBe(0.2)
    expect(get(d, 'bw').unit).toBe('cm')
    // atravessa a viga a 1/4 do vão
    expect(get(d, 'bw').a).toEqual({ x: 1, y: 1.9 })
    expect(get(d, 'bw').b).toEqual({ x: 1, y: 2.1 })
    const quebrada = beam('q', [[0, 0], [3, 0], [3, 2]])
    const dq = beamTempDims(quebrada, { beams: [quebrada] }, grid, 'centro')
    expect(dq.filter((x) => x.id.startsWith('len')).map((x) => x.value)).toEqual([3, 2])
    expect(get(dq, 'len:1').title).toBe('comprimento do trecho 2')
    // viga quebrada não tem "um lado": sem cotas de posição
    expect(dq.some((x) => x.id.startsWith('side'))).toBe(false)
    expect(straightDir(quebrada.path)).toBeNull()
  })

  it('posição entre eixos: eixo de baixo e a viga paralela de cima', () => {
    const d = beamTempDims(v1, plan, grid, 'centro')
    // normal à esquerda do traçado (+y): lado + = para cima
    expect(get(d, 'side+').value).toBeCloseTo(1.5, 9) // V2 em 3,5 (antes do eixo 2 em 5)
    expect(get(d, 'side+').title).toBe('até a linha da V2')
    expect(get(d, 'side-').value).toBeCloseTo(2, 9) // eixo 1
    expect(get(d, 'side-').title).toBe('até o eixo 1')
    expect(get(d, 'side+').a).toEqual({ x: 2, y: 2 })
    expect(get(d, 'side+').b).toEqual({ x: 2, y: 3.5 })
    expect(get(d, 'side+').edit).toEqual({ type: 'move', dir: { x: 0, y: 1 } })
    expect(get(d, 'side-').edit).toEqual({ type: 'move', dir: { x: 0, y: -1 } })
  })

  it('posição entre faces: desconta meia largura de cada viga', () => {
    const d = beamTempDims(v1, plan, grid, 'face')
    // face de cima 2,10 até a face de baixo da V2 (3,5 − 0,07)
    expect(get(d, 'side+').value).toBeCloseTo(1.33, 9)
    expect(get(d, 'side+').title).toBe('até a face da V2')
    // face de baixo 1,90 até o eixo 1
    expect(get(d, 'side-').value).toBeCloseTo(1.9, 9)
  })

  it('viga deslocada do traçado (alinhada à face do pilar): a face leva o deslocamento', () => {
    const vo = beam('vo', [[0, 2], [4, 2]], 0.2, 0.1) // eixo da seção em y = 2,10
    const d = beamTempDims(vo, { beams: [vo, v2] }, grid, 'face')
    expect(get(d, 'side+').value).toBeCloseTo(3.43 - 2.2, 9)
    expect(get(d, 'side-').value).toBeCloseTo(2.0, 9)
    // entre eixos vale a linha de lançamento
    expect(get(beamTempDims(vo, { beams: [vo, v2] }, grid, 'centro'), 'side+').value).toBeCloseTo(1.5, 9)
  })

  it('viga inclinada: sem eixos paralelos, só vigas paralelas', () => {
    const a = beam('a', [[0, 0], [3, 4]])
    const b = beam('b', [[5, 0], [8, 4]]) // paralela, 4 m à direita em planta
    const d = beamTempDims(a, { beams: [a, b] }, grid, 'centro')
    expect(get(d, 'len:0').value).toBeCloseTo(5, 9)
    // distância perpendicular entre as retas: 5·(4/5) = 4
    expect(get(d, 'side-').value).toBeCloseTo(4, 9)
    expect(d.some((x) => x.id === 'side+')).toBe(false)
  })
})

describe('texto e digitação', () => {
  it('m com 2 casas (3 quando faz falta), cm sem zero à toa, vírgula decimal', () => {
    expect(tempDimText(4, 'm')).toBe('4,00')
    expect(tempDimText(3.875, 'm')).toBe('3,875')
    expect(tempDimText(1.3000000001, 'm')).toBe('1,30')
    expect(tempDimText(0.2, 'cm')).toBe('20')
    expect(tempDimText(0.125, 'cm')).toBe('12,5')
  })

  it('aceita vírgula ou ponto; recusa texto, zero e negativo', () => {
    expect(parseTempDim('2,5', 'm')).toBe(2.5)
    expect(parseTempDim(' 2.5 ', 'm')).toBe(2.5)
    expect(parseTempDim('25', 'cm')).toBe(0.25)
    expect(parseTempDim('12,5', 'cm')).toBeCloseTo(0.125, 12)
    expect(parseTempDim(',5', 'm')).toBe(0.5)
    for (const t of ['', 'abc', '0', '-2', '2,5,1', '1e3']) expect(parseTempDim(t, 'm')).toBeNull()
  })

  it('etiqueta no meio da cota; na cota curta (largura da viga) vai para o lado', () => {
    const d: TempDim = { id: 'x+', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, value: 4, unit: 'm', title: '', edit: { type: 'move', dir: { x: 1, y: 0 } } }
    expect(tempDimLabelPos(d, 50)).toEqual({ x: 100, y: -0 })
    // afastada 16 px para cima (y de tela diminui)
    expect(tempDimLabelPos({ ...d, normal: { x: 0, y: 1 }, offsetPx: 16 }, 50)).toEqual({ x: 100, y: -16 })
    const curta = tempDimLabelPos({ ...d, b: { x: 0.2, y: 0 } }, 50)
    expect(curta.x).toBeGreaterThan(0.2 * 50 + 10)
  })

  it('pilar pequeno na tela: as etiquetas das duas cotas de seção não se cobrem', () => {
    // 25×60 a 32 px/m = 8 × 19 px; cada etiqueta tem ~43 × 18 px
    const c = { ...col('p', 4, 0), section: { bw: 0.25, h: 0.6 }, rotationDeg: 90 as const }
    const dims = columnTempDims(c, [], grid, 'centro')
    const k = 32
    const box = (id: string) => {
      const dd = get(dims, id)
      const pos = tempDimLabelPos(dd, k)
      const w = tempDimLabel(dd).length * 6.6 + 10
      return { x0: pos.x - w / 2, x1: pos.x + w / 2, y0: pos.y - 9, y1: pos.y + 9 }
    }
    const a = box('sec-x')
    const b = box('sec-y')
    const overlap = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
    expect(overlap).toBe(false)
    // e ficam fora do pilar: a de cima acima da face, a da direita além da face
    expect(a.y1).toBeLessThan(-0.3 * k)
    expect(b.x0).toBeGreaterThan((4 + 0.125) * k)
    // nenhuma das duas fica sobre as linhas das cotas de posição, que passam
    // pelo centro do pilar (x = 4 na vertical; y = 0 na horizontal)
    expect(a.x1).toBeLessThan(4 * k)
    expect(b.y0).toBeGreaterThan(0)
  })
})

describe('aplicar o valor digitado', () => {
  const base = (): Project => {
    const p = createSampleProject()
    return p
  }

  it('pilar: a referência fica parada e o pilar anda a diferença, levando as vigas', () => {
    const p = base()
    const plan = p.plans[0]
    const c = p.columns[0]
    const dims = columnTempDims(c, p.columns, p.grid, 'centro')
    const d = get(dims, 'x+')
    const antes = plan.beams.filter((b) => b.path.some((q) => Math.hypot(q.x - c.pos.x, q.y - c.pos.y) < 0.02)).length
    expect(antes).toBeGreaterThan(0)
    const r = applyTempDim(p, plan.id, { kind: 'column', id: c.id }, d, d.value - 0.5) as Project
    const c2 = r.columns.find((x) => x.id === c.id)!
    // 0,50 m mais perto da referência à direita
    expect(c2.pos.x).toBeCloseTo(c.pos.x + 0.5, 9)
    expect(c2.pos.y).toBe(c.pos.y)
    // a cota recalculada dá o valor digitado
    expect(get(columnTempDims(c2, r.columns, r.grid, 'centro'), 'x+').value).toBeCloseTo(d.value - 0.5, 9)
    // as vigas que chegavam no pilar continuam chegando
    const depois = r.plans[0].beams.filter((b) => b.path.some((q) => Math.hypot(q.x - c2.pos.x, q.y - c2.pos.y) < 0.02)).length
    expect(depois).toBe(antes)
    // o original não foi tocado
    expect(p.columns[0].pos).toEqual(c.pos)
  })

  it('pilar: valor igual, inválido, e posição já ocupada', () => {
    const p = base()
    const c = p.columns[0]
    const d = get(columnTempDims(c, p.columns, p.grid, 'centro'), 'x+')
    expect(applyTempDim(p, p.plans[0].id, { kind: 'column', id: c.id }, d, d.value)).toBe('same')
    expect(applyTempDim(p, p.plans[0].id, { kind: 'column', id: c.id }, d, 0)).toBe('invalid')
    expect(applyTempDim(p, p.plans[0].id, { kind: 'column', id: c.id }, d, Number.NaN)).toBe('invalid')
    // referência = centro do pilar vizinho: distância ~0 cairia em cima dele
    if (d.title.includes('centro'))
      expect(applyTempDim(p, p.plans[0].id, { kind: 'column', id: c.id }, d, 0.01)).toBe('duplicate')
  })

  it('seção do pilar e largura da viga, com limites', () => {
    const p = base()
    const c = p.columns[0]
    const sec = get(columnTempDims(c, p.columns, p.grid, 'centro'), 'sec-x')
    const r = applyTempDim(p, p.plans[0].id, { kind: 'column', id: c.id }, sec, 0.8) as Project
    const key = sec.edit.type === 'column-section' ? sec.edit.key : 'h'
    expect((r.columns[0].section as unknown as Record<string, number>)[key]).toBe(0.8)
    expect(applyTempDim(p, p.plans[0].id, { kind: 'column', id: c.id }, sec, 0.01)).toBe('invalid')
    expect(applyTempDim(p, p.plans[0].id, { kind: 'column', id: c.id }, sec, 9)).toBe('invalid')
    const b = p.plans[0].beams[0]
    const bw = get(beamTempDims(b, p.plans[0], p.grid, 'centro'), 'bw')
    const r2 = applyTempDim(p, p.plans[0].id, { kind: 'beam', id: b.id }, bw, 0.25) as Project
    expect(r2.plans[0].beams[0].section.bw).toBe(0.25)
    expect(r2.plans[0].beams[0].section.h).toBe(b.section.h)
    // as outras plantas não mudam
    expect(r2.plans.slice(1)).toEqual(p.plans.slice(1))
  })

  it('viga: mover pela cota de posição leva a viga e deixa a referência', () => {
    // V1 em y = 2 e V2 paralela em y = 3,5: "1,50 até a V2" vira 1,80
    const p = base()
    const plan = { ...p.plans[0], beams: [beam('v1', [[0, 2], [4, 2]]), beam('v2', [[0, 3.5], [4, 3.5]]), beam('v3', [[4, 2], [4, 0]])], slabs: [], loadRegions: [], wallLoads: [] }
    const q: Project = { ...p, columns: [], grid, plans: [plan, ...p.plans.slice(1)] }
    const d = get(beamTempDims(plan.beams[0], plan, grid, 'centro'), 'side+')
    expect(d.value).toBeCloseTo(1.5, 9)
    const r = applyTempDim(q, plan.id, { kind: 'beam', id: 'v1' }, d, 1.8) as Project
    // a V1 desceu 0,30 (afastou-se da V2, que ficou parada)
    expect(r.plans[0].beams[0].path).toEqual([{ x: 0, y: 1.7 }, { x: 4, y: 1.7 }])
    expect(r.plans[0].beams[1].path).toEqual(plan.beams[1].path)
    // a V3 chegava na ponta da V1: o vértice foi junto
    expect(r.plans[0].beams[2].path[0]).toEqual({ x: 4, y: 1.7 })
    expect(get(beamTempDims(r.plans[0].beams[0], r.plans[0], grid, 'centro'), 'side+').value).toBeCloseTo(1.8, 9)
    // entre faces: 1,30 (1,50 − 0,10 − 0,10) vira 1,00 ⇒ sobe 0,30
    const df = get(beamTempDims(plan.beams[0], plan, grid, 'face'), 'side+')
    expect(df.value).toBeCloseTo(1.3, 9)
    const rf = applyTempDim(q, plan.id, { kind: 'beam', id: 'v1' }, df, 1) as Project
    expect(rf.plans[0].beams[0].path[0].y).toBeCloseTo(2.3, 9)
  })

  // projeto mínimo: viga V1 de P1 (0,0) a P2 (4,0) e balanço até (5,5; 0), tudo numa polilinha
  const mini = (): Project => {
    const p = base()
    const plan = p.plans[0]
    return {
      ...p,
      columns: [col('p1', 0, 0), col('p2', 4, 0)].map((c) => ({ ...c, baseLevelId: p.columns[0].baseLevelId, topLevelId: p.columns[0].topLevelId })),
      plans: [
        {
          ...plan,
          beams: [beam('v1', [[0, 0], [4, 0], [5.5, 0]]), beam('v2', [[4, 0], [4, 3]]), beam('v3', [[5.5, 0], [5.5, 2]])],
          slabs: [],
          loadRegions: [],
          wallLoads: [],
        },
        ...p.plans.slice(1),
      ],
    }
  }

  it('comprimento do balanço: a ponta livre anda e leva o que chega nela', () => {
    const p = mini()
    const plan = p.plans[0]
    const v1 = plan.beams[0]
    expect(lengthEditSide(p, v1.path, 1)).toBe('end')
    const d = get(beamTempDims(v1, plan, p.grid, 'centro'), 'len:1')
    expect(d.value).toBeCloseTo(1.5, 9)
    const r = applyTempDim(p, plan.id, { kind: 'beam', id: 'v1' }, d, 2) as Project
    expect(r.plans[0].beams[0].path).toEqual([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 6, y: 0 }])
    // a V3 nascia na ponta do balanço: foi junto; a V2 e os pilares ficaram
    expect(r.plans[0].beams[2].path[0]).toEqual({ x: 6, y: 0 })
    expect(r.plans[0].beams[1].path).toEqual(plan.beams[1].path)
    expect(r.columns.map((c) => c.pos)).toEqual([{ x: 0, y: 0 }, { x: 4, y: 0 }])
  })

  it('comprimento do vão entre pilares: o pilar do fim anda junto, com tudo que chega nele', () => {
    const p = mini()
    const plan = p.plans[0]
    const d = get(beamTempDims(plan.beams[0], plan, p.grid, 'centro'), 'len:0')
    const r = applyTempDim(p, plan.id, { kind: 'beam', id: 'v1' }, d, 4.5) as Project
    // P2 foi de x = 4 para 4,5; o balanço manteve 1,50 m (ponta em 6,0)
    expect(r.columns[1].pos).toEqual({ x: 4.5, y: 0 })
    expect(r.plans[0].beams[0].path).toEqual([{ x: 0, y: 0 }, { x: 4.5, y: 0 }, { x: 6, y: 0 }])
    expect(r.plans[0].beams[1].path[0]).toEqual({ x: 4.5, y: 0 })
    expect(r.plans[0].beams[2].path[0]).toEqual({ x: 6, y: 0 })
    expect(r.columns[0].pos).toEqual({ x: 0, y: 0 })
  })

  it('só o fim preso a pilar: anda o início livre', () => {
    const p = mini()
    const plan = { ...p.plans[0], beams: [beam('v', [[-1.5, 0], [0, 0]])] }
    const q = { ...p, plans: [plan, ...p.plans.slice(1)] }
    expect(lengthEditSide(q, plan.beams[0].path, 0)).toBe('start')
    const d = get(beamTempDims(plan.beams[0], plan, q.grid, 'centro'), 'len:0')
    const r = applyTempDim(q, plan.id, { kind: 'beam', id: 'v' }, d, 2) as Project
    expect(r.plans[0].beams[0].path).toEqual([{ x: -2, y: 0 }, { x: 0, y: 0 }])
    expect(r.columns[0].pos).toEqual({ x: 0, y: 0 })
  })

  it('comprimento que levaria um pilar para cima de outro é recusado', () => {
    const p = mini()
    const plan = p.plans[0]
    const curto = { ...plan, beams: [beam('v', [[0, 0], [4, 0]])] }
    const q = { ...p, plans: [curto, ...p.plans.slice(1)] }
    const d = get(beamTempDims(curto.beams[0], curto, q.grid, 'centro'), 'len:0')
    // os dois lados têm pilar ⇒ anda o do fim; 0,05 m o põe a 5 cm do P1 (limite é < 5 cm)
    expect(applyTempDim(q, curto.id, { kind: 'beam', id: 'v' }, d, 0.01)).toBe('invalid')
    expect(typeof applyTempDim(q, curto.id, { kind: 'beam', id: 'v' }, d, 0.06)).toBe('object')
    expect(shiftPointsInProject(q, curto.id, [{ x: 4, y: 0 }], { x: -3.98, y: 0 })).toBe('duplicate')
    expect(shiftPointsInProject(q, curto.id, [{ x: 4, y: 0 }], { x: 0, y: 0 })).toBe(q)
  })

  it('o edifício continua analisável depois de editar por cotas', () => {
    const p = base()
    const plan = p.plans[0]
    const c = p.columns[0]
    const d = get(columnTempDims(c, p.columns, p.grid, 'face'), 'x+')
    const r = applyTempDim(p, plan.id, { kind: 'column', id: c.id }, d, d.value + 0.2) as Project
    // a análise roda e as lajes continuam todas dimensionadas
    const res = analyze(r)
    expect(res.slabDesign.length).toBe(analyze(p).slabDesign.length)
    expect(res.combos.length).toBeGreaterThan(0)
  })
})

describe('store', () => {
  it('preferência: padrão ligado, entre eixos; lixo salvo não quebra', () => {
    expect(readTempDims(null)).toEqual({ on: true, mode: 'centro' })
    expect(readTempDims('{"on":false,"mode":"face"}')).toEqual({ on: false, mode: 'face' })
    expect(readTempDims('{"mode":"lua"}')).toEqual({ on: true, mode: 'centro' })
    expect(readTempDims('{{')).toEqual({ on: true, mode: 'centro' })
  })

  it('editTempDim grava um passo, invalida os resultados e respeita as recusas', () => {
    const st = useStore.getState()
    st.loadProject(createSampleProject())
    const s0 = useStore.getState()
    const c = s0.project.columns[0]
    const d = get(columnTempDims(c, s0.project.columns, s0.project.grid, 'centro'), 'x+')
    expect(s0.editTempDim({ kind: 'column', id: c.id }, d, d.value)).toBe('same')
    expect(useStore.getState().project).toBe(s0.project)
    expect(s0.editTempDim({ kind: 'column', id: c.id }, d, -1)).toBe('invalid')
    expect(s0.editTempDim({ kind: 'column', id: c.id }, d, d.value - 0.25)).toBe('ok')
    const s1 = useStore.getState()
    expect(s1.project.columns[0].pos.x).toBeCloseTo(c.pos.x + 0.25, 9)
    expect(s1.results).toBeNull()
    expect(s1.dirty).toBe(true)
    s1.setTempDims({ mode: 'face' })
    expect(useStore.getState().tempDims).toEqual({ on: true, mode: 'face' })
    s1.setTempDims({ on: false })
    expect(useStore.getState().tempDims).toEqual({ on: false, mode: 'face' })
    s1.setTempDims({ on: true, mode: 'centro' })
  })
})
