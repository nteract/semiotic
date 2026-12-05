// semiotic-math-lab source SHA-256 4dc31e4f7b4ae848d8a00be1b2d33964f3eb7d7e111e6e60554b41b944aa2a51
// Generated from verification/attachment/Attachment.lean. Begin transitions.
const initialPhase = "mounting"
const transitions = {
  "mounting": {"arrive": ["waiting", "acquire"], "reject": ["reporting"], "detach": ["cancelled", "remove"]},
  "waiting": {"ready": ["published", "publish"], "reject": ["reporting", "release"], "detach": ["closed", "remove", "release"]},
  "published": {"detach": ["closed", "remove", "release", "clear"]},
  "reporting": {"notify": ["failed", "report"], "detach": ["closed", "remove"]},
  "failed": {"detach": ["closed", "remove"]},
  "cancelled": {"arrive": ["closed", "acquire", "release"], "reject": ["closed"]},
  "closed": {}
}
// End generated transitions.

// Each mount draws into its own surface, including when a previous mount is still settling.
export function bindMount(mount) {
  return (element, inputs, changed, failed) => {
    const surface = element.ownerDocument.createElement("div")
    element.appendChild(surface)
    const { request, data, source, animation, animationSource } = inputs
    let phase = initialPhase
    let chart

    function perform(effect, value) {
      switch (effect) {
        case "acquire":
          chart = value
          break
        case "release": {
          const owner = chart
          chart = undefined
          owner?.dispose()
          break
        }
        case "publish":
          changed?.(chart)
          break
        case "clear":
          changed?.(null)
          break
        case "report":
          surface.setAttribute("role", "alert")
          surface.textContent = value instanceof Error ? value.message : String(value)
          failed?.(value)
          break
        case "remove":
          surface.remove()
          break
        default:
          throw new Error("Unknown attachment effect " + effect)
      }
    }

    function send(event, value) {
      const rule = transitions[phase][event]
      if (!rule) return
      // Commit before callbacks so a reentrant detach sees the new phase.
      phase = rule[0]
      function apply(index) {
        if (index === rule.length) return
        try {
          perform(rule[index], value)
        } finally {
          // Complete cleanup even if the owner throws during disposal.
          apply(index + 1)
        }
      }
      apply(1)
    }

    async function open() {
      try {
        const configuration = data === undefined ? request : { ...request, data }
        const owner = await mount(surface, configuration, {
          source, animation: animation ?? request?.animation, animationSource,
        })
        try {
          send("arrive", owner)
        } finally {
          // A late owner's disposal can reject its readiness promise.
          const ready = owner.ready
          if (ready) await ready
        }
      } catch (error) {
        try {
          send("reject")
        } catch (disposalError) {
          error = new AggregateError([error, disposalError], "Chart mount and disposal both failed", { cause: error })
        }
        send("notify", error)
        return
      }
      send("ready")
    }

    void open()
    return () => send("detach")
  }
}
