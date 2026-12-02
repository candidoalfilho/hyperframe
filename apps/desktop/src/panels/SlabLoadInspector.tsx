import { useMemo } from 'react'
import {
  SLAB_LOAD_SIZE_DEFAULT,
  pointInPolygon,
  sampleSlabLoad,
  slabLoadArea,
  slabLoadG,
  slabLoadLength,
  slabLoadTotal,
  slabLoadUnit,
  wallLoadFromCalc,
  type SlabLoad,
  type WallLoadCalc,
} from '@hyperframe/engine'
import { useStore, type SlabLoadToolKind } from '../store'
import { NumberField } from './NumberField'
import { cm, fmt } from './format'
import { WallCompositionFields } from './InspectorExtras'

/** padrões de inserção da ferramenta "Carga na laje" (painel do projeto) */
export function SlabLoadDefaults() {
  const defaults = useStore((s) => s.defaults)
  const setDefaults = useStore((s) => s.setDefaults)
  const kind = defaults.slabLoadKind ?? 'point'
  const isArea = kind === 'rect' || kind === 'poly' || kind === 'slab'
  const unit = kind === 'line' ? 'kN/m' : isArea ? 'kN/m²' : 'kN'
  /** valores padrão de g por unidade: kN, kN/m e kN/m² */
  const defaultG = (k: SlabLoadToolKind) => (k === 'point' ? 10 : k === 'line' ? 5 : 2)
  const sameUnit = (a: SlabLoadToolKind, b: SlabLoadToolKind) => defaultG(a) === defaultG(b)
  return (
    <div className="field">
      <label className="label">Carga na laje — tipo · g · q ({unit})</label>
      <div className="field-row">
        <select
          className="select"
          aria-label="Tipo de carga na laje"
          style={{ flex: 1.6, minWidth: 0 }}
          value={kind}
          onChange={(e) => {
            const next = e.target.value as SlabLoadToolKind
            // os valores padrão trocam junto com a unidade (kN, kN/m, kN/m²)
            setDefaults({
              slabLoadKind: next,
              ...(sameUnit(kind, next) ? {} : { slabLoadG: defaultG(next), slabLoadQ: 0 }),
            })
          }}
        >
          <option value="point">Pontual (1 clique)</option>
          <option value="line">Linear (2 cliques)</option>
          <optgroup label="Por área (kN/m²)">
            <option value="rect">Região retangular (2 cantos)</option>
            <option value="poly">Região poligonal (vértices + Enter)</option>
            <option value="slab">Laje inteira (1 clique na laje)</option>
          </optgroup>
        </select>
        <NumberField
          value={defaults.slabLoadG ?? defaultG(kind)}
          digits={2}
          min={0}
          max={5000}
          title="Permanente"
          onCommit={(v) => setDefaults({ slabLoadG: v })}
        />
        <NumberField
          value={defaults.slabLoadQ ?? 0}
          digits={2}
          min={0}
          max={5000}
          title="Variável"
          onCommit={(v) => setDefaults({ slabLoadQ: v })}
        />
      </div>
      <div className="faint" style={{ fontSize: 10.5, marginTop: 2 }}>
        {isArea
          ? 'Por área: caixa d’água, equipamento, depósito, enchimento — soma-se ao revestimento e à sobrecarga da laje.'
          : 'Pontual: equipamento, pé de reservatório. Linear: parede apoiada na laje.'}
      </div>
    </div>
  )
}

const round2 = (v: number) => Math.round(v * 100) / 100

