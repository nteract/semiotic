"""Small traces with exactly representable rational chart coordinates."""

def request(cap, ops, strings=False):
    result = {"version": 2, "capacity": cap, "plot": {"width": 128, "height": 128}, "commands": ops}
    if strings:
        result["idType"] = "string"
    return result


def row(i, x=None, y=None):
    return {"id": i, "x": x, "y": y}


def batch(rev, rows):
    return {"op": "appendBatch", "expectedRevision": rev, "rows": rows}


def append(rev, item):
    return {"op": "append", "expectedRevision": rev, "row": item}


def cases():
    extrema = [row("low", 0, 0), row("missing-x", None, 8), row("low-again", 0, 0),
               row("high", 8, 8), row("high-again", 8, 8)]
    selected = {"op": "select", "expectedRevision": 1, "id": "low"}
    return {
        "rolling-extrema-and-source-ids": request(5, [
            batch(0, extrema), selected,
            append(2, row("inside", 4, 4)),  # one duplicate low endpoint survives
            append(3, row("missing-y", 4, None)),  # evicted omission
            append(4, row("center", 4, 4)),  # last low endpoint evicted
            append(5, row("missing-both")), append(6, row("far", 12, 12)),
            batch(7, []),
            append(7, row("stale", 1, 2)), append(8, row("inside", 4, 4)),
            append(8, row("stale", 4, 4)),  # previous failed admission rolled back
        ], strings=True),
        "batch-larger-than-window": request(3, [
            batch(0, [row(1, -2, 0), row(2, 0, 0), row(3, 2, 0)]),
            batch(1, [row(4, -100, 70), row(5, 100, 100), row(6), row(7, 2, 2), row(8, 4, 4)]),
            batch(2, [row(9, None, 1), row(10, 1, None), row(11)]),
            append(3, row(12, 0, 0)),
        ]),
        "replace-clear-resume": request(4, [
            {"op": "replace", "expectedRevision": 0, "rows": [row(1, 0, 0), row(2, 4, 4)]},
            append(1, row(3, 2, 2)),
            {"op": "setCapacity", "expectedRevision": 2, "capacity": 1},
            append(3, row(4, 0, 0)),
            {"op": "clear", "expectedRevision": 4}, append(5, row(1, 8, 8))
        ]),
        "static-array-overlapping-window": request(4, [
            batch(0, [row(1, 0, 0), row(2, 4, 4), row(3, 2, 2), row(4, 2, 2)]),
            {"op": "replace", "expectedRevision": 1,
             "rows": [row(2, 4, 4), row(3, 2, 2), row(4, 2, 2), row(5, 0, 0)]},
            {"op": "replace", "expectedRevision": 2,
             "rows": [row(2, 4, 4), row(3, 2, 2), row(4, 2, 2), row(5, 0, 0)]},
            {"op": "replace", "expectedRevision": 3, "rows": [row(5, 8, 8)]},
            append(4, row(6, 8, 8)),
        ]),
        "fresh-input-empty-and-singleton": request(1, [
            batch(0, []), append(1, row(0, 1, 1)),
            {"op": "select", "expectedRevision": 2, "id": 0},
            batch(3, [row(1), row(2), row(3, -4, -4)])
        ])
    }
