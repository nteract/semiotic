"""Validate the compiler target inside Charon's intermediate representation."""

import json
import sys


def main(path, target):
    widths = {"aarch64-apple-darwin": 8, "wasm32-unknown-unknown": 4}
    if target not in widths:
        sys.exit(f"Unreviewed extraction target: {target}")
    with open(path, encoding="utf-8") as model:
        translation = json.load(model)
    crate = translation["translated"]
    if (translation["has_errors"] or crate["preset"] != "Aeneas"
            or not crate["runtime_checks"]["overflow_checks"]):
        sys.exit("Charon failed to extract the checked Aeneas profile")
    targets = crate["target_information"]
    if (len(targets) != 1 or targets[0]["key"] != target
            or targets[0]["value"]["target_pointer_size"] != widths[target]):
        sys.exit(f"Unexpected Charon target metadata: {targets}")
    print(f"Verified {target} in LLBC ({widths[target] * 8}-bit pointers)")


if __name__ == "__main__":
    main(*sys.argv[1:])
