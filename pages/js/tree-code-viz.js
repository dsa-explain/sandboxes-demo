// tree-code-viz.js
// Runs student Python against a hidden Node class and plays back the tree
// starting at `root`. The pointer `curr` highlights the current node, and
// curr.left / curr.right are highlighted as well. The picture reuses
// TreeEngine + mountTreeView.

import { getPyodide } from "./utils/pyodide-loader.js";
import { formatCapturedOutput } from "./utils/py-harness-utils.js";
import { createPlaybackTimer } from "./utils/frame-playback.js";
import { TreeEngine } from "./tree-engine.js";
import { mountTreeView } from "./tree-view.js";

const MAX_SAMPLES = 400;
const MAX_NODES = 80;

/** Injected into Pyodide. Keep this in sync with the markdown class on the page. */
export const NODE_CLASS_SOURCE = `
class Node:
    def __init__(self, value):
        self.value = value
        self.left = None
        self.right = None
`.trim();

export const treeStarterCode = [
  "# setup the tree",
  "root = Node(1)",
  "root.left = Node(2)",
  "root.right = Node(3)",
  "root.left.left = Node(4)",
  "root.left.right = Node(5)",
  "root.right.right = Node(6)",
  "",
  "# walk the tree starting at the root",
  "curr = root",
  "curr = curr.left",
  "curr = curr.right",
].join("\n");

function copyTree(tree) {
  if (!tree) return null;
  return {
    nodes: tree.nodes.map((n) => ({ ...n })),
    edges: tree.edges.map((e) => ({ ...e })),
    currId: tree.currId ?? null,
    leftId: tree.leftId ?? null,
    rightId: tree.rightId ?? null,
    currValue: tree.currValue ?? null,
    leftValue: tree.leftValue ?? null,
    rightValue: tree.rightValue ?? null,
    cycle: Boolean(tree.cycle),
  };
}

function treeSignature(tree) {
  if (!tree) return "missing";
  const nodes = tree.nodes.map((n) => `${n.id}:${n.label}`).join(",");
  const edges = tree.edges.map((e) => `${e.source}-${e.side}->${e.target}`).join("|");
  return `${nodes}#${edges}#${tree.currId ?? ""}#${tree.leftId ?? ""}#${tree.rightId ?? ""}`;
}

function childText(value) {
  return value == null ? "None" : String(value);
}

function messageFor(before, after) {
  if (!after) return "root is not a tree.";
  if (!before) {
    if (!after.nodes.length) return "root is empty.";
    return `Created a tree starting at ${after.nodes[0].label}.`;
  }

  const currChanged = before.currId !== after.currId;
  const structureChanged =
    before.nodes.map((n) => n.id).join(",") !== after.nodes.map((n) => n.id).join(",") ||
    before.edges.map((e) => `${e.source}-${e.side}->${e.target}`).join("|") !==
      after.edges.map((e) => `${e.source}-${e.side}->${e.target}`).join("|");

  if (currChanged && after.currId) {
    return `curr is at ${after.currValue}. Left is ${childText(after.leftValue)}. Right is ${childText(after.rightValue)}.`;
  }
  if (currChanged && !after.currId) {
    return "curr is None.";
  }
  if (after.nodes.length > before.nodes.length) {
    const added = after.nodes.find((n) => !before.nodes.some((b) => b.id === n.id));
    return added ? `Added node ${added.label}.` : "Updated the tree.";
  }
  if (structureChanged) {
    return `Updated the tree (${after.nodes.length} nodes).`;
  }
  return "Updated the tree.";
}

function doneMessage(error, snapshots) {
  if (error === "TREE_LIMIT") return "Stopped after too many changes to the tree.";
  if (error === "TREE_TOO_BIG") return "Stopped because the tree has too many nodes.";
  if (error) return String(error);
  const drew = snapshots.some(
    (snap) => snap.kind !== "done" && snap.kind !== "invalid" && snap.kind !== "missing"
  );
  if (!drew) return "No tree named root to draw. Create one with root = Node(...).";
  return "Finished.";
}

