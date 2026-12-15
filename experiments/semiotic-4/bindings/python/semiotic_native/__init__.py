"""Local notebook display and compilation using the packaged Semiotic native engines."""

import json
import math
import os
from pathlib import Path
import subprocess


def _request(engine, source):
    data = json.dumps(source, ensure_ascii=False, allow_nan=False).encode("utf-8")
    if len(data) > 4 * 1024 * 1024:
        raise ValueError("chart source exceeds the native input limit")
    setting = "SEMIOTIC_" + engine.upper() + "_BINARY"
    binary = os.environ.get(setting) or str(Path(__file__).parent / "bin" / ("semiotic4-" + engine))
    if not os.path.isabs(binary):
        raise ValueError(setting + " must be an absolute path")
    return binary, data


def _call(request, timeout, *args):
    if not math.isfinite(timeout) or timeout <= 0:
        raise ValueError("timeout must be a positive finite number of seconds")
    binary, data = request
    result = subprocess.run(
        [binary, *args], input=data, capture_output=True, timeout=timeout, check=False
    )
    if result.returncode:
        raise ValueError(result.stderr.decode("utf-8", errors="replace").strip() or "Native renderer exited")
    return result.stdout


class Chart:
    """One native render and its associated grounding, ready for a notebook display hook."""

    def __init__(self, result, *, request=None, timeout=5):
        self.svg = result["svg"]
        self.evidence = result["evidence"]
        self.semantic_scene = result["semanticScene"]
        self._request = request
        self._timeout = timeout

    def page(self, offset=0, limit=100):
        """Read another semantic scene page from the source captured by render()."""
        if self._request is None:
            raise ValueError("page requires a chart created by render()")
        if type(offset) is not int or offset < 0 or type(limit) is not int or not 1 <= limit <= 512:
            raise ValueError("expected a nonnegative integer offset and an integer limit from 1 to 512")
        return json.loads(_call(self._request, self._timeout, "semantics", str(offset), str(limit)))

    def _repr_mimebundle_(self, include=None, exclude=None):
        bundle = {
            "image/svg+xml": self.svg,
            "text/plain": self.evidence["ariaLabel"],
            "application/vnd.semiotic.scene+json": self.semantic_scene,
        }
        return {k: v for k, v in bundle.items()
                if (include is None or k in include) and (exclude is None or k not in exclude)}


def render(source, *, timeout=5):
    """Render a native source once. nteract and Jupyter display the SVG MIME result."""
    engine = "static"
    if isinstance(source, dict):
        if "kind" in source:
            engine = "network"
        elif "commands" in source and "chart" not in source:
            engine = "scatter"
    request = _request(engine, source)
    return Chart(json.loads(_call(request, timeout, "evidence")), request=request, timeout=timeout)


def compile_snapshot(source, *, timeout=5):
    """Return original UTF-8 artifact bytes, preserving the payload digest for the player."""
    return _call(_request("scatter", source), timeout, "compile")
