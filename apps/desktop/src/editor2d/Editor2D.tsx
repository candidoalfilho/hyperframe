import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  dimDirection,
  dimStyleOf,
  dist,
  lostDimRefs,
  type Column,
  type Dimension,
  type ElementRef,
  type FloorPlan,
  type Grid,
  type SlabLoad,
  type Vec2,
  beamPlanOutlines,
  columnFootprint,
  columnIsInclined,
  columnTopPos,
  columnsAtLevel,
  retainingWallLevelIds,
} from '@hyperframe/engine'
import { selectedRefs, useActivePlan, useStore, type AiGhost } from '../store'
import {
  fitBounds,
  screenToWorld,
  useViewport,
  zoomAt,
  type WorldBounds,
} from './useViewport'
import { eventPoint } from '../ui/zoom'
import { buildSnapData, computeSnap, roundPoint05, type SnapData } from './snap'
import {
  degTxt,
  deltaAlong,
  gestureAngle,
  isXfTool,
  mTxt,
  shiftGhosts,
  turnGhosts,
  type XfStage,
} from './transformTool'
import TransformBar, { focusXfMain } from './TransformBar'
import { copySteps } from '../store/transform'
import { hitTest, marqueeHits, nearestBeam, wallLoadOnBeamAt, type HitContext } from './hittest'
import GridLayer from './layers/GridLayer'
import UnderlayLayer from './layers/UnderlayLayer'
import AxesLayer from './layers/AxesLayer'
import SlabToolBar from './SlabToolBar'
import { slabHandles, type SlabHandle } from './slabHandles'
import SlabsLayer from './layers/SlabsLayer'
import RegionsLayer from './layers/RegionsLayer'
import BeamsLayer from './layers/BeamsLayer'
import ColumnsLayer from './layers/ColumnsLayer'
import WallLoadsLayer from './layers/WallLoadsLayer'
import FoundationsLayer from './layers/FoundationsLayer'
import PreviewLayer, { type CursorSnap } from './layers/PreviewLayer'
import GhostLayer from './layers/GhostLayer'
import SelectionOverlay from './layers/SelectionOverlay'
import TempDimsLayer, { tempDimLabelPos } from './layers/TempDimsLayer'
import { beamTempDims, columnTempDims, parseTempDim, tempDimText, type TempDim } from './tempDims'
import { centerFromAnchor } from '../store/align'
import RetainingWallsLayer from './layers/RetainingWallsLayer'
import MeasureLayer from './layers/MeasureLayer'
import RigidArmsLayer from './layers/RigidArmsLayer'
import SlabLoadsLayer from './layers/SlabLoadsLayer'
import DimensionsLayer from './layers/DimensionsLayer'
import { dimFromPicks } from './dimTool'

const ORTHO_MAX_RAD = (15 * Math.PI) / 180
/** tolerância de snap em px de tela */
const SNAP_PX = 12

