import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }

function base({ size = 18, ...rest }: P) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    ...rest,
  }
}

export const IconCursor = (p: P) => (
  <svg {...base(p)}>
    <path d="M5 3l14 7-6.5 1.8L9 19 5 3z" />
  </svg>
)

export const IconRuler = (p: P) => (
  <svg {...base(p)}>
    <path d="M3 17L17 3l4 4L7 21z" />
    <path d="M7.5 12.5l2 2M10.5 9.5l2 2M13.5 6.5l2 2" />
  </svg>
)

/** carga sobre a laje: seta para baixo sobre uma placa */
export const IconSlabLoad = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3v9M8.5 8.5L12 12l3.5-3.5" />
    <path d="M3 16h18v4H3z" opacity={0.6} />
  </svg>
)

export const IconDimension = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 9v10M20 9v10" opacity={0.6} />
    <path d="M4 15h16" />
    <path d="M2.5 16.5l3-3M18.5 16.5l3-3" />
    <path d="M9 6h6" opacity={0.6} />
  </svg>
)

export const IconColumn = (p: P) => (
  <svg {...base(p)}>
    <rect x="8" y="5" width="8" height="14" />
    <path d="M5 5h14M5 19h14" opacity={0.5} />
  </svg>
)

export const IconBeam = (p: P) => (
  <svg {...base(p)}>
    <path d="M3 10h18M3 14h18" />
    <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
  </svg>
)

export const IconSlab = (p: P) => (
  <svg {...base(p)}>
    <rect x="4" y="4" width="16" height="16" />
    <path d="M4 20L20 4M4 12l8-8M12 20l8-8" opacity={0.55} />
  </svg>
)

export const IconWall = (p: P) => (
  <svg {...base(p)}>
    <path d="M3 6h18v12H3zM3 12h18M8 6v6M16 12v6M12 6v6M12 12v0" opacity={0.9} />
  </svg>
)

export const IconMasonry = (p: P) => (
  <svg {...base(p)}>
    <rect x="3" y="5" width="18" height="14" />
    <path d="M3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M6 9.7v4.6M12 9.7v4.6M18 9.7v4.6M9 14.3V19M15 14.3V19" opacity={0.85} />
  </svg>
)

/** muro de arrimo: seção em L com o terreno atrás */
export const IconRetainingWall = (p: P) => (
  <svg {...base(p)}>
    <path d="M9 4h3v13h8v3H4v-3h5z" />
    <path d="M14 7l3-2M14 11l4-3M14 15l5-4" opacity={0.7} />
  </svg>
)

export const IconTrash = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
  </svg>
)

export const IconUndo = (p: P) => (
  <svg {...base(p)}>
    <path d="M8 5L3 10l5 5" />
    <path d="M3 10h11a6 6 0 016 6v2" />
  </svg>
)

export const IconRedo = (p: P) => (
  <svg {...base(p)}>
    <path d="M16 5l5 5-5 5" />
    <path d="M21 10H10a6 6 0 00-6 6v2" />
  </svg>
)

export const IconPlay = (p: P) => (
  <svg {...base(p)}>
    <path d="M7 4l13 8-13 8V4z" fill="currentColor" stroke="none" />
  </svg>
)

export const IconSave = (p: P) => (
  <svg {...base(p)}>
    <path d="M5 4h11l4 4v12H5V4z" />
    <path d="M8 4v5h7V4M8 20v-6h8v6" />
  </svg>
)

export const IconOpen = (p: P) => (
  <svg {...base(p)}>
    <path d="M3 6a1 1 0 011-1h5l2 2h9a1 1 0 011 1v2H3V6z" />
    <path d="M3 10l2 9h15l3-9H3z" />
  </svg>
)

export const IconNew = (p: P) => (
  <svg {...base(p)}>
    <path d="M13 3H6a1 1 0 00-1 1v16a1 1 0 001 1h12a1 1 0 001-1V9l-6-6z" />
    <path d="M13 3v6h6M12 12v6M9 15h6" />
  </svg>
)

export const IconCube = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 2l9 5v10l-9 5-9-5V7l9-5z" />
    <path d="M12 12l9-5M12 12L3 7M12 12v10" />
  </svg>
)

export const IconPlan = (p: P) => (
  <svg {...base(p)}>
    <rect x="4" y="4" width="16" height="16" />
    <path d="M10 4v16M4 12h16" opacity={0.6} />
  </svg>
)

