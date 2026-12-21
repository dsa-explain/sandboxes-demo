import { getPyodide } from "./utils/pyodide-loader.js";
import { createPlaybackTimer } from "./utils/frame-playback.js";

export const hashmapStarterCode = `pets = {}

pets["cat"] = 2
pets["dog"] = 4
pets["owl"] = 1

print(pets["dog"])
pets["cat"] += 1
del pets["owl"]`;

export function buildHarness(code) {
  return `
import sys, io, json, contextlib, traceback
frames = []
output = io.StringIO()

previous = None
def trace(frame, event, arg):
    global previous
    if frame.f_code.co_filename != "<sandbox>" or frame.f_code.co_name != "<module>":
        return None
    if event in ("line", "return"):
        pets = frame.f_globals.get("pets")
        if previous and isinstance(pets, dict):
            if len(frames) >= 400 or len(pets) > 500:
                raise RuntimeError("Playback supports up to 400 steps and 500 pairs.")
            pairs = [[repr(k)[:100], repr(v)[:100]] for k,v in pets.items()]
            frames.append(dict(line=previous, pairs=pairs, output=output.getvalue()))
        previous = frame.f_lineno
    return trace

error = ""
old_trace = sys.gettrace()
with contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
    try:
        sys.settrace(trace)
        exec(compile(${JSON.stringify(code)}, "<sandbox>", "exec"), {})
    except Exception:
        error = traceback.format_exc()
    finally:
        sys.settrace(old_trace)
json.dumps(dict(frames=frames, output=output.getvalue(), error=error))
`;
}

export function mountHashMapViz(root, { editor }) {
  root.innerHTML = `
    <div class="ct-heading" role="heading" aria-level="2">Dictionary</div>
    <table class="hm-table" aria-label="pets dictionary">
      <thead><tr><th>Key</th><th></th><th>Value</th></tr></thead>
      <tbody aria-live="polite"></tbody>
    </table>
    <div class="ct-controls">
      <button class="ht-nav-btn">Play</button>
      <button class="ht-nav-btn">Step</button>
      <button class="ht-nav-btn ht-nav-btn-ghost">Reset</button>
      <small class="ct-step-label"></small>
    </div>`;
  const [play, step, reset] = root.querySelectorAll("button");
  const timer = createPlaybackTimer();
  let run, position = -1, loading = false, generation = 0;

  function render() {
    const frame = run?.frames[position];
    play.disabled = reset.disabled = loading;
    step.disabled = loading || timer.isPlaying();
    play.textContent = loading ? "Loading…" : timer.isPlaying() ? "Pause" : "Play";
    root.querySelector("small").textContent = run ? `Step ${position+1} / ${run.frames.length}` : "";
    const body = root.querySelector("tbody");
    body.replaceChildren();
    if (!frame?.pairs.length) {
      const cell = body.insertRow().insertCell();
      cell.colSpan = 3;
      cell.textContent = frame ? "Empty dictionary" : "Press Play or Step to begin";
    } else {
      for (const [key, value] of frame.pairs) {
        const row = body.insertRow();
        row.insertCell().textContent = key;
        row.insertCell().textContent = "\u2192";
        row.insertCell().textContent = value;
      }
    }
    if (frame) editor.highlightLine(frame.line);
  }

  function advance() {
    position++;
    const last = position === run.frames.length - 1;
    if (last) timer.stop();
    const output = last ? run.output + run.error : run.frames[position].output;
    if (output) editor.setStdout(output, { isError: last && !!run.error });
    else editor.clearStdout();
    render();
    if (timer.isPlaying()) timer.schedule(advance, 1000);
  }

  async function start(auto) {
    if (timer.isPlaying()) {
      timer.stop();
      render();
      return;
    }
    if (!run) {
      const id = ++generation;
      const code = editor.getCode();
      editor.lock();
      loading = true;
      render();
      try {
        const py = await getPyodide();
        if (generation !== id) return;
        const result = JSON.parse(await py.runPythonAsync(buildHarness(code)));
        if (generation !== id) return;
        if (!result.frames.length) throw new Error(result.output + (result.error || "Define a dictionary named pets to begin."));
        run = result;
      } catch (err) {
        if (generation === id) {
          editor.unlock();
          editor.setStdout(String(err), { isError: true });
        }
        return;
      } finally {
        if (generation === id) {
          loading = false;
          render();
        }
      }
    }
    if (position === run.frames.length - 1) position = -1;
    if (auto) timer.start();
    advance();
  }

  function rewind() {
    generation++;
    timer.stop();
    loading = false;
    run = null;
    position = -1;
    editor.unlock();
    editor.clearLineHighlight();
    editor.clearStdout();
    render();
  }
  const restore = editor.reset.bind(editor);
  editor.reset = () => { rewind(); restore(); };
  play.onclick = () => start(true);
  step.onclick = () => start(false);
  reset.onclick = rewind;
  render();
  return { reset: rewind };
}
