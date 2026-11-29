import { beforeAll, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  analyze,
  createSampleProject,
  estimatedBuiltArea,
  requiredTRRF,
  type AnalysisResults,
  type FireParams,
  type Project,
} from '@hyperframe/engine'
import FireSettings, { fireModeOf, fireRecordGaps, withFireMode } from '../src/panels/FireSettings'
import { IncendioTab, fireSummaryText } from '../src/panels/ResultsPanel'

/** issue #31 — TRRF automático, manual ou isento: configuração e aba de resultados */

let project: Project
let results: AnalysisResults
beforeAll(() => {
  project = createSampleProject()
  results = analyze(project)
})
const base: FireParams = { enabled: true, trrf: 'auto', occupancy: 'A' }
const run = (patch: Partial<FireParams>) =>
  analyze({ ...project, settings: { ...project.settings, fire: { ...project.settings.fire, ...patch } } })
const settings = (fire: FireParams) =>
  renderToStaticMarkup(
    <FireSettings
      fire={fire}
      trrfSuggested={90}
      heightClass="P4 (23 < h ≤ 30 m)"
      buildingHeight={23.04}
      stories={8}
      estimatedArea={900}
      onChange={() => {}}
    />,
  )

describe('critério', () => {
  it('lê o critério do projeto e troca entre os três', () => {
    expect(fireModeOf(base)).toBe('automatico')
    expect(fireModeOf({ ...base, trrf: 60 })).toBe('manual')
    expect(fireModeOf({ ...base, trrf: 60, exempt: true })).toBe('isento')
    // manual começa preenchido com a sugestão da tabela
    expect(withFireMode(base, 'manual', 90)).toEqual({ ...base, exempt: false, trrf: 90 })
    // quem já tinha um valor manual o mantém
    expect(withFireMode({ ...base, trrf: 30 }, 'manual', 90).trrf).toBe(30)
    // isenção guarda o TRRF que estava; desfazer devolve o critério anterior
    const ex = withFireMode({ ...base, trrf: 60 }, 'isento', 90)
    expect(ex).toMatchObject({ exempt: true, trrf: 60 })
    expect(fireModeOf(withFireMode(ex, 'manual', 90))).toBe('manual')
    expect(withFireMode(ex, 'manual', 90).trrf).toBe(60)
    expect(withFireMode(ex, 'automatico', 90)).toMatchObject({ exempt: false, trrf: 'auto' })
  })

  it('aponta o que falta registrar para a decisão ficar documentada', () => {
    expect(fireRecordGaps(base, 90)).toEqual([])
    // isenção: fundamento e justificativa
    expect(fireRecordGaps({ ...base, exempt: true }, 90)).toHaveLength(2)
    expect(fireRecordGaps({ ...base, exempt: true, basisItem: 'A.2.3.1' }, 90)).toEqual(['a justificativa da isenção'])
    expect(fireRecordGaps({ ...base, exempt: true, regulation: 'NT 08', justification: 'ok' }, 90)).toEqual([])
    expect(fireRecordGaps({ ...base, exempt: true, regulation: '  ', justification: ' ' }, 90)).toHaveLength(2)
    // manual: só pede justificativa quando fica abaixo da tabela (na edificação ou num grupo)
    expect(fireRecordGaps({ ...base, trrf: 90 }, 90)).toEqual([])
    expect(fireRecordGaps({ ...base, trrf: 120 }, 90)).toEqual([])
    expect(fireRecordGaps({ ...base, trrf: 60 }, 90)).toEqual(['a justificativa do TRRF menor que o da tabela'])
    expect(fireRecordGaps({ ...base, trrf: 90, byKind: { laje: 60 } }, 90)).toHaveLength(1)
    expect(fireRecordGaps({ ...base, trrf: 60, justification: 'chuveiros' }, 90)).toEqual([])
  })
})