function parseTree(sampleList) {
  if (!sampleList || typeof sampleList !== "object") return null;
  return {
    nodes: Array.isArray(sampleList.nodes)
      ? sampleList.nodes.map((n) => ({
          id: String(n.id),
          label: String(n.label ?? n.id),
        }))
      : [],
    edges: Array.isArray(sampleList.edges)
      ? sampleList.edges.map((e) => ({
          source: String(e.source),
          target: String(e.target),
          side: e.side === "right" ? "right" : "left",
        }))
      : [],
    currId: sampleList.currId != null ? String(sampleList.currId) : null,
    leftId: sampleList.leftId != null ? String(sampleList.leftId) : null,
    rightId: sampleList.rightId != null ? String(sampleList.rightId) : null,
    currValue: sampleList.currValue != null ? String(sampleList.currValue) : null,
    leftValue: sampleList.leftValue != null ? String(sampleList.leftValue) : null,
    rightValue: sampleList.rightValue != null ? String(sampleList.rightValue) : null,
    cycle: Boolean(sampleList.cycle),
  };
}

/**
 * @param {Array<object>} samples
 * @param {string | null} [error]
 */
export function snapshotsFromSamples(samples, error = null) {
  const list = Array.isArray(samples) ? samples : [];
  const snapshots = [];
  let before = null;
  let seenTree = false;
  const empty = {
    nodes: [],
    edges: [],
    currId: null,
    leftId: null,
    rightId: null,
    currValue: null,
    leftValue: null,
    rightValue: null,
    cycle: false,
  };

  for (const sample of list) {
    const line = Number.isFinite(Number(sample?.line)) ? Number(sample.line) : null;
    const typeName = sample?.type || "value";
    const after = parseTree(sample?.tree);

    if (after == null) {
      const missing = typeName === "missing";
      snapshots.push({
        kind: missing ? "missing" : "invalid",
        line,
        message: missing
          ? "root was deleted."
          : `root is a ${typeName}${sample?.detail ? ` (${sample.detail})` : ""}, not a Node.`,
        tree: copyTree(before) ?? empty,
      });
      before = null;
      seenTree = false;
      continue;
    }

    if (seenTree && before && treeSignature(before) === treeSignature(after)) {
      before = copyTree(after);
      continue;
    }

    let message = messageFor(seenTree ? before : null, after);
    if (after.currId && !after.nodes.some((n) => n.id === after.currId)) {
      message = `curr is at ${after.currValue}, which is not on the tree from root.`;
    } else if (after.cycle) {
      message = `${message} The tree has a cycle.`;
    }

    snapshots.push({
      kind: seenTree ? "update" : "init",
      line,
      message,
      tree: copyTree(after),
    });
    before = copyTree(after);
    seenTree = true;
  }

  snapshots.push({
    kind: "done",
    line: null,
    message: doneMessage(error, snapshots),
    tree: copyTree(before) ?? empty,
  });
  return snapshots;
}