/** bbox de mundo do conteúdo (eixos + pilares + vigas + lajes) */
function contentBounds(grid: Grid, columns: Column[], plan: FloorPlan | null): WorldBounds {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const add = (p: Vec2) => {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  for (const a of grid.xAxes) {
    minX = Math.min(minX, a.pos)
    maxX = Math.max(maxX, a.pos)
  }
  for (const a of grid.yAxes) {
    minY = Math.min(minY, a.pos)
    maxY = Math.max(maxY, a.pos)
  }
  for (const c of columns) add(c.pos)
  if (plan) {
    for (const b of plan.beams) for (const p of b.path) add(p)
    for (const s of plan.slabs) for (const p of s.polygon) add(p)
  }
  if (!isFinite(minX) || !isFinite(maxX)) {
    minX = 0
    maxX = 10
  }
  if (!isFinite(minY) || !isFinite(maxY)) {
    minY = 0
    maxY = 10
  }
  return { minX, minY, maxX, maxY }
}

/**
 * trava ortogonal: zera dx ou dy quando a direção está a menos de 15° de um
 * eixo; com strict (modo ORTO ligado, como o ORTHOMODE/F8 do AutoCAD) trava
 * SEMPRE no eixo dominante
 */
function applyOrtho(last: Vec2, p: Vec2, strict = false): Vec2 {
  const dx = p.x - last.x
  const dy = p.y - last.y
  const adx = Math.abs(dx)
  const ady = Math.abs(dy)
  if (adx < 1e-9 && ady < 1e-9) return p
  if (!strict) {
    const dev = Math.atan2(Math.min(adx, ady), Math.max(adx, ady))
    if (dev > ORTHO_MAX_RAD) return p
  }
  return adx > ady ? { x: p.x, y: last.y } : { x: last.x, y: p.y }
}

/** arredonda ao passo de 0,05 m */
const r05 = (v: number) => Math.round(v / 0.05) * 0.05

/** traço-fantasma de uma carga sobre laje (a pontual vira uma cruz curta; a por área, o contorno) */
const slabLoadGhost = (l: SlabLoad): Vec2[] =>
  l.polygon
    ? [...l.polygon.map((p) => ({ ...p })), { ...l.polygon[0] }]
    : l.b
      ? [{ ...l.a }, { ...l.b }]
      : [{ x: l.a.x - 0.12, y: l.a.y }, { x: l.a.x + 0.12, y: l.a.y }]

/** retângulo de cantos opostos a e b */
const rectOf = (a: Vec2, b: Vec2): Vec2[] => [
  { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
  { x: Math.max(a.x, b.x), y: Math.min(a.y, b.y) },
  { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) },
  { x: Math.min(a.x, b.x), y: Math.max(a.y, b.y) },
]

/**
 * o que as ferramentas de transformação alcançam: a seleção, com a carga de
 * parede trocada pela viga em que ela se apoia (a carga segue a viga)
 */
function xfRefs(s: {
  selection: ElementRef | null
  multi: ElementRef[]
  project: { plans: { wallLoads: { id: string; beamId: string }[] }[] }
}): ElementRef[] {
  const out: ElementRef[] = []
  const push = (r: ElementRef) => {
    if (!out.some((x) => x.kind === r.kind && x.id === r.id)) out.push(r)
  }
  for (const r of selectedRefs(s)) {
    if (r.kind !== 'wallLoad') {
      push(r)
      continue
    }
    for (const pl of s.project.plans) {
      const wl = pl.wallLoads.find((w) => w.id === r.id)
      if (wl) push({ kind: 'beam', id: wl.beamId })
    }
  }
  return out
}

/** estado de um arrasto de elemento (ferramenta selecionar) */
interface DragState {
  /** 'group' = conjunto selecionado · 'marquee' = janela de seleção no vazio */
  kind:
    | 'column'
    | 'beam'
    | 'loadRegion'
    | 'slabLoad'
    | 'slabVertex'
    | 'dimension'
    | 'mwall'
    | 'rwall'
    | 'group'
    | 'marquee'
  id: string
  name: string
  /** ponto de mundo onde o arrasto começou */
  start: Vec2
  /** ponto de tela do pointerdown (p/ limiar de 5 px) */
  startScreen: Vec2
  moved: boolean
  /** pilar: posição original; demais: polilinha/polígono original */
  colStart?: Vec2
  path?: Vec2[]
  bw?: number
  /** snap sem o próprio elemento (só p/ pilar) */
  snap?: ReturnType<typeof buildSnapData>
  /** proposta corrente: pilar = posição nova; demais = delta */
  proposal?: Vec2
  /** grupo: elementos e geometria-base dos fantasmas */
  refs?: ElementRef[]
  ghosts?: AiGhost[]
  /** clique sem arrasto: em membro do grupo, reduz a seleção a ele; em viga já
   *  selecionada, alterna p/ a carga de parede sobre ela */
  clickSelect?: ElementRef
  /** janela com Shift: soma à seleção atual */
  additive?: boolean
  /** cota arrastada: a original e o afastamento proposto */
  dim?: Dimension
  dimOffset?: number
  /** alça do contorno da laje arrastada */
  handle?: SlabHandle
}

export default function Editor2D() {
  // ---- store ----
  const grid = useStore((s) => s.project.grid)
  // pilar inclinado (issue #37): na planta ele aparece onde o eixo cruza o
  // nível ativo. Sem inclinado, `columns` é a própria lista do projeto.
  const baseColumns = useStore((s) => s.project.columns)
  const projectLevels = useStore((s) => s.project.levels)
  const viewLevelId = useStore((s) => s.activeLevelId)
  const columns = useMemo(
    () => columnsAtLevel({ columns: baseColumns, levels: projectLevels }, viewLevelId),
    [baseColumns, projectLevels, viewLevelId],
  )
  const columnLeans = useMemo(
    () =>
      baseColumns.filter(columnIsInclined).map((c) => ({ id: c.id, base: c.pos, top: columnTopPos(c) })),
    [baseColumns],
  )
  const underlay = useStore((s) => s.project.underlay ?? null)
  const dimStyleRaw = useStore((s) => s.project.dimStyle)
  const dimStyle = useMemo(() => dimStyleOf({ dimStyle: dimStyleRaw }), [dimStyleRaw])
  const foundations = useStore((s) => s.results?.foundations ?? null)
  const isLowestLevel = useStore((s) => s.activeLevelId === s.project.levels[0]?.id)
  // braços rígidos viga–pilar do modelo analisado, no nível ativo
  const analysisModel = useStore((s) => s.results?.model ?? null)
  const activeLevelIndex = useStore((s) =>
    [...s.project.levels]
      .sort((a, b) => a.elevation - b.elevation)
      .findIndex((l) => l.id === s.activeLevelId),
  )
  const plan = useActivePlan()
  // muros de arrimo: escopo de projeto; aparecem nas plantas entre a base e o topo
  const allRetaining = useStore((s) => s.project.retainingWalls)
  const levels = useStore((s) => s.project.levels)
  const activeLevelId = useStore((s) => s.activeLevelId)
  const retainingWalls = useMemo(
    () =>
      (allRetaining ?? []).filter((w) =>
        retainingWallLevelIds({ levels }, w).includes(activeLevelId),
      ),
    [allRetaining, levels, activeLevelId],
  )
  // contorno das vigas com os encontros fechados; os pilares escondem o que passa por dentro
  const beamOutlines = useMemo(
    () => beamPlanOutlines(plan?.beams ?? [], columns.map((c) => columnFootprint(c))),
    [plan?.beams, columns],
  )
  const tool = useStore((s) => s.tool)
  const display = useStore((s) => s.display)
  const selection = useStore((s) => s.selection)
  const multi = useStore((s) => s.multi)
  const hoverRef = useStore((s) => s.hoverRef)
  const defaults = useStore((s) => s.defaults)
  const aiGhost = useStore((s) => s.aiGhost)

  // ---- viewport ----
  const containerRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const { size, vp, setVp } = useViewport(containerRef)

  // ---- estado local de interação ----
  const [spaceDown, setSpaceDown] = useState(false)
  const [handMode, setHandMode] = useState(false)
  // ORTO e referências a objetos ficam no store: a barra de status também os mostra
  const orthoMode = useStore((s) => s.ortho)
  const osnap = useStore((s) => s.osnap)
  const [panning, setPanning] = useState(false)
  const panRef = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null)

  // arrasto de elemento (ferramenta selecionar) — commit único no pointerup
  const dragRef = useRef<DragState | null>(null)
  const [dragGhosts, setDragGhosts] = useState<AiGhost[]>([])
  /** janela de seleção em andamento (mundo) + sentido (direita→esquerda = crossing) */
  const [marquee, setMarquee] = useState<{ a: Vec2; b: Vec2; crossing: boolean } | null>(null)
  /** medição concluída (Enter/duplo-clique): fica na tela até o próximo clique */
  const [measureDone, setMeasureDone] = useState(false)
  /** cota: pontos concluídos — o próximo clique posiciona a linha de cota */
  const [dimPlacing, setDimPlacing] = useState(false)
  /** cota sendo arrastada (prévia com o novo afastamento) */
  const [dimDrag, setDimDrag] = useState<Dimension | null>(null)

  const [chain, setChain] = useState<Vec2[]>([])
  const chainRef = useRef<Vec2[]>(chain)
  chainRef.current = chain

  const [cursorSnap, setCursorSnap] = useState<CursorSnap | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef(0)

  // ---- derivados ----
  const bounds = useMemo(() => contentBounds(grid, columns, plan), [grid, columns, plan])
  const ext = useMemo<WorldBounds>(
    () => ({
      minX: bounds.minX - 2,
      minY: bounds.minY - 2,
      maxX: bounds.maxX + 2,
      maxY: bounds.maxY + 2,
    }),
    [bounds],
  )
  // lajes, regiões, muros e cargas pontuais também dão referência
  const snapExtras = useMemo(
    () => ({
      polygons: [
        ...(plan?.slabs ?? []).map((x) => x.polygon),
        ...(plan?.loadRegions ?? []).map((r) => r.polygon),
      ],
      paths: [...(plan?.masonryWalls ?? []).map((w) => w.path), ...retainingWalls.map((w) => w.path)],
      points: (plan?.slabLoads ?? []).filter((l) => l.kind === 'point').map((l) => l.a),
    }),
    [plan, retainingWalls],
  )
  const snapData = useMemo(
    () => buildSnapData(grid, columns, plan?.beams ?? [], snapExtras),
    [grid, columns, plan, snapExtras],
  )
  /** referência a objeto sob o cursor, com os modos ligados (F3 desliga tudo) */
  const snapAt = (raw: Vec2, data: SnapData, from?: Vec2 | null) =>
    osnap.on ? computeSnap(raw, data, SNAP_PX / vp.k, { modes: osnap.modes, from }) : null

  // ---- mover / copiar / rotacionar (issue #43) ----
  const [xf, setXf] = useState<{ stage: XfStage; base: Vec2 | null }>({ stage: 'pick', base: null })
  const xfRef = useRef(xf)
  xfRef.current = xf
  /** fantasmas dos elementos na posição original (base da prévia) */
  const xfBaseGhosts = useRef<AiGhost[]>([])
  const [xfGhosts, setXfGhosts] = useState<AiGhost[]>([])
  /** proposta do cursor na etapa de destino */
  const [xfLive, setXfLive] = useState<{ point: Vec2; delta: Vec2; angle: number } | null>(null)
  const xfLiveRef = useRef(xfLive)
  xfLiveRef.current = xfLive

  // ---- fit inicial (quando o tamanho chega do ResizeObserver) ----
  const fitted = useRef(false)
  useEffect(() => {
    if (!fitted.current && size.w > 0 && size.h > 0) {
      fitted.current = true
      setVp(fitBounds(size, ext))
    }
  }, [size, ext, setVp])

  const fitView = () => setVp(fitBounds(size, ext))

  /** zoom por botão, centrado no meio do viewport (funciona sem roda/gesto) */
  const zoomBy = (factor: number) => {
    const el = svgRef.current
    if (!el) return
    setVp((v) => zoomAt(v, { x: el.clientWidth / 2, y: el.clientHeight / 2 }, factor))
  }

  // ---- zoom com roda (nativo, passive:false, centrado no cursor) ----
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const pt = eventPoint(el, e)
      const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY
      const factor = Math.pow(1.1, -dy / 100)
      setVp((v) => zoomAt(v, pt, factor))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setVp])

  // ---- espaço = pan ----
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return
      if (e.code === 'Space') {
        e.preventDefault()
        setSpaceDown(true)
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceDown(false)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  // ---- F8 = modo ORTO (como no AutoCAD) · Escape cancela arrasto ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F8') {
        e.preventDefault()
        const st = useStore.getState()
        st.setOrtho(!st.ortho)
      } else if (e.key === 'F3') {
        // F3 = referências a objetos, como no AutoCAD
        e.preventDefault()
        const st = useStore.getState()
        st.setOsnap({ on: !st.osnap.on })
      } else if (e.key === 'Escape' && dragRef.current) {
        e.preventDefault()
        e.stopPropagation()
        dragRef.current = null
        setDragGhosts([])
        setDimDrag(null)
        setMarquee(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // ---- toast ----
  const showToast = useCallback((msg: string) => {
    setToast(msg)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2500)
  }, [])
  useEffect(() => () => window.clearTimeout(toastTimer.current), [])

  // ---- laje pelo contorno desenhado: false = contorno recusado (continua editável) ----
  const createSlabContour = useCallback(
    (c: Vec2[]): boolean => {
      const r = useStore.getState().addSlabContour(c)
      if (r.status === 'invalid') {
        showToast('Contorno inválido: os lados se cruzam ou a área é nula')
        return false
      }
      if (r.status === 'exists') showToast('Já existe laje em toda essa área')
      else if (r.count > 1) showToast(`${r.count} lajes criadas: o contorno foi dividido nas vigas`)
      return true
    },
    [showToast],
  )

  // ---- Enter finaliza / Escape cancela a polilinha (viga/região) ----
  // (captura antes do handler global do App, que trocaria a ferramenta)
  const finishChain = useCallback(() => {
    const c = chainRef.current
    const t = useStore.getState().tool
    if (t === 'beam' || t === 'mwall' || t === 'rwall') {
      if (c.length >= 2) {
        if (t === 'beam') useStore.getState().addBeamPath(c)
        else if (t === 'rwall') {
          useStore.getState().addRetainingWallPath(c)
          useStore.getState().setTool('select')
        } else useStore.getState().addMasonryWallPath(c)
      }
      setChain([])
    } else if (t === 'measure') {
      if (c.length >= 2) setMeasureDone(true)
      else setChain([])
    } else if (t === 'slabload') {
      // região poligonal: Enter/duplo-clique fecha o contorno
      const st = useStore.getState()
      if ((st.defaults.slabLoadKind ?? 'point') === 'poly' && c.length > 0) {
        if (c.length < 3) {
          showToast('A região precisa de pelo menos 3 pontos')
          return
        }
        if (!st.addSlabAreaLoad(c)) showToast('Região sem área')
      }
      setChain([])
    } else if (t === 'slab') {
      // contorno livre: Enter/duplo-clique fecha
      if (c.length > 0 && c.length < 3) {
        showToast('O contorno precisa de pelo menos 3 pontos')
        return
      }
      if (c.length >= 3 && !createSlabContour(c)) return
      setChain([])
    } else if (t === 'dim') {
      // pontos concluídos: falta posicionar a linha de cota
      if (c.length >= 2) setDimPlacing(true)
      else setChain([])
    } else if (t === 'region') {
      if (c.length < 3) {
        showToast('Região precisa de pelo menos 3 pontos')
        return
      }
      useStore.getState().addLoadRegion(c)
      setChain([])
    }
  }, [showToast, createSlabContour])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = useStore.getState().tool
      if (
        t !== 'beam' &&
        t !== 'region' &&
        t !== 'mwall' &&
        t !== 'rwall' &&
        t !== 'measure' &&
        t !== 'slabload' &&
        t !== 'slab' &&
        t !== 'dim'
      )
        return
      // dentro de um campo (comprimento digitado), Enter e Esc são do campo
      const el = e.target as HTMLElement
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return
      if (e.key === 'Escape' && chainRef.current.length > 0) {
        e.preventDefault()
        e.stopPropagation()
        setChain([])
        setMeasureDone(false)
        setDimPlacing(false)
      } else if (e.key === 'Enter' && chainRef.current.length > 0) {
        e.preventDefault()
        finishChain()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [finishChain])

  // ---- transformação: Enter confirma/encerra · Esc sai sem perder a seleção · número vai p/ a faixa ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState()
      if (!isXfTool(st.tool)) return
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const stage = xfRef.current.stage
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        st.setTool('select')
      } else if (e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        if (stage === 'pick') {
          if (xfRefs(st).length > 0) setXf({ stage: 'base', base: null })
        } else if (st.tool === 'copy') st.setTool('select')
      } else if (stage !== 'pick' && /^[0-9,.\-]$/.test(e.key)) {
        // número digitado sobre a planta: o foco vai ao campo da faixa ANTES de o
        // caractere entrar — sem preventDefault, a própria tecla já é escrita nele
        if (focusXfMain()) e.stopPropagation()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // ---- limpeza ao trocar ferramenta / nível ----
  const planId = plan?.id ?? null
  useEffect(() => {
    setChain([])
    setMeasureDone(false)
    setDimPlacing(false)
    setCursorSnap(null)
    const st = useStore.getState()
    if (st.hoverRef) st.setHover(null)
    // transformação: com seleção, vai direto ao ponto-base; sem, escolhe primeiro
    setXfGhosts([])
    setXfLive(null)
    setXf({ stage: isXfTool(tool) && xfRefs(st).length > 0 ? 'base' : 'pick', base: null })
  }, [tool, planId, defaults.slabMode])

  // ---- helpers de evento ----
  // em px CSS do SVG — eventPoint compensa o zoom da UI (⌘+/modo apresentação)
  const toScreenPt = (e: { clientX: number; clientY: number }): Vec2 =>
    eventPoint(svgRef.current!, e)

  const setHoverIfChanged = (ref: ElementRef | null) => {
    const st = useStore.getState()
    const cur = st.hoverRef
    if ((cur?.kind ?? null) === (ref?.kind ?? null) && (cur?.id ?? null) === (ref?.id ?? null))
      return
    st.setHover(ref)
  }

  /** ponto efetivo do cursor por ferramenta: snap > orto (viga/região) > arredondar 0,05 m */
  const effectiveCursor = (raw: Vec2, alt: boolean): CursorSnap => {
    if (tool === 'column') {
      const snap = snapAt(raw, snapData)
      return snap ?? { point: roundPoint05(raw), kind: null }
    }
    if (isXfTool(tool)) {
      const from = xf.stage === 'dest' ? xf.base : null
      const snap = snapAt(raw, snapData, from)
      if (snap) return snap
      // rotação: o cursor só dá a direção — o ângulo é arredondado à parte
      if (tool === 'rotate' && from) return { point: raw, kind: null }
      let pt = roundPoint05(raw)
      if (from && !alt) pt = applyOrtho(from, pt, orthoMode)
      return { point: pt, kind: null }
    }
    if (
      tool === 'beam' ||
      tool === 'region' ||
      tool === 'mwall' ||
      tool === 'rwall' ||
      tool === 'measure' ||
      tool === 'slabload' ||
      tool === 'slab' ||
      tool === 'dim'
    ) {
      const c = chainRef.current
      const snap = snapAt(raw, snapData, c[c.length - 1] ?? null)
      if (snap) return snap
      let pt = roundPoint05(raw)
      // posicionando a linha de cota não há trava: o cursor só define o afastamento
      if (c.length > 0 && !alt && !(tool === 'dim' && dimPlacing))
        pt = applyOrtho(c[c.length - 1], pt, orthoMode)
      return { point: pt, kind: null }
    }
    return { point: raw, kind: null }
  }

  /** fantasmas (posição atual) de um conjunto de elementos — arrasto e transformação */
  const ghostsFor = (group: ElementRef[]): AiGhost[] => {
    const ghosts: AiGhost[] = []
    for (const r of group) {
      if (r.kind === 'column') {
        const c = columns.find((x) => x.id === r.id)
        if (c) ghosts.push({ kind: 'column', pts: [c.pos], mode: 'add', label: '' })
      } else if (r.kind === 'beam') {
        const b = plan?.beams.find((x) => x.id === r.id)
        if (b) ghosts.push({ kind: 'beam', pts: b.path, bw: b.section.bw, mode: 'add', label: '' })
      } else if (r.kind === 'slab') {
        const sl = plan?.slabs.find((x) => x.id === r.id)
        if (sl) ghosts.push({ kind: 'slab', pts: sl.polygon, mode: 'add', label: '' })
      } else if (r.kind === 'loadRegion') {
        const rg = plan?.loadRegions.find((x) => x.id === r.id)
        if (rg) ghosts.push({ kind: 'slab', pts: rg.polygon, mode: 'add', label: '' })
      } else if (r.kind === 'slabLoad') {
        const l = plan?.slabLoads?.find((x) => x.id === r.id)
        if (l) ghosts.push({ kind: 'beam', pts: slabLoadGhost(l), bw: 0.06, mode: 'add', label: '' })
      } else if (r.kind === 'retainingWall') {
        const w = retainingWalls.find((x) => x.id === r.id)
        if (w) ghosts.push({ kind: 'beam', pts: w.path, bw: w.stemT, mode: 'add', label: '' })
      } else if (r.kind === 'dimension') {
        const d = plan?.dimensions?.find((x) => x.id === r.id)
        if (d) ghosts.push({ kind: 'beam', pts: d.points.map((q) => q.p), bw: 0.04, mode: 'add', label: '' })
      }
    }
    return ghosts
  }

  // ---- transformação: aplicar ----
  const xfDone = (keep: boolean) => {
    setXfGhosts([])
    setXfLive(null)
    if (!keep) useStore.getState().setTool('select')
  }
  /** mover ou copiar pelo deslocamento */
  const applyXfDelta = (delta: Vec2, copies = 1) => {
    const st = useStore.getState()
    const refs = xfRefs(st)
    if (refs.length === 0 || (Math.abs(delta.x) < 1e-9 && Math.abs(delta.y) < 1e-9)) return
    if (st.tool === 'copy') {
      const r = st.copyElements(refs, copySteps(delta, copies))
      if (r === 'duplicate') showToast('A cópia de um pilar cairia sobre um pilar que já existe')
      else if (r !== 'none') {
        showToast(`${r.created} ${r.created === 1 ? 'elemento copiado' : 'elementos copiados'}`)
        // segue na ferramenta: o próximo clique é outra cópia, do mesmo ponto-base
        setXfGhosts([])
        setXfLive(null)
      }
      return
    }
    if (st.moveElements(refs, delta) === 'duplicate') {
      showToast('Há um pilar parado na posição de destino')
      return
    }
    xfDone(false)
  }
  const applyXfAngle = (deg: number) => {
    const st = useStore.getState()
    const refs = xfRefs(st)
    const base = xfRef.current.base
    if (refs.length === 0 || !base) return
    const r = st.rotateElements(refs, base, deg)
    if (r === 'duplicate') return showToast('Um pilar girado cairia sobre um pilar que fica parado')
    if (r === 'none') return showToast('Nada a girar')
    if (r.columnsNotTurned > 0) {
      showToast(
        `A seção do pilar só gira de 90 em 90° — ${r.columnsNotTurned} ${r.columnsNotTurned === 1 ? 'pilar mudou' : 'pilares mudaram'} de lugar sem girar a seção`,
      )
    }
    xfDone(false)
  }
  /** elementos prontos, vai ao ponto-base */
  const confirmXfPick = () => {
    if (xfRefs(useStore.getState()).length === 0) return showToast('Selecione ao menos um elemento')
    setXf({ stage: 'base', base: null })
  }

  const hitCtx = (): HitContext => ({
    columns,
    beams: plan?.beams ?? [],
    slabs: plan?.slabs ?? [],
    wallLoads: plan?.wallLoads ?? [],
    loadRegions: plan?.loadRegions ?? [],
    slabLoads: plan?.slabLoads ?? [],
    dimensions: display.showDims ? (plan?.dimensions ?? []) : [],
    dimStyle,
    retainingWalls,
    showLoads: display.showLoads,
    showSlabs: display.showSlabs,
    k: vp.k,
  })

  // alças do contorno da laje selecionada
  const handles: SlabHandle[] =
    tool === 'select' && selection?.kind === 'slab' && display.showSlabs && selectedRefs({ selection, multi }).length === 1
      ? slabHandles(plan?.slabs.find((x) => x.id === selection.id) ?? null, hitCtx(), vp.k)
      : []

  // ---- ponteiro ----
  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const s = toScreenPt(e)
    // pan: botão do meio OU espaço/modo mão + botão esquerdo
    if (e.button === 1 || (e.button === 0 && (spaceDown || handMode))) {
      e.preventDefault()
      panRef.current = { px: s.x, py: s.y, ox: vp.ox, oy: vp.oy }
      setPanning(true)
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    if (e.button !== 0) return
    const raw = screenToWorld(vp, s)
    const st = useStore.getState()
    switch (tool) {
      case 'select': {
        const ctx = hitCtx()
        const hit = hitTest(raw, ctx)
        const group = selectedRefs(st)
        const startDrag = (d: Omit<DragState, 'start' | 'startScreen' | 'moved'>) => {
          dragRef.current = { ...d, start: raw, startScreen: s, moved: false }
          e.currentTarget.setPointerCapture(e.pointerId)
        }
        // Shift: soma/retira da seleção; no vazio, janela que soma
        if (e.shiftKey) {
          // Shift+clique soma/retira; Shift+arrasto (no vazio ou sobre laje) abre
          // janela que soma — o clique só vale se não virar arrasto
          if (!hit || hit.kind === 'slab') {
            startDrag({ kind: 'marquee', id: '', name: '', additive: true, clickSelect: hit ?? undefined })
          } else {
            st.toggleSelect(hit)
          }
          break
        }
        // clique em elemento de um grupo selecionado: arrasta o grupo inteiro
        if (hit && group.length > 1 && group.some((r) => r.kind === hit.kind && r.id === hit.id)) {
          const ghosts = ghostsFor(group)
          if (ghosts[0]) ghosts[0] = { ...ghosts[0], label: `mover ${group.length} elementos` }
          startDrag({ kind: 'group', id: hit.id, name: '', refs: group, ghosts, clickSelect: hit })
          break
        }
        // alça do contorno da laje selecionada (só onde não há pilar nem viga embaixo)
        const handle = handles.find((h) => Math.hypot(h.pos.x - raw.x, h.pos.y - raw.y) * vp.k <= 8)
        if (handle && selection) {
          startDrag({
            kind: 'slabVertex',
            id: selection.id,
            name: '',
            handle,
            clickSelect: hit ?? undefined,
            snap: buildSnapData(grid, columns, plan?.beams ?? [], {
              ...snapExtras,
              polygons: (plan?.slabs ?? []).filter((x) => x.id !== selection.id).map((x) => x.polygon),
            }),
          })
          break
        }
        // clicar de novo na viga já selecionada alterna p/ a carga de parede dela
        const wasSelected = !!hit && st.selection?.kind === hit.kind && st.selection.id === hit.id
        const wl = hit?.kind === 'beam' && wasSelected ? wallLoadOnBeamAt(raw, ctx, hit.id) : null
        const clickSelect: ElementRef | undefined = wl ? { kind: 'wallLoad', id: wl.id } : undefined
        st.select(hit)
        if (!hit || hit.kind === 'slab') {
          // arrasto no vazio — ou a partir de uma laje, que não se move sozinha
          // e cobre quase toda a planta: janela de seleção. Clique simples numa
          // laje continua selecionando a laje.
          startDrag({ kind: 'marquee', id: '', name: '' })
          break
        }
        // prepara possível arrasto (vira movimento após 5 px) — lajes seguem
        // as vigas e cargas de parede seguem a viga, então não são arrastáveis
        if (hit.kind === 'column') {
          const c = columns.find((x) => x.id === hit.id)
          if (c) {
            startDrag({
              kind: 'column',
              id: c.id,
              name: c.name,
              colStart: { ...c.pos },
              snap: buildSnapData(
                grid,
                columns.filter((x) => x.id !== c.id),
                plan?.beams ?? [],
              ),
            })
          }
        } else if (hit.kind === 'beam') {
          const b = plan?.beams.find((x) => x.id === hit.id)
          if (b) {
            startDrag({
              kind: 'beam',
              id: b.id,
              name: b.name,
              path: b.path.map((p) => ({ ...p })),
              bw: b.section.bw,
              clickSelect,
            })
          }
        } else if (hit.kind === 'loadRegion') {
          const r = plan?.loadRegions.find((x) => x.id === hit.id)
          if (r) {
            startDrag({
              kind: 'loadRegion',
              id: r.id,
              name: r.name,
              path: r.polygon.map((p) => ({ ...p })),
            })
          }
        } else if (hit.kind === 'slabLoad') {
          const l = plan?.slabLoads?.find((x) => x.id === hit.id)
          if (l) startDrag({ kind: 'slabLoad', id: l.id, name: l.name, path: slabLoadGhost(l), bw: 0.06 })
        } else if (hit.kind === 'retainingWall') {
          const w = retainingWalls.find((x) => x.id === hit.id)
          if (w) {
            startDrag({ kind: 'rwall', id: w.id, name: w.name, path: w.path.map((p) => ({ ...p })), bw: w.stemT })
          }
        } else if (hit.kind === 'dimension') {
          // arrastar a cota muda só o afastamento da linha (os pontos ficam)
          const d = plan?.dimensions?.find((x) => x.id === hit.id)
          if (d) startDrag({ kind: 'dimension', id: d.id, name: d.name, dim: d })
        }
        break
      }
      case 'move':
      case 'copy':
      case 'rotate': {
        if (xf.stage === 'pick') {
          // escolhendo os elementos: clique soma/retira; arrasto no vazio abre janela que soma
          const hit = hitTest(raw, hitCtx())
          if (!hit || hit.kind === 'slab') {
            dragRef.current = {
              kind: 'marquee',
              id: '',
              name: '',
              additive: true,
              clickSelect: hit ?? undefined,
              start: raw,
              startScreen: s,
              moved: false,
            }
            e.currentTarget.setPointerCapture(e.pointerId)
          } else if (hit.kind === 'wallLoad') {
            // a carga de parede segue a viga: quem entra na seleção é a viga
            const wl = plan?.wallLoads.find((w) => w.id === hit.id)
            if (wl) st.toggleSelect({ kind: 'beam', id: wl.beamId })
          } else st.toggleSelect(hit)
          break
        }
        const eff = effectiveCursor(raw, e.altKey)
        if (xf.stage === 'base') {
          xfBaseGhosts.current = ghostsFor(xfRefs(st))
          setXf({ stage: 'dest', base: eff.point })
          break
        }
        const base = xf.base
        if (!base) break
        if (tool === 'rotate') {
          if (dist(base, eff.point) < 1e-6) break
          applyXfAngle(gestureAngle(base, eff.point, eff.kind !== null, orthoMode))
        } else {
          applyXfDelta({ x: eff.point.x - base.x, y: eff.point.y - base.y })
        }
        break
      }
      case 'dim': {
        if (!plan) break
        const pt = effectiveCursor(raw, e.altKey).point
        const picks = {
          points: chainRef.current,
          cursor: pt,
          placing: dimPlacing,
          mode: st.defaults.dimMode ?? 'linear',
          form: st.defaults.dimForm ?? 'single',
          total: st.defaults.dimTotal ?? true,
          assoc: st.defaults.dimAssoc ?? true,
        }
        if (dimPlacing) {
          const d = dimFromPicks(picks, st.project, plan)
          if (d) st.addDimension(d)
          setChain([])
          setDimPlacing(false)
          break
        }
        const c = chainRef.current
        const last = c[c.length - 1]
        if (last && dist(last, pt) < 1e-6) break
        const next = [...c, pt]
        setChain(next)
        // cota simples: com o 2º ponto já passa a posicionar a linha
        if (picks.form === 'single' && next.length >= 2) setDimPlacing(true)
        break
      }
      case 'slabload': {
        if (!plan) break
        const pt = effectiveCursor(raw, e.altKey).point
        const mode = st.defaults.slabLoadKind ?? 'point'
        if (mode === 'point') {
          st.addSlabLoad([pt])
          break
        }
        if (mode === 'slab') {
          // laje inteira: o clique escolhe a laje (posição crua, sem snap)
          if (!st.addSlabLoadOnSlab(raw)) showToast('Clique dentro de uma laje')
          break
        }
        if (mode === 'poly') {
          // região poligonal: cada clique é um vértice; Enter/duplo-clique fecha
          setChain((c) => {
            const last = c[c.length - 1]
            return last && dist(last, pt) < 1e-6 ? c : [...c, pt]
          })
          break
        }
        // linear e retângulo: 1º clique marca o início, 2º cria a carga
        const c0 = chainRef.current[0]
        if (!c0) setChain([pt])
        else if (mode === 'rect') {
          if (Math.abs(pt.x - c0.x) > 0.05 && Math.abs(pt.y - c0.y) > 0.05) {
            st.addSlabAreaLoad(rectOf(c0, pt))
            setChain([])
          }
        } else if (dist(c0, pt) > 0.05) {
          st.addSlabLoad([c0, pt])
          setChain([])
        }
        break
      }
      case 'column':
        st.addColumn(effectiveCursor(raw, e.altKey).point)
        break
      case 'measure': {
        const pt = effectiveCursor(raw, e.altKey).point
        if (measureDone) {
          // nova medição
          setMeasureDone(false)
          setChain([pt])
        } else {
          setChain((c) => {
            const last = c[c.length - 1]
            return last && dist(last, pt) < 1e-6 ? c : [...c, pt]
          })
        }
        break
      }
      case 'beam':
      case 'mwall':
      case 'rwall':
      case 'region': {
        // o muro de arrimo é do projeto (não da planta): vale também na fundação
        if (!plan && tool !== 'rwall') break
        const pt = effectiveCursor(raw, e.altKey).point
        setChain((c) => {
          const last = c[c.length - 1]
          if (last && dist(last, pt) < 1e-6) return c
          return [...c, pt]
        })
        break
      }
      case 'slab': {
        if (!plan) break
        const mode = st.defaults.slabMode ?? 'beams'
        if (mode !== 'beams') {
          const pt = effectiveCursor(raw, e.altKey).point
          const c0 = chainRef.current[0]
          if (mode === 'poly') {
            // clicar de novo no 1º vértice também fecha
            if (chainRef.current.length >= 3 && dist(c0, pt) < 1e-3) finishChain()
            else
              setChain((c) => {
                const last = c[c.length - 1]
                return last && dist(last, pt) < 1e-6 ? c : [...c, pt]
              })
          } else if (!c0) setChain([pt])
          else if (Math.abs(pt.x - c0.x) > 0.05 && Math.abs(pt.y - c0.y) > 0.05) {
            createSlabContour(rectOf(c0, pt))
            setChain([])
          }
          break
        }
        const r = st.addSlabAt(raw)
        if (r === 'no-face') showToast('Contorno de vigas não encontrado')
        else if (r === 'exists') showToast('Já existe laje aqui')
        break
      }
      case 'wall': {
        if (!plan) break
        const b = nearestBeam(raw, plan.beams, 0.3)
        if (b) st.addWallLoad(b.id)
        break
      }
    }
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const s = toScreenPt(e)
    if (panRef.current) {
      const { px, py, ox, oy } = panRef.current
      setVp((v) => ({ ...v, ox: ox + (s.x - px), oy: oy + (s.y - py) }))
      return
    }
    const raw = screenToWorld(vp, s)
    const st = useStore.getState()
    // ---- arrasto de elemento em andamento ----
    const drag = dragRef.current
    if (drag) {
      if (!drag.moved && Math.hypot(s.x - drag.startScreen.x, s.y - drag.startScreen.y) < 5) {
        return
      }
      drag.moved = true
      if (drag.kind === 'marquee') {
        // esquerda→direita: só o que está inteiro dentro; direita→esquerda: o que tocar
        setMarquee({ a: drag.start, b: raw, crossing: s.x < drag.startScreen.x })
        return
      }
      if (drag.kind === 'dimension' && drag.dim) {
        const u = dimDirection(drag.dim)
        const moved = (raw.x - drag.start.x) * -u.y + (raw.y - drag.start.y) * u.x
        drag.dimOffset = r05(drag.dim.offset + moved)
        setDimDrag({ ...drag.dim, offset: drag.dimOffset })
        st.setCursorWorld(raw)
        return
      }
      if (drag.kind === 'slabVertex' && drag.handle && drag.snap) {
        const h = drag.handle
        const snap = snapAt(raw, drag.snap)
        let pt = snap?.point ?? roundPoint05(raw)
        // sem referência, o vértice anda alinhado aos vizinhos (Alt solta)
        if (!snap && !e.altKey) {
          const n = h.polygon.length
          for (const v of [h.polygon[(h.index - 1 + n) % n], h.polygon[(h.index + 1) % n]]) {
            if (Math.abs(pt.x - v.x) * vp.k < 8) pt = { x: v.x, y: pt.y }
            if (Math.abs(pt.y - v.y) * vp.k < 8) pt = { x: pt.x, y: v.y }
          }
        }
        drag.proposal = pt
        setCursorSnap(snap)
        setDragGhosts([
          { kind: 'slab', pts: h.polygon.map((p, i) => (i === h.index ? pt : p)), mode: 'add', label: '' },
        ])
        st.setCursorWorld(pt)
        return
      }
      // no grupo o Shift não inverte o ORTO (Shift ali é "somar à seleção")
      const lock = drag.kind === 'group' ? orthoMode : orthoMode !== e.shiftKey
      if (drag.kind === 'group' && drag.ghosts) {
        let delta = { x: r05(raw.x - drag.start.x), y: r05(raw.y - drag.start.y) }
        if (lock) {
          delta =
            Math.abs(delta.x) >= Math.abs(delta.y) ? { x: delta.x, y: 0 } : { x: 0, y: delta.y }
        }
        drag.proposal = delta
        setDragGhosts(
          drag.ghosts.map((g) => ({
            ...g,
            pts: g.pts.map((q) => ({ x: q.x + delta.x, y: q.y + delta.y })),
          })),
        )
      } else if (drag.kind === 'column' && drag.colStart && drag.snap) {
        let pt = snapAt(raw, drag.snap)?.point ?? roundPoint05(raw)
        if (lock) pt = applyOrtho(drag.colStart, pt, true)
        drag.proposal = pt
        setDragGhosts([
          {
            kind: 'column',
            pts: [pt],
            mode: 'add',
            label: `mover ${drag.name}`,
          },
        ])
      } else if (drag.path) {
        let delta = { x: r05(raw.x - drag.start.x), y: r05(raw.y - drag.start.y) }
        if (lock) {
          delta =
            Math.abs(delta.x) >= Math.abs(delta.y) ? { x: delta.x, y: 0 } : { x: 0, y: delta.y }
        }
        drag.proposal = delta
        setDragGhosts([
          {
            kind: drag.kind === 'loadRegion' ? 'slab' : 'beam',
            pts: drag.path.map((p) => ({ x: p.x + delta.x, y: p.y + delta.y })),
            bw: drag.bw,
            mode: 'add',
            label: `mover ${drag.name}`,
          },
        ])
      }
      st.setCursorWorld(raw)
      return
    }
    if (isXfTool(tool)) {
      if (xf.stage === 'pick') {
        setHoverIfChanged(hitTest(raw, hitCtx()))
        st.setCursorWorld(raw)
        return
      }
      const eff = effectiveCursor(raw, e.altKey)
      setCursorSnap(eff)
      st.setCursorWorld(eff.point)
      const base = xf.base
      if (xf.stage === 'dest' && base) {
        const delta = { x: eff.point.x - base.x, y: eff.point.y - base.y }
        const far = dist(base, eff.point) > 1e-6
        const angle = far ? gestureAngle(base, eff.point, eff.kind !== null, orthoMode) : 0
        setXfLive({ point: eff.point, delta, angle })
        setXfGhosts(
          !far
            ? []
            : tool === 'rotate'
              ? turnGhosts(xfBaseGhosts.current, base, angle, `girar ${degTxt(angle)}°`)
              : shiftGhosts(
                  xfBaseGhosts.current,
                  delta,
                  `${tool === 'copy' ? 'copiar' : 'mover'} ${mTxt(Math.hypot(delta.x, delta.y))} m`,
                ),
        )
      }
      return
    }
    if (tool === 'select') {
      setHoverIfChanged(hitTest(raw, hitCtx()))
      st.setCursorWorld(raw)
    } else if (tool === 'wall') {
      const b = plan ? nearestBeam(raw, plan.beams, 0.3) : null
      setHoverIfChanged(b ? { kind: 'beam', id: b.id } : null)
      st.setCursorWorld(raw)
    } else if (tool === 'slab' && (defaults.slabMode ?? 'beams') === 'beams') {
      setCursorSnap(null)
      st.setCursorWorld(raw)
    } else {
      const eff = effectiveCursor(raw, e.altKey)
      setCursorSnap(eff)
      st.setCursorWorld(eff.point)
    }
  }

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (panRef.current) {
      panRef.current = null
      setPanning(false)
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    }
    const drag = dragRef.current
    if (drag) {
      dragRef.current = null
      setDragGhosts([])
      setDimDrag(null)
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
      const st = useStore.getState()
      if (drag.kind === 'dimension') {
        if (drag.moved && drag.dimOffset !== undefined && drag.dim && drag.dimOffset !== drag.dim.offset)
          st.updateDimension(drag.id, { offset: drag.dimOffset })
        return
      }
      if (drag.kind === 'slabVertex' && drag.handle) {
        setCursorSnap(null)
        const h = drag.handle
        if (drag.moved && drag.proposal) {
          const pt = drag.proposal
          if (!st.setSlabPolygon(drag.id, h.polygon.map((p, i) => (i === h.index ? pt : p))))
            showToast('Contorno inválido: os lados se cruzam ou a área é nula')
        } else if (!drag.moved && drag.clickSelect) st.select(drag.clickSelect)
        return
      }
      if (drag.kind === 'marquee') {
        setMarquee(null)
        // Shift+clique numa laje (sem arrastar): soma/retira a laje
        if (!drag.moved && drag.additive && drag.clickSelect) st.toggleSelect(drag.clickSelect)
        if (drag.moved) {
          const sp = toScreenPt(e)
          const end = screenToWorld(vp, sp)
          const hits = marqueeHits(
            {
              x0: Math.min(drag.start.x, end.x),
              y0: Math.min(drag.start.y, end.y),
              x1: Math.max(drag.start.x, end.x),
              y1: Math.max(drag.start.y, end.y),
            },
            sp.x < drag.startScreen.x,
            hitCtx(),
          )
          if (drag.additive) {
            const cur = selectedRefs(st)
            const extra = hits.filter((h) => !cur.some((r) => r.kind === h.kind && r.id === h.id))
            st.selectMany([...cur, ...extra])
          } else {
            st.selectMany(hits)
          }
        }
        return
      }
      if (drag.kind === 'group') {
        if (drag.moved && drag.proposal && drag.refs) {
          if (st.moveElements(drag.refs, drag.proposal) === 'duplicate') {
            showToast('Há um pilar parado na posição de destino')
          }
        } else if (!drag.moved && drag.clickSelect) {
          st.select(drag.clickSelect)
        }
        return
      }
      if (!drag.moved && drag.clickSelect) st.select(drag.clickSelect)
      if (drag.moved && drag.proposal) {
        if (drag.kind === 'column') {
          if (st.moveColumn(drag.id, drag.proposal) === 'duplicate') {
            showToast('Já existe pilar neste ponto')
          }
        } else if (drag.kind === 'beam') {
          st.moveBeam(drag.id, drag.proposal)
        } else if (drag.kind === 'loadRegion') {
          st.moveLoadRegion(drag.id, drag.proposal)
        } else if (drag.kind === 'slabLoad') {
          st.moveSlabLoad(drag.id, drag.proposal)
        } else if (drag.kind === 'rwall') {
          st.moveElements([{ kind: 'retainingWall', id: drag.id }], drag.proposal)
        }
      }
    }
  }

  const onPointerLeave = () => {
    useStore.getState().setCursorWorld(null)
    setHoverIfChanged(null)
    setCursorSnap(null)
  }

  const onDoubleClick = () => {
    if (
      tool === 'beam' ||
      tool === 'region' ||
      tool === 'mwall' ||
      tool === 'rwall' ||
      tool === 'measure' ||
      tool === 'slab' ||
      tool === 'dim'
    )
      finishChain()
  }

  // seleção múltipla efetiva (ignora um `multi` antigo que não contém a seleção)
  const groupRefs = useMemo(() => selectedRefs({ selection, multi }), [selection, multi])

  // ---- cotas temporárias (issue #44) ----
  const tempCfg = useStore((s) => s.tempDims)
  /** cota em edição: id + texto do campo */
  const [tdEdit, setTdEdit] = useState<{ id: string; text: string } | null>(null)
  const tdRef =
    tool === 'select' && groupRefs.length === 1 && selection && (selection.kind === 'column' || selection.kind === 'beam')
      ? (selection as { kind: 'column' | 'beam'; id: string })
      : null
  const tempDims = useMemo<TempDim[]>(() => {
    if (!tempCfg.on || !tdRef || dragGhosts.length > 0) return []
    if (tdRef.kind === 'column') {
      const c = columns.find((x) => x.id === tdRef.id)
      return c ? columnTempDims(c, columns, grid, tempCfg.mode) : []
    }
    const b = plan?.beams.find((x) => x.id === tdRef.id)
    return b && plan ? beamTempDims(b, plan, grid, tempCfg.mode) : []
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tempCfg, tdRef?.kind, tdRef?.id, columns, plan, grid, dragGhosts.length])
  /** prévia ao inserir pilar: as distâncias de onde ele vai cair */
  const insertDims = useMemo<TempDim[]>(() => {
    if (!tempCfg.on || tool !== 'column' || !cursorSnap) return []
    const ghost = {
      id: '',
      name: '',
      section: defaults.columnSection,
      rotationDeg: defaults.columnRotation,
      pos: centerFromAnchor(
        { section: defaults.columnSection, rotationDeg: defaults.columnRotation },
        defaults.columnAnchor ?? 'c',
        cursorSnap.point,
      ),
    }
    return columnTempDims(ghost, columns, grid, tempCfg.mode, { section: false })
  }, [tempCfg, tool, cursorSnap, defaults.columnSection, defaults.columnRotation, defaults.columnAnchor, columns, grid])
  // a edição não sobrevive à troca de seleção, de ferramenta ou de modo
  useEffect(() => setTdEdit(null), [tdRef?.kind, tdRef?.id, tool, tempCfg.mode, tempCfg.on])
  const tdEditing = tdEdit ? (tempDims.find((d) => d.id === tdEdit.id) ?? null) : null
  const openTempDim = (id: string) => {
    const d = tempDims.find((x) => x.id === id)
    if (d) setTdEdit({ id, text: tempDimText(d.value, d.unit) })
  }
  /** aplica o valor do campo; `next` = segue para a cota seguinte (Tab) */
  const commitTempDim = (next: boolean) => {
    if (!tdEdit || !tdEditing || !tdRef) return
    const v = parseTempDim(tdEdit.text, tdEditing.unit)
    if (v === null) {
      showToast('Digite um número maior que zero')
      return
    }
    const r = useStore.getState().editTempDim(tdRef, tdEditing, v)
    if (r === 'invalid') {
      showToast('Valor fora do intervalo aceito para esta medida')
      return
    }
    if (r === 'duplicate') {
      showToast('Já existe um pilar nessa posição')
      return
    }
    if (!next) {
      setTdEdit(null)
      return
    }
    const i = tempDims.findIndex((d) => d.id === tdEdit.id)
    const nx = tempDims[(i + 1) % tempDims.length]
    // os valores mudaram com a edição: o texto da próxima é lido depois de redesenhar
    setTdEdit(nx ? { id: nx.id, text: '' } : null)
  }
  // Tab chega na próxima cota sem texto: preenche com o valor já atualizado
  const tdInput = useRef<HTMLInputElement>(null)
  /** o campo é o mesmo (continua com o foco): falta selecionar o valor novo */
  const tdSelectPending = useRef(false)
  useEffect(() => {
    if (tdEdit && tdEdit.text === '' && tdEditing) {
      tdSelectPending.current = true
      setTdEdit({ id: tdEdit.id, text: tempDimText(tdEditing.value, tdEditing.unit) })
    } else if (tdEdit && tdEdit.text !== '' && tdSelectPending.current) {
      // só depois de o valor estar no campo: o que for digitado sobrescreve
      tdSelectPending.current = false
      tdInput.current?.select()
    }
  }, [tdEdit, tdEditing])

  // ---- comprimento digitado ao lançar viga, parede, muro ou região (issue #44) ----
  const [chainLen, setChainLen] = useState('')
  const chainLenOn = (tool === 'beam' || tool === 'mwall' || tool === 'rwall' || tool === 'region') && chain.length > 0
  useEffect(() => {
    if (!chainLenOn) setChainLen('')
  }, [chainLenOn])
  const cursorSnapRef = useRef(cursorSnap)
  cursorSnapRef.current = cursorSnap
  /** próximo vértice a `L` metros do último, na direção em que o cursor está */
  const commitChainLen = () => {
    const L = parseTempDim(chainLen, 'm')
    const last = chainRef.current[chainRef.current.length - 1]
    const cur = cursorSnapRef.current?.point
    if (L === null) {
      showToast('Digite um comprimento maior que zero')
      return
    }
    if (!last || !cur || dist(last, cur) < 1e-6) {
      showToast('Aponte a direção com o cursor e digite o comprimento')
      return
    }
    const d = dist(last, cur)
    const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0
    setChain((c) => [...c, { x: r6(last.x + ((cur.x - last.x) / d) * L), y: r6(last.y + ((cur.y - last.y) / d) * L) }])
    setChainLen('')
  }
  // número digitado sobre a planta vai para o campo (foco no keydown, sem preventDefault)
  useEffect(() => {
    if (!chainLenOn) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (/^[0-9.,]$/.test(e.key)) document.querySelector<HTMLInputElement>('input[data-chain-len]')?.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [chainLenOn])
  const selRetaining = useMemo(
    () => groupRefs.filter((r) => r.kind === 'retainingWall').map((r) => r.id),
    [groupRefs],
  )

  // ---- ids de seleção/hover por camada (props primitivas p/ React.memo) ----
  const selColumn = selection?.kind === 'column' ? selection.id : null
  const selBeam = selection?.kind === 'beam' ? selection.id : null
  const selSlab = selection?.kind === 'slab' ? selection.id : null
  const selWall = selection?.kind === 'wallLoad' ? selection.id : null
  const selRegion = selection?.kind === 'loadRegion' ? selection.id : null
  const hovColumn = hoverRef?.kind === 'column' ? hoverRef.id : null
  const hovBeam = hoverRef?.kind === 'beam' ? hoverRef.id : null
  const hovSlab = hoverRef?.kind === 'slab' ? hoverRef.id : null
  const hovWall = hoverRef?.kind === 'wallLoad' ? hoverRef.id : null
  const hovRegion = hoverRef?.kind === 'loadRegion' ? hoverRef.id : null

  // ---- cotas: prévia do gesto, seleção e referências perdidas ----
  const dimMode = defaults.dimMode ?? 'linear'
  const dimForm = defaults.dimForm ?? 'single'
  const dimTotal = defaults.dimTotal ?? true
  const dimAssoc = defaults.dimAssoc ?? true
  const dimPreview = useMemo<Dimension | null>(() => {
    if (tool !== 'dim') return null
    const d = dimFromPicks(
      {
        points: chain,
        cursor: cursorSnap?.point ?? null,
        placing: dimPlacing,
        mode: dimMode,
        form: dimForm,
        total: dimTotal,
        assoc: dimAssoc,
      },
      { columns, grid },
      plan,
    )
    return d ? { ...d, id: '__preview', name: '' } : null
  }, [tool, chain, cursorSnap, dimPlacing, dimMode, dimForm, dimTotal, dimAssoc, columns, grid, plan])
  const selDims = useMemo(
    () => groupRefs.filter((r) => r.kind === 'dimension').map((r) => r.id),
    [groupRefs],
  )
  const lostDims = useMemo(
    () =>
      plan
        ? (plan.dimensions ?? [])
            .filter((d) => lostDimRefs({ columns, grid }, plan, d).length > 0)
            .map((d) => d.id)
        : [],
    [plan, columns, grid],
  )

  const cursorCss = panning
    ? 'grabbing'
    : dragGhosts.length > 0 || dimDrag
      ? 'move'
      : spaceDown || handMode
        ? 'grab'
        : tool === 'select' || (isXfTool(tool) && xf.stage === 'pick')
          ? 'default'
          : tool === 'wall'
            ? 'pointer'
            : 'crosshair'

  return (
    <div ref={containerRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
      <svg
        ref={svgRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          cursor: cursorCss,
          fontFamily: 'var(--sans)',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerLeave}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
      >
        {underlay && underlay.visible && (
          <g transform={`translate(${vp.ox} ${vp.oy})`}>
            <UnderlayLayer underlay={underlay} k={vp.k} />
          </g>
        )}
        <GridLayer w={size.w} h={size.h} k={vp.k} ox={vp.ox} oy={vp.oy} />
        {/* tudo abaixo em "coords de mundo × k" (y invertido); pan é só o translate */}
        <g transform={`translate(${vp.ox} ${vp.oy})`}>
          {display.showAxes && (
            <AxesLayer
              xAxes={grid.xAxes}
              yAxes={grid.yAxes}
              k={vp.k}
              showDims={display.showDims}
              x0={ext.minX}
              y0={ext.minY}
              x1={ext.maxX}
              y1={ext.maxY}
            />
          )}
          {plan && display.showSlabs && (
            <SlabsLayer slabs={plan.slabs} k={vp.k} selectedId={selSlab} hoveredId={hovSlab} />
          )}
          {plan && display.showLoads && (
            <RegionsLayer
              regions={plan.loadRegions}
              k={vp.k}
              selectedId={selRegion}
              hoveredId={hovRegion}
            />
          )}
          {plan && (
            <BeamsLayer
              beams={plan.beams}
              outlines={beamOutlines}
              k={vp.k}
              showNames={display.showNames}
              selectedId={selBeam}
              hoveredId={hovBeam}
            />
          )}
          {plan && (plan.masonryWalls?.length ?? 0) > 0 && (
            <g pointerEvents="none">
              {plan.masonryWalls!.map((w) =>
                w.path.slice(0, -1).map((a, i) => {
                  const b = w.path[i + 1]
                  return (
                    <line
                      key={`${w.id}:${i}`}
                      x1={a.x * vp.k}
                      y1={-a.y * vp.k}
                      x2={b.x * vp.k}
                      y2={-b.y * vp.k}
                      stroke="#b07ad1"
                      strokeWidth={Math.max(w.thickness * vp.k, 3)}
                      strokeLinecap="butt"
                      opacity={0.55}
                    />
                  )
                }),
              )}
              {display.showNames &&
                vp.k >= 12 &&
                plan.masonryWalls!.map((w) => (
                  <text
                    key={`${w.id}:lbl`}
                    x={((w.path[0].x + w.path[w.path.length - 1].x) / 2) * vp.k}
                    y={-((w.path[0].y + w.path[w.path.length - 1].y) / 2) * vp.k - 5}
                    fontSize={10}
                    fill="#b07ad1"
                    textAnchor="middle"
                  >
                    {w.name}
                  </text>
                ))}
            </g>
          )}
          {retainingWalls.length > 0 && (
            <RetainingWallsLayer
              walls={retainingWalls}
              k={vp.k}
              showNames={display.showNames}
              selectedIds={selRetaining}
              hoveredId={hoverRef?.kind === 'retainingWall' ? hoverRef.id : null}
            />
          )}
          {isLowestLevel && foundations && (
            <FoundationsLayer items={foundations} columns={baseColumns} k={vp.k} />
          )}
          <ColumnsLayer
            columns={columns}
            leans={columnLeans}
            k={vp.k}
            showNames={display.showNames}
            selectedId={selColumn}
            hoveredId={hovColumn}
          />
          {plan && display.showLoads && (plan.slabLoads?.length ?? 0) > 0 && (
            <SlabLoadsLayer
              loads={plan.slabLoads!}
              k={vp.k}
              selectedId={selection?.kind === 'slabLoad' ? selection.id : null}
              hoveredId={hoverRef?.kind === 'slabLoad' ? hoverRef.id : null}
            />
          )}
          {analysisModel && activeLevelIndex >= 0 && (
            <RigidArmsLayer model={analysisModel} levelIndex={activeLevelIndex} k={vp.k} />
          )}
          {plan && display.showLoads && (
            <WallLoadsLayer
              wallLoads={plan.wallLoads}
              beams={plan.beams}
              k={vp.k}
              selectedId={selWall}
              hoveredId={hovWall}
            />
          )}
          {plan && display.showDims && ((plan.dimensions?.length ?? 0) > 0 || dimPreview || dimDrag) && (
            <DimensionsLayer
              dimensions={
                dimDrag
                  ? (plan.dimensions ?? []).map((d) => (d.id === dimDrag.id ? dimDrag : d))
                  : (plan.dimensions ?? [])
              }
              style={dimStyle}
              k={vp.k}
              selectedIds={selDims}
              hoveredId={hoverRef?.kind === 'dimension' ? hoverRef.id : null}
              lostIds={lostDims}
              preview={dimPreview}
            />
          )}
          <PreviewLayer
            tool={tool}
            k={vp.k}
            cursor={cursorSnap}
            chain={chain}
            columnSection={defaults.columnSection}
            columnRotation={defaults.columnRotation}
            columnAnchor={defaults.columnAnchor ?? 'c'}
            slabLoadKind={defaults.slabLoadKind ?? 'point'}
            slabMode={defaults.slabMode ?? 'beams'}
          />
          {aiGhost && <GhostLayer ghost={aiGhost} k={vp.k} />}
          {dragGhosts.map((g, i) => (
            <GhostLayer key={i} ghost={g} k={vp.k} />
          ))}
          {isXfTool(tool) && xfGhosts.map((g, i) => <GhostLayer key={`xf${i}`} ghost={g} k={vp.k} />)}
          {isXfTool(tool) && xf.base && (
            <g pointerEvents="none" data-testid="xf-rubber">
              {xfLive && (
                <line
                  x1={xf.base.x * vp.k}
                  y1={-xf.base.y * vp.k}
                  x2={xfLive.point.x * vp.k}
                  y2={-xfLive.point.y * vp.k}
                  stroke="var(--accent)"
                  strokeWidth={1.2}
                  strokeDasharray="6 4"
                />
              )}
              {/* ponto-base (ou centro de rotação) */}
              <g stroke="var(--accent)" strokeWidth={1.6}>
                <line x1={xf.base.x * vp.k - 6} y1={-xf.base.y * vp.k} x2={xf.base.x * vp.k + 6} y2={-xf.base.y * vp.k} />
                <line x1={xf.base.x * vp.k} y1={-xf.base.y * vp.k - 6} x2={xf.base.x * vp.k} y2={-xf.base.y * vp.k + 6} />
                <circle cx={xf.base.x * vp.k} cy={-xf.base.y * vp.k} r={3.5} fill="var(--bg-0, #0f1218)" />
              </g>
            </g>
          )}
          <SelectionOverlay
            refs={groupRefs.length > 1 ? groupRefs : []}
            // com as cotas temporárias ligadas, o comprimento da viga é o editável
            single={groupRefs.length > 1 || (tempDims.length > 0 && selection?.kind === 'beam') ? null : selection}
            columns={columns}
            plan={plan}
            k={vp.k}
            marquee={marquee}
          />
          {dragGhosts.length === 0 && handles.length > 0 && (
            <g data-testid="slab-handles" fill="var(--bg-0, #0f1218)" stroke="var(--sel)" strokeWidth={1.6}>
              {handles.map((h, i) =>
                h.insert ? (
                  <circle key={i} cx={h.pos.x * vp.k} cy={-h.pos.y * vp.k} r={3.5} style={{ cursor: 'copy' }} />
                ) : (
                  <rect
                    key={i}
                    x={h.pos.x * vp.k - 4.5}
                    y={-h.pos.y * vp.k - 4.5}
                    width={9}
                    height={9}
                    style={{ cursor: 'move' }}
                  />
                ),
              )}
            </g>
          )}
          <TempDimsLayer dims={tempDims} k={vp.k} editingId={tdEdit?.id ?? null} onPick={openTempDim} />
          {insertDims.length > 0 && <TempDimsLayer dims={insertDims} k={vp.k} editingId={null} readOnly />}
          {tool === 'measure' && (
            <MeasureLayer
              points={chain}
              cursor={measureDone ? null : (cursorSnap?.point ?? null)}
              k={vp.k}
            />
          )}
        </g>
      </svg>

      {(
        [
          ['+', 'Aproximar (ou role a roda do mouse)', 8, () => zoomBy(1.4), false],
          ['−', 'Afastar', 44, () => zoomBy(1 / 1.4), false],
          ['⛶', 'Enquadrar tudo', 80, fitView, false],
          [
            '✋',
            'Mover a vista — arraste com o botão esquerdo (ou segure espaço / use o botão do meio)',
            116,
            () => setHandMode((h) => !h),
            handMode,
          ],
          [
            '⟂',
            'Modo ORTO (F8) — restringe desenho e arrasto às direções X/Y; Shift inverte durante o gesto',
            152,
            () => useStore.getState().setOrtho(!orthoMode),
            orthoMode,
          ],
        ] as const
      ).map(([label, title, top, fn, active]) => (
        <button
          key={label}
          type="button"
          className="btn-icon"
          title={title}
          onClick={(e) => {
            fn()
            e.currentTarget.blur()
          }}
          style={{
            position: 'absolute',
            top,
            right: 8,
            zIndex: 4,
            background: active ? 'var(--accent)' : 'var(--bg-2)',
            border: active ? '1px solid var(--accent)' : '1px solid var(--border)',
            color: active ? 'var(--accent-fg)' : undefined,
            fontSize: 15,
          }}
        >
          {label}
        </button>
      ))}

      {tool === 'slab' && plan && <SlabToolBar />}

      {isXfTool(tool) && (
        <TransformBar
          tool={tool}
          stage={xf.stage}
          count={xfRefs({ selection, multi, project: { plans: plan ? [plan] : [] } }).length}
          delta={xf.stage === 'dest' && tool !== 'rotate' ? (xfLive?.delta ?? null) : null}
          angle={xf.stage === 'dest' && tool === 'rotate' ? (xfLive?.angle ?? null) : null}
          onConfirmPick={confirmXfPick}
          onDelta={applyXfDelta}
          onDistance={(d, copies) =>
            applyXfDelta(deltaAlong(xfRef.current.base, xfLiveRef.current?.point ?? null, d), copies)
          }
          onAngle={applyXfAngle}
          onCancel={() => useStore.getState().setTool('select')}
        />
      )}

      {tool === 'measure' && (() => {
        const pts = !measureDone && cursorSnap && chain.length > 0 ? [...chain, cursorSnap.point] : chain
        if (pts.length < 2) return null
        let total = 0
        for (let i = 0; i + 1 < pts.length; i++) total += dist(pts[i], pts[i + 1])
        const first = pts[0]
        const last = pts[pts.length - 1]
        const cell = (label: string, value: string) => (
          <span>
            <span style={{ color: 'var(--text-dim)' }}>{label} </span>
            <b style={{ fontFamily: 'var(--mono)' }}>{value}</b>
          </span>
        )
        return (
          <div
            style={{
              position: 'absolute',
              top: 10,
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 4,
              display: 'flex',
              gap: 16,
              background: 'var(--bg-2)',
              border: '1px solid #50c878',
              borderRadius: 8,
              padding: '7px 14px',
              fontSize: 12.5,
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
              boxShadow: 'var(--shadow)',
            }}
          >
            {cell('trechos', String(pts.length - 1))}
            {cell('acumulado', `${total.toFixed(2).replace('.', ',')} m`)}
            {pts.length > 2 &&
              cell('início → fim', `${dist(first, last).toFixed(2).replace('.', ',')} m`)}
            {cell('Δx', `${Math.abs(last.x - first.x).toFixed(2).replace('.', ',')} m`)}
            {cell('Δy', `${Math.abs(last.y - first.y).toFixed(2).replace('.', ',')} m`)}
          </div>
        )
      })()}

      {!plan && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            pointerEvents: 'none',
            zIndex: 3,
          }}
        >
          <div
            style={{
              background: 'var(--bg-1)',
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: '10px 16px',
              color: 'var(--text-dim)',
              fontSize: 12.5,
            }}
          >
            Este nível não possui planta editável — selecione um pavimento.
          </div>
        </div>
      )}

      {tdEdit && tdEditing && (() => {
        const pos = tempDimLabelPos(tdEditing, vp.k)
        return (
          <div
            data-testid="tempdim-editor"
            style={{
              position: 'absolute',
              left: vp.ox + pos.x,
              top: vp.oy + pos.y,
              transform: 'translate(-50%, -50%)',
              zIndex: 6,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              background: 'var(--bg-1)',
              border: '1px solid var(--sel)',
              borderRadius: 6,
              padding: '2px 6px',
              boxShadow: 'var(--shadow)',
            }}
          >
            <input
              ref={tdInput}
              autoFocus
              className="input"
              aria-label={`Cota temporária — ${tdEditing.title}`}
              title={`${tdEditing.title} · Enter aplica · Tab aplica e vai à próxima · Esc cancela`}
              inputMode="decimal"
              value={tdEdit.text}
              style={{ width: 64, height: 22, fontFamily: 'var(--mono)', fontSize: 12, textAlign: 'right' }}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setTdEdit({ id: tdEdit.id, text: e.target.value })}
              onBlur={() => setTdEdit(null)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') {
                  e.preventDefault()
                  commitTempDim(false)
                } else if (e.key === 'Tab') {
                  e.preventDefault()
                  commitTempDim(true)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  setTdEdit(null)
                }
              }}
            />
            <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>{tdEditing.unit}</span>
          </div>
        )
      })()}

      {chainLenOn && (
        <label
          data-testid="chain-length"
          title="Aponte a direção com o cursor, digite o comprimento do trecho e tecle Enter"
          style={{
            position: 'absolute',
            top: 10,
            left: 60,
            right: 60,
            margin: '0 auto',
            width: 'fit-content',
            zIndex: 4,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            background: 'var(--bg-1)',
            border: '1px solid var(--border-strong)',
            borderRadius: 8,
            padding: '5px 10px',
            fontSize: 12,
            boxShadow: 'var(--shadow)',
          }}
        >
          <span style={{ color: 'var(--text-dim)' }}>Comprimento</span>
          <input
            data-chain-len=""
            className="input"
            aria-label="Comprimento do trecho"
            inputMode="decimal"
            placeholder={(() => {
              const last = chain[chain.length - 1]
              return cursorSnap && last ? tempDimText(dist(last, cursorSnap.point), 'm') : ''
            })()}
            value={chainLen}
            style={{ width: 72, height: 22, fontFamily: 'var(--mono)', fontSize: 12, textAlign: 'right' }}
            onChange={(e) => setChainLen(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.stopPropagation()
                // campo vazio: Enter conclui o traçado, como na planta
                if (chainLen.trim() === '') {
                  e.currentTarget.blur()
                  finishChain()
                } else commitChainLen()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                if (chainLen !== '') setChainLen('')
                else {
                  e.currentTarget.blur()
                  setChain([])
                }
              }
            }}
          />
          <span style={{ color: 'var(--text-dim)' }}>m · Enter</span>
        </label>
      )}

      {toast && (
        <div
          style={{
            position: 'absolute',
            bottom: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 5,
            background: 'var(--bg-2)',
            border: '1px solid var(--border-strong)',
            borderRadius: 8,
            padding: '8px 14px',
            fontSize: 12.5,
            color: 'var(--text)',
            boxShadow: 'var(--shadow)',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  )
}
