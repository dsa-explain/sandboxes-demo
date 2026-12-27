import { getPyodide } from "./utils/pyodide-loader.js";

export const starter = `def two_sum(nums, target):
    seen = {}

    for i, number in enumerate(nums):
        # Look for a matching number in seen.
        # Remember this number and its index.
        pass

    return None`;

export function testProgram(code) {
  return `
import contextlib, io, json, traceback

def check_two_sum():
    output = io.StringIO()
    cases = [
        ([3, 2, 4], 6, [1, 2]),
        ([2, 7, 11, 15], 9, [0, 1]),
        ([3, 3], 6, [0, 1]),
        ([-4, 0, 7, 9], 5, [0, 3]),
        ([3, 1, 8], 6, None),
    ]
    passed = 0
    with contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
        try:
            scope = {}
            exec(compile(${JSON.stringify(code)}, "<two_sum>", "exec"), scope)
            for nums, target, expected in cases:
                result = scope["two_sum"](nums.copy(), target)
                if expected is None:
                    ok = result is None
                else:
                    ok = (isinstance(result, (list, tuple)) and len(result) == 2
                          and all(type(i) is int for i in result)
                          and list(result) in (expected, expected[::-1]))
                passed += ok
                print("PASS" if ok else "FAIL", nums, "target =", target, "returned", repr(result))
                if not ok:
                    print("  Expected", expected)
        except Exception:
            traceback.print_exc()
    return json.dumps(dict(text=f"{passed}/{len(cases)} tests passed\\n" + output.getvalue(),
                           failed=passed != len(cases)))

check_two_sum()
`;
}

export function mountTwoSum(root, PythonEditorInput) {
  const editor = PythonEditorInput.mountPlayable(root, {
    heading: "Python · Two Sum",
    defaultCode: starter,
  });
  const run = document.createElement("button");
  run.type = "button";
  run.className = "ht-nav-btn";
  run.textContent = "Run tests";
  root.querySelector(".dr-editor-toolbar-actions").prepend(run);
  editor.stdout.setAttribute("aria-live", "polite");
  run.onclick = async () => {
    const code = editor.getCode();
    run.disabled = true;
    editor.setStdout("Running tests…");
    try {
      const py = await getPyodide();
      const result = JSON.parse(await py.runPythonAsync(testProgram(code)));
      if (editor.getCode() === code) {
        editor.setStdout(result.text, { isError: result.failed });
      } else {
        editor.setStdout("Code changed. Run tests again.");
      }
    } catch (err) {
      editor.setStdout(String(err), { isError: true });
    } finally {
      run.disabled = false;
    }
  };
  return editor;
}