export function buildTreeHarness(userSrc) {
  const srcLit = JSON.stringify(userSrc ?? "");
  const classLit = JSON.stringify(NODE_CLASS_SOURCE);
  return `
import json
import sys
import io
import traceback

_USER_SRC = ${srcLit}
_NODE_CLASS = ${classLit}
_MAX_SAMPLES = ${MAX_SAMPLES}
_MAX_NODES = ${MAX_NODES}
_SKIP = {"<listcomp>", "<dictcomp>", "<setcomp>", "<genexpr>"}
_MISSING = object()

def _ig_tree_main():
    samples = []
    error = None
    last_sig = None
    frame_state = {}
    stdout = io.StringIO()
    stderr = io.StringIO()

    class_ns = {}
    exec(_NODE_CLASS, class_ns)
    Node = class_ns["Node"]

    def _is_node(value):
        return (
            value is not None
            and hasattr(value, "value")
            and hasattr(value, "left")
            and hasattr(value, "right")
        )

    def _child_info(node, attr):
        child = getattr(node, attr, None) if _is_node(node) else None
        if _is_node(child):
            return str(id(child)), str(child.value)
        return None, None

    def _as_tree(root, curr):
        curr_id = str(id(curr)) if _is_node(curr) else None
        curr_value = str(curr.value) if _is_node(curr) else None
        left_id, left_value = _child_info(curr, "left")
        right_id, right_value = _child_info(curr, "right")
        empty = {
            "nodes": [],
            "edges": [],
            "currId": curr_id,
            "leftId": left_id,
            "rightId": right_id,
            "currValue": curr_value,
            "leftValue": left_value,
            "rightValue": right_value,
            "cycle": False,
        }
        if root is _MISSING:
            return None
        if root is None:
            return empty
        if not _is_node(root):
            return None

        nodes = []
        edges = []
        seen = set()
        cycle = False
        stack = [root]
        while stack:
            node = stack.pop()
            if not _is_node(node):
                continue
            nid = str(id(node))
            if nid in seen:
                cycle = True
                continue
            seen.add(nid)
            nodes.append({"id": nid, "label": str(node.value)})
            if len(nodes) > _MAX_NODES:
                raise RuntimeError("TREE_TOO_BIG")
            for side in ("left", "right"):
                child = getattr(node, side, None)
                if child is None or not _is_node(child):
                    continue
                cid = str(id(child))
                edges.append({"source": nid, "target": cid, "side": side})
                if cid in seen:
                    cycle = True
                else:
                    stack.append(child)

        return {
            "nodes": nodes,
            "edges": edges,
            "currId": curr_id,
            "leftId": left_id,
            "rightId": right_id,
            "currValue": curr_value,
            "leftValue": left_value,
            "rightValue": right_value,
            "cycle": cycle,
        }

    def _lookup(frame, name):
        try:
            return frame.f_globals.get(name, _MISSING)
        except Exception:
            return _MISSING

    def _add(sample):
        if len(samples) >= _MAX_SAMPLES:
            raise RuntimeError("TREE_LIMIT")
        samples.append(sample)

    def _emit(frame, line):
        nonlocal last_sig
        root = _lookup(frame, "root")
        curr = _lookup(frame, "curr")
        if curr is _MISSING:
            curr = None
        if root is _MISSING:
            signature = ("missing",)
            sample = {"line": line, "tree": None, "type": "missing"}
        else:
            walked = _as_tree(root, curr)
            if walked is None:
                signature = ("bad", type(root).__name__)
                sample = {
                    "line": line,
                    "tree": None,
                    "type": type(root).__name__,
                    "detail": type(root).__name__,
                }
            else:
                signature = (
                    "ok",
                    tuple((n["id"], n["label"]) for n in walked["nodes"]),
                    tuple((e["source"], e["side"], e["target"]) for e in walked["edges"]),
                    walked["currId"],
                    walked["leftId"],
                    walked["rightId"],
                )
                sample = {
                    "line": line,
                    "tree": walked,
                    "type": type(root).__name__,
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

    ns = {"__name__": "__main__", "Node": Node}
    old_out, old_err = sys.stdout, sys.stderr
    old_trace = sys.gettrace()
    try:
        sys.stdout = stdout
        sys.stderr = stderr
        sys.settrace(_tracer)
        exec(compile(_USER_SRC, "<user>", "exec"), ns)
    except RuntimeError as exc:
        code_name = str(exc)
        if code_name in ("TREE_LIMIT", "TREE_TOO_BIG"):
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

_ig_tree_main()
`.trim();
}

function toEngineData(tree) {
  const nodes = (tree?.nodes ?? []).map((n) => ({ id: n.id, label: n.label }));
  const edges = (tree?.edges ?? []).map((edge, i) => ({
    id: `e${i}:${edge.source}-${edge.side}->${edge.target}`,
    source: edge.source,
    target: edge.target,
    side: edge.side === "right" ? "right" : "left",
    label: edge.side === "right" ? "R" : "L",
  }));
  return { nodes, edges, directed: true };
}

