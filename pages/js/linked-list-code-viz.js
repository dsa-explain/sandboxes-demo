// linked-list-code-viz.js
// Runs student Python against a hidden Node class and plays back the list
// starting at `head`. The pointer `curr` highlights the current node and
// curr.next. The picture reuses LinkedListEngine + mountLinkedListView.

import { getPyodide } from "./utils/pyodide-loader.js";
import { formatCapturedOutput } from "./utils/py-harness-utils.js";
import { createPlaybackTimer } from "./utils/frame-playback.js";
import { LinkedListEngine } from "./linked-list-engine.js";
import { mountLinkedListView } from "./linked-list-view.js";

const MAX_SAMPLES = 400;
const MAX_NODES = 80;

/** Injected into Pyodide. Keep this in sync with the markdown class on the page. */
export const NODE_CLASS_SOURCE = `
class Node:
    def __init__(self, value):
        self.value = value
        self.next = None
`.trim();

export const linkedListStarterCode = [
  "# setup the linked list",
  "head = Node(1)",
  "node = head",
  "for i in range(2, 10):",
  "    node.next = Node(i)",
  "    node = node.next",
  "",
  "# insert a new node at the end by traversing the list",
  "# start at the head",
  "curr = head",
  "# traverse the list until the last node",
  "while curr.next is not None:",
  "    curr = curr.next",
  "# create new node",
  "newNode = Node(10)",
  "# set the current node's next to the new node",
  "curr.next = newNode",
].join("\n");

function copyList(list) {
  if (!list) return null;
  return {
    nodes: list.nodes.map((n) => ({ ...n })),
    edges: list.edges.map((e) => ({ ...e })),
    currId: list.currId ?? null,
    nextId: list.nextId ?? null,
    currValue: list.currValue ?? null,
    nextValue: list.nextValue ?? null,
    cycle: Boolean(list.cycle),
  };
}

function listSignature(list) {
  if (!list) return "missing";
  const nodes = list.nodes.map((n) => `${n.id}:${n.label}`).join(",");
  const edges = list.edges.map((e) => `${e.source}->${e.target}`).join("|");
  return `${nodes}#${edges}#${list.currId ?? ""}#${list.nextId ?? ""}`;
}

function nodeLabel(list, id) {
  return list?.nodes.find((n) => n.id === id)?.label ?? id;
}

function messageFor(before, after) {
  if (!after) return "head is not a linked list.";
  if (!before) {
    if (!after.nodes.length) return "head is empty.";
    return `Created a list starting at ${after.nodes[0].label}.`;
  }

  const currChanged = before.currId !== after.currId;
  const structureChanged =
    before.nodes.map((n) => n.id).join(",") !== after.nodes.map((n) => n.id).join(",") ||
    before.edges.map((e) => `${e.source}->${e.target}`).join("|") !==
      after.edges.map((e) => `${e.source}->${e.target}`).join("|");

  if (currChanged && after.currId) {
    const currText = `curr is at ${after.currValue}`;
    if (after.nextId) return `${currText}. Next node is ${after.nextValue}.`;
    return `${currText}. Next node is None.`;
  }
  if (currChanged && !after.currId) {
    return "curr is None.";
  }
  if (after.nodes.length > before.nodes.length) {
    const added = after.nodes.find((n) => !before.nodes.some((b) => b.id === n.id));
    return added ? `Added node ${added.label}.` : "Updated the linked list.";
  }
  if (structureChanged) {
    return `Updated the linked list (${after.nodes.length} nodes).`;
  }
  return "Updated the linked list.";
}

function doneMessage(error, snapshots) {
  if (error === "LIST_LIMIT") return "Stopped after too many changes to the list.";
  if (error === "LIST_TOO_BIG") return "Stopped because the list has too many nodes.";
  if (error) return String(error);
  const drew = snapshots.some(
    (snap) => snap.kind !== "done" && snap.kind !== "invalid" && snap.kind !== "missing"
  );
  if (!drew) return "No linked list named head to draw. Create one with head = Node(...).";
  return "Finished.";
}

