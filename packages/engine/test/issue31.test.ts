import { describe, expect, it } from 'vitest'
import { createSampleProject } from '../src/model/factory'
import { analyze } from '../src/analyze'
import { estimatedBuiltArea, runFireCheck } from '../src/design/fireRun'
import { OCCUPANCY_LABEL, checkColumnFire, requiredTRRF, trrfHeightClass } from '../src/nbr/nbr15200/fire'
import { OCCUPANCY_OPTIONS } from '../src/model/presets'
import { buildMemorialPdf } from '../src/report/memorial'
import { parseProject, serializeProject } from '../src/io/serialize'
import { beamSupportMarks } from '../src/drawing/beamSupports'
import { buildBeamDetailDrawing } from '../src/drawing/beamDetail'
import { buildSourceDrawing } from '../src/drawing/sheetLayout'
import { columnHalfExtents } from '../src/model/columnSection'
import type { FireParams, OccupancyGroup, Project } from '../src/model/types'
import type { Drawing } from '../src/drawing/types'

/** issue #31 — TRRF automático, manual ou isento; e os apoios identificados no detalhe da viga (#28) */

const project = createSampleProject()
const results = analyze(project)
const withFire = (patch: Partial<FireParams>): Project => ({
  ...project,
  settings: { ...project.settings, fire: { ...project.settings.fire, ...patch } },
})
const fireOf = (patch: Partial<FireParams>) => {
  const p = withFire(patch)
  return runFireCheck(p, results.beamDesign, results.columnDesign, results.slabDesign)
}
const CP1252: Record<number, string> = { 0x85: '…', 0x95: '•', 0x96: '–', 0x97: '—' }
const memorialText = (p: Project): string => {
  const pdf = buildMemorialPdf(p, analyze(p), { generatedAt: '29/11/2026', appVersion: 'teste' })
  const raw = new TextDecoder('latin1').decode(pdf)
  const out: string[] = []
  for (const m of raw.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)) {
    out.push(
      m[1]
        .replace(/\\(\d{3})/g, (_, o: string) => CP1252[parseInt(o, 8)] ?? String.fromCharCode(parseInt(o, 8)))
        .replace(/\\([()\\])/g, '$1'),
    )
  }
  // (parágrafos longos quebram em várias linhas: junta com espaço)
  return out.join(' ')
}

describe('tabela de TRRF', () => {
  it('grupos A a H: os valores de sempre (NBR 14432 tab. A.1)', () => {
    const row = (g: OccupancyGroup) => [3, 9, 18, 26, 40].map((h) => requiredTRRF(g, h))
    expect(row('A')).toEqual([30, 30, 60, 90, 120])
    expect(row('B')).toEqual([30, 60, 60, 90, 120])
    expect(row('C')).toEqual([60, 60, 60, 90, 120])
    expect(row('E')).toEqual([30, 30, 60, 90, 120])
    expect(row('H')).toEqual([30, 60, 60, 90, 120])
  })

  it('indústria e depósito, por divisão (Tabela A das instruções estaduais — NPT 008 CBM/PR)', () => {
    const row = (g: OccupancyGroup) => [3, 9, 18, 26, 40].map((h) => requiredTRRF(g, h))
    expect(row('I-1')).toEqual([30, 30, 30, 60, 120])
    expect(row('I-2')).toEqual([30, 30, 60, 90, 120])
    expect(row('I-3')).toEqual([60, 60, 90, 120, 120])
    expect(row('J-2')).toEqual([30, 30, 30, 30, 60])
    expect(row('J-3')).toEqual([30, 60, 60, 120, 120])
    expect(row('J-4')).toEqual([60, 60, 90, 120, 120])
    // J-1 em P1 e P2 costuma ser isenta: a tabela fica do lado da segurança
    expect(row('J-1')).toEqual([30, 30, 30, 30, 60])
  })

  it('classes de altura nos limites e uma descrição para cada ocupação da lista', () => {
    expect(trrfHeightClass(6)).toBe('P1 (h ≤ 6 m)')
    expect(trrfHeightClass(6.01)).toBe('P2 (6 < h ≤ 12 m)')
    expect(trrfHeightClass(12)).toBe('P2 (6 < h ≤ 12 m)')
    expect(trrfHeightClass(23)).toBe('P3 (12 < h ≤ 23 m)')
    expect(trrfHeightClass(30)).toBe('P4 (23 < h ≤ 30 m)')
    expect(trrfHeightClass(30.5)).toBe('P5 (h > 30 m)')
    expect(requiredTRRF('A', 23)).toBe(60)
    expect(requiredTRRF('A', 23.01)).toBe(90)
    for (const o of OCCUPANCY_OPTIONS) {
      expect(OCCUPANCY_LABEL[o.value], o.value).toBeTruthy()
      expect(o.label.startsWith(`${o.value} — `), o.value).toBe(true)
    }
    expect(OCCUPANCY_OPTIONS).toHaveLength(Object.keys(OCCUPANCY_LABEL).length)
  })
})

