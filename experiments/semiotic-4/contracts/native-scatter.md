# Native scatterplot snapshot, version 1

`semiotic4-scatter scene` and `semiotic4-scatter svg` accept one UTF-8 JSON object on stdin and write their result to stdout. Version 1 prepares a caller-supplied snapshot. Version 2 starts an engine and applies revisioned commands, and also supports `semiotic4-scatter trace`. Both versions use the same Rust scatterplot geometry. The version 1 snapshot describes the full plot area in CSS pixels. Input array order is arrival order. [Version 1 example](../examples/scatter.json) · [Numeric and missing-data rules](scatter-coordinates.md) · [Version 2 live scatterplot](live-scatter.md)

| Field | Meaning |
| --- | --- |
| `version` | Required integer literal `1`. |
| `sourceRevision` | Required unsigned 32-bit integer literal supplied by the snapshot owner. |
| `plot` | Object with finite, positive numeric `width` and `height`. |
| `rows` | Array of objects with a unique unsigned 32-bit integer `id` and optional numeric or null `x` and `y`. |

The v1-only `snapshot-body` command projects the prepared layer and all semantic rows into a versioned tooling format. Its source revision retains the caller's authority. [Projection contract](snapshot-body.md)

The CLI admits up to 50,000 rows and 4 MiB of input, including whitespace. It rejects unknown fields. A protocol or admission failure returns a nonzero status, empty stdout, and a JSON diagnostic on stderr. The `error` field distinguishes invalid input, unsupported versions, exceeded limits, invalid plot dimensions, duplicate IDs and invalid coordinates. Coordinate errors identify the row and axis. The native and TypeScript functions accept already normalized handles. The wire boundary checks their types and limits.

Scene output carries `version`, `sourceRevision`, `plot`, inferred `xDomain` and `yDomain`, ordered `marks` as `[id,cx,cy]`, and ordered `omissions` as `[id,missingFields]`. Its `rows` projection includes every input handle, with absent or null coordinates represented by null. Empty or wholly incomplete input has null domains. Coincident points keep distinct identities.

Version 1 SVG paints one circle per prepared mark with its normalized ID in `data-record-id`. It includes the source revision, plot-sized viewBox, accessible title and a description counting plotted and omitted rows. The version 1 image is exactly the plot, so a point on a domain extreme is cut by the image edge. Use version 2 for authored IDs, axes, labels, a legend, a clipped mark layer that draws edge points whole, and a semantic navigation and table projection at the committed revision. [Live scatterplot contract](live-scatter.md)