export const IconSplit = (p: P) => (
  <svg {...base(p)}>
    <rect x="3" y="4" width="18" height="16" rx="1" />
    <path d="M12 4v16" />
  </svg>
)

export const IconResults = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 20V10M10 20V4M16 20v-8M21 20H3" />
  </svg>
)

export const IconClose = (p: P) => (
  <svg {...base(p)}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
)

export const IconPrint = (p: P) => (
  <svg {...base(p)}>
    <path d="M7 8V3h10v5M5 8h14a2 2 0 012 2v6h-4v4H7v-4H3v-6a2 2 0 012-2zM7 14h10" />
  </svg>
)

export const IconSettings = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M19.4 13.8a7.8 7.8 0 0 0 0-3.6l2-1.5-2-3.4-2.3 1a7.8 7.8 0 0 0-3.1-1.8L13.7 2h-3.4l-.3 2.5a7.8 7.8 0 0 0-3.1 1.8l-2.3-1-2 3.4 2 1.5a7.8 7.8 0 0 0 0 3.6l-2 1.5 2 3.4 2.3-1a7.8 7.8 0 0 0 3.1 1.8l.3 2.5h3.4l.3-2.5a7.8 7.8 0 0 0 3.1-1.8l2.3 1 2-3.4-2-1.5z" />
  </svg>
)

export const IconBuilding = (p: P) => (
  <svg {...base(p)}>
    <rect x="5" y="3" width="14" height="18" />
    <path d="M5 8h14M5 13h14M5 18h14M10 3v18M15 3v18" opacity={0.55} />
  </svg>
)

export const IconWarning = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3L2 20h20L12 3z" />
    <path d="M12 10v4M12 17v.5" />
  </svg>
)

export const IconEye = (p: P) => (
  <svg {...base(p)}>
    <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
    <circle cx="12" cy="12" r="2.5" />
  </svg>
)

export const IconChevronDown = (p: P) => (
  <svg {...base(p)}>
    <path d="M6 9l6 6 6-6" />
  </svg>
)

export const IconStairs = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 20h4v-4h4v-4h4V8h4V4" />
    <path d="M4 20V4h16" opacity={0.35} />
  </svg>
)

export const IconLayers = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3l9 5-9 5-9-5 9-5z" />
    <path d="M3 13l9 5 9-5" opacity={0.6} />
    <path d="M3 17l9 5 9-5" opacity={0.35} />
  </svg>
)

export const IconDownload = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3v12M7 10l5 5 5-5M4 19h16" />
  </svg>
)

export const IconSun = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19" />
  </svg>
)

export const IconMoon = (p: P) => (
  <svg {...base(p)}>
    <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" />
  </svg>
)

export const IconClock = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3.5 2" />
  </svg>
)

/** marca do HyperFrame: pilar em planta com eixos e bolacha (ver design/logo.svg) */
export const IconLogo = (p: P) => (
  <svg {...base(p)} fill="none">
    <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M12 9.4V2.6M12 14.6v6.9M14.6 12h6.8M9.4 12H2.6M13.8 10.2l4.9-4.9M10.2 13.8l-4.9 4.9M13.8 13.8l4.3 4.3M10.3 10.3L8.4 8.4" />
    </g>
    <circle cx="12" cy="12" r="3.3" fill="#f79c28" stroke="none" />
    <circle cx="6" cy="6" r="2.3" stroke="currentColor" strokeWidth="1.2" />
  </svg>
)

/** mover: cruz de quatro setas */
export const IconMove = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3v18M3 12h18" />
    <path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
  </svg>
)

/** copiar: dois retângulos sobrepostos */
export const IconCopy = (p: P) => (
  <svg {...base(p)}>
    <rect x="8" y="8" width="12" height="12" rx="1.5" />
    <path d="M16 8V5.5A1.5 1.5 0 0014.5 4h-9A1.5 1.5 0 004 5.5v9A1.5 1.5 0 005.5 16H8" />
  </svg>
)

/** rotacionar: arco com seta */
export const IconRotate = (p: P) => (
  <svg {...base(p)}>
    <path d="M20 12a8 8 0 11-2.6-5.9" />
    <path d="M20 4v4.5h-4.5" />
  </svg>
)