/**
 * @param {HTMLElement} container
 * @param {{
 *   editor?: object,
 *   width?: number,
 *   height?: number,
 *   stepDelayMs?: number,
 * }} [options]
 */
export function mountTreeCodeViz(container, options = {}) {
  if (!container) return null;

  const editor = options.editor ?? null;
  const width = options.width ?? 520;
  const height = options.height ?? 420;
  const stepDelayMs = options.stepDelayMs ?? 780;
  const getCode = () => editor?.getCode?.() ?? "";

  let snapshots = [];
  let frameIndex = -1;
  let compiledCode = null;
  let playable = false;
  let compiling = false;
  const playback = createPlaybackTimer();

  container.innerHTML = "";
  container.classList.add("gcv-root");

  const heading = document.createElement("div");
  heading.className = "gcv-heading";
  heading.textContent = "root";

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

  const engine = new TreeEngine({ nodes: [], edges: [] });
  mountTreeView(engine, canvasHost, {
    width,
    height,
    showToolbar: false,
  });

  function idleMessage() {
    if (snapshots.length) return "Press Run to watch the tree.";
    return "Create a tree named root, then press Run.";
  }

  function runLabel() {
    if (compiling) return "Running…";
    if (playback.isPlaying()) return "Pause";
    if (frameIndex >= 0 && frameIndex < snapshots.length - 1) return "Play";
    return "Run";
  }

  function drawTree(tree) {
    const data = toEngineData(tree);
    const nodeIds = new Set(data.nodes.map((n) => n.id));
    const currId = tree?.currId && nodeIds.has(tree.currId) ? tree.currId : null;
    const leftId = currId && tree?.leftId && nodeIds.has(tree.leftId) ? tree.leftId : null;
    const rightId = currId && tree?.rightId && nodeIds.has(tree.rightId) ? tree.rightId : null;
    engine.viz.currentNode = currId;
    engine.viz.currentLeft = leftId;
    engine.viz.currentRight = rightId;
    engine.replace(data);
  }

  function render() {
    const snap = frameIndex >= 0 && frameIndex < snapshots.length ? snapshots[frameIndex] : null;
    if (!snap) {
      narration.textContent = idleMessage();
      drawTree(null);
    } else {
      narration.textContent = snap.message;
      drawTree(snap.tree);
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
    if (!code.trim()) {
      snapshots = snapshotsFromSamples([], null);
      playable = false;
      compiledCode = code;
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
      const rawJson = await pyodide.runPythonAsync(buildTreeHarness(code));
      const payload = JSON.parse(typeof rawJson === "string" ? rawJson : String(rawJson));
      const captured = formatCapturedOutput(payload.stdout, payload.stderr);
      const samples = Array.isArray(payload.samples) ? payload.samples : [];
      snapshots = snapshotsFromSamples(samples, payload.error ?? null);
      playable = snapshots.some((snap) => snap.kind !== "done");
      compiledCode = code;
      frameIndex = playable ? -1 : 0;
      if (captured) {
        editor?.setStdout?.(captured, {
          isError:
            Boolean(payload.error) &&
            payload.error !== "TREE_LIMIT" &&
            payload.error !== "TREE_TOO_BIG",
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
      frameIndex = 0;
      editor?.setStdout?.(String(err), { isError: true });
      return false;
    } finally {
      compiling = false;
    }
  }

  async function ensureSnapshots() {
    const code = getCode();
    if (compiledCode === code && snapshots.length) return playable;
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

  if (editor && typeof editor.reset === "function") {
    const originalReset = editor.reset.bind(editor);
    editor.reset = () => {
      playback.stop();
      snapshots = [];
      playable = false;
      compiledCode = null;
      frameIndex = -1;
      originalReset();
      render();
    };
  }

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
  };
}
