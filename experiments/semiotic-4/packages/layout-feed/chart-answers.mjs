const revisionLike = value => Number.isSafeInteger(value) && value >= 0

/**
 * The painted-answer members of a mount's handle. An answer is painted by the
 * layer the mount was given as `options.annotations`; without one the chart
 * still answers in text and nothing is painted.
 *
 * `revision` reads the source revision the chart is drawing. The mount calls
 * `sourceChanged()` when its data is replaced, because a callout names a
 * reading of the data it was asked about.
 */
export function chartAnswers(view, revision) {
  let answered = false
  return {
    members: {
      /** The callouts now painted, where each was placed, and the revision they were placed for. */
      annotationScene() {
        const at = revision()
        const read = view.annotations?.readPlaced
        const presentation = view.readingPresentation
        return { scope: "placed-overlay", status: read ? "available" : "unavailable", sourceRevision: at,
          presentedRevision: presentation?.presentedRevision ?? at, paused: presentation?.paused ?? false,
          annotations: read ? read() : [] }
      },
      /**
       * Paint up to two answer callouts, each beside the reading it names.
       * Resolves false when the chart has no answer layer or has moved on from
       * `expectedRevision`; an empty list clears the callouts.
       */
      async setAnswerAnnotations(notes, expectedRevision) {
        if (!Array.isArray(notes) || notes.length > 2 || !revisionLike(expectedRevision))
          throw new TypeError("Expected a chart revision and up to two answer callouts")
        const callouts = notes.map(note => {
          if (!note || note.type !== "callout" || typeof note.label !== "string" ||
              (typeof note.pointId !== "string" && !revisionLike(note.pointId)))
            throw new TypeError("Expected an answer callout with a source reading ID")
          return { type: "callout", pointId: note.pointId, label: note.label }
        })
        const layer = view.annotations
        const presentation = view.readingPresentation
        if (!layer?.setAnswers || expectedRevision !== revision() ||
            (presentation && presentation.presentedRevision !== expectedRevision)) return false
        layer.setAnswers(callouts)
        answered = callouts.length > 0
        view.annotate()
        return true
      }
    },
    sourceChanged() {
      if (!answered) return
      answered = false
      view.annotations.setAnswers([])
      // A paused view won't flush the layer until resume.
      if (view.readingPresentation?.paused) view.annotate()
    }
  }
}
