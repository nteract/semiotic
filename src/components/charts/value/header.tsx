/**
 * BigNumber's label and caption. Above the value they stack in a column; with
 * `labelPosition="bottom"` they share one row below the value and meter, the
 * label at the left and the caption at the right.
 */
import * as React from "react"

export function BigNumberHeader({
  bottom,
  reserveRight,
  children
}: {
  bottom: boolean
  /** Room kept clear on the right for a top-right `chartSlot`, in px. */
  reserveRight: number
  children: React.ReactNode
}): React.ReactElement {
  return (
    <div
      className={
        bottom
          ? "semiotic-bignumber__header semiotic-bignumber__header--bottom"
          : "semiotic-bignumber__header"
      }
      style={
        bottom
          ? {
              display: "flex",
              alignSelf: "stretch",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: 12,
              marginTop: 8,
              textAlign: "start"
            }
          : {
              display: "flex",
              flexDirection: "column",
              gap: 2,
              marginBottom: 6,
              // Reserve room on the right so a top-right chartSlot doesn't
              // overdraw the label / caption. Width hint = default chart
              // size + small gutter.
              paddingRight: reserveRight
            }
      }
    >
      {children}
    </div>
  )
}

/** The default header content: the label, then the caption. */
export function BigNumberLabelCaption({
  bottom,
  label,
  caption,
  labelSize,
  captionSize
}: {
  bottom: boolean
  label: string | undefined
  caption: string | undefined
  labelSize: number
  captionSize: number
}): React.ReactElement {
  return (
    <>
      {label ? (
        <span
          className="semiotic-bignumber__label"
          style={{
            fontSize: labelSize,
            color: "var(--semiotic-text-secondary, #6b7280)",
            fontWeight: 500,
            letterSpacing: 0.2
          }}
        >
          {label}
        </span>
      ) : null}
      {caption ? (
        <span
          className="semiotic-bignumber__caption"
          style={{
            fontSize: captionSize,
            color: "var(--semiotic-text-secondary, #9ca3af)",
            // Keeps the caption at the right of the row when there is no label.
            ...(bottom ? { marginLeft: "auto", textAlign: "end" } : null)
          }}
        >
          {caption}
        </span>
      ) : null}
    </>
  )
}
