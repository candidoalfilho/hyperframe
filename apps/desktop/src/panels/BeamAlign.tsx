import {
  beamFaceOffset,
  beamOuterSide,
  beamOverhangs,
  beamSideLabel,
  type Beam,
  type BeamAlignSide,
  type Project,
} from '@hyperframe/engine'
import { NumberField } from './NumberField'

/**
 * Alinhamento da viga pela face do pilar (issue #42). A viga continua lançada
 * e ligada pelo traçado; o que muda é o deslocamento do eixo da seção
 * (`Beam.offset`). Vistas puras: recebem o projeto e devolvem o novo
 * deslocamento por `onOffset`.
 */

const cmTxt = (m: number) => String(Math.round(m * 1000) / 10).replace('.', ',')
const SIDE_TXT = { 'de cima': 'Face de cima', 'de baixo': 'Face de baixo', esquerda: 'Face esquerda', direita: 'Face direita' } as const

/** o que sobra da viga para fora de cada pilar, em texto */
export function beamOverhangText(project: Pick<Project, 'levels' | 'columns'>, planId: string, beam: Beam): string {
  const over = beamOverhangs(project, planId, beam)
  if (over.length === 0) return 'A viga não cruza nenhum pilar.'
  const parts: string[] = []
  for (const o of over) {
    for (const side of ['left', 'right'] as BeamAlignSide[]) {
      const v = o[side]
      if (v > 0.005) parts.push(`${o.column}: ${cmTxt(v)} cm (${beamSideLabel(beam, side)})`)
    }
  }
  return parts.length === 0
    ? 'A largura da viga fica dentro da seção dos pilares.'
    : `Passa da face do pilar — ${parts.join(' · ')}.`
}

export function BeamAlignView({
  beam,
  project,
  planId,
  onOffset,
}: {
  beam: Beam
  project: Pick<Project, 'levels' | 'columns'>
  planId: string
  onOffset: (offset: number) => void
}) {
  const off = beam.offset ?? 0
  const faces = (['left', 'right'] as BeamAlignSide[]).map((side) => ({
    side,
    label: SIDE_TXT[beamSideLabel(beam, side)],
    align: beamFaceOffset(project, planId, beam, side),
  }))
  // na tela: cima/esquerda primeiro
  if (faces[0].label !== 'Face de cima' && faces[0].label !== 'Face esquerda') faces.reverse()
  const same = (v: number) => Math.abs(v - off) < 5e-4
  const active = faces.find((f) => f.align && same(f.align.offset) && !same(0))
  const btn = (label: string, on: boolean, disabled: boolean, title: string, click: () => void) => (
    <button
      key={label}
      className="btn"
      disabled={disabled}
      title={title}
      style={{ flex: 1, padding: '4px 2px', fontSize: 11.5, ...(on ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : {}) }}
      onClick={click}
    >
      {label}
    </button>
  )
  return (
    <div className="field" data-testid="beam-align">
      <label className="label">Alinhamento com os pilares</label>
      <div className="field-row">
        {btn(
          faces[0].label,
          active === faces[0],
          !faces[0].align,
          'Encosta esta face da viga na face dos pilares',
          () => faces[0].align && onOffset(faces[0].align.offset),
        )}
        {btn('Eixo', same(0), false, 'Viga centrada no traçado', () => onOffset(0))}
        {btn(
          faces[1].label,
          active === faces[1],
          !faces[1].align,
          'Encosta esta face da viga na face dos pilares',
          () => faces[1].align && onOffset(faces[1].align.offset),
        )}
      </div>
      <div className="field-row" style={{ marginTop: 6, alignItems: 'center' }}>
        <span className="muted" style={{ fontSize: 11.5, flex: 1 }}>
          Deslocamento do eixo (cm)
        </span>
        <NumberField
          value={Math.round(off * 1000) / 10}
          digits={1}
          min={-60}
          max={60}
          style={{ width: 70 }}
          title="Positivo: à esquerda de quem percorre o traçado da viga"
          onCommit={(v) => onOffset(v / 100)}
        />
      </div>
      <div className="faint" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 4 }}>
        {beamOverhangText(project, planId, beam)}
        {active?.align && active.align.others.length > 0
          ? ` ${active.align.others.join(', ')} não ${active.align.others.length === 1 ? 'está alinhado' : 'estão alinhados'} com os demais.`
          : ''}{' '}
        O traçado e as ligações não mudam: só a seção se desloca, e a análise considera a
        excentricidade no pilar.
      </div>
    </div>
  )
}

/** novos deslocamentos para alinhar várias vigas pela face de FORA da planta */
export function outerFaceOffsets(
  project: Pick<Project, 'levels' | 'columns' | 'plans'>,
  beamIds: string[],
): { id: string; offset: number }[] {
  const out: { id: string; offset: number }[] = []
  for (const plan of project.plans) {
    for (const beam of plan.beams) {
      if (!beamIds.includes(beam.id)) continue
      const a = beamFaceOffset(project, plan.id, beam, beamOuterSide(project, plan.id, beam))
      if (a) out.push({ id: beam.id, offset: a.offset })
    }
  }
  return out
}