/**
 * @param {Array<object>} samples
 * @param {string | null} [error]
 */
export function snapshotsFromSamples(samples, error = null) {
  const list = Array.isArray(samples) ? samples : [];
  const snapshots = [];
  let before = null;
  let seenList = false;

  for (const sample of list) {
    const line = Number.isFinite(Number(sample?.line)) ? Number(sample.line) : null;
    const typeName = sample?.type || "value";
    const after =
      sample?.list && typeof sample.list === "object"
        ? {
            nodes: Array.isArray(sample.list.nodes)
              ? sample.list.nodes.map((n) => ({
                  id: String(n.id),
                  label: String(n.label ?? n.id),
                }))
              : [],
            edges: Array.isArray(sample.list.edges)
              ? sample.list.edges.map((e) => ({
                  source: String(e.source),
                  target: String(e.target),
                }))
              : [],
            currId: sample.list.currId != null ? String(sample.list.currId) : null,
            nextId: sample.list.nextId != null ? String(sample.list.nextId) : null,
            currValue: sample.list.currValue != null ? String(sample.list.currValue) : null,
            nextValue: sample.list.nextValue != null ? String(sample.list.nextValue) : null,
            cycle: Boolean(sample.list.cycle),
          }
        : null;

    if (after == null) {
      const missing = typeName === "missing";
      snapshots.push({
        kind: missing ? "missing" : "invalid",
        line,
        message: missing
          ? "head was deleted."
          : `head is a ${typeName}${sample?.detail ? ` (${sample.detail})` : ""}, not a Node.`,
        list: copyList(before) ?? {
          nodes: [],
          edges: [],
          currId: null,
          nextId: null,
          currValue: null,
          nextValue: null,
          cycle: false,
        },
      });
      before = null;
      seenList = false;
      continue;
    }

    if (seenList && before && listSignature(before) === listSignature(after)) {
      before = copyList(after);
      continue;
    }

    let message = messageFor(seenList ? before : null, after);
    if (after.currId && !after.nodes.some((n) => n.id === after.currId)) {
      message = `curr is at ${after.currValue}, which is not on the list from head.`;
    } else if (after.cycle) {
      message = `${message} The list has a cycle.`;
    }

    snapshots.push({
      kind: seenList ? "update" : "init",
      line,
      message,
      list: copyList(after),
    });
    before = copyList(after);
    seenList = true;
  }

  snapshots.push({
    kind: "done",
    line: null,
    message: doneMessage(error, snapshots),
    list:
      copyList(before) ?? {
        nodes: [],
        edges: [],
        currId: null,
        nextId: null,
        currValue: null,
        nextValue: null,
        cycle: false,
      },
  });
  return snapshots;
}