describe('critério do TRRF', () => {
  it('automático: o da tabela, com os dados da edificação que entraram na conta', () => {
    const f = results.fire
    expect(f.mode).toBe('automatico')
    expect(f.trrf).toBe(requiredTRRF('A', f.buildingHeight))
    expect(f.trrf).toBe(f.trrfSuggested)
    expect(f.occupancyLabel).toBe('Residencial')
    expect(f.heightClass).toBe(trrfHeightClass(f.buildingHeight))
    expect(f.stories).toBe(project.levels.filter((l) => l.planId).length)
    // área: soma das lajes de todos os pavimentos (não informada)
    expect(f.builtAreaEstimated).toBe(true)
    expect(f.builtArea).toBeCloseTo(estimatedBuiltArea(project), 9)
    expect(f.builtArea).toBeGreaterThan(100)
    expect(f.justification).toBeUndefined()
    expect(f.notes[0]).toContain(`TRRF adotado: ${f.trrf} min — tabela de TRRF, ocupação A (Residencial)`)
    // cada elemento com a situação e o TRRF exigido dele
    expect(f.items.length).toBeGreaterThan(20)
    for (const i of f.items) {
      expect(i.trrf).toBe(f.trrf)
      expect(i.status).toBe(i.ok ? 'atende' : 'nao-atende')
    }
    expect(f.summary.atende + f.summary['nao-atende'] + f.summary['nao-verificado']).toBe(f.items.length)
    expect(f.summary.isento).toBe(0)
    expect(f.allOk).toBe(f.summary['nao-atende'] === 0 && f.summary['nao-verificado'] === 0)
    // vigas de mesmo nome em plantas diferentes não se confundem: a planta entra no rótulo
    expect(new Set(f.items.map((i) => i.element)).size).toBe(f.items.length)
    expect(f.items.some((i) => i.element === `Viga V1 vão 1 (${project.plans[0].name})`)).toBe(true)
    expect(f.items.some((i) => i.element === `Viga V1 vão 1 (${project.plans[1].name})`)).toBe(true)
  })

  it('manual: vale o informado; a tabela fica como referência', () => {
    const f = fireOf({ trrf: 30, justification: 'Tempo equivalente — método do item 5.3.' })
    expect(f.mode).toBe('manual')
    expect(f.trrf).toBe(30)
    expect(f.trrfSuggested).toBe(results.fire.trrfSuggested)
    expect(f.justification).toBe('Tempo equivalente — método do item 5.3.')
    expect(f.notes[0]).toContain('informado pelo engenheiro')
    expect(f.notes[0]).toContain(`indicaria ${f.trrfSuggested} min`)
    expect(f.notes.some((n) => n.startsWith('ATENÇÃO'))).toBe(false)
    expect(f.items.every((i) => i.trrf === 30)).toBe(true)
    // exigência menor: ninguém passa a reprovar
    const before = new Map(results.fire.items.map((i) => [i.element, i.ok]))
    for (const i of f.items) if (before.get(i.element)) expect(i.ok, i.element).toBe(true)
    // exigência maior: aparecem reprovações
    const hard = fireOf({ trrf: 180 })
    expect(hard.summary['nao-atende']).toBeGreaterThan(results.fire.summary['nao-atende'])
    expect(hard.allOk).toBe(false)
  })

  it('manual abaixo da tabela sem justificativa: fica o aviso', () => {
    const f = fireOf({ trrf: 30 })
    expect(f.trrfSuggested).toBeGreaterThan(30)
    expect(f.notes.some((n) => n.startsWith('ATENÇÃO: TRRF menor que o da tabela sem justificativa'))).toBe(true)
    // igual ou acima da tabela não pede justificativa
    expect(fireOf({ trrf: 120 }).notes.some((n) => n.startsWith('ATENÇÃO'))).toBe(false)
    // e vai para os avisos da análise
    const warn = analyze(withFire({ trrf: 30 })).model.warnings
    expect(warn.some((w) => w.startsWith('Incêndio — TRRF menor que o da tabela'))).toBe(true)
    expect(results.model.warnings.some((w) => w.startsWith('Incêndio'))).toBe(false)
  })

  it('TRRF por grupo de elementos: cada grupo é verificado com o seu', () => {
    const f = fireOf({ trrf: 60, byKind: { pilar: 120, laje: 30 }, justification: 'x' })
    expect(f.trrfByKind).toEqual({ pilar: 120, laje: 30 })
    expect(new Set(f.items.filter((i) => i.kind === 'viga').map((i) => i.trrf))).toEqual(new Set([60]))
    expect(new Set(f.items.filter((i) => i.kind === 'pilar').map((i) => i.trrf))).toEqual(new Set([120]))
    expect(new Set(f.items.filter((i) => i.kind === 'laje').map((i) => i.trrf))).toEqual(new Set([30]))
    expect(f.notes.some((n) => n.includes('vigas 60 min · pilares 120 min · lajes 30 min'))).toBe(true)
    // os pilares são os mesmos de uma edificação inteira a 120 min
    const all120 = fireOf({ trrf: 120 })
    const pil = (r: typeof f) => r.items.filter((i) => i.kind === 'pilar').map((i) => [i.element, i.ok, i.trf])
    expect(pil(f)).toEqual(pil(all120))
    // no automático os grupos são ignorados; iguais ao da edificação não contam como "por grupo"
    expect(fireOf({ trrf: 'auto', byKind: { pilar: 30 } }).trrfByKind).toBeUndefined()
    expect(fireOf({ trrf: 60, byKind: { pilar: 60 } }).trrfByKind).toBeUndefined()
  })
})

