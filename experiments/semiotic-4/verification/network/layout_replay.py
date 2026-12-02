"""Compile a small suite of layout theorems and recheck each emitted certificate."""
import os
import shutil

from check import AXIOMS, HERE, VERSION, require, run, sha

def initialize(work, models):
    env = os.environ.copy()
    env["LEAN_PATH"] = os.pathsep.join([str(work), env.get("LEAN_PATH", "")])
    require(run(["lean", "--version"], work, env).startswith("Lean (version "+VERSION+","),
            "unexpected Lean version")
    for model in [*models, AXIOMS]:
        shutil.copyfile(model, work/model.name)
        run(["lean", "-DwarningAsError=true", "-o", model.stem+".olean", model.name], work, env)
    return env

def verify(work, env, module, models, bridge, source, roots, qb, rb):
    (work/(module+".lean")).write_text(source)
    run(["lean","-DwarningAsError=true","-o",module+".olean",module+".lean"],work,env)
    run(["sh",str(HERE.parent/"recheck-export.sh"),module,*roots],work,env)
    return dict(status="lean-verified",requestSha256=sha(qb),resultSha256=sha(rb),
                modelSha256={p.name:sha(p.read_bytes()) for p in models},bridgeSha256=sha(bridge.read_bytes()),
                certificateSha256=sha(source.encode()),leanVersion=VERSION,theorems=roots)
