import { selectAnimation } from "@semiotic-experiment/host-core/animation-spec.js"

// The animation player, fetched the first time a chart animates.
let player

// Both mounted and headless owners await this before delivering the first frame.
export async function loadAnimation() {
  player ??= await import("@semiotic-experiment/host-core/animation.js")
  return player
}

/**
 * Paint a frame's decorative cues in plot coordinates, on an SVG group or a
 * Canvas context. A frame only exists once a chart animates, which is when
 * the player is fetched, so this stays an ordinary call inside `onAnimation`.
 */
export function paintAnimationOverlay(root, frame, spec, foreground) {
  if (!player) throw new TypeError("paintAnimationOverlay paints a frame from a chart that animates, and none has started")
  player.paintAnimationOverlay(root, frame, spec, foreground)
}

// Geometry is in the Rust scene's plot coordinates. Retain stable source IDs across layout changes.
export function networkMarks(output) {
  const scene = output?.candidates?.[output.ranking?.selected]?.scene ?? output?.scene
  if (!scene) return []
  const marks = []
  const groups = new Map()
  for (const n of scene.nodes ?? []) {
    groups.set(n.id,n.group ?? n.id)
    const rect = n.shape === "rect"
    const width = rect ? n.width : 2 * (n.r ?? 0)
    const height = rect ? n.height : width
    const x = rect ? (n.left ?? n.x - width / 2) : n.x
    const y = rect ? (n.top ?? n.y - height / 2) : n.y
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    marks.push({ id: "node:" + n.id, kind: rect ? "rect" : "point", x,y,width,height,
      ...(n.group ? {group:n.group} : {}), value: n.value ?? 0, fingerprint: JSON.stringify([n.value,n.incoming,n.outgoing,n.label,n.group]) })
  }
  for (const e of scene.edges ?? []) {
    if (e.motionRect) {
      const [x,y,width,height] = e.motionRect
      marks.push({id:"cell:"+JSON.stringify([e.source,e.target]),kind:"rect",x,y,width,height,value:e.value,
        fingerprint: String(e.value)})
      continue
    }
    const path = e.motionPath
    if (!path?.length) continue
    const add = (points, source, target, id, group, value) => {
      const [x,y] = points[0]
      marks.push({ id, kind: "path", x,y, group, sourceGroup: groups.get(source) ?? source,
        targetGroup: groups.get(target) ?? target,
        path: points, ...(e.motionCurve ? {pathCurve:e.motionCurve} : {}), value,
        fingerprint:JSON.stringify([source,target,value]) })
    }
    if (e.shape === "ribbon" && e.direction) {
      // Primary and secondary are chosen by the current totals. An authored
      // source/target pair keeps its identity when those totals change rank.
      const directions = new Map()
      for (const record of e.records) {
        const prior = directions.get(record.source)
        if (prior) prior.value += record.value
        else directions.set(record.source,{target:record.target, group:record.id, value:record.value})
      }
      for (const [source,{ target,group,value }] of directions) {
        const points = source === e.source ? path : path.slice().reverse()
        add(points,source,target,"chord:" + JSON.stringify([source,target]),group,value)
      }
    } else {
      const id = "edge:" + JSON.stringify([e.id,e.part ?? "",""])
      add(path,e.source,e.target,id,e.group ?? e.id,e.value ?? 1)
    }
  }
  return marks
}

export function physicsMarks(output, bodies) {
  if (!output) return []
  const records = output.projection?.request.bodies ?? bodies
  return output.report.optimized.positions.map((p,i) => {
    const row = records[i]
    return {id:row.id,kind:"point",x:p.x,y:p.y,width:2*row.radius,height:2*row.radius,
      value:row.radius,fingerprint:JSON.stringify([row.position,row.velocity,row.target,row.radius])}
  })
}

export function timeMarks(scene) {
  const input = new Map(scene.rows.map(row => [row.id,row]))
  return scene.marks.map(mark => {
    const row = input.get(mark.id)
    return {id:mark.id,kind:"rect",x:mark.x,y:mark.y,width:mark.width,
      height:mark.height, ...(row.category != null ? {group:row.category} : {}), value:row.value,
      baseline: mark.delta >= 0 ? mark.y + mark.height : mark.y,
      fingerprint:JSON.stringify([row.time,row.value,row.category])}
  })
}

export function countMarkId(bin, scene) {
  if (scene.x.firstBin === undefined && scene.y?.firstBin === undefined) return "bin:" + bin
  const interval = (axis, i) => axis.firstBin !== undefined ? axis.firstBin + i :
    axis.categories ? axis.categories[i] : [axis.start + i * axis.step, axis.step]
  return "interval:" + JSON.stringify([interval(scene.x, bin % scene.x.bins),
    scene.y ? interval(scene.y, Math.floor(bin / scene.x.bins)) : null])
}

// Count owners are headless. Consumers can use the default plot space or provide their own measured projection.
export function countMarks(cells, scene, plot) {
  const width = (plot?.width ?? scene.x.bins) / scene.x.bins
  const height = plot?.height ?? (scene.y?.bins ?? scene.capacity)
  const cellHeight = height / (scene.y?.bins ?? 1)
  return Array.from(cells, ([bin,value]) => {
    const h = scene.y ? cellHeight : value / scene.capacity * height
    const x = (bin % scene.x.bins) * width
    const y = scene.y ? height - (Math.floor(bin / scene.x.bins)+1) * h : height-h
    return {id:countMarkId(bin, scene),kind:"rect",x,y,width,height:h,baseline:height,value,fingerprint:String(value)}
  })
}

export function needsMarks(spec) {
  return spec === true || Boolean(spec && Object.entries(spec).some(([name,effect]) => name !== "stale" && effect))
}

// Presentation options are siblings of the geometry request in authored JSON.
export function animationOptions(options, animation) {
  const selected = selectAnimation(options.animation, animation)
  return options.animation === selected ? options : { ...options, animation:selected }
}

export async function animateOwner(options, getMarks, snapshot) {
  if (options.animation === undefined || options.animation === false) return undefined
  const { attachAnimation } = await loadAnimation()
  const project = !needsMarks(options.animation) ? () => [] : options.projectAnimation ? () => options.projectAnimation(snapshot()) : getMarks
  const initial = project()
  let projectionError = null
  function update(reset = false) {
    if (controller.paused) { controller.noteActivity(); return }
    let marks
    try {
      marks = project()
      projectionError = null
    } catch (error) {
      projectionError = error
      options.onAnimationError?.(error)
      return
    }
    controller.commit(marks, {reset,sourceChanged:!reset})
  }
  const controller = attachAnimation(options.container ?? null,options.animation,{
    source:options.animationSource,
    paint:frame => options.onAnimation?.(frame),
    onError:error => options.onAnimationError?.(error),
    onTransitionEnd:options.onTransitionEnd,
    onResume:() => update(true)
  })
  try {
    controller.commit(initial)
    await controller.ready
  } catch (error) { controller.dispose(); throw error }
  return {
    controller,
    get error() { return projectionError ?? controller.error },
    update,
    patch(upsert, remove) {
      // The Rust data owner has already accepted the batch. Preserve its receipt if a
      // presentation limit is reached, then retry the full projection on the next push.
      try { controller.patch(upsert,remove) }
      catch (error) { if (controller.error !== error) throw error }
    }
  }
}