describe('edificação isenta', () => {
  const isenta: Partial<FireParams> = {
    exempt: true,
    regulation: 'NT 08/2026 — CBMMS',
    basisItem: 'Anexo A, item A.2.3.1',
    justification: 'Edificação térrea de 420 m², ocupação residencial.',
    builtArea: 420,
    fireLoad: 300,
  }

  it('nenhum elemento é verificado nem reprovado: todos saem "isento"', () => {
    // sem a isenção, com 180 min, há reprovados
    expect(fireOf({ trrf: 180 }).summary['nao-atende']).toBeGreaterThan(0)
    const f = fireOf({ ...isenta, trrf: 180 })
    expect(f.mode).toBe('isento')
    expect(f.trrf).toBe(0)
    expect(f.allOk).toBe(true)
    expect(f.items.length).toBe(results.fire.items.length)
    for (const i of f.items) {
      expect(i.status).toBe('isento')
      expect(i.ok).toBe(true)
      expect(i.trrf).toBe(0)
      expect(i.dimRequired).toBe(0)
      expect(i.c1Required).toBe(0)
      expect(i.trf).toBeUndefined()
      // a geometria do elemento continua informada
      expect(i.dim).toBeGreaterThan(0)
    }
    expect(f.summary).toEqual({ atende: 0, 'nao-atende': 0, isento: f.items.length, 'nao-verificado': 0 })
  })

  it('registra norma, dispositivo, justificativa e os parâmetros do enquadramento', () => {
    const f = fireOf(isenta)
    expect(f.regulation).toBe('NT 08/2026 — CBMMS')
    expect(f.basisItem).toBe('Anexo A, item A.2.3.1')
    expect(f.justification).toBe('Edificação térrea de 420 m², ocupação residencial.')
    expect(f.builtArea).toBe(420)
    expect(f.builtAreaEstimated).toBe(false)
    expect(f.fireLoad).toBe(300)
    // a tabela continua como referência
    expect(f.trrfSuggested).toBe(results.fire.trrfSuggested)
    expect(f.notes[0]).toContain('ISENTA de TRRF por declaração do responsável técnico (Anexo A, item A.2.3.1)')
    expect(f.notes[0]).toContain(`indicaria ${f.trrfSuggested} min`)
    expect(f.notes.some((n) => n.startsWith('ATENÇÃO'))).toBe(false)
  })

  it('isenção sem fundamento nem justificativa: dois avisos, que chegam à análise', () => {
    const f = fireOf({ exempt: true, regulation: '  ', justification: '' })
    expect(f.regulation).toBeUndefined()
    expect(f.justification).toBeUndefined()
    expect(f.notes.filter((n) => n.startsWith('ATENÇÃO'))).toHaveLength(2)
    const warn = analyze(withFire({ exempt: true })).model.warnings.filter((w) => w.startsWith('Incêndio — '))
    expect(warn).toHaveLength(2)
    expect(warn[0]).toContain('isenção declarada sem justificativa')
    // a isenção continua valendo: avisar não é reprovar
    expect(f.allOk).toBe(true)
  })

  it('desfazer a isenção devolve o critério que estava', () => {
    expect(fireOf({ ...isenta, exempt: false, trrf: 90 }).mode).toBe('manual')
    expect(fireOf({ ...isenta, exempt: false, trrf: 'auto' }).mode).toBe('automatico')
  })
})

