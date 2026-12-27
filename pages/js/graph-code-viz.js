// graph-code-viz.js
// Runs student Python against a hidden Graph class and plays back the
// graph named `G`. Each add_node / add_edge (and any other change to G)
// is one frame. The picture reuses GraphEngine + mountGraphView.

import { getPyodide } from "./utils/pyodide-loader.js";
import { formatCapturedOutput } from "./utils/py-harness-utils.js";
import { createPlaybackTimer } from "./utils/frame-playback.js";
import { GraphEngine } from "./graph-engine.js";
import { mountGraphView } from "./graph-view.js";

const MAX_SAMPLES = 400;
const MAX_NODES = 80;
const MAX_EDGES = 200;

/** Injected into Pyodide. Keep this in sync with the markdown class on the page. */
export const GRAPH_CLASS_SOURCE = `
class Graph:
    def __init__(self, directed=False, weighted=False):
        self.directed = directed
        self.weighted = weighted
        self.nodes = []
        self.edges = []

    def add_node(self, node):
        if node not in self.nodes:
            self.nodes.append(node)

    def add_edge(self, source, target, weight=1):
        self.add_node(source)
        self.add_node(target)
        if self.weighted:
            self.edges.append((source, target, weight))
        else:
            self.edges.append((source, target))
`.trim();

export const graphStarterCode = [
  "G = Graph()",
  "",
  'G.add_node("Bob")',
  'G.add_node("Carol")',
  'G.add_node("Eve")',
  'G.add_node("Frank")',
  'G.add_edge("Bob", "Eve", weight = 3)',
  'G.add_edge("Eve", "Frank")',
  'G.add_edge("Frank", "Carol")',
].join("\n");

function sameNodes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function edgeKey(edge, directed) {
  const source = String(edge.source);
  const target = String(edge.target);
  if (directed || source <= target) return `${source}\0${target}`;
  return `${target}\0${source}`;
}

