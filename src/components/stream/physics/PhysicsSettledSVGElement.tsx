import * as React from "react"
import { pointOrRectSceneNodeToSVG } from "../sceneToSVGShared"
import { withSceneMarkCursor } from "../sceneCursor"
import type { Style } from "../types"
import type { DataStateLooks } from "../dataStateStyle"
import type { FrameGraphicsProp, FrameMargin } from "../useFrame"
import type { PhysicsBodyState } from "./PhysicsKernel"
import type { PhysicsSettledEvidence } from "./PhysicsEvidence"
import type { PhysicsPipelineStore } from "./PhysicsPipelineStore"
import { physicsBodySVG } from "./physicsBodySVG"
import {
  buildPhysicsSettledScene,
  type PhysicsSettledScene,
  type PhysicsSettledSceneOptions
} from "./PhysicsSettledScene"

export interface PhysicsSettledSVGOptions extends PhysicsSettledSceneOptions {
  /** The containing frame supplies the accessible image name. */
  decorative?: boolean
  width?: number
  height?: number
  title?: string
  description?: string
  background?: string
  backgroundGraphics?: FrameGraphicsProp
  /** Explicit full-frame fill beneath custom background graphics. */
  backgroundGraphicsBackdrop?: string
  className?: string
  foregroundGraphics?: FrameGraphicsProp
  idPrefix?: string
  margin?: Partial<FrameMargin>
  /** Root SVG styles, including inherited theme custom properties for exports. */
  style?: React.CSSProperties
  /** The theme's `dataStates`, replacing default looks per state and mark type. */
  dataStateLooks?: DataStateLooks
  // The SSR sibling of StreamPhysicsFrame's canvas `renderBody` prop: lets a
  // chart substitute its own mark for a body's default circle/rect (e.g.
  // CrucibleChart's shadowed hexagon + inner ring for settled products).
  // Return `undefined` to fall back to the default scene-node rendering.
  // `idPrefix` is the same sanitized prefix the frame uses for its own
  // `<title>`/`<desc>`/data-area ids — a custom renderer that emits `<defs>`
  // (a `<filter>`, a gradient) should namespace its own ids with it so
  // multiple settled-physics SVGs embedded in one document don't collide
  // (SVG ids are document-global, not scoped to the owning `<svg>`).
  renderBodySVG?: (
    body: PhysicsBodyState,
    style: Style,
    index: number,
    idPrefix: string
  ) => React.ReactNode | undefined
  /** Visible title/legend/annotation chrome rendered above foreground graphics. */
  renderChrome?: (scene: PhysicsSettledScene) => React.ReactNode
}

export interface PhysicsSettledSVGElementRender {
  element: React.ReactElement
  scene: PhysicsSettledScene
  evidence: PhysicsSettledEvidence
}

function safeSvgId(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9_-]/g, "_")
  if (!cleaned || /^\d/.test(cleaned)) return `physics-${cleaned}`
  return cleaned
}

export function physicsSVGRootId(prefix: string): string {
  return `${safeSvgId(prefix)}-svg`
}

const DEFAULT_MARGIN: FrameMargin = { top: 0, right: 0, bottom: 0, left: 0 }

function resolveGraphics(
  graphics: FrameGraphicsProp | undefined,
  size: number[],
  margin: FrameMargin
): React.ReactNode {
  return typeof graphics === "function" ? graphics({ size, margin }) : graphics
}

/**
 * Builds the settled SVG as a React element without importing ReactDOM.
 * StreamPhysicsFrame uses this path during SSR so browser charts do not pull
 * a static-markup renderer into their runtime bundle.
 */
export function createPhysicsSettledSVG(
  store: PhysicsPipelineStore,
  options: PhysicsSettledSVGOptions = {}
): PhysicsSettledSVGElementRender {
  const {
    decorative = false,
    width = 640,
    height = 360,
    title,
    description,
    background,
    backgroundGraphics,
    backgroundGraphicsBackdrop,
    className,
    foregroundGraphics,
    idPrefix = "physics",
    margin: marginProp,
    style,
    renderBodySVG,
    renderChrome,
    dataStateLooks,
    ...sceneOptions
  } = options
  const scene = buildPhysicsSettledScene(store, sceneOptions)
  const margin = { ...DEFAULT_MARGIN, ...marginProp }
  const size = [width, height]
  const resolvedBackground = resolveGraphics(backgroundGraphics, size, margin)
  const resolvedForeground = resolveGraphics(foregroundGraphics, size, margin)
  const prefix = safeSvgId(idPrefix)
  const titleId = title ? `${prefix}-title` : undefined
  const descId = description ? `${prefix}-desc` : undefined
  const labelledBy = [titleId, descId].filter(Boolean).join(" ") || undefined
  const plotTransform =
    margin.left || margin.top
      ? `translate(${margin.left},${margin.top})`
      : undefined
  const plotWidth = Math.max(1, width - margin.left - margin.right)
  const plotHeight = Math.max(1, height - margin.top - margin.bottom)
  const plotClipId = `${prefix}-plot-clip`
  const camera = store.viewTransform()
  const translatedBackground =
    plotTransform && resolvedBackground != null ? (
      <g transform={plotTransform}>{resolvedBackground}</g>
    ) : (
      resolvedBackground
    )

  return {
    element: (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        id={physicsSVGRootId(prefix)}
        className={className ?? "stream-physics-frame"}
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role={decorative ? "presentation" : "img"}
        aria-labelledby={decorative ? undefined : labelledBy}
        aria-label={
          decorative
            ? undefined
            : description ||
              title ||
              `physics chart, ${scene.sceneNodes.length} marks`
        }
        style={style}
      >
        {!decorative && title && <title id={titleId}>{title}</title>}
        {!decorative && description && <desc id={descId}>{description}</desc>}
        <defs>
          <clipPath id={plotClipId}>
            <rect width={plotWidth} height={plotHeight} />
          </clipPath>
        </defs>
        {backgroundGraphicsBackdrop &&
        backgroundGraphicsBackdrop !== "transparent" ? (
          <rect
            className="stream-frame-background__backdrop"
            x={0}
            y={0}
            width={width}
            height={height}
            fill={backgroundGraphicsBackdrop}
          />
        ) : null}
        {!backgroundGraphics && background && background !== "transparent" ? (
          <rect x={0} y={0} width={width} height={height} fill={background} />
        ) : null}
        {translatedBackground}
        <g
          id={`${prefix}-data-area`}
          transform={plotTransform}
          clipPath={`url(#${plotClipId})`}
        >
          <g
            transform={
              camera.x || camera.y
                ? `translate(${camera.x},${camera.y})`
                : undefined
            }
          >
            {scene.sceneNodes.map((node, index) => {
              const body = scene.bodies[index]
              const custom =
                (body && renderBodySVG
                  ? renderBodySVG(body, node.style ?? {}, index, prefix)
                  : undefined) ??
                (body
                  ? physicsBodySVG(body, node.style ?? {}, index, prefix, dataStateLooks)
                  : undefined)
              return custom != null
                ? withSceneMarkCursor(custom, node, index)
                : withSceneMarkCursor(
                    node.type === "point" || node.type === "rect"
                      ? pointOrRectSceneNodeToSVG(node, index, prefix)
                      : null,
                    node,
                    `xy-cursor-${index}`
                  )
            })}
          </g>
        </g>
        {resolvedForeground}
        {renderChrome?.(scene)}
      </svg>
    ),
    scene,
    evidence: scene.evidence
  }
}
