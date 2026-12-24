import { sanitizeRebarSettings } from '../model/rebarSettings'
import type { Project } from '../model/types'
import { normalizeBeamDz } from '../model/beamAxis'

const MAGIC = 'hyperframe'

export interface ProjectFile {
  magic: typeof MAGIC
  schemaVersion: 1
  savedWith: string
  project: Project
}

export function serializeProject(project: Project): string {
  const file: ProjectFile = {
    magic: MAGIC,
    schemaVersion: 1,
    savedWith: 'HyperFrame 0.2.5',
    project,
  }
  return JSON.stringify(file, null, 2)
}

export class ProjectParseError extends Error {}

export function parseProject(text: string): Project {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new ProjectParseError('Arquivo inválido: não é um JSON válido.')
  }
  const file = raw as Partial<ProjectFile>
  if (file.magic !== MAGIC || !file.project) {
    throw new ProjectParseError('Arquivo inválido: não é um projeto HyperFrame.')
  }
  if (file.schemaVersion !== 1) {
    throw new ProjectParseError(
      `Versão de arquivo não suportada (${String(file.schemaVersion)}).`,
    )
  }
  const p = file.project
  if (!Array.isArray(p.levels) || !Array.isArray(p.plans) || !Array.isArray(p.columns)) {
    throw new ProjectParseError('Arquivo corrompido: estrutura de projeto incompleta.')
  }
  return normalizeProject(p)
}

/** preenche campos introduzidos após o schema 1 original (compatibilidade) */
export function normalizeProject(p: Project): Project {
  for (const plan of p.plans) {
    if (!Array.isArray(plan.loadRegions)) plan.loadRegions = []
    for (const beam of plan.beams) {
      if (beam.openings !== undefined && !Array.isArray(beam.openings)) beam.openings = []
      if (beam.segmentSections !== undefined && !Array.isArray(beam.segmentSections)) {
        beam.segmentSections = undefined
      }
      // deslocamento do eixo (issue #42): só número finito e diferente de zero
      if (beam.offset !== undefined && (typeof beam.offset !== 'number' || !Number.isFinite(beam.offset) || beam.offset === 0)) {
        delete beam.offset
      }
      // viga inclinada (issue #37): um desnível por vértice; some se a viga é plana
      if (beam.dz !== undefined) {
        const dz = Array.isArray(beam.dz) ? normalizeBeamDz(beam.path, beam.dz) : undefined
        if (dz) beam.dz = dz
        else delete beam.dz
      }
    }
  }
  for (const col of p.columns) {
    // rotações antigas: 0 | 90; seções sem `shape` = retangulares (compat)
    if (col.rotationDeg !== 0 && col.rotationDeg !== 90 && col.rotationDeg !== 180 && col.rotationDeg !== 270) {
      col.rotationDeg = 0
    }
  }
  if (!p.settings.soil) {
    p.settings.soil = { sigmaAdm: 250, label: 'Argila rija' }
  }
  if (!p.settings.soilInteraction) {
    p.settings.soilInteraction = {
      enabled: false,
      layers: [
        { thickness: 3, soil: 'argila-arenosa', nspt: 8, label: 'Argila arenosa média' },
        { thickness: 5, soil: 'areia', nspt: 20, label: 'Areia medianamente compacta' },
      ],
      waterDepth: null,
      chFactor: 0.5,
      poisson: 0.3,
    }
  }
  if (!p.settings.costs) {
    p.settings.costs = { enabled: true, concretePerM3: 750, steelPerKg: 9.5, formworkPerM2: 130 }
  }
  if (!p.settings.foundation) {
    p.settings.foundation = {
      type: 'sapata',
      pileCapacity: 600,
      pileDiameter: 0.4,
      pileSpacingFactor: 3,
      pileLabel: 'Hélice contínua φ40',
    }
  }
  if (!p.settings.fire) {
    p.settings.fire = { enabled: true, trrf: 'auto', occupancy: 'A' }
  }
  if (p.settings.notionalImperfections === undefined) p.settings.notionalImperfections = true
  if (p.settings.secondOrderGammaZ === undefined) p.settings.secondOrderGammaZ = true
  if (p.settings.slabMethod === undefined) p.settings.slabMethod = 'marcus'
  if (p.settings.rebar !== undefined) p.settings.rebar = sanitizeRebarSettings(p.settings.rebar)
  if (p.underlay === undefined) p.underlay = null
  if (p.rebarOverrides === undefined) p.rebarOverrides = []
  if (p.foundationOverrides === undefined) p.foundationOverrides = []
  // muros de arrimo: só os que têm traçado e geometria numérica (arquivo editado à mão)
  if (p.retainingWalls !== undefined) {
    p.retainingWalls = (Array.isArray(p.retainingWalls) ? p.retainingWalls : []).filter(
      (w) =>
        Array.isArray(w?.path) &&
        w.path.length >= 2 &&
        w.path.every((pt) => Number.isFinite(pt?.x) && Number.isFinite(pt?.y)) &&
        [w.height, w.stemT, w.baseB, w.toe, w.baseH].every((v) => Number.isFinite(v) && v >= 0),
    )
  }
  for (const plan of p.plans) {
    if (plan.masonryWalls === undefined) plan.masonryWalls = []
    // cotas: só as que têm ao menos dois pontos válidos (arquivo editado à mão)
    if (plan.dimensions !== undefined) {
      plan.dimensions = (Array.isArray(plan.dimensions) ? plan.dimensions : []).filter(
        (d) =>
          Array.isArray(d?.points) &&
          d.points.length >= 2 &&
          d.points.every((pt) => Number.isFinite(pt?.p?.x) && Number.isFinite(pt?.p?.y)),
      )
    }
  }
  return p
}
