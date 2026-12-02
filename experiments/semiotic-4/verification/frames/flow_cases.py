"""Construct flow replay statements from native scenes and their original edges."""
import json
from pathlib import Path
import subprocess


def nat(value):
    if type(value) is not int or value < 0:
        raise ValueError(f"expected a nonnegative integer amount, got {value!r}")
    return str(value)


def lean_list(items):
    return "[" + ", ".join(items) + "]"


def make_flow_replays(experiment: Path, binary: Path):
    fixtures = experiment / "fixtures"
    code = []
    theorem_names = []

    def output(command, request):
        proc = subprocess.run([str(binary), *command], check=True, text=True,
                              input=json.dumps(request), capture_output=True)
        return json.loads(proc.stdout)

    def scene(request, rows):
        number = len(theorem_names)
        nodes = [n["id"] for n in request["nodes"]]
        index = {name: i for i, name in enumerate(nodes)}
        by_id = {node["id"]: node for node in rows}
        if len(index) != len(nodes) or len(by_id) != len(rows) or index.keys() != by_id.keys():
            raise ValueError("native scene has missing, duplicate or unexpected node IDs")
        edges = [f"⟨{index[e['source']]}, {index[e['target']]}, {nat(e['value'])}⟩"
                 for e in request["edges"]]
        inputs = lean_list(edges)
        roster = lean_list([str(i) for i in range(len(nodes))])
        observed = [(nat(by_id[n]["incoming"]), nat(by_id[n]["outgoing"])) for n in nodes]

        def statement(name, pairs):
            result = lean_list([f"({i}, {o})" for i, o in pairs])
            return (f"theorem {name} : FrameFlow.nodeTotals {roster} {inputs} = "
                    f"{result} := by decide +kernel")

        name = f"flow{number}"
        theorem_names.append(name)
        code.append(statement(name, observed))
        return statement, observed

    flows = json.loads((fixtures / "network-author/flows.json").read_text())
    families = json.loads((fixtures / "network-author/families.json").read_text())
    by_id = {case["id"]: case["input"] for case in flows + families}
    shipments = json.loads((fixtures / "frames/shipments.json").read_text())
    requests = [by_id[name] for name in ["process-packing", "return-work", "chord"]]
    requests.extend(dict(shipments, kind=kind) for kind in ["circular", "chord"])
    for request in requests:
        report = output(["author"], request)
        if not report["candidates"]:
            raise ValueError(f"expected candidate scenes for {request['kind']}")
        for candidate in report["candidates"]:
            scene(request, candidate["scene"]["nodes"])

    for kind in ["process", "circular"]:
        request = json.loads((fixtures / "network" / (kind + ".json")).read_text())
        graph = output([], request)["graph"]
        statement, totals = scene(request, graph["nodes"])

    # Swapping two incoming totals preserves the graph-wide sum. It breaks the
    # per-node witness and must fail even when global conservation still holds.
    i, j = next((i, j) for i in range(len(totals)) for j in range(i)
                if totals[i][0] != totals[j][0])
    wrong = totals.copy()
    wrong[i] = (totals[j][0], totals[i][1])
    wrong[j] = (totals[i][0], totals[j][1])
    return code, theorem_names, statement("misattributedFlow", wrong)
