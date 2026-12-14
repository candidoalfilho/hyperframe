import type { FloorPlan, Project } from '@hyperframe/engine'

/**
 * Desfazer e refazer devolvem só o projeto. Se o que voltou muda o modelo de
 * cálculo, os resultados que estão na tela são de outro modelo e têm de sair
 * — antes desta guarda, editar → analisar → desfazer deixava os resultados do
 * modelo desfeito como se fossem os atuais.
 *
 * Campos que não entram na análise do pórtico não invalidam: documentação,
 * desenho e o que o app recalcula sobre os mesmos esforços (ajustes de
 * armadura, fundações editadas, muros de arrimo — ver o assinante no store).
 */
const NOT_ANALYSIS: ReadonlySet<string> = new Set([
  'name',
  'author',
  'city',
  'client',
  'address',
  'notes',
  'underlay',
  'rebarOverrides',
  'columnRebarOverrides',
  'rebarOverridesOff',
  'foundationOverrides',
  'retainingWalls',
  'dimStyle',
  'sheets',
])

/** na planta, as cotas são só desenho */
const PLAN_NOT_ANALYSIS: ReadonlySet<string> = new Set(['dimensions'])

function plansDiffer(a: FloorPlan[], b: FloorPlan[]): boolean {
  if (a.length !== b.length) return true
  for (let i = 0; i < a.length; i++) {
    const pa = a[i] as unknown as Record<string, unknown>
    const pb = b[i] as unknown as Record<string, unknown>
    if (pa === pb) continue
    for (const k of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
      if (pa[k] !== pb[k] && !PLAN_NOT_ANALYSIS.has(k)) return true
    }
  }
  return false
}

/** o modelo de cálculo mudou entre os dois projetos? (comparação por referência, campo a campo) */
export function analysisInputChanged(a: Project, b: Project): boolean {
  if (a === b) return false
  const ra = a as unknown as Record<string, unknown>
  const rb = b as unknown as Record<string, unknown>
  for (const k of new Set([...Object.keys(ra), ...Object.keys(rb)])) {
    if (ra[k] === rb[k] || NOT_ANALYSIS.has(k)) continue
    if (k === 'plans') {
      if (plansDiffer(a.plans, b.plans)) return true
      continue
    }
    return true
  }
  return false
}
