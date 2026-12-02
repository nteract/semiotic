"""Check drawn hierarchy geometry and replay its optimum over continuous coordinates in Lean."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import tempfile

from check import HERE, VERIFY, EXPERIMENT, run


def require(condition, message):
    if not condition:
        raise ValueError(message)


def milli(x):
    scaled = x * 1000
    require(abs(scaled - round(scaled)) < 1e-7, "coordinate is off the scene grid")
    return round(scaled)


def read_scene(nodes, scene):
    """Use the request's parent identities and the drawn edges, independently of the receipt."""
    ids = [m["id"] for m in scene["nodes"]]
    originals = {n["id"]: n for n in nodes}
    require(len(ids) == len(set(ids)) == len(nodes) and set(ids) == originals.keys(),
            "drawing must identify every requested node")
    children = {i: [] for i in ids}
    root, = [i for i in ids if "parent" not in originals[i]]
    parent = {i: originals[i]["parent"] for i in ids if i != root}
    for i, p in parent.items():
        children[p].append(i)

    def preorder(i):
        yield i
        for child in children[i]:
            yield from preorder(child)

    require(list(preorder(root)) == ids, "scene order must keep each subtree contiguous")
    marks = {n["id"]: (milli(n["x"]), milli(n["y"])) for n in scene["nodes"]}
    receipt = scene["branchPlacement"]
    require((receipt["frame"], receipt["layer"], receipt["unit"]) ==
            ("hierarchies", "branches", "millipixel"), "unexpected frame, layer or unit")
    require(receipt["branchCount"] == len(parent), "incorrect number of hierarchy edges")
    require([a["id"] for a in receipt["anchors"]] == ids, "missing or misordered branch anchors")
    require(len(scene["edges"]) == len(parent) and
            {(e["source"], e["target"]) for e in scene["edges"]} == {(p, c) for c, p in parent.items()},
            "drawn edges must follow the input hierarchy")
    for e in scene["edges"]:
        line = re.fullmatch(r"M([0-9.]+),([0-9.]+) L([0-9.]+),([0-9.]+)", e["path"])
        require(line is not None and tuple(milli(float(v)) for v in line.groups()) ==
                marks[e["source"]] + marks[e["target"]], "drawn link misses its endpoint")
    leaves = [i for i in ids if not children[i]]
    pitch = len(leaves) - 1
    pins = {i: (300000 if pitch == 0 else 28000 + (2 * j * 544000 + pitch) // (2 * pitch))
            for j, i in enumerate(leaves)}
    xs = {i: p[0] for i, p in marks.items()}
    require(all(xs[i] == x for i, x in pins.items()), "anchored leaf moved")
    # Independently sort all child interval ends. The middle two describe the
    # minimizing parent interval, including odd arity, even arity and unary nodes.
    bands = {}
    # Historic tree geometry kept fractional leaf positions until scene emission.
    old = {i: 300000 if not pitch else 28000 + j * 544000 / pitch for j, i in enumerate(leaves)}
    for i in reversed(ids):
        cs = children[i]
        if cs:
            ends = sorted(point for c in cs for point in bands[c])
            bands[i] = (ends[len(cs) - 1], ends[len(cs)])
            old[i] = (old[cs[0]] + old[cs[-1]]) / 2
        else:
            bands[i] = (pins[i], pins[i])
    middle = {i: int(v + 0.5) for i, v in old.items()}
    for a in receipt["anchors"]:
        i = a["id"]
        require((a["low"], a["high"], a["midpointX"]) == (*bands[i], middle[i]),
                "native median interval or original midpoint disagrees with the request")
    old_cost = sum(abs(middle[p] - middle[i]) for i, p in parent.items())
    require(receipt["midpointTravel"] == old_cost, "midpoint comparison changed")
    for key in ["horizontalTravel", "lowerBound"]:
        require(type(receipt[key]) is int and receipt[key] >= 0, "expected a nonnegative integer score")
    return root, children, pins, xs, receipt["horizontalTravel"], receipt["lowerBound"]


class Proof:
    """Translate each original leaf and edge into a proof expression without trusting solver costs."""

    def __init__(self):
        self.lines = []

    def let(self, proof):
        name = f"p{len(self.lines)}"
        self.lines.append(f"  have {name} := {proof}")
        return name

    def fan(self, children):
        if len(children) == 1:
            shape, msg, draw = children[0]
            return shape, self.let(f"single {msg}"), draw
        a, ma, da = children[0]
        b, mb, db = children[-1]
        if len(children) == 2:
            return (f"(.sum {a} {b})", self.let(f"middle {ma} {mb} (by norm_num)"),
                    self.let(f"Drawing.sum {da} {db}"))
        shape, inner, drawn = self.fan(children[1: - 1])
        return (f"(.sum {a} (.sum {shape} {b}))",
                self.let(f"flank {ma} {inner} {mb} (by norm_num) (by norm_num)"),
                self.let(f"Drawing.sum {da} (Drawing.sum {drawn} {db})"))


def theorem(name, inputs):
    root, children, pins, xs, total, floor = inputs
    proof = Proof()

    def visit(i, parent=None):
        p = xs[i] if parent is None else xs[parent]
        if not children[i]:
            x = pins[i]
            triple = f"(.pin {x})", proof.let(f"leaf ({x}:α)"), proof.let(f"Drawing.pin ({x}:α) ({p}:α)")
            return proof.fan([triple]) if parent is None else triple
        shape, profile, drawn = proof.fan([visit(c, i) for c in children[i]])
        if parent is None:
            return shape, profile, drawn
        return (f"(.joint {shape})", proof.let(f"lift {profile}"),
                proof.let(f"Drawing.joint (p := ({p}:α)) {drawn}"))

    shape, profile, drawn = visit(root)
    return "\n".join([
        f"private def {name}Shape : Shape α := {shape}",
        f"theorem {name} : Drawing ({name}Shape : Shape α) {xs[root]} {total} ∧",
        f"    ({total}:α) = {floor} ∧ ∀ p v, Drawing ({name}Shape : Shape α) p v → {floor} ≤ v := by",
        * proof.lines, "  constructor", f"  · norm_num [travel] at {drawn}",
        f"    exact {drawn}", "  constructor", "  · rfl", "  intro p v h",
        f"  have bound := (global_minimum {profile}).2 p v h",
        *(["  norm_num at bound"] if len(pins) > 1 else []), "  exact bound"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("network", type=Path)
    args = parser.parse_args()
    fixtures = json.loads((EXPERIMENT / "fixtures/frames/branch-layouts.json").read_text())
    # The published examples exercise both unequal branching and a five-way middle.
    fixtures["single"] = [{"id": "r"}]
    fixtures["unary"] = [{"id": "x", "parent": "r"}, {"id": "r"}, {"id": "y", "parent": "x"}]
    cases = []
    count = 0

    def verify(nodes, scene):
        nonlocal count
        observed = read_scene(nodes, scene)
        count += 1
        if observed not in cases:
            cases.append(observed)

    def send(mode, q):
        return json.loads(run([str(args.network.resolve()), *mode], input=json.dumps(q)))

    for kind in ["tree", "cluster"]:
        for nodes in fixtures.values():
            author = send(["author"], {"kind": kind, "nodes": nodes})
            for candidate in author["candidates"]:
                verify(nodes, candidate["scene"])
        q = json.loads((EXPERIMENT / "fixtures/network/hierarchy-optimal.json").read_text())
        q.update(kind=kind + "-optimal", includeScene=True)
        result = send([q["kind"]], q)
        for field in ["authoredScene", "scene"]:
            verify(q["nodes"], result[field])

    headers = ["import BranchPlacement", "import AxiomPolicy", "namespace BranchReplay",
               "open BranchPlacement", "variable {α : Type} [CommRing α] [LinearOrder α] [IsStrictOrderedRing α]"]
    laws = ["leaf", "single", "middle", "flank", "lift", "global_minimum", "parent_ties"]
    roots = ["BranchPlacement." + law for law in laws]
    roots.extend(f"BranchReplay.scene{i}" for i in range(len(cases)))
    env = {**os.environ, "LEAN_PATH": "." + os.pathsep + os.environ.get("LEAN_PATH", "")}
    with tempfile.TemporaryDirectory(prefix="semiotic4-branch-proof-") as temp:
        work = Path(temp)

        def compile_module(name):
            return run(["lean", "-DwarningAsError=true", "-o", name + ".olean", name + ".lean"], cwd=work, env=env)

        for source in [HERE / "BranchPlacement.lean", VERIFY / "proofs/AxiomPolicy.lean"]:
            shutil.copy(source, work / source.name)
            compile_module(source.stem)
        body = [theorem(f"scene{i}", case) for i, case in enumerate(cases)]
        audit = "run_cmd auditGuarantees [" + ", ".join("``" + r for r in roots) + "]"
        (work / "Packet.lean").write_text("\n".join([*headers, *body, "end BranchReplay", audit, ""]))
        compile_module("Packet")
        run(["sh", str(VERIFY / "recheck-export.sh"), "Packet", *roots], cwd=work, env=env)

        # Both forgeries must fail kernel elaboration. Changing an internal mark
        # while keeping the interval receipt tests that the witness is bound to geometry.
        target = next(case for case in cases if len(case[2]) > 2 and case[4] > 0)
        root, children, pins, xs, total, floor = target
        wrong_xs = {**xs, root:0}
        for label, problem in [
                ("false optimum", (root, children, pins, xs, total + 1, floor + 1)),
                ("shifted drawing", (root, children, pins, wrong_xs, total, floor))]:
            (work / "Forged.lean").write_text("\n".join([*headers, theorem("forged", problem), "end BranchReplay", ""]))
            try:
                compile_module("Forged")
            except RuntimeError as error:
                if "Forged.lean:" not in str(error) or "type mismatch" not in str(error).lower():
                    raise
            else:
                raise RuntimeError("Lean accepted " + label)
    print(f"Verified continuous branch optimum for {count} native tree and cluster scenes "
          f"({len(cases)} distinct drawings). Lean and nanoda checked the general laws and scene bounds. "
          "Lean rejected an altered drawing and a false optimum.")


if __name__ == "__main__":
    main()