export default function SlabLoadInspector({ load }: { load: SlabLoad }) {
  const update = useStore((s) => s.updateSlabLoad)
  const deleteElement = useStore((s) => s.deleteElement)
  const project = useStore((s) => s.project)
  const results = useStore((s) => s.results)

  const plan = useMemo(
    () => project.plans.find((pl) => pl.slabLoads?.some((l) => l.id === load.id)),
    [project.plans, load.id],
  )
  const isLine = load.kind === 'line' && !!load.b
  const isArea = load.kind === 'area' && !!load.polygon
  const length = slabLoadLength(load)
  const unit = slabLoadUnit(load)
  const total = slabLoadTotal(load)
  const size = load.size ?? SLAB_LOAD_SIZE_DEFAULT

  // laje(s) sob a carga: a do ponto inicial e, na linear, a do ponto final
  const slabs = useMemo(() => {
    if (!plan) return []
    // região: as lajes que recebem alguma parcela da carga (as mesmas amostras do cálculo)
    const pts = load.polygon ? sampleSlabLoad(load).map((x) => x.pos) : load.b ? [load.a, load.b] : [load.a]
    const found = new Set<string>()
    for (const p of pts) {
      const s = plan.slabs.find((sl) => pointInPolygon(p, sl.polygon))
      if (s) found.add(s.id)
    }
    return plan.slabs.filter((s) => found.has(s.id))
  }, [plan, load.a, load.b, load.polygon])

  const applyCalc = (next: WallLoadCalc | undefined) => {
    if (!next) {
      update(load.id, { calc: undefined })
      return
    }
    update(load.id, {
      calc: next,
      g: round2(wallLoadFromCalc(next, length).w),
      label: `${next.block} · h ${fmt(next.height, 2)} m`,
    })
  }

  // notas do dimensionamento das lajes sob a carga que falam das concentradas
  const notes = useMemo(() => {
    if (!results) return []
    const out: { slab: string; level: string; status: string; text: string }[] = []
    for (const s of slabs) {
      for (const item of results.slabDesign.filter((x) => x.slabId === s.id)) {
        for (const n of item.notes) {
          if (/oncentrad|Punção sob|JUSTAPOSTAS|Carga linear|Carga pontual|por área/.test(n))
            out.push({ slab: item.name, level: item.levelName, status: item.status, text: n })
        }
        break // mesma planta em vários pavimentos: um basta
      }
    }
    return out
  }, [results, slabs])

  /** a região mudou: `a` acompanha o 1º vértice */
  const setPolygon = (polygon: { x: number; y: number }[]) => update(load.id, { polygon, a: polygon[0] })
  const setVertex = (i: number, axis: 'x' | 'y', v: number) =>
    load.polygon && setPolygon(load.polygon.map((p, j) => (j === i ? { ...p, [axis]: v } : p)))
  const setPoint = (key: 'a' | 'b', axis: 'x' | 'y', v: number) => {
    const p = key === 'a' ? load.a : load.b
    if (!p) return
    update(load.id, { [key]: { ...p, [axis]: v } })
  }

  return (
    <>
      <h3 className="panel-title">
        Carga na laje {load.name} — {isArea ? 'por área' : isLine ? 'linear' : 'pontual'}
      </h3>

      <div className="field">
        <label className="label">Nome</label>
        <input
          className="input"
          style={{ width: '100%' }}
          value={load.name}
          spellCheck={false}
          onChange={(e) => update(load.id, { name: e.target.value })}
        />
      </div>

      {isArea && load.polygon ? (
        <div className="field" data-testid="area-vertices">
          <label className="label">
            Região — {load.polygon.length} vértices · {fmt(slabLoadArea(load), 2)} m² (x · y em m)
          </label>
          {load.polygon.map((p, i) => (
            <div className="field-row" key={i} style={{ marginBottom: 4 }}>
              <NumberField value={p.x} digits={2} min={-500} max={500} onCommit={(v) => setVertex(i, 'x', v)} />
              <NumberField value={p.y} digits={2} min={-500} max={500} onCommit={(v) => setVertex(i, 'y', v)} />
              <button
                className="btn-icon"
                style={{ width: 24, height: 26, flex: 'none' }}
                title="Remover este vértice"
                disabled={load.polygon!.length <= 3}
                onClick={() => setPolygon(load.polygon!.filter((_, j) => j !== i))}
              >
                −
              </button>
            </div>
          ))}
          <button
            className="btn"
            style={{ height: 24, fontSize: 11 }}
            title="Acrescenta um vértice no meio do último lado"
            onClick={() => {
              const poly = load.polygon!
              const a = poly[poly.length - 1]
              const b = poly[0]
              setPolygon([...poly, { x: round2((a.x + b.x) / 2), y: round2((a.y + b.y) / 2) }])
            }}
          >
            + Vértice
          </button>
        </div>
      ) : (
        <div className="field">
          <label className="label">{isLine ? 'Início — x · y (m)' : 'Posição — x · y (m)'}</label>
          <div className="field-row">
            <NumberField value={load.a.x} digits={2} min={-500} max={500} onCommit={(v) => setPoint('a', 'x', v)} />
            <NumberField value={load.a.y} digits={2} min={-500} max={500} onCommit={(v) => setPoint('a', 'y', v)} />
          </div>
        </div>
      )}
      {isLine && load.b && (
        <div className="field">
          <label className="label">Fim — x · y (m) · comprimento {fmt(length, 2)} m</label>
          <div className="field-row">
            <NumberField value={load.b.x} digits={2} min={-500} max={500} onCommit={(v) => setPoint('b', 'x', v)} />
            <NumberField value={load.b.y} digits={2} min={-500} max={500} onCommit={(v) => setPoint('b', 'y', v)} />
          </div>
        </div>
      )}

      <div className="field">
        <label className="label">
          Permanente g · variável q ({unit}){load.calc ? ' — g vem da composição' : ''}
        </label>
        <div className="field-row">
          <NumberField
            value={load.calc ? round2(slabLoadG(load)) : load.g}
            digits={2}
            min={0}
            max={5000}
            disabled={!!load.calc}
            onCommit={(v) => update(load.id, { g: v })}
          />
          <NumberField value={load.q} digits={2} min={0} max={5000} onCommit={(v) => update(load.id, { q: v })} />
        </div>
        <div className="faint" style={{ fontSize: 11, marginTop: 3 }}>
          Resultante: {fmt(total.g, 1)} kN (g) + {fmt(total.q, 1)} kN (q)
          {isArea ? ` — pressão × ${fmt(slabLoadArea(load), 2)} m²` : ''}
        </div>
      </div>

      {isArea ? (
        <div className="faint" style={{ fontSize: 11, lineHeight: 1.5, marginBottom: 10 }}>
          Soma-se ao peso próprio, ao revestimento e à sobrecarga da laje, só dentro da região. A
          parte da região que ficar fora de qualquer laje não é aplicada (a análise avisa).
        </div>
      ) : isLine ? (
        <WallCompositionFields calc={load.calc} length={length} onChange={applyCalc} />
      ) : (
        <div className="field">
          <label className="label">Área carregada — lado em X · lado em Y (cm)</label>
          <div className="field-row">
            <NumberField
              value={cm(size.bx)}
              digits={0}
              min={5}
              max={300}
              onCommit={(v) => update(load.id, { size: { ...size, bx: v / 100 } })}
            />
            <NumberField
              value={cm(size.by)}
              digits={0}
              min={5}
              max={300}
              onCommit={(v) => update(load.id, { size: { ...size, by: v / 100 } })}
            />
          </div>
          <div className="faint" style={{ fontSize: 10.5, marginTop: 2 }}>
            Usada na punção: quanto maior a base de apoio, menor a tensão na laje.
          </div>
        </div>
      )}

      <div className="field">
        <label className="label">Descrição</label>
        <input
          className="input"
          style={{ width: '100%' }}
          value={load.label ?? ''}
          placeholder={isArea ? 'ex.: caixa d’água, depósito, enchimento' : isLine ? 'ex.: parede de vedação' : 'ex.: bomba, pé do reservatório'}
          onChange={(e) => update(load.id, { label: e.target.value || undefined })}
        />
      </div>

      <div className="field">
        <label className="label">Laje sob a carga</label>
        {slabs.length > 0 ? (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {slabs.map((s) => (
              <span key={s.id} className="chip">
                {s.name} ·{' '}
                {s.ribbed?.lattice ? 'treliçada' : s.ribbed ? 'nervurada' : 'maciça'} · h{' '}
                {fmt(s.thickness * 100, 0)} cm
              </span>
            ))}
          </div>
        ) : (
          <div style={{ color: 'var(--err)', fontSize: 11.5 }}>
            Nenhuma laje sob a carga — ela não será aplicada. Mova para dentro de uma laje.
          </div>
        )}
      </div>

      {notes.length > 0 && (
        <div className="field">
          <label className="label">Verificação da laje</label>
          {notes.map((n, i) => (
            <div
              key={i}
              style={{
                fontSize: 11.5,
                lineHeight: 1.5,
                marginBottom: 6,
                paddingLeft: 8,
                borderLeft: `2px solid ${n.status === 'falha' ? 'var(--err)' : n.status === 'atencao' ? 'var(--warn, #e0a030)' : 'var(--ok, #50c878)'}`,
              }}
            >
              <b>{n.slab}</b> — {n.text}
            </div>
          ))}
        </div>
      )}
      {!results && (
        <div className="faint" style={{ fontSize: 11, lineHeight: 1.5, marginBottom: 10 }}>
          Analise para ver o efeito na laje (momentos, punção ou vigotas) e nas vigas de apoio.
        </div>
      )}

      <button
        className="btn"
        style={{ width: '100%', color: 'var(--err)', borderColor: 'rgba(255, 92, 105, 0.45)' }}
        onClick={() => deleteElement({ kind: 'slabLoad', id: load.id })}
      >
        Excluir carga
      </button>
    </>
  )
}