describe('não verificado', () => {
  it('verificação desligada: nada é verificado, e o resultado diz isso', () => {
    const f = fireOf({ enabled: false })
    expect(f.enabled).toBe(false)
    expect(f.items).toEqual([])
    expect(f.summary).toEqual({ atende: 0, 'nao-atende': 0, isento: 0, 'nao-verificado': 0 })
    expect(f.notes[0]).toContain('não foram verificados')
    // o critério e os dados continuam registrados
    expect(f.mode).toBe('automatico')
    expect(f.stories).toBeGreaterThan(0)
  })

  it('pilar fora dos limites do método analítico não é reprovado: fica "não verificado"', () => {
    // b′ = 2·Ac/(b+h) = 2·150·200/350 = 171 mm < 190 mm
    const r = checkColumnFire({ b: 150, h: 200, c1: 40, lefFi: 2, muFi: 0.5, nBars: 4 }, 60)
    expect(r.outOfRange).toBe(true)
    expect(r.ok).toBe(false)
    expect(checkColumnFire({ b: 250, h: 600, c1: 40, lefFi: 2, muFi: 0.5, nBars: 6 }, 60).outOfRange).toBeUndefined()
    const thin: Project = {
      ...project,
      columns: project.columns.map((c, i) => (i === 0 ? { ...c, section: { bw: 0.15, h: 0.2 } } : c)),
    }
    const f = analyze(thin).fire
    const item = f.items.find((i) => i.element === `Pilar ${project.columns[0].name}`)!
    expect(item.status).toBe('nao-verificado')
    expect(item.trf).toBeUndefined()
    expect(f.summary['nao-verificado']).toBe(1)
    expect(f.allOk).toBe(false)
    expect(f.notes.some((n) => n.startsWith('"Não verificado"'))).toBe(true)
  })
})

describe('memorial e arquivo', () => {
  it('automático: critério, dados da edificação, norma e a situação de cada elemento', () => {
    const t = memorialText(project)
    expect(t).toContain('13.1 Critério do TRRF')
    expect(t).toContain('TRRF determinado pela tabela (automático)')
    expect(t).toContain('ABNT NBR 14432:2001 (TRRF) e ABNT NBR 15200:2012 (verificação)')
    expect(t).toContain('A — Residencial')
    // (no PDF, "≤" sai como "<=")
    expect(t).toContain(`classe ${results.fire.heightClass.replace('≤', '<=')}`)
    expect(t).toContain('(estimada pela soma das lajes)')
    expect(t).toContain('13.2 Verificação dos elementos')
    expect(t).toContain('Situação')
    expect(t).not.toContain('Justificativa')
  })

  it('manual: o valor informado, que foi definido à mão, e a justificativa', () => {
    const t = memorialText(withFire({ trrf: 60, justification: 'Redução por chuveiros automáticos.', basisItem: 'item A.2.4' }))
    expect(t).toContain('TRRF informado pelo engenheiro (definição manual)')
    expect(t).toContain('Redução por chuveiros automáticos.')
    expect(t).toContain('item A.2.4')
    expect(memorialText(withFire({ trrf: 60 }))).toContain('NÃO INFORMADA')
  })

  it('isenção: declarada pelo responsável técnico, com norma, dispositivo e parâmetros; ninguém reprovado', () => {
    const t = memorialText(
      withFire({
        exempt: true,
        trrf: 180,
        regulation: 'NT 08/2026 — CBMMS',
        basisItem: 'Anexo A, item A.2.3.1',
        justification: 'Área total inferior ao limite do item.',
        builtArea: 420,
        fireLoad: 300,
      }),
    )
    expect(t).toContain('Isenção de TRRF declarada pelo responsável técnico')
    expect(t).toContain('NT 08/2026 — CBMMS')
    expect(t).toContain('Anexo A, item A.2.3.1')
    expect(t).toContain('Área total inferior ao limite do item.')
    expect(t).toContain('420 m² (informada)')
    expect(t).toContain('300 MJ/m²')
    expect(t).toContain('não exigido (edificação isenta)')
    expect(t).toContain('Nenhum elemento é reprovado por um TRRF que não é exigido.')
    const sec = t.slice(t.indexOf('13.2 Verificação dos elementos'), t.indexOf('14. Quantitativos'))
    expect(sec).toContain('isento')
    expect(sec).not.toContain('NÃO ATENDE')
  })

  it('desligada: o memorial diz que não foi verificado', () => {
    expect(memorialText(withFire({ enabled: false }))).toContain('NÃO FORAM VERIFICADOS em situação de incêndio')
  })

  it('os campos novos vão e voltam no arquivo; arquivo antigo abre como automático', () => {
    const p = withFire({ exempt: true, regulation: 'IT 08', basisItem: 'A.2.3', justification: 'j', builtArea: 500, fireLoad: 200, byKind: { pilar: 90 }, occupancy: 'I-2' })
    expect(parseProject(serializeProject(p)).settings.fire).toEqual(p.settings.fire)
    const old = JSON.parse(serializeProject(project))
    ;(old.project ?? old).settings.fire = { enabled: true, trrf: 60, occupancy: 'C' }
    const back = parseProject(JSON.stringify(old))
    expect(back.settings.fire).toEqual({ enabled: true, trrf: 60, occupancy: 'C' })
    expect(analyze(back).fire.mode).toBe('manual')
  })
})

