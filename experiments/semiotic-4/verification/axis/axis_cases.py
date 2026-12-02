"""Native proof replays and deliberately invalid axis-label certificates."""
import itertools
import json
import subprocess
import sys


def label(start, end, weight=1, required=False):
    return dict(start=start, end=end, weight=weight, required=required)


def plan(labels, penalty=0):
    return dict(penalty=penalty, labels=labels)


def cases():
    # Dropping the long label is necessary to retain the three shorter ones.
    uneven = [label(-1, 49, 5), label(-1, 9, 2), label(11, 20, 2), label(22, 46, 2)]
    pinned = [label(-10, 10, 1, True), label(-4, 10, 25), label(25, 30, 1, True)]
    illegal = [label(0, 13, required=True), label(5, 21, required=True)]
    compare = [plan(illegal), plan(pinned), plan(uneven, 5), plan(pinned)]
    many = [label(i*10-2, i*10+12, 2 + i % 5, required=i in (0,63)) for i in reversed(range(64))]
    zeros = [label(2, 2, 0), label(-1, 2, 0), label(2, 2, 0), label(2, 5, 0)]
    categories = ["First category with a long name", "A", "B", "C", "D", "E"]
    def static_width(text):
        return sum(12 if c in "MW@%" else 10 if c in "mw&" or "A" <= c <= "Z"
                   else 8 if c.isascii() else 16 for c in text)

    category_labels = [label(64*(20*i+10) - 32*static_width(text), 64*(20*i+10) + 32*static_width(text))
                       for i, text in enumerate(categories)]
    return [
        ("bar-category-model-at-120px", dict(gap=640, plans=[plan(category_labels)])),
        ("irregular-widths", dict(gap=2, plans=[plan(uneven)])),
        ("pins-and-plan-penalties", dict(gap=2, plans=compare)),
        ("closed-intervals-touching-at-zero-gap", dict(gap=0, plans=[plan(zeros)])),
        ("impossible-mandatory-labels", dict(gap=2, plans=[plan(illegal), plan(illegal, 1)])),
        ("empty-label-plan-with-negative-score", dict(gap=12, plans=[plan([], 3), plan([], 4)])),
        ("count-breaks-weight-tie", dict(gap=0, plans=[plan([label(0, 9, 4), label(0, 4, 2), label(5, 7, 2)])])),
        ("64-reversed-ticks", dict(gap=2, plans=[plan(many)])),
    ]


def separated(a, b, gap):
    return a["end"]+gap <= b["start"] or b["end"]+gap <= a["start"]


def exhaustive(request):
    best = None
    for index, p in enumerate(request["plans"]):
        labels = p["labels"]
        for mask in range(1 << len(labels)):
            ids = [i for i in range(len(labels)) if mask & (1 << i)]
            if any(a.get("required") and i not in ids for i, a in enumerate(labels)):
                continue
            if not all(separated(labels[i], labels[j], request["gap"]) for i, j in itertools.combinations(ids, 2)):
                continue
            score = sum(labels[i]["weight"] for i in ids) - p["penalty"]
            rank = (score, len(ids), -index)
            if best is None or rank > best:
                best = rank
    return best


def run_suite(args, work, env, replay):
    def pack(obj):
        return json.dumps(obj, separators=(",", ":")).encode()

    bundle = []
    native = args.test.resolve()
    for name, request in cases():
        qb = pack(request)
        proc = subprocess.run([str(native), "axis-labels"], input=qb, capture_output=True)
        if proc.returncode:
            if proc.stdout or json.loads(proc.stderr) != {"error": "requiredLabelsCannotFit"}:
                raise RuntimeError(f"unexpected solver error on {name}: {proc.stderr.decode()}")
            rb = proc.stderr
        else:
            rb = proc.stdout
        result = json.loads(rb)
        if max(len(p["labels"]) for p in request["plans"]) < 10:
            rank = None if "error" in result else (result["score"], result["count"], -result["plan"])
            if rank != exhaustive(request):
                raise RuntimeError("independent enumeration disagreed with " + name)
        receipt = replay(qb, rb, work, env)
        bundle.append(dict(case=name, requestJson=qb.decode(), resultJson=rb.decode(), receipt=receipt))

    if bool(args.measured_request) != bool(args.measured_result):
        raise ValueError("supply both measured files")
    if args.measured_request:
        qb, rb = args.measured_request.read_bytes(), args.measured_result.read_bytes()
        bundle.append(dict(case="browser-measured-axis", requestJson=qb.decode(), resultJson=rb.decode(),
                           receipt=replay(qb, rb, work, env)))

    def reject(name, request, forged):
        try:
            replay(pack(request), pack(forged), work, env)
        except RuntimeError as error:
            # The Lean kernel must actually refute a certificate obligation.
            if "decide" not in str(error) or "AxisCertificate.lean" not in str(error):
                raise
        else:
            raise RuntimeError("accepted a forged certificate: " + name)

    requests = dict(cases())
    reject("feasible lower score", requests["irregular-widths"],
           dict(plan=0, selected=[0], weight=5, score=5, count=1))
    reject("missing mandatory label", requests["pins-and-plan-penalties"],
           dict(plan=1, selected=[1, 2], weight=26, score=26, count=2))
    reject("wrong plan on tie", requests["pins-and-plan-penalties"],
           dict(plan=3, selected=[0, 2], weight=2, score=2, count=2))
    reject("fake infeasibility", requests["irregular-widths"], {"error": "requiredLabelsCannotFit"})
    reject("colliding labels", requests["irregular-widths"],
           dict(plan=0, selected=[0, 1, 2, 3], weight=11, score=11, count=4))
    print(f"Lean and nanoda checked {len(bundle)} axis receipts. Lean rejected five forged results.", file=sys.stderr)
    return dict(format="semiotic-axis-label-receipts/1", cases=bundle)