describe('configurações', () => {
  it('automático: os três critérios, os dados da edificação e nenhum campo de justificativa', () => {
    const html = settings(base)
    expect(html.match(/type="radio"/g)).toHaveLength(3)
    expect(html).toContain('<b>Automático</b>')
    expect(html).toContain('<b>90 min</b>')
    expect(html).toContain('<b>Manual</b>')
    expect(html).toContain('<b>Edificação isenta de TRRF</b>')
    expect(html).toContain('altura 23,04 m — classe P4 (23 &lt; h ≤ 30 m)')
    expect(html).toContain('8 pavimentos com estrutura')
    expect(html).toContain('estimada: 900 m²')
    expect(html).toContain('Carga de incêndio específica (MJ/m²)')
    expect(html).toContain('Norma / regulamentação adotada')
    // indústria e depósito na lista de ocupações
    expect(html).toContain('I-2 — Indústria, média carga de incêndio')
    expect(html).toContain('J-4 — Depósito, alta carga de incêndio')
    expect(html).not.toContain('Justificativa técnica')
    expect(html).not.toContain('data-testid="fire-gaps"')
  })

  it('manual: TRRF da edificação, um por grupo de elementos, e o aviso quando falta a justificativa', () => {
    const html = settings({ ...base, trrf: 60, byKind: { pilar: 120 } })
    expect(html).toContain('aria-label="TRRF da edificação"')
    for (const g of ['Vigas', 'Pilares', 'Lajes']) expect(html).toContain(`aria-label="TRRF — ${g}"`)
    expect(html).toContain('90 min — o da tabela')
    expect(html).toContain('o da edificação')
    expect(html).toContain('Justificativa técnica')
    expect(html).toContain('Falta registrar a justificativa do TRRF menor que o da tabela')
    expect(settings({ ...base, trrf: 60, justification: 'Chuveiros automáticos.' })).not.toContain('data-testid="fire-gaps"')
  })

  it('isenta: pede o item e a justificativa e explica o que a isenção faz', () => {
    const html = settings({ ...base, exempt: true })
    expect(html).toContain('Item que fundamenta a isenção')
    expect(html).toContain('Falta registrar a norma ou regulamentação e o item que fundamentam a isenção e a justificativa da isenção')
    expect(html).toContain('O programa não decide a isenção: registra a sua declaração.')
    expect(html).not.toContain('aria-label="TRRF da edificação"')
    const ok = settings({ ...base, exempt: true, regulation: 'NT 08/2026 — CBMMS', basisItem: 'Anexo A', justification: 'Área de 420 m².' })
    expect(ok).not.toContain('data-testid="fire-gaps"')
    expect(ok).toContain('NT 08/2026 — CBMMS')
    expect(ok).toContain('Área de 420 m².')
  })
})

describe('aba Incêndio', () => {
  it('automático: TRRF, critério, dados da edificação e a situação de cada elemento', () => {
    const f = results.fire
    const html = renderToStaticMarkup(<IncendioTab results={results} />)
    expect(html).toContain(`TRRF = ${f.trrf} min`)
    expect(html).toContain('automático (tabela)')
    expect(html).toContain(`${f.summary.atende} atendem`)
    expect(html).toContain('ocupação A (Residencial)')
    expect(html).toContain(`${f.stories} pav.`)
    expect(html).toContain('(estimada)')
    expect(html).toContain('<th>Situação</th>')
    expect(html).not.toContain('Justificativa')
    expect(fireSummaryText(f)).toBe(`${f.summary.atende} atendem.`)
    expect(f.builtArea).toBeCloseTo(estimatedBuiltArea(project), 6)
  })

  it('isenta: nenhum "não atende", todos "isento", com o fundamento e a justificativa', () => {
    // 180 min reprovaria elementos; com a isenção, ninguém é reprovado
    const hard = run({ trrf: 180 })
    expect(hard.fire.summary['nao-atende']).toBeGreaterThan(0)
    expect(renderToStaticMarkup(<IncendioTab results={hard} />)).toContain('não atende')
    const r = run({ trrf: 180, exempt: true, regulation: 'NT 08/2026 — CBMMS', basisItem: 'Anexo A, item A.2.3.1', justification: 'Área de 420 m².', builtArea: 420 })
    const html = renderToStaticMarkup(<IncendioTab results={r} />)
    expect(html).toContain('ISENTA de TRRF')
    expect(html).toContain('isenção declarada')
    expect(html).toContain(`${r.fire.items.length} isentos`)
    expect(html).not.toContain('não atende')
    expect(html).not.toContain('chip err')
    expect(html.match(/>isento<\/span>/g)).toHaveLength(r.fire.items.length)
    expect(html).toContain('NT 08/2026 — CBMMS — Anexo A, item A.2.3.1')
    expect(html).toContain('Justificativa: Área de 420 m².')
    expect(html).toContain('420 m²')
    expect(html).not.toContain('(estimada)')
    expect(fireSummaryText(r.fire)).toContain('Edificação isenta de TRRF')
  })

  it('manual sem justificativa e por grupo: o aviso aparece e cada grupo mostra o seu TRRF', () => {
    const r = run({ trrf: 30, byKind: { pilar: 60 } })
    const html = renderToStaticMarkup(<IncendioTab results={r} />)
    expect(html).toContain('TRRF = 30 min')
    expect(html).toContain('definido manualmente')
    expect(html).toContain('Justificativa: não informada')
    expect(html).toContain('Pilares (§8.4 — método analítico) — TRRF 60 min')
    expect(html).toContain('ATENÇÃO: TRRF menor que o da tabela sem justificativa')
    expect(requiredTRRF('A', r.fire.buildingHeight)).toBeGreaterThan(30)
  })

  it('desligada e pilar fora do método: "não verificado", não "não atende"', () => {
    const off = run({ enabled: false })
    expect(renderToStaticMarkup(<IncendioTab results={off} />)).toContain('Não verificado — a verificação de incêndio está desativada')
    expect(fireSummaryText(off.fire)).toContain('Não verificado')
    const thin = analyze({
      ...project,
      columns: project.columns.map((c, i) => (i === 0 ? { ...c, section: { bw: 0.15, h: 0.2 } } : c)),
    })
    const html = renderToStaticMarkup(<IncendioTab results={thin} />)
    expect(html).toContain('1 não verificados')
    expect(html).toContain('>não verificado</span>')
    expect(html).toContain('chip warn')
    expect(fireSummaryText(thin.fire)).toContain('1 não verificado(s)')
  })
})
