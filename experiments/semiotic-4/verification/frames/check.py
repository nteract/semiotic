"""Replay the native frame resolver in Lean, then pass the proof roots to nanoda."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from flow_cases import make_flow_replays

HERE = Path(__file__).resolve().parent
VERIFY = HERE.parent
EXPERIMENT = VERIFY.parent
LAWS = ["matches_iff", "witness_iff", "applies_iff_witness", "refinement_iff",
        "witness_of_refinement", "witness_monotone", "applies_append", "witnesses_append",
        "supports_join", "applies_join", "join_implies_both", "shared_witness_iff", "shared_empty", "reported_iff",
        "separate_facts_do_not_imply_flow"]


def run(command, **kwargs):
    result = subprocess.run(command, text=True, capture_output=True, **kwargs)
    if result.returncode:
        raise RuntimeError(result.stdout + result.stderr)
    return result.stdout


def indices(ids):
    """Injective encoding for identifiers, including distinct names with similar spellings."""
    result = {name: i for i, name in enumerate(ids)}
    if len(result) != len(ids):
        raise ValueError("duplicate identifier in the certificate input")
    return result


def lean_list(items):
    return "[" + ", ".join(map(str, items)) + "]"


def paired(key, values):
    return f"({key}, {lean_list(values)})"


def frame_witnesses(report):
    return [(item["frame"], item["layers"]) for item in report["matches"]]


def model_registry(vocabulary):
    facts = indices([f["id"] for f in vocabulary["facts"]])
    registry = vocabulary["frames"]
    frames = indices([f["id"] for f in registry])
    encoded = lean_list(paired(frames[f["id"]], [facts[name] for name in f["requires"]])
                        for f in registry)
    return facts, frames, encoded


def encode_view(layers, facts):
    layer_ids = indices([layer["id"] for layer in layers])
    # The observed matches come from Rust. The facts come independently from
    # the original input, even if the resolver were to rewrite its own receipt.
    view = lean_list(f"⟨{layer_ids[layer['id']]}, {lean_list(facts[f] for f in layer['facts'])}⟩"
                     for layer in layers)
    return f"({view} : List (Layer Nat Nat))", layer_ids


def replay_statement(i, layers, matches, facts, frames):
    view, layer_ids = encode_view(layers, facts)
    expected = lean_list(paired(frames[frame], [layer_ids[name] for name in names])
                         for frame, names in matches)
    return (f"theorem replay{i} : classify registry {view} = "
            f"{expected} := by decide +kernel")


def make_cases(handbook, vocabulary):
    charts = [(chart["path"], chart["layers"]) for chart in handbook["charts"]]
    if not charts or len(set(path for path, _ in charts)) != len(charts):
        raise ValueError("expected a nonempty catalog with unique chart paths")

    def layer(name, facts):
        return {"id": name, "facts": facts}

    links = ["linkedItems", "directedLinks"]
    flows = [*links, "transferAmounts"]
    probes = [
        ("empty view", []),
        ("empty layer", [layer("background", [])]),
        ("split evidence", [layer("arrows", links), layer("weights", ["transferAmounts"])]),
        ("weighted transfers", [layer("traffic", flows)]),
        ("repeated frame", [layer("ferry", flows), layer("station", []), layer("rail", flows)]),
        ("split frames", [layer("locations", ["geographicReference"]), layer("links", flows)]),
        ("all requirements", [layer("all", [f["id"] for f in vocabulary["facts"]])]),
    ]
    return probes, charts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("native", type=Path, help="path to semiotic4-frames")
    parser.add_argument("--network", type=Path, required=True, help="path to semiotic4-network")
    args = parser.parse_args()
    native = args.native.resolve()
    vocab = json.loads((EXPERIMENT / "contracts/frame-vocabulary.json").read_text())
    handbook = json.loads((EXPERIMENT / "fixtures/frames/handbook.json").read_text())
    if json.loads(run([str(native), "vocabulary"])) != vocab:
        raise ValueError("native resolver vocabulary differs from the checked-in requirements")
    if vocab["version"] != 1 or handbook["version"] != 1:
        raise ValueError("unsupported catalog version")
    facts, frames, registry = model_registry(vocab)
    probes, charts = make_cases(handbook, vocab)

    def resolve(layers, **fields):
        request = {"version": 1, "layers": layers, **fields}
        report = json.loads(run([str(native)], input=json.dumps(request)))
        if report["version"] != 1 or report["origin"] != "declared" or report["layers"] != layers:
            raise ValueError("native report did not preserve the declared layers")
        return report

    cases = [(name, layers, frame_witnesses(resolve(layers))) for name, layers in probes + charts]
    by_name = {name: (layers, matches) for name, layers, matches in cases}
    selected_cases = [
        ("empty view", []),
        ("empty layer", []),
        ("repeated frame", ["connections", "flows"]),
        ("split frames", ["places", "flows"]),
        ("all requirements", ["places", "flows"]),
    ]
    requirements = {frame["id"]: frame["requires"] for frame in vocab["frames"]}
    def frame_needs(frame):
        return lean_list(facts[f] for f in requirements[frame])

    # These implications refer to the actual keys and requirements the handbook
    # publishes. Their quantifier ranges over every view, including future charts.
    refinements = []
    for narrow, broad in [("flows", "connections"), ("parts", "measurements")]:
        refinements.append(
            f"theorem refinement{len(refinements)} (view : List (Layer Nat Nat)) : "
            f"witnesses {frame_needs(narrow)} view ⊆ witnesses {frame_needs(broad)} view := "
            "witness_of_refinement (by decide +kernel) view")
    shared = []
    for name, selection in selected_cases:
        layers, _ = by_name[name]
        report = resolve(layers, together=selection)
        view, ids = encode_view(layers, facts)
        needs = lean_list(frame_needs(frame) for frame in selection)
        result = lean_list(ids[layer] for layer in report["sharedLayers"])
        shared.append(f"theorem together{len(shared)} : sharedWitnesses {needs} {view} = {result} "
                      ":= by decide +kernel")

    flow_proofs, flow_names, wrong_flow = make_flow_replays(EXPERIMENT, args.network.resolve())
    flow_laws = ["totalAt_append", "totalAt_le_whole", "whole_bounded", "fits_u64",
                 "fold_correct", "incoming_outgoing_append", "endpoints_sum", "graph_balance"]

    env = {**os.environ, "LEAN_PATH": "." + os.pathsep + os.environ.get("LEAN_PATH", "")}
    with tempfile.TemporaryDirectory(prefix="semiotic4-frame-proof-") as temp:
        work = Path(temp)

        def compile_module(module):
            return run(["lean", "-DwarningAsError=true", "-o", module + ".olean", module + ".lean"],
                       cwd=work, env=env)

        for source in [HERE / "FrameMembership.lean", HERE / "FlowTotals.lean", VERIFY / "proofs/AxiomPolicy.lean"]:
            shutil.copy(source, work / source.name)
            compile_module(source.stem)

        prelude = ["import FrameMembership", "import FlowTotals", "import AxiomPolicy", "open SemanticFrame",
                   "namespace FrameReplay", f"def registry : List (Nat × List Nat) := {registry}"]
        statements = [replay_statement(i, layers, matches, facts, frames)
                      for i, (_, layers, matches) in enumerate(cases)]
        roots = ["SemanticFrame." + law for law in LAWS]
        roots.extend(f"FrameReplay.replay{i}" for i in range(len(cases)))
        roots.extend(f"FrameReplay.together{i}" for i in range(len(shared)))
        roots.extend(f"FrameReplay.refinement{i}" for i in range(len(refinements)))
        roots.extend("FrameFlow." + law for law in flow_laws)
        roots.extend("FrameReplay." + name for name in flow_names)
        audit = "run_cmd auditGuarantees [" + ", ".join("``" + root for root in roots) + "]"
        (work / "Packet.lean").write_text("\n".join(
            [*prelude, *statements, *shared, *refinements, *flow_proofs, "end FrameReplay", audit, ""]))
        compile_module("Packet")
        run(["sh", str(VERIFY / "recheck-export.sh"), "Packet", *roots], cwd=work, env=env)

        split_layers, split = by_name["split evidence"]
        complete_layers, complete = by_name["all requirements"]
        double_layers, double = by_name["repeated frame"]
        if not complete or ("flows", ["ferry", "rail"]) not in double:
            raise ValueError("the witness mutation needs a working flow example")

        mutations = [
            ("combining separate layers", split_layers, [*split, ("flows", ["arrows"])]),
            ("hiding a matched frame", complete_layers, complete[1:]),
            ("omitting one matching layer", double_layers,
             [(name, ["ferry"] if name == "flows" else ids) for name, ids in double]),
        ]
        forgeries = [(label, replay_statement(0, layers, matches, facts, frames))
                     for label, layers, matches in mutations]
        forgeries.append(("misattributing incoming flow", wrong_flow))
        for label, forged in forgeries:
            (work / "Forged.lean").write_text("\n".join([*prelude, forged, "end FrameReplay", ""]))
            try:
                compile_module("Forged")
            except RuntimeError as error:
                if "Forged.lean" not in str(error) or "decide" not in str(error):
                    raise
            else:
                raise ValueError(f"Lean accepted forged evidence: {label}")

    print(f"Lean and nanoda checked {len(LAWS)} frame laws and example theorems, {len(refinements)} registry refinements, "
          f"{len(charts)} native handbook reports and {len(probes)} boundary cases, including {len(shared)} joint selections. "
          f"{len(flow_laws)} flow-accounting laws and {len(flow_names)} native scenes passed. "
          f"Lean rejected {len(forgeries)} forged reports.")


if __name__ == "__main__":
    main()