export function buildLinkedListHarness(userSrc) {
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

def _ig_ll_main():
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
        return value is not None and hasattr(value, "value") and hasattr(value, "next")

    def _as_list(head, curr):
        if head is _MISSING:
            return None
        if head is None:
            curr_id = str(id(curr)) if _is_node(curr) else None
            curr_value = str(curr.value) if _is_node(curr) else None
            next_id = str(id(curr.next)) if _is_node(curr) and _is_node(curr.next) else None
            next_value = str(curr.next.value) if _is_node(curr) and _is_node(curr.next) else None
            return {
                "nodes": [],
                "edges": [],
                "currId": curr_id,
                "nextId": next_id,
                "currValue": curr_value,
                "nextValue": next_value,
                "cycle": False,
            }
        if not _is_node(head):
            return None

        nodes = []
        edges = []
        seen = set()
        cycle = False
        node = head
        while node is not None:
            if not _is_node(node):
                break
            nid = str(id(node))
            if nid in seen:
                cycle = True
                break
            seen.add(nid)
            nodes.append({"id": nid, "label": str(node.value)})
            if len(nodes) > _MAX_NODES:
                raise RuntimeError("LIST_TOO_BIG")
            nxt = node.next
            if nxt is not None and _is_node(nxt):
                edges.append({"source": nid, "target": str(id(nxt))})
                if str(id(nxt)) in seen:
                    cycle = True
                    break
            node = nxt if _is_node(nxt) else None

        curr_id = str(id(curr)) if _is_node(curr) else None
        curr_value = str(curr.value) if _is_node(curr) else None
        next_id = None
        next_value = None
        if _is_node(curr) and _is_node(curr.next):
            next_id = str(id(curr.next))
            next_value = str(curr.next.value)
        return {
            "nodes": nodes,
            "edges": edges,
            "currId": curr_id,
            "nextId": next_id,
            "currValue": curr_value,
            "nextValue": next_value,
            "cycle": cycle,
        }

    def _lookup(frame, name):
        try:
            return frame.f_globals.get(name, _MISSING)
        except Exception:
            return _MISSING

    def _add(sample):
        if len(samples) >= _MAX_SAMPLES:
            raise RuntimeError("LIST_LIMIT")
        samples.append(sample)

    def _emit(frame, line):
        nonlocal last_sig
        head = _lookup(frame, "head")
        curr = _lookup(frame, "curr")
        if curr is _MISSING:
            curr = None
        if head is _MISSING:
            signature = ("missing",)
            sample = {"line": line, "list": None, "type": "missing"}
        else:
            walked = _as_list(head, curr)
            if walked is None:
                signature = ("bad", type(head).__name__)
                sample = {
                    "line": line,
                    "list": None,
                    "type": type(head).__name__,
                    "detail": type(head).__name__,
                }
            else:
                signature = (
                    "ok",
                    tuple((n["id"], n["label"]) for n in walked["nodes"]),
                    tuple((e["source"], e["target"]) for e in walked["edges"]),
                    walked["currId"],
                    walked["nextId"],
                )
                sample = {
                    "line": line,
                    "list": walked,
                    "type": type(head).__name__,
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
        if code_name in ("LIST_LIMIT", "LIST_TOO_BIG"):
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

_ig_ll_main()
`.trim();
}

function toEngineData(list) {
  const nodes = (list?.nodes ?? []).map((n) => ({ id: n.id, label: n.label }));
  const edges = (list?.edges ?? []).map((edge, i) => ({
    id: `e${i}:${edge.source}->${edge.target}`,
    source: edge.source,
    target: edge.target,
    label: "",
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
export function mountLinkedListCodeViz(container, options = {}) {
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
  heading.textContent = "head";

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

  const engine = new LinkedListEngine({ nodes: [], edges: [] });
  mountLinkedListView(engine, canvasHost, {
    width,
    height,
    showToolbar: false,
    layout: "chain",
  });

  function idleMessage() {
    if (snapshots.length) return "Press Run to watch the list.";
    return "Create a linked list named head, then press Run.";
  }

  function runLabel() {
    if (compiling) return "Running…";
    if (playback.isPlaying()) return "Pause";
    if (frameIndex >= 0 && frameIndex < snapshots.length - 1) return "Play";
    return "Run";
  }

  function drawList(list) {
    const data = toEngineData(list);
    const nodeIds = new Set(data.nodes.map((n) => n.id));
    const currId = list?.currId && nodeIds.has(list.currId) ? list.currId : null;
    const nextId = currId && list?.nextId && nodeIds.has(list.nextId) ? list.nextId : null;
    engine.viz.currentNode = currId;
    engine.viz.currentNeighbor = nextId;
    engine.replace(data);
  }

  function render() {
    const snap = frameIndex >= 0 && frameIndex < snapshots.length ? snapshots[frameIndex] : null;
    if (!snap) {
      narration.textContent = idleMessage();
      drawList(null);
    } else {
      narration.textContent = snap.message;
      drawList(snap.list);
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
      const rawJson = await pyodide.runPythonAsync(buildLinkedListHarness(code));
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
            payload.error !== "LIST_LIMIT" &&
            payload.error !== "LIST_TOO_BIG",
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