function sameEdges(a, b, directed) {
  if (a.length !== b.length) return false;
  const left = a.map((e) => `${edgeKey(e, directed)}\0${e.weight}`).sort();
  const right = b.map((e) => `${edgeKey(e, directed)}\0${e.weight}`).sort();
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

function addedNodes(before, after) {
  const prev = new Set(before);
  return after.filter((id) => !prev.has(id));
}

function addedEdges(before, after, directed) {
  const prev = new Set(before.map((e) => edgeKey(e, directed)));
  return after.filter((e) => !prev.has(edgeKey(e, directed)));
}

function copyGraph(graph) {
  if (!graph) return null;
  return {
    nodes: graph.nodes.slice(),
    edges: graph.edges.map((e) => ({ ...e })),
    directed: Boolean(graph.directed),
    weighted: Boolean(graph.weighted),
  };
}

function graphSignature(graph) {
  if (!graph) return "missing";
  const edges = graph.edges
    .map((e) => `${e.source}->${e.target}:${e.weight}`)
    .join("|");
  return [
    graph.directed ? "D" : "U",
    graph.weighted ? "W" : "N",
    graph.nodes.join(","),
    edges,
  ].join("#");
}

function messageFor(before, after) {
  if (!after) return "G is not a Graph.";
  if (!before) {
    if (!after.nodes.length && !after.edges.length) return "Created an empty graph G.";
    return `Created G with ${after.nodes.length} nodes and ${after.edges.length} edges.`;
  }
  const newNodes = addedNodes(before.nodes, after.nodes);
  const newEdges = addedEdges(before.edges, after.edges, after.directed);
  if (newNodes.length === 1 && newEdges.length === 0) {
    return `Added node ${newNodes[0]}.`;
  }
  if (newNodes.length === 0 && newEdges.length === 1) {
    const edge = newEdges[0];
    const arrow = after.directed ? "→" : "—";
    const weight = after.weighted ? ` (weight ${edge.weight})` : "";
    return `Added edge ${edge.source} ${arrow} ${edge.target}${weight}.`;
  }
  if (newNodes.length || newEdges.length) {
    return `Updated G (${after.nodes.length} nodes, ${after.edges.length} edges).`;
  }
  if (before.directed !== after.directed || before.weighted !== after.weighted) {
    const kind = `${after.directed ? "directed" : "undirected"}, ${after.weighted ? "weighted" : "unweighted"}`;
    return `Set G to ${kind}.`;
  }
  return `Updated G (${after.nodes.length} nodes, ${after.edges.length} edges).`;
}

function doneMessage(error, snapshots) {
  if (error === "GRAPH_LIMIT") return "Stopped after too many changes to G.";
  if (error === "GRAPH_TOO_BIG") return "Stopped because G has too many nodes or edges.";
  if (error) return String(error);
  const drew = snapshots.some((snap) => snap.kind !== "done" && snap.kind !== "invalid" && snap.kind !== "missing");
  if (!drew) return "No graph named G to draw. Create one with G = Graph().";
  return "Finished.";
}

function highlightFor(before, after) {
  if (!after) return null;
  const newNodes = addedNodes(before?.nodes ?? [], after.nodes);
  if (newNodes.length === 1) return { type: "node", id: newNodes[0] };
  const newEdges = addedEdges(before?.edges ?? [], after.edges, after.directed);
  if (newEdges.length === 1) {
    const edge = newEdges[0];
    return { type: "edge", source: edge.source, target: edge.target };
  }
  return null;
}

/**
 * @param {Array<object>} samples
 * @param {string | null} [error]
 */
export function snapshotsFromSamples(samples, error = null) {
  const list = Array.isArray(samples) ? samples : [];
  const snapshots = [];
  let before = null;
  let seenGraph = false;

  for (const sample of list) {
    const line = Number.isFinite(Number(sample?.line)) ? Number(sample.line) : null;
    const typeName = sample?.type || "value";
    const after = sample?.graph && typeof sample.graph === "object"
      ? {
          nodes: Array.isArray(sample.graph.nodes) ? sample.graph.nodes.map(String) : [],
          edges: Array.isArray(sample.graph.edges)
            ? sample.graph.edges.map((e) => ({
                source: String(e.source),
                target: String(e.target),
                weight: Number.isFinite(Number(e.weight)) ? Number(e.weight) : 1,
              }))
            : [],
          directed: Boolean(sample.graph.directed),
          weighted: Boolean(sample.graph.weighted),
        }
      : null;

    if (after == null) {
      const missing = typeName === "missing";
      snapshots.push({
        kind: missing ? "missing" : "invalid",
        line,
        message: missing
          ? "G was deleted."
          : `G is a ${typeName}${sample?.detail ? ` (${sample.detail})` : ""}, not a Graph.`,
        graph: copyGraph(before) ?? { nodes: [], edges: [], directed: false, weighted: false },
        highlight: null,
      });
      before = null;
      seenGraph = false;
      continue;
    }

    if (seenGraph && before && graphSignature(before) === graphSignature(after)) {
      before = copyGraph(after);
      continue;
    }

    snapshots.push({
      kind: seenGraph ? "update" : "init",
      line,
      message: messageFor(seenGraph ? before : null, after),
      graph: copyGraph(after),
      highlight: highlightFor(seenGraph ? before : null, after),
    });
    before = copyGraph(after);
    seenGraph = true;
  }

  snapshots.push({
    kind: "done",
    line: null,
    message: doneMessage(error, snapshots),
    graph: copyGraph(before) ?? { nodes: [], edges: [], directed: false, weighted: false },
    highlight: null,
  });
  return snapshots;
}

export function buildGraphHarness(userSrc, options = {}) {
  const srcLit = JSON.stringify(userSrc ?? "");
  const classLit = JSON.stringify(GRAPH_CLASS_SOURCE);
  const directed = options.directed ? "True" : "False";
  const weighted = options.weighted ? "True" : "False";
  return `
import json
import sys
import io
import traceback

_USER_SRC = ${srcLit}
_GRAPH_CLASS = ${classLit}
_DEFAULT_DIRECTED = ${directed}
_DEFAULT_WEIGHTED = ${weighted}
_MAX_SAMPLES = ${MAX_SAMPLES}
_MAX_NODES = ${MAX_NODES}
_MAX_EDGES = ${MAX_EDGES}
_SKIP = {"<listcomp>", "<dictcomp>", "<setcomp>", "<genexpr>"}
_MISSING = object()

def _ig_graph_main():
    samples = []
    error = None
    last_sig = None
    frame_state = {}
    stdout = io.StringIO()
    stderr = io.StringIO()

    class_ns = {}
    exec(_GRAPH_CLASS, class_ns)
    _BaseGraph = class_ns["Graph"]

    def Graph(directed=_DEFAULT_DIRECTED, weighted=_DEFAULT_WEIGHTED):
        return _BaseGraph(directed=directed, weighted=weighted)

    def _as_graph(value):
        if value is _MISSING or value is None:
            return None
        nodes_attr = getattr(value, "nodes", None)
        edges_attr = getattr(value, "edges", None)
        if nodes_attr is None or edges_attr is None:
            return None
        try:
            nodes = [str(n) for n in list(nodes_attr)]
            raw_edges = list(edges_attr)
        except Exception:
            return None
        if len(nodes) > _MAX_NODES or len(raw_edges) > _MAX_EDGES:
            raise RuntimeError("GRAPH_TOO_BIG")
        directed = bool(getattr(value, "directed", False))
        weighted = bool(getattr(value, "weighted", False))
        edges = []
        for edge in raw_edges:
            if isinstance(edge, dict):
                source = str(edge.get("source", edge.get("from", "")))
                target = str(edge.get("target", edge.get("to", "")))
                weight = edge.get("weight", 1)
            elif isinstance(edge, (list, tuple)) and len(edge) >= 2:
                source = str(edge[0])
                target = str(edge[1])
                weight = edge[2] if len(edge) > 2 else 1
            else:
                continue
            try:
                weight = float(weight)
                if weight == int(weight):
                    weight = int(weight)
            except Exception:
                weight = 1
            edges.append({"source": source, "target": target, "weight": weight})
        return {
            "nodes": nodes,
            "edges": edges,
            "directed": directed,
            "weighted": weighted,
        }

    def _lookup(frame):
        try:
            return frame.f_globals.get("G", _MISSING)
        except Exception:
            return _MISSING

    def _add(sample):
        if len(samples) >= _MAX_SAMPLES:
            raise RuntimeError("GRAPH_LIMIT")
        samples.append(sample)

    def _emit(frame, line):
        nonlocal last_sig
        value = _lookup(frame)
        if value is _MISSING:
            signature = ("missing",)
            sample = {"line": line, "graph": None, "type": "missing"}
        else:
            graph = _as_graph(value)
            if graph is None:
                signature = ("bad", type(value).__name__)
                sample = {
                    "line": line,
                    "graph": None,
                    "type": type(value).__name__,
                    "detail": type(value).__name__,
                }
            else:
                signature = (
                    "ok",
                    graph["directed"],
                    graph["weighted"],
                    tuple(graph["nodes"]),
                    tuple((e["source"], e["target"], e["weight"]) for e in graph["edges"]),
                )
                sample = {
                    "line": line,
                    "graph": graph,
                    "type": type(value).__name__,
                }
        if signature == last_sig:
            return
        if signature == ("missing",) and not samples:
            last_sig = signature
            return
        last_sig = signature
        _add(sample)

    def _capture_completed(frame):
        line = frame_state.get(id(frame))
        if line is None:
            return
        _emit(frame, line)

    def _tracer(frame, event, arg):
        nonlocal error
        code = frame.f_code
        if code.co_filename != "<user>" or code.co_name in _SKIP:
            return None
        try:
            if event == "line":
                _capture_completed(frame)
                frame_state[id(frame)] = frame.f_lineno
            elif event == "return":
                _capture_completed(frame)
                frame_state.pop(id(frame), None)
        except RuntimeError:
            raise
        except Exception as exc:
            error = "tracer failed: " + type(exc).__name__ + ": " + str(exc)
            return None
        return _tracer

    ns = {"__name__": "__main__", "Graph": Graph}
    old_out, old_err = sys.stdout, sys.stderr
    old_trace = sys.gettrace()
    try:
        sys.stdout = stdout
        sys.stderr = stderr
        sys.settrace(_tracer)
        exec(compile(_USER_SRC, "<user>", "exec"), ns)
    except RuntimeError as exc:
        code_name = str(exc)
        if code_name in ("GRAPH_LIMIT", "GRAPH_TOO_BIG"):
            error = code_name
        else:
            error = type(exc).__name__ + ": " + str(exc)
            traceback.print_exc(file=stderr)
    except Exception as exc:
        error = type(exc).__name__ + ": " + str(exc)
        traceback.print_exc(file=stderr)
    finally:
        sys.settrace(old_trace)
        sys.stdout = old_out
        sys.stderr = old_err

    return json.dumps({
        "samples": samples,
        "error": error,
        "stdout": stdout.getvalue(),
        "stderr": stderr.getvalue(),
    })

_ig_graph_main()
`.trim();
}

function edgeIdFor(graph, highlight) {
  if (!highlight || highlight.type !== "edge" || !graph) return null;
  const directed = Boolean(graph.directed);
  for (let i = 0; i < graph.edges.length; i += 1) {
    const edge = graph.edges[i];
    const same =
      (edge.source === highlight.source && edge.target === highlight.target) ||
      (!directed && edge.source === highlight.target && edge.target === highlight.source);
    if (same) return `e${i}:${edge.source}->${edge.target}`;
  }
  return null;
}

function toEngineData(graph) {
  const nodes = (graph?.nodes ?? []).map((id) => ({ id, label: id }));
  const edges = (graph?.edges ?? []).map((edge, i) => ({
    id: `e${i}:${edge.source}->${edge.target}`,
    source: edge.source,
    target: edge.target,
    label: "",
    weight: edge.weight,
  }));
  return {
    nodes,
    edges,
    directed: Boolean(graph?.directed),
    showWeights: Boolean(graph?.weighted),
  };
}

/**
 * @param {HTMLElement} container
 * @param {{
 *   editor?: object,
 *   directedInput?: HTMLInputElement | null,
 *   weightedInput?: HTMLInputElement | null,
 *   width?: number,
 *   height?: number,
 *   stepDelayMs?: number,
 * }} [options]
 */
export function mountGraphCodeViz(container, options = {}) {
  if (!container) return null;

  const editor = options.editor ?? null;
  const directedInput = options.directedInput ?? null;
  const weightedInput = options.weightedInput ?? null;
  const width = options.width ?? 520;
  const height = options.height ?? 420;
  const stepDelayMs = options.stepDelayMs ?? 780;
  const getCode = () => editor?.getCode?.() ?? "";
  const getDirected = () => Boolean(directedInput?.checked);
  const getWeighted = () => Boolean(weightedInput?.checked);

  let snapshots = [];
  let frameIndex = -1;
  let compiledCode = null;
  let compiledDirected = null;
  let compiledWeighted = null;
  let playable = false;
  let compiling = false;
  const playback = createPlaybackTimer();

  container.innerHTML = "";
  container.classList.add("gcv-root");

  const heading = document.createElement("div");
  heading.className = "gcv-heading";
  heading.textContent = "G";

  const narration = document.createElement("div");
  narration.className = "gcv-narration";
  narration.setAttribute("role", "status");
  narration.setAttribute("aria-live", "polite");

  const canvasHost = document.createElement("div");
  canvasHost.className = "gcv-canvas";

  const controls = document.createElement("div");
  controls.className = "gcv-controls";

  const playBtn = document.createElement("button");
  playBtn.type = "button";
  playBtn.className = "ht-nav-btn";

  const stepBtn = document.createElement("button");
  stepBtn.type = "button";
  stepBtn.className = "ht-nav-btn";
  stepBtn.textContent = "Step";

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "ht-nav-btn ht-nav-btn-ghost";
  resetBtn.textContent = "Reset";

  const stepLabel = document.createElement("div");
  stepLabel.className = "gcv-step-label";

  controls.append(playBtn, stepBtn, resetBtn, stepLabel);
  container.append(heading, narration, canvasHost, controls);

  const engine = new GraphEngine(
    { nodes: [], edges: [] },
    { directed: getDirected(), showWeights: getWeighted() }
  );
  mountGraphView(engine, canvasHost, {
    width,
    height,
    showToolbar: false,
  });

  function idleMessage() {
    if (snapshots.length) return "Press Run to watch G.";
    return "Create a graph named G, then press Run.";
  }

  function runLabel() {
    if (compiling) return "Running…";
    if (playback.isPlaying()) return "Pause";
    if (frameIndex >= 0 && frameIndex < snapshots.length - 1) return "Play";
    return "Run";
  }

  function drawGraph(graph, highlight) {
    engine.replace(toEngineData(graph));
    if (!highlight) return;
    if (highlight.type === "node" && engine.nodes.has(highlight.id)) {
      engine.select("node", highlight.id);
      return;
    }
    const edgeId = edgeIdFor(graph, highlight);
    if (edgeId && engine.edges.has(edgeId)) engine.select("edge", edgeId);
  }

  function render() {
    const snap = frameIndex >= 0 && frameIndex < snapshots.length ? snapshots[frameIndex] : null;
    if (!snap) {
      narration.textContent = idleMessage();
      drawGraph(
        { nodes: [], edges: [], directed: getDirected(), weighted: getWeighted() },
        null
      );
    } else {
      narration.textContent = snap.message;
      drawGraph(snap.graph, snap.highlight);
      if (snap.kind === "done") {
        editor?.clearLineHighlight?.();
        if (editor?.locked) editor.unlock();
      } else if (snap.line != null) {
        editor?.highlightLine?.(snap.line);
      }
    }
    if (!snapshots.length) stepLabel.textContent = "";
    else if (frameIndex < 0) stepLabel.textContent = `0 / ${snapshots.length}`;
    else stepLabel.textContent = `${frameIndex + 1} / ${snapshots.length}`;
    playBtn.textContent = runLabel();
    playBtn.disabled = compiling;
    stepBtn.disabled = compiling || playback.isPlaying();
    resetBtn.disabled = compiling;
  }

  async function compile() {
    const code = getCode();
    const directed = getDirected();
    const weighted = getWeighted();
    if (!code.trim()) {
      snapshots = snapshotsFromSamples([], null);
      playable = false;
      compiledCode = code;
      compiledDirected = directed;
      compiledWeighted = weighted;
      frameIndex = 0;
      editor?.clearStdout?.();
      return false;
    }

    compiling = true;
    playBtn.disabled = true;
    stepBtn.disabled = true;
    resetBtn.disabled = true;
    playBtn.textContent = "Running…";
    narration.textContent = "Loading Python…";

    try {
      const pyodide = await getPyodide();
      narration.textContent = "Running your code…";
      const rawJson = await pyodide.runPythonAsync(
        buildGraphHarness(code, { directed, weighted })
      );
      const payload = JSON.parse(typeof rawJson === "string" ? rawJson : String(rawJson));
      const captured = formatCapturedOutput(payload.stdout, payload.stderr);
      const samples = Array.isArray(payload.samples) ? payload.samples : [];
      snapshots = snapshotsFromSamples(samples, payload.error ?? null);
      playable = snapshots.some((snap) => snap.kind !== "done");
      compiledCode = code;
      compiledDirected = directed;
      compiledWeighted = weighted;
      frameIndex = playable ? -1 : 0;
      if (captured) {
        editor?.setStdout?.(captured, {
          isError:
            Boolean(payload.error) &&
            payload.error !== "GRAPH_LIMIT" &&
            payload.error !== "GRAPH_TOO_BIG",
        });
      } else {
        editor?.clearStdout?.();
      }
      return playable;
    } catch (err) {
      console.error(err);
      snapshots = snapshotsFromSamples([], String(err));
      playable = false;
      compiledCode = code;
      compiledDirected = directed;
      compiledWeighted = weighted;
      frameIndex = 0;
      editor?.setStdout?.(String(err), { isError: true });
      return false;
    } finally {
      compiling = false;
    }
  }

  async function ensureSnapshots() {
    const code = getCode();
    if (
      compiledCode === code &&
      compiledDirected === getDirected() &&
      compiledWeighted === getWeighted() &&
      snapshots.length
    ) {
      return playable;
    }
    return compile();
  }

  function tick() {
    if (!playback.isPlaying()) return;
    if (frameIndex >= snapshots.length - 1) {
      playback.stop();
      render();
      return;
    }
    frameIndex += 1;
    render();
    if (playback.isPlaying() && frameIndex < snapshots.length - 1) {
      playback.schedule(tick, stepDelayMs);
    } else {
      playback.stop();
      render();
    }
  }

  async function play() {
    if (compiling) return;
    if (playback.isPlaying()) {
      playback.stop();
      render();
      return;
    }
    editor?.lock?.();
    const ok = await ensureSnapshots();
    if (!ok) {
      if (editor?.locked) editor.unlock();
      render();
      return;
    }
    if (frameIndex >= snapshots.length - 1) frameIndex = -1;
    playback.start();
    tick();
  }

  async function stepForward() {
    if (compiling || playback.isPlaying()) return;
    editor?.lock?.();
    const ok = await ensureSnapshots();
    if (!ok) {
      if (editor?.locked) editor.unlock();
      render();
      return;
    }
    if (frameIndex >= snapshots.length - 1) frameIndex = -1;
    frameIndex += 1;
    render();
  }

  function rewind() {
    playback.stop();
    frameIndex = playable ? -1 : snapshots.length ? 0 : -1;
    editor?.unlock?.();
    editor?.clearLineHighlight?.();
    render();
  }

  function discardRun() {
    playback.stop();
    snapshots = [];
    playable = false;
    compiledCode = null;
    compiledDirected = null;
    compiledWeighted = null;
    frameIndex = -1;
    editor?.unlock?.();
    editor?.clearLineHighlight?.();
    render();
  }

  if (editor && typeof editor.reset === "function") {
    const originalReset = editor.reset.bind(editor);
    editor.reset = () => {
      playback.stop();
      snapshots = [];
      playable = false;
      compiledCode = null;
      compiledDirected = null;
      compiledWeighted = null;
      frameIndex = -1;
      originalReset();
      render();
    };
  }

  function onOptionChange() {
    discardRun();
  }

  directedInput?.addEventListener("change", onOptionChange);
  weightedInput?.addEventListener("change", onOptionChange);

  playBtn.addEventListener("click", () => {
    play();
  });
  stepBtn.addEventListener("click", () => {
    stepForward();
  });
  resetBtn.addEventListener("click", () => {
    rewind();
  });

  render();
  getPyodide().catch(() => {});

  return {
    play,
    step: stepForward,
    reset: rewind,
    discardRun,
  };
}
