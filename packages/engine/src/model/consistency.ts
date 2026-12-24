import { columnAxisInfo, columnElevations, columnIsInclined, columnPosAtElevation } from './columnAxis'
import { beamAxisInfo, beamIsInclined, beamSegments, beamVertexDz } from './beamAxis'
import type { ElementRef, Project } from '../model/types'
import { dist, pointInPolygon, polygonArea, projectOnSegment, TOL } from '../geometry/geometry'
import { columnSectionInfo } from './columnSection'
import { slabOpeningPolygons } from '../analysis/buildModel'
import { beamsCrossingSlab, slabsOverlap } from '../geometry/slabContour'
import { lostDimRefs } from './dimensions'

/**
 * Verificação de consistência do modelo (pré-análise) — no espírito do
 * "Consistência de Planta": erros graves impedem/invalidam a análise, médios
 * indicam modelagem provavelmente errada, leves são avisos de organização.
 */

export type IssueSeverity = 'grave' | 'media' | 'leve'

export interface ConsistencyIssue {
  severity: IssueSeverity
  message: string
  /** elemento relacionado (p/ seleção na UI) */
  ref?: ElementRef
  /** nome do pavimento/planta, quando aplicável */
  where?: string
}

export function checkConsistency(project: Project): ConsistencyIssue[] {
  const issues: ConsistencyIssue[] = []
  const push = (severity: IssueSeverity, message: string, ref?: ElementRef, where?: string) =>
    issues.push({ severity, message, ref, where })

  const levels = [...project.levels].sort((a, b) => a.elevation - b.elevation)
  const levelIndexById = new Map(levels.map((l, i) => [l.id, i]))
  const usedPlanIds = new Set(levels.map((l) => l.planId).filter(Boolean) as string[])

  // ---------------------------------------------------------------- geral
  if (project.columns.length === 0) {
    push('grave', 'Modelo sem pilares — a análise não é possível.')
  }
  if (levels.length < 2) {
    push('grave', 'Defina ao menos um pavimento acima da fundação.')
  }

  // ---------------------------------------------------------------- pilares
  for (const col of project.columns) {
    const iBase = levelIndexById.get(col.baseLevelId)
    const iTop = levelIndexById.get(col.topLevelId)
    if (iBase === undefined || iTop === undefined) {
      push('grave', `Pilar ${col.name}: nível de base/topo inexistente.`, {
        kind: 'column',
        id: col.id,
      })
      continue
    }
    if (iTop <= iBase) {
      push('grave', `Pilar ${col.name}: topo (${levels[iTop].name}) abaixo/na base.`, {
        kind: 'column',
        id: col.id,
      })
    }
    const info = columnSectionInfo(col.section)
    if (info.minDim < 0.14) {
      push(
        'media',
        `Pilar ${col.name}: menor dimensão ${(info.minDim * 100).toFixed(0)} cm < 14 cm (NBR 6118 §13.2.3 — exige γn e limita a 19 cm).`,
        { kind: 'column', id: col.id },
      )
    }
    if (info.A < 0.036) {
      // §13.2.3: área mínima 360 cm²
      push('media', `Pilar ${col.name}: área ${(info.A * 1e4).toFixed(0)} cm² < 360 cm² (§13.2.3).`, {
        kind: 'column',
        id: col.id,
      })
    }
    // pilar-parede (§13.2.3 / §15.9): b/h ≥ 5 — tratado como barra
    if (info.kind === 'rect' && Math.max(info.bu, info.bv) / Math.max(info.minDim, 0.01) >= 5) {
      push(
        'leve',
        `Pilar ${col.name}: relação lados ≥ 5 — pilar-parede; dimensionado como barra (verificação por lâminas §15.9 no roadmap).`,
        { kind: 'column', id: col.id },
      )
    }
    // nasce fora da fundação: precisa de viga sob o ponto
    if (iBase > 0) {
      const level = levels[iBase]
      const plan = project.plans.find((p) => p.id === level.planId)
      const onBeam =
        plan?.beams.some((b) => {
          for (let i = 0; i + 1 < b.path.length; i++) {
            const { d } = projectOnSegment(col.pos, b.path[i], b.path[i + 1])
            if (d <= TOL * 2) return true
          }
          return false
        }) ?? false
      if (!onBeam) {
        push(
          'grave',
          `Pilar ${col.name} nasce em ${level.name} sem viga de transferência sob o ponto.`,
          { kind: 'column', id: col.id },
          level.name,
        )
      }
    }
  }
  // pilares duplicados (mesma posição)
  for (let i = 0; i < project.columns.length; i++) {
    for (let j = i + 1; j < project.columns.length; j++) {
      const a = project.columns[i]
      const b = project.columns[j]
      // sobrepostos = ocupam o mesmo lugar num tramo em comum. Um pilar que
      // nasce onde o outro morre (tramos empilhados) não é sobreposição — é
      // assim que a seção ou a inclinação muda de um pavimento para o outro.
      const ra = columnElevations(a, project.levels)
      const rb = columnElevations(b, project.levels)
      const lo = Math.max(ra.zBase, rb.zBase)
      const hi = Math.min(ra.zTop, rb.zTop)
      const shareTramo = hi - lo > 1e-6
      const at = (c: typeof a, r: typeof ra, z: number) => columnPosAtElevation(c, r.zBase, r.zTop, z)
      if (
        shareTramo &&
        (dist(at(a, ra, lo), at(b, rb, lo)) < 0.05 || dist(at(a, ra, hi), at(b, rb, hi)) < 0.05)
      ) {
        push('grave', `Pilares ${a.name} e ${b.name} sobrepostos (mesma posição em planta).`, {
          kind: 'column',
          id: b.id,
        })
      }
    }
  }

  // vigas inclinadas (issue #37)
  for (const plan of project.plans) {
    const planLevels = levels.filter((l) => l.planId === plan.id)
    const fmt = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2).replace('.', ',')} m`
    for (const beam of plan.beams) {
      if (!beamIsInclined(beam)) continue
      const ref = { kind: 'beam' as const, id: beam.id }
      for (const sg of beamSegments(beam)) {
        if (!sg.inclined) continue
        if (sg.planLength < 0.05) {
          push(
            'grave',
            `Viga ${beam.name}: trecho ${sg.index + 1} com desnível de ${fmt(sg.dzB - sg.dzA)} em menos de 5 cm de planta — uma viga não pode ser vertical; use um pilar.`,
            ref,
            plan.name,
          )
        } else if (Math.abs(sg.angleDeg) > 45) {
          push(
            'media',
            `Viga ${beam.name}: trecho ${sg.index + 1} inclinado ${Math.abs(sg.angleDeg).toFixed(0)}° — acima de 45° a peça trabalha mais como pilar do que como viga; confira o desnível.`,
            ref,
            plan.name,
          )
        }
      }
      // a viga não pode sair do edifício pela base
      const info = beamAxisInfo(beam)
      for (const l of planLevels) {
        if (l.elevation + info.dzMin < levels[0].elevation - 1e-6) {
          push(
            'media',
            `Viga ${beam.name} no ${l.name}: desnível de ${fmt(info.dzMin)} leva a viga abaixo do nível ${levels[0].name}.`,
            ref,
            plan.name,
          )
          break
        }
      }
      // lajes apoiadas em trecho inclinado: continuam planas no cálculo
      const onSlope = plan.slabs.filter((sl) =>
        beamSegments(beam).some(
          (sg) =>
            (sg.inclined || sg.dzA !== 0) &&
            sl.polygon.some((q, i) => {
              const r = sl.polygon[(i + 1) % sl.polygon.length]
              const mid = { x: (q.x + r.x) / 2, y: (q.y + r.y) / 2 }
              return projectOnSegment(mid, sg.a, sg.b).d <= TOL * 4 && dist(q, r) > 0.1
            }),
        ),
      )
      if (onSlope.length > 0) {
        push(
          'media',
          `Viga ${beam.name} está em desnível e apoia ${onSlope.map((x) => x.name).join(', ')}: a laje é calculada plana, na cota do pavimento, com a carga por m² de projeção. Para rampa ou laje inclinada, aumente o peso próprio (÷ cos θ) e confira o detalhamento.`,
          ref,
          plan.name,
        )
      }
      // ponta que chega em outra viga, em planta, mas em cota diferente
      for (const end of [0, beam.path.length - 1]) {
        const q = beam.path[end]
        const zq = beamVertexDz(beam, end)
        for (const other of plan.beams) {
          if (other.id === beam.id) continue
          for (const sg of beamSegments(other)) {
            if (sg.planLength < TOL) continue
            const pr = projectOnSegment(q, sg.a, sg.b)
            if (pr.d > TOL * 2) continue
            const zo = sg.dzA + (sg.dzB - sg.dzA) * Math.min(1, Math.max(0, pr.t))
            if (Math.abs(zo - zq) > 1e-3) {
              push(
                'media',
                `Viga ${beam.name} encontra a ${other.name} em planta, mas em cotas diferentes (${fmt(zq)} e ${fmt(zo)} em relação ao pavimento): as duas NÃO ficam ligadas. Iguale os desníveis se uma deve apoiar na outra.`,
                ref,
                plan.name,
              )
            }
          }
        }
      }
    }
    // o inverso: viga plana que termina sobre uma inclinada
    for (const beam of plan.beams) {
      if (beamIsInclined(beam)) continue
      for (const end of [0, beam.path.length - 1]) {
        const q = beam.path[end]
        for (const other of plan.beams) {
          if (other.id === beam.id || !beamIsInclined(other)) continue
          for (const sg of beamSegments(other)) {
            if (sg.planLength < TOL) continue
            const pr = projectOnSegment(q, sg.a, sg.b)
            if (pr.d > TOL * 2) continue
            const zo = sg.dzA + (sg.dzB - sg.dzA) * Math.min(1, Math.max(0, pr.t))
            if (Math.abs(zo) > 1e-3) {
              push(
                'media',
                `Viga ${beam.name} encontra a ${other.name} em planta, mas em cotas diferentes (${fmt(0)} e ${fmt(zo)} em relação ao pavimento): as duas NÃO ficam ligadas. Iguale os desníveis se uma deve apoiar na outra.`,
                { kind: 'beam' as const, id: beam.id },
                plan.name,
              )
            }
          }
        }
      }
    }
  }

  // pilares inclinados (issue #37)
  for (const col of project.columns) {
    if (!columnIsInclined(col)) continue
    const ax = columnAxisInfo(col, project.levels)
    const ref = { kind: 'column' as const, id: col.id }
    if (ax.height <= 1e-6) continue
    if (ax.angleDeg > 45) {
      push(
        'media',
        `Pilar ${col.name}: inclinação de ${ax.angleDeg.toFixed(0)}° com a vertical — acima de 45° a peça trabalha mais à flexão do que à compressão; confira se é pilar mesmo.`,
        ref,
      )
    }
    // a planta mostra o pilar na posição do nível mais baixo que a usa; nos
    // outros níveis da mesma planta ele cruza em outro ponto
    const crossed = project.levels.filter(
      (l) => l.planId && l.elevation >= ax.zBase - 1e-6 && l.elevation <= ax.zTop + 1e-6,
    )
    const byPlan = new Map<string, number>()
    for (const l of crossed) byPlan.set(l.planId!, (byPlan.get(l.planId!) ?? 0) + 1)
    for (const [planId, n] of byPlan) {
      if (n < 2) continue
      const name = project.plans.find((p) => p.id === planId)?.name ?? '?'
      push(
        'media',
        `Pilar ${col.name} é inclinado e atravessa ${n} níveis que usam a planta "${name}": ele cruza cada nível num ponto diferente, e as vigas dessa planta só o encontram onde a posição coincide. Use uma planta por nível nos pavimentos em que vigas chegam nele.`,
        ref,
        name,
      )
    }
  }

  // ---------------------------------------------------------------- plantas
  for (const plan of project.plans) {
    const inUse = usedPlanIds.has(plan.id)
    const where = plan.name

    for (const beam of plan.beams) {
      if (beam.path.length < 2) {
        push('grave', `Viga ${beam.name} (${where}): polilinha com menos de 2 vértices.`, {
          kind: 'beam',
          id: beam.id,
        }, where)
        continue
      }
      // viga apoiada? (pilar sobre o eixo ou cruzamento com outra viga)
      if (inUse) {
        let hasColumn = false
        for (let i = 0; i + 1 < beam.path.length && !hasColumn; i++) {
          for (const col of project.columns) {
            const { d } = projectOnSegment(col.pos, beam.path[i], beam.path[i + 1])
            if (d <= TOL * 2) {
              hasColumn = true
              break
            }
          }
        }
        if (!hasColumn) {
          const crossesOther = plan.beams.some((other) => {
            if (other.id === beam.id) return false
            for (let i = 0; i + 1 < beam.path.length; i++) {
              for (let j = 0; j + 1 < other.path.length; j++) {
                // interseção aproximada: projeção das pontas
                const p1 = projectOnSegment(beam.path[i], other.path[j], other.path[j + 1])
                const p2 = projectOnSegment(beam.path[i + 1], other.path[j], other.path[j + 1])
                if (p1.d <= TOL * 2 || p2.d <= TOL * 2) return true
              }
            }
            return false
          })
          push(
            crossesOther ? 'media' : 'grave',
            crossesOther
              ? `Viga ${beam.name} (${where}): sem pilar — apoiada apenas em outras vigas.`
              : `Viga ${beam.name} (${where}): sem apoio (nem pilar, nem cruzamento) — instável.`,
            { kind: 'beam', id: beam.id },
            where,
          )
        }
      }
      // furos coerentes
      let L = 0
      for (let i = 0; i + 1 < beam.path.length; i++) L += dist(beam.path[i], beam.path[i + 1])
      for (const op of beam.openings ?? []) {
        if (op.x < 0 || op.x > L) {
          push(
            'media',
            `Viga ${beam.name} (${where}): furo em x = ${op.x.toFixed(2)} m fora do comprimento (${L.toFixed(2)} m).`,
            { kind: 'beam', id: beam.id },
            where,
          )
        }
        if (op.height >= beam.section.h) {
          push('grave', `Viga ${beam.name} (${where}): furo com altura ≥ altura da viga.`, {
            kind: 'beam',
            id: beam.id,
          }, where)
        }
      }
      // seções por trecho coerentes
      if (beam.segmentSections && beam.segmentSections.length > beam.path.length - 1) {
        push('leve', `Viga ${beam.name} (${where}): seções por trecho além dos segmentos da polilinha.`, {
          kind: 'beam',
          id: beam.id,
        }, where)
      }
    }

    for (const slab of plan.slabs) {
      if (slab.polygon.length < 3 || polygonArea(slab.polygon) < 0.05) {
        push('grave', `Laje ${slab.name} (${where}): contorno degenerado.`, {
          kind: 'slab',
          id: slab.id,
        }, where)
      }
      if (!slab.ribbed && slab.thickness < 0.07) {
        push('media', `Laje ${slab.name} (${where}): h = ${(slab.thickness * 100).toFixed(0)} cm < 7 cm (mínimo usual §13.2.4.1).`, {
          kind: 'slab',
          id: slab.id,
        }, where)
      }
      if (slab.ribbed && slab.thickness <= slab.ribbed.topping + 0.02) {
        push('media', `Laje ${slab.name} (${where}): altura total ≤ capa + 2 cm — nervura inexistente.`, {
          kind: 'slab',
          id: slab.id,
        }, where)
      }
      // laje por contorno (issue #17): viga no meio do painel não é vista como apoio
      const crossing = beamsCrossingSlab(plan, slab)
      if (crossing.length > 0) {
        push(
          'media',
          `Laje ${slab.name} (${where}): ${crossing.join(', ')} passa(m) por dentro do contorno e não conta(m) como apoio — selecione a laje e use "Dividir nas vigas".`,
          { kind: 'slab', id: slab.id },
          where,
        )
      }
      for (const other of plan.slabs.slice(plan.slabs.indexOf(slab) + 1)) {
        if (slabsOverlap(slab, other))
          push('media', `Lajes ${slab.name} e ${other.name} (${where}) ocupam a mesma área — a carga entra em dobro.`, {
            kind: 'slab',
            id: other.id,
          }, where)
      }
      // furos na laje: dispensa ou exigência de verificação (§13.2.5) —
      // abertura ≤ lx/10 (menor vão) dispensa; acima disso exige verificação
      // e reposição de armadura nas bordas (a grelha considera a rigidez)
      {
        let sx0 = Infinity
        let sx1 = -Infinity
        let sy0 = Infinity
        let sy1 = -Infinity
        for (const p of slab.polygon) {
          sx0 = Math.min(sx0, p.x)
          sx1 = Math.max(sx1, p.x)
          sy0 = Math.min(sy0, p.y)
          sy1 = Math.max(sy1, p.y)
        }
        const lx = Math.min(sx1 - sx0, sy1 - sy0)
        slabOpeningPolygons(plan, slab).forEach((hole, i) => {
          let hx0 = Infinity
          let hx1 = -Infinity
          let hy0 = Infinity
          let hy1 = -Infinity
          for (const p of hole) {
            hx0 = Math.min(hx0, p.x)
            hx1 = Math.max(hx1, p.x)
            hy0 = Math.min(hy0, p.y)
            hy1 = Math.max(hy1, p.y)
          }
          const maxDim = Math.max(hx1 - hx0, hy1 - hy0)
          if (maxDim < 0.05 || lx < 0.1) return
          if (maxDim <= lx / 10 + 1e-9) {
            push(
              'leve',
              `Laje ${slab.name} (${where}): furo ${i + 1} com ${(maxDim * 100).toFixed(0)} cm ≤ lx/10 — dispensa verificação (§13.2.5); mantenha a armadura de reposição nas bordas.`,
              { kind: 'slab', id: slab.id },
              where,
            )
          } else {
            push(
              project.settings.slabMethod === 'grelha' ? 'leve' : 'media',
              `Laje ${slab.name} (${where}): furo ${i + 1} com ${(maxDim * 100).toFixed(0)} cm > lx/10 = ${((lx / 10) * 100).toFixed(0)} cm — exige verificação e reposição de armadura nas bordas (§13.2.5)${project.settings.slabMethod === 'grelha' ? '; a GRELHA já considera a abertura na rigidez e o dimensionamento indica o reforço' : '; o método de Marcus NÃO considera o furo — use a GRELHA'}.`,
              { kind: 'slab', id: slab.id },
              where,
            )
          }
        })
      }
      // laje lisa/cogumelo: pilar interno à laje sem viga no ponto
      if (inUse) {
        for (const col of project.columns) {
          if (!pointInPolygon(col.pos, slab.polygon)) continue
          const onBeam = plan.beams.some((b) => {
            for (let i = 0; i + 1 < b.path.length; i++) {
              const { d } = projectOnSegment(col.pos, b.path[i], b.path[i + 1])
              if (d <= TOL * 2) return true
            }
            return false
          })
          if (!onBeam) {
            if (project.settings.slabMethod === 'grelha') {
              push(
                'leve',
                `Pilar ${col.name} interno à laje ${slab.name} (${where}): laje lisa — a GRELHA leva a carga ao pilar e verifica a punção (§19.5).`,
                { kind: 'column', id: col.id },
                where,
              )
            } else {
              push(
                'media',
                `Pilar ${col.name} interno à laje ${slab.name} (${where}) sem viga — no método de Marcus a carga NÃO chega ao pilar; mude p/ o método da GRELHA nas configurações (lajes lisas + punção).`,
                { kind: 'column', id: col.id },
                where,
              )
            }
          }
        }
      }
    }

    for (const wl of plan.wallLoads) {
      const beam = plan.beams.find((b) => b.id === wl.beamId)
      if (!beam) {
        push('leve', `Carga de parede (${where}) aponta p/ viga inexistente.`, {
          kind: 'wallLoad',
          id: wl.id,
        }, where)
        continue
      }
      if (wl.x0 !== undefined && wl.x1 !== undefined && wl.x1 <= wl.x0) {
        push('media', `Carga de parede em ${beam.name} (${where}): trecho x1 ≤ x0.`, {
          kind: 'wallLoad',
          id: wl.id,
        }, where)
      }
    }

    for (const region of plan.loadRegions ?? []) {
      if (region.polygon.length < 3 || polygonArea(region.polygon) < 1e-3) {
        push('media', `Região ${region.name} (${where}): contorno degenerado.`, {
          kind: 'loadRegion',
          id: region.id,
        }, where)
      }
    }
  }

  // nomes duplicados (leve)
  const names = new Map<string, number>()
  for (const c of project.columns) names.set(c.name, (names.get(c.name) ?? 0) + 1)
  for (const [name, count] of names) {
    if (count > 1) push('leve', `${count} pilares com o mesmo nome "${name}".`)
  }

  // cotas cuja referência deixou de existir (leve: é só anotação)
  for (const plan of project.plans) {
    for (const d of plan.dimensions ?? []) {
      const lost = lostDimRefs(project, plan, d)
      if (lost.length > 0) {
        push(
          'leve',
          `${d.name}: ${lost.length} ponto(s) perderam a referência (elemento excluído) — a cota ficou parada onde estava.`,
          { kind: 'dimension', id: d.id },
          plan.name,
        )
      }
    }
  }

  const order: IssueSeverity[] = ['grave', 'media', 'leve']
  return issues.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity))
}