describe('apoios no detalhe da viga', () => {
  const beam = project.plans[0].beams[0]
  const marks = beamSupportMarks(project, results, beam.id)!
  const spans = results.detailing.beams.filter((d) => d.beamId === beam.id)
  const texts = (d: Drawing) => d.primitives.flatMap((p) => (p.kind === 'text' ? [p.text] : []))
  const count = (d: Drawing, layer: string, kind: string) => d.primitives.filter((p) => p.layer === layer && p.kind === kind).length

  it('um apoio por divisa de vão: o pilar que está ali, com o nome e a largura na direção da viga', () => {
    expect(marks).toHaveLength(spans.length + 1)
    for (const m of marks) {
      expect(m).not.toBeNull()
      expect(m!.kind).toBe('pilar')
      const col = project.columns.find((c) => c.name === m!.name)!
      expect(col).toBeDefined()
      // o pilar está sobre o eixo da viga
      const onAxis = beam.path.some((p) => Math.hypot(p.x - col.pos.x, p.y - col.pos.y) < 1e-6) ||
        Math.abs(col.pos.y - beam.path[0].y) < 1e-6 || Math.abs(col.pos.x - beam.path[0].x) < 1e-6
      expect(onAxis, m!.name).toBe(true)
      // viga ao longo de x ou de y: a largura é a dimensão do pilar nessa direção
      const he = columnHalfExtents(col)
      const alongX = Math.abs(beam.path[1].x - beam.path[0].x) > Math.abs(beam.path[1].y - beam.path[0].y)
      expect(m!.width).toBeCloseTo(2 * (alongX ? he.dx : he.dy), 9)
    }
    // pilares diferentes em cada apoio, na ordem da viga
    expect(new Set(marks.map((m) => m!.name)).size).toBe(marks.length)
  })

  it('o desenho troca as hachuras pelo pilar, com o nome num balão', () => {
    const old = buildBeamDetailDrawing(beam.name, spans)
    const now = buildBeamDetailDrawing(beam.name, spans, undefined, undefined, marks)
    // antes: 4 traços de hachura por divisa, nenhum balão
    expect(count(old, 'CONTORNO', 'line')).toBe(4 * marks.length)
    expect(count(old, 'EIXOS', 'circle')).toBe(0)
    // agora: sem hachura; por apoio, duas faces + linha de corte, eixo, balão e nome
    expect(count(now, 'CONTORNO', 'line')).toBe(0)
    expect(count(now, 'PILARES', 'line')).toBe(2 * marks.length)
    expect(count(now, 'PILARES', 'polyline')).toBe(marks.length)
    expect(count(now, 'EIXOS', 'circle')).toBe(marks.length)
    expect(count(now, 'EIXOS', 'line')).toBe(marks.length)
    for (const m of marks) expect(texts(now)).toContain(m!.name)
    // as faces do pilar ficam a meia largura do eixo do apoio, abaixo da viga
    let x = 0
    const xs = [0, ...[...spans].sort((a, b) => a.spanIndex - b.spanIndex).map((s) => (x += s.length))]
    const faces = now.primitives.filter((p) => p.layer === 'PILARES' && p.kind === 'line') as { x1: number; y1: number; y2: number }[]
    marks.forEach((m, i) => {
      const mine = faces.slice(2 * i, 2 * i + 2)
      expect(mine.map((f) => f.x1).sort((a, b) => a - b)[0]).toBeCloseTo(xs[i] - m!.width / 2, 9)
      expect(mine.map((f) => f.x1).sort((a, b) => a - b)[1]).toBeCloseTo(xs[i] + m!.width / 2, 9)
      for (const f of mine) {
        expect(f.y1).toBe(0)
        expect(f.y2).toBeLessThan(0)
      }
    })
    // o resto do desenho não muda (o título acompanha a borda esquerda do desenho)
    const rest = (d: Drawing) =>
      d.primitives.filter(
        (p) => !['CONTORNO', 'PILARES', 'EIXOS'].includes(p.layer) && !(p.kind === 'text' && p.text.startsWith('VIGA ')),
      )
    expect(rest(now)).toEqual(rest(old))
  })

  it('a prancha (avulsa e composta) já sai com os apoios identificados', () => {
    const d = buildSourceDrawing(project, results, { kind: 'viga', beamId: beam.id })!
    for (const m of marks) expect(texts(d)).toContain(m!.name)
    expect(count(d, 'EIXOS', 'circle')).toBe(marks.length)
  })

  it('viga apoiada em viga, ponta em balanço e pilar que nasce na viga', () => {
    const plan = project.plans[0]
    const [x0, x1] = [plan.beams[0].path[0].x, plan.beams[0].path[1].x]
    const ys = [...new Set(plan.beams.flatMap((b) => b.path.map((p) => p.y)))].sort((a, b) => a - b)
    const xm = (x0 + x1) / 2 + 0.37
    // viga secundária entre as duas primeiras vigas longitudinais, passando 1,2 m em balanço
    const sec = { id: 'sec', name: 'V20', path: [{ x: xm, y: ys[0] }, { x: xm, y: ys[1] + 1.2 }], section: { bw: 0.15, h: 0.4 } }
    const p2: Project = { ...project, plans: project.plans.map((pl) => (pl.id === plan.id ? { ...pl, beams: [...pl.beams, sec] } : pl)) }
    const r2 = analyze(p2)
    const m2 = beamSupportMarks(p2, r2, 'sec')
    expect(m2).toBeDefined()
    // começa numa viga; termina em balanço (ou na viga em que cruza, conforme os vãos do modelo)
    expect(m2![0]).toMatchObject({ kind: 'viga', width: plan.beams[0].section.bw })
    expect(m2![m2!.length - 1]).toBeNull()
    const d = buildSourceDrawing(p2, r2, { kind: 'viga', beamId: 'sec' })!
    expect(texts(d)).toContain(m2![0]!.name)
    // viga de apoio: seção em tracejado, sem trecho de pilar
    expect(d.primitives.some((p) => p.layer === 'VIGAS' && p.kind === 'polyline' && p.dashed === true)).toBe(true)
    // pilar que nasce na viga (base no próprio pavimento, sem fundação): desenhado acima
    const lv = project.levels.filter((l) => l.planId === plan.id)
    const born = { ...project.columns[0], id: 'born', name: 'P99', pos: { x: xm, y: (ys[0] + ys[1]) / 2 }, baseLevelId: lv[0].id, topLevelId: lv[1].id }
    const p3: Project = { ...p2, columns: [...p2.columns, born] }
    const r3 = analyze(p3)
    const m3 = beamSupportMarks(p3, r3, 'sec')!
    const nasce = m3.find((m) => m?.name === 'P99')
    expect(nasce?.kind).toBe('pilar-nasce')
    const d3 = buildSourceDrawing(p3, r3, { kind: 'viga', beamId: 'sec' })!
    const h = r3.detailing.beams.find((b) => b.beamId === 'sec')!.section.h
    const up = d3.primitives.filter((p) => p.layer === 'PILARES' && p.kind === 'line') as { y1: number; y2: number }[]
    expect(up.some((f) => f.y1 === h && f.y2 > h)).toBe(true)
  })

  it('sem como localizar os vãos, volta a hachura genérica', () => {
    expect(beamSupportMarks(project, results, 'nao-existe')).toBeUndefined()
    const semDet = { ...results, detailing: { ...results.detailing, beams: [] } }
    expect(beamSupportMarks(project, semDet, beam.id)).toBeUndefined()
  })
})
