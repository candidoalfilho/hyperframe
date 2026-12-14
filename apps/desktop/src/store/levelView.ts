import { columnIsInclined, columnPosAtLevel, projectAtLevel, type Column, type Project } from '@hyperframe/engine'

/**
 * Edição "na vista do nível" (issue #37).
 *
 * Na planta, o pilar inclinado é mostrado onde o eixo cruza o nível ativo, mas
 * o projeto guarda a posição da BASE. As operações de planta (mover, copiar,
 * girar, alinhar, cotas temporárias) trabalham com o que está na tela; aqui o
 * resultado volta para a base: quem não foi tocado continua o mesmo objeto e
 * quem andou leva a base junto (o eixo inteiro translada).
 *
 * Sem pilar inclinado a vista é o próprio projeto e nada disso roda.
 */

/** deslocamento do eixo no nível em relação à base */
function levelOffset(c: Column, levels: Project['levels'], levelId: string): { x: number; y: number } {
  const at = columnPosAtLevel(c, levels, levelId)
  return { x: at.x - c.pos.x, y: at.y - c.pos.y }
}

/** devolve à base o projeto que saiu de uma edição feita sobre `view` */
export function fromLevelView(base: Project, view: Project, out: Project, levelId: string): Project {
  if (view === base) return out
  if (out === view) return base
  const original = new Map(base.columns.map((c) => [c.id, c]))
  const shown = new Map(view.columns.map((c) => [c.id, c]))
  const columns = out.columns.map((c) => {
    if (!columnIsInclined(c)) return c
    // intocado: o objeto original, com a posição da base
    if (shown.get(c.id) === c) return original.get(c.id) ?? c
    // movido, girado ou copiado: `pos` está na posição do nível
    const off = levelOffset(c, out.levels, levelId)
    return { ...c, pos: { x: c.pos.x - off.x, y: c.pos.y - off.y } }
  })
  return { ...out, columns }
}

/**
 * Roda uma edição de planta sobre a vista do nível e devolve o resultado na
 * base. `edit` pode devolver um código de erro (string) ou um objeto com
 * `project`; os dois passam adiante.
 */
export function editAtLevel<R>(base: Project, levelId: string, edit: (view: Project) => R): R {
  const view = projectAtLevel(base, levelId)
  const r = edit(view)
  if (view === base || typeof r !== 'object' || r === null) return r
  const o = r as unknown as Record<string, unknown>
  if ('schemaVersion' in o) return fromLevelView(base, view, r as unknown as Project, levelId) as unknown as R
  if ('project' in o)
    return { ...o, project: fromLevelView(base, view, o.project as Project, levelId) } as unknown as R
  return r
}
