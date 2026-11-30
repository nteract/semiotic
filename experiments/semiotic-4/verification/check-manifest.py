"""Check the published claim inventory against the sources and theorem audits."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "verification"
manifest = json.loads((BASE / "guarantees.json").read_text())


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def source(path):
    file = ROOT / path
    require(file.is_file(), f"Missing evidence: {path}")
    return file


obligations = manifest["obligations"]
require(set(obligations) == {f"P{i:02}" for i in range(1, 10)}, "Expected all RFC theorem families")
require(manifest["format"] == "semiotic-guarantees/1", "Unknown guarantee manifest")
require(manifest["assumptions"], "Guarantee assumptions are missing")
require(manifest["toolchain"]["permittedAxioms"] ==
        json.loads((BASE / "nanoda.json").read_text())["permitted_axioms"], "Axiom allowlist drift")
declared = {name: set() for name in manifest["components"]}
for obligation, item in obligations.items():
    require(bool(item["scope"]), f"{obligation}: missing scope")
    if item["status"] == "source-proved":
        require(item.get("theorems"), f"{obligation}: missing theorem")
        declared[item["component"]].update(item["theorems"])
    else:
        require(item["status"] == "conformance-tested" and item["tests"], f"{obligation}: missing tests")
        for path in item["tests"]:
            source(path)
for item in manifest["delivery"].values():
    if item["status"] == "conformance-tested":
        require(item.get("tests"), "A tested delivery boundary lacks evidence")
        for path in item["tests"]:
            source(path)
    else:
        require(item["status"] == "pending", "Unknown delivery assurance")

for name, component in manifest["components"].items():
    rust = source(component["source"])
    digest = hashlib.sha256(rust.read_bytes()).hexdigest()
    require(digest == component["sourceSha256"], f"{name}: Rust source changed; review guarantees")
    revision = component["sourceRevision"]
    require(re.fullmatch(r"[0-9a-f]{40}", revision), f"{name}: invalid source commit")
    # Shallow PR checkouts always have the content hash. Check provenance too
    # wherever the pinned implementation commit is in the local object store.
    if subprocess.run(["git", "cat-file", "-e", revision + "^{commit}"], cwd=ROOT,
                      capture_output=True).returncode == 0:
        prefix = subprocess.check_output(["git", "rev-parse", "--show-prefix"], cwd=ROOT, text=True).strip()
        blob = subprocess.check_output(["git", "show", f"{revision}:{prefix}{component['source']}"], cwd=ROOT)
        require(hashlib.sha256(blob).hexdigest() == digest, f"{name}: source commit mismatch")
    for path in component["specifications"]:
        source(path)
    for target, file in component["targets"].items():
        require(Path(file).parent.name == target, f"{name}: target/reference mismatch")
        generated = source(file).read_text()
        for entry in component["entryPoints"]:
            require("def " + entry.replace("::", ".") in generated, f"{name}: missing {entry} in {target}")
    audit = source(component["audit"]).read_text()
    require(set(re.findall(r"``([A-Za-z_][\w.]*)", audit)) == declared[name],
            f"{name}: manifest and audited theorem roots differ")
    require("open " + component["namespace"] in audit, f"{name}: unexpected theorem namespace")
    print(f"{name}: {len(declared[name])} audited theorem roots, {len(component['targets'])} target(s)")
