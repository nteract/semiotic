"""Measure fixed-order layout gains on small exhaustive chart families."""
import argparse
from fractions import Fraction
from itertools import combinations, product
import json
from pathlib import Path
import subprocess

from hierarchy_census import census


def strip_census(binary):
    nodes = [{"id": name, "layer": column} for column, names in enumerate(["ab", "cd"]) for name in names]
    endpoints = list(product("ab", "cd"))
    totals = dict(inputs=0, improved=0, tied=0, inputCrossings=0, optimizedCrossings=0)
    for size in range(1, 5):
        # Every ordered input on two sources and two targets, with repetition.
        for pairs in product(endpoints, repeat=size):
            edges = [dict(id=str(i), source=a, target=b, value=i+1) for i,(a,b) in enumerate(pairs)]
            query = dict(kind="sankey", budget=1, goals={}, nodes=nodes, edges=edges)
            result = subprocess.run([binary, "author"], input=json.dumps(query), text=True,
                                    capture_output=True, check=True)
            scene = json.loads(result.stdout)["candidates"][0]["scene"]
            ordered = [(Fraction(e["path"].split()[2]), Fraction(e["path"].split()[5])) for e in scene["edges"]]
            before = after = 0
            for i,j in combinations(range(size), 2):
                a,b = pairs[i]
                c,d = pairs[j]
                before += ((a,i)<(c,j)) != ((b,i)<(d,j))
                after += (ordered[i][0]<ordered[j][0]) != (ordered[i][1]<ordered[j][1])
            quality = scene["portPlacement"]["quality"]
            if (before, after) != (quality["inputOrderCrossings"], quality["minimumCrossings"]) or after > before:
                raise ValueError("native port claim differs from drawn crossings")
            totals["inputs"] += 1
            totals["improved" if before > after else "tied"] += 1
            totals["inputCrossings"] += before
            totals["optimizedCrossings"] += after
    return totals


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("network", type=Path, help="compiled semiotic4-network binary")
    binary = parser.parse_args().network.resolve()
    print(json.dumps({"hierarchies": census(binary), "flowStrips": strip_census(binary)}, indent=2))
