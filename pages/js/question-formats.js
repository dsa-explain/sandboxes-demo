/* question-formats.js
   Auto-mounts interactive lecture questions from Quarto fenced divs.
   Authors only write the question content; this file builds the UI.
------------------------------------------------------------------------ */

(() => {
  const BOOKMARK_KEY = "dsa-qf-bookmarks";
  const QUESTION_SELECTOR = [
    ".qf-mcq",
    ".qf-mcq-multi",
    ".qf-tf",
    ".qf-match",
    ".qf-order",
    ".qf-reveal",
    ".qf-exercise",
  ].join(",");
  const CALLOUT_SELECTOR = ".qf-info, .qf-warning, .qf-definition, .qf-hint";

  const TYPE_LABEL = {
    "qf-mcq": "Multiple choice",
    "qf-mcq-multi": "Select all that apply",
    "qf-tf": "True or false",
    "qf-match": "Match the following",
    "qf-order": "Arrange in order",
    "qf-reveal": "Reveal answer",
    "qf-exercise": "Exercise",
  };

  function ready(fn) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", fn);
    } else {
      fn();
    }
  }

  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function shuffleUntilChanged(list) {
    if (list.length < 2) return list.slice();
    let next = shuffle(list);
    let guard = 0;
    while (next.every((item, i) => item === list[i]) && guard < 8) {
      next = shuffle(list);
      guard += 1;
    }
    return next;
  }

  function normalize(text) {
    return String(text || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function letterIndex(token) {
    const ch = String(token || "")
      .trim()
      .toUpperCase();
    if (/^[A-Z]$/.test(ch)) return ch.charCodeAt(0) - 65;
    return -1;
  }

  function readBookmarks() {
    try {
      return new Set(JSON.parse(localStorage.getItem(BOOKMARK_KEY) || "[]"));
    } catch {
      return new Set();
    }
  }

  function writeBookmarks(set) {
    localStorage.setItem(BOOKMARK_KEY, JSON.stringify([...set]));
  }

  function hashId(text) {
    let h = 2166136261;
    const s = String(text);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function questionId(root, type, promptText, index) {
    if (root.dataset.qid) return root.dataset.qid;
    return `${type}-${hashId(promptText)}-${index}`;
  }

  function headActions(id, tags) {
    const wrap = document.createElement("div");
    wrap.className = "qf-head-actions";
    if (tags.length) wrap.appendChild(tagsButton(tags));
    wrap.appendChild(bookmarkButton(id));
    return wrap;
  }

  function tagsButton(tags) {
    const wrap = document.createElement("div");
    wrap.className = "qf-tags";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "qf-tags-btn";
    btn.setAttribute("aria-label", "Show tags");
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20.6 13.4 12.7 21.3a1.5 1.5 0 0 1-2.1 0L3 13.7V4h9.7l7.9 7.9a1.5 1.5 0 0 1 0 2.1z"/>
        <circle cx="7.5" cy="7.5" r="1.2"/>
      </svg>`;
    const tip = document.createElement("div");
    tip.className = "qf-tags-tip";
    tip.setAttribute("role", "tooltip");
    tags.forEach((tag) => {
      const chip = document.createElement("span");
      chip.className = "qf-tag";
      chip.textContent = tag;
      tip.appendChild(chip);
    });
    wrap.append(btn, tip);
    return wrap;
  }

  function bookmarkButton(id) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "qf-bookmark";
    btn.setAttribute("aria-label", "Bookmark");
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 3.75h10A1.25 1.25 0 0 1 18.25 5v15.1l-6.25-3.4-6.25 3.4V5A1.25 1.25 0 0 1 7 3.75z"/>
      </svg>`;
    const sync = () => {
      const on = readBookmarks().has(id);
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.title = on ? "Remove bookmark" : "Bookmark";
    };
    btn.addEventListener("click", () => {
      const set = readBookmarks();
      if (set.has(id)) set.delete(id);
      else set.add(id);
      writeBookmarks(set);
      sync();
    });
    sync();
    return btn;
  }

  function makeChrome({ type, id, tags = [], promptNodes, body, onCheck, onReset, showControls = true }) {
    const card = document.createElement("div");
    card.className = "qf-card";

    const head = document.createElement("div");
    head.className = "qf-head";
    const kicker = document.createElement("div");
    kicker.className = "qf-kicker";
    kicker.textContent = TYPE_LABEL[type] || "Question";
    head.appendChild(kicker);
    head.appendChild(headActions(id, tags));

    const prompt = document.createElement("div");
    prompt.className = "qf-prompt";
    promptNodes.forEach((node) => prompt.appendChild(node));

    const feedback = document.createElement("div");
    feedback.className = "qf-feedback";
    feedback.hidden = true;

    const controls = document.createElement("div");
    controls.className = "qf-controls";

    const checkBtn = document.createElement("button");
    checkBtn.type = "button";
    checkBtn.className = "qf-btn qf-btn-check";
    checkBtn.textContent = "Check answer";

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "qf-btn qf-btn-reset";
    resetBtn.textContent = "Reset";

    controls.append(checkBtn, resetBtn);
    card.append(head, prompt, body);
    if (showControls) card.append(feedback, controls);

    const setFeedback = (ok, message) => {
      feedback.hidden = false;
      feedback.className = "qf-feedback " + (ok ? "is-correct" : "is-wrong");
      feedback.innerHTML = message;
      card.classList.toggle("is-correct", ok);
      card.classList.toggle("is-wrong", !ok);
    };

    const clearFeedback = () => {
      feedback.hidden = true;
      feedback.textContent = "";
      card.classList.remove("is-correct", "is-wrong");
    };

    if (showControls) {
      checkBtn.addEventListener("click", () => onCheck(setFeedback));
      resetBtn.addEventListener("click", () => {
        onReset();
        clearFeedback();
      });
    }

    return { card, setFeedback, clearFeedback };
  }

  function isAnswerLine(text) {
    return /^answer\s*:/i.test(String(text || "").trim());
  }

  function isCorrectMessageLine(text) {
    return /^correct\s+answer\s*:/i.test(String(text || "").trim());
  }

  function isIncorrectMessageLine(text) {
    return /^incorrect\s+answer\s*:/i.test(String(text || "").trim());
  }

  function isTagsLine(text) {
    return /^tags?\s*:/i.test(String(text || "").trim());
  }

  function isMetaLine(text) {
    return (
      isAnswerLine(text) ||
      isCorrectMessageLine(text) ||
      isIncorrectMessageLine(text) ||
      isTagsLine(text) ||
      isHiddenLine(text)
    );
  }

  function isHiddenLine(text) {
    return /^(hidden(\[click to reveal\])?|reveal(?:\s+answer)?)\s*:/i.test(String(text || "").trim());
  }

  function parseTags(value) {
    return String(value || "")
      .split(/[,;|]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
  }

  function takeMeta(root) {
    const meta = {
      tags: parseTags(root.dataset.tags || ""),
      correctMessage: root.dataset.correctMessage || "",
      incorrectMessage: root.dataset.incorrectMessage || "",
    };
    const correct = takeMatchingLine(root, isCorrectMessageLine);
    const incorrect = takeMatchingLine(root, isIncorrectMessageLine);
    const tags = takeMatchingLine(root, isTagsLine);
    if (correct) meta.correctMessage = typeof correct === "string" ? correct : correct.html || correct.text;
    if (incorrect) meta.incorrectMessage = typeof incorrect === "string" ? incorrect : incorrect.html || incorrect.text;
    if (tags && !meta.tags.length) meta.tags = parseTags(typeof tags === "string" ? tags : tags.text);
    return meta;
  }

  function messageOrFallback(custom, fallback) {
    return custom || fallback;
  }

  function stripQuestionLabel(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (/^question\s*:/i.test(node.textContent.trim())) {
      node.innerHTML = node.innerHTML.replace(/^\s*question\s*:/i, "").trim();
    }
  }

  function takeMatchingLine(root, predicate) {
    if (root.dataset.answer && predicate === isAnswerLine) {
      return root.dataset.answer.trim();
    }
    const nodes = [...root.querySelectorAll("p, li")];
    for (let i = nodes.length - 1; i >= 0; i--) {
      const el = nodes[i];
      const text = el.textContent.trim();
      if (!predicate(text)) continue;
      const html = el.innerHTML.replace(/^[\s\S]*?:\s*/, "");
      el.remove();
      return { text: text.replace(/^[^:]+:\s*/, "").trim(), html };
    }
    return null;
  }

  function takeAnswer(root) {
    const found = takeMatchingLine(root, isAnswerLine);
    if (!found) return root.dataset.answer ? root.dataset.answer.trim() : "";
    return typeof found === "string" ? found : found.text;
  }

  function optionLetterPrefix(text) {
    const m = String(text || "")
      .trim()
      .match(/^([A-Za-z])[\.\)]\s+(.*)$/);
    return m ? { letter: m[1].toUpperCase(), text: m[2] } : null;
  }

  function optionFromHtml(html, fallbackIndex) {
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    const raw = tmp.textContent.trim();
    const parsed = optionLetterPrefix(raw);
    return {
      letter: parsed ? parsed.letter : String.fromCharCode(65 + fallbackIndex),
      html: parsed ? html.replace(/^\s*[A-Za-z][\.\)]\s+/, "") : html,
      text: parsed ? parsed.text : raw,
    };
  }

  function splitLetteredParagraph(text) {
    const matches = [...String(text).matchAll(/(?:^|\s)([A-Za-z])[\.\)]\s+/g)];
    if (matches.length < 2) return null;
    const options = [];
    matches.forEach((match, i) => {
      const start = match.index + match[0].length;
      const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
      options.push({
        letter: match[1].toUpperCase(),
        html: text.slice(start, end).trim(),
        text: text.slice(start, end).trim(),
      });
    });
    return options;
  }

  function collectMcqOptions(root) {
    const list = root.querySelector(":scope > ul, :scope > ol");
    if (list) {
      const items = [...list.children].filter((li) => li.tagName === "LI");
      const options = items.map((li, i) => optionFromHtml(li.innerHTML, i));
      list.remove();
      return options;
    }

    const options = [];
    [...root.querySelectorAll(":scope > p")].forEach((p) => {
      if (isAnswerLine(p.textContent)) return;
      const chunks = p.innerHTML.split(/<br\s*\/?>/i);
      const fromBreaks = chunks
        .map((html, i) => {
          const tmp = document.createElement("div");
          tmp.innerHTML = html;
          return optionLetterPrefix(tmp.textContent) ? optionFromHtml(html, i) : null;
        })
        .filter(Boolean);
      if (fromBreaks.length) {
        options.push(...fromBreaks);
        p.remove();
        return;
      }
      const split = splitLetteredParagraph(p.textContent.trim());
      if (split) {
        options.push(...split);
        p.remove();
        return;
      }
      const single = optionLetterPrefix(p.textContent);
      if (single) {
        options.push(optionFromHtml(p.innerHTML, options.length));
        p.remove();
      }
    });
    return options;
  }

  function remainingPromptNodes(root) {
    return [...root.childNodes].filter((node) => {
      if (node.nodeType === Node.TEXT_NODE) return Boolean(node.textContent.trim());
      if (node.nodeType !== Node.ELEMENT_NODE) return false;
      if (node.classList.contains("qf-hidden") || node.tagName === "TOGGLE") return false;
      const text = node.textContent.trim();
      if (!text) return false;
      if (isMetaLine(text)) return false;
      stripQuestionLabel(node);
      return Boolean(node.textContent.trim());
    });
  }

  function parseAnswerLetters(answer, options) {
    const tokens = String(answer || "")
      .split(/[,;/]| and /i)
      .map((t) => t.trim())
      .filter(Boolean);
    const indexes = new Set();
    tokens.forEach((token) => {
      const idx = letterIndex(token);
      if (idx >= 0 && idx < options.length) {
        indexes.add(idx);
        return;
      }
      const byText = options.findIndex((opt) => normalize(opt.text) === normalize(token));
      if (byText >= 0) indexes.add(byText);
    });
    return indexes;
  }

  function mountMcq(root, { multi, index }) {
    const type = multi ? "qf-mcq-multi" : "qf-mcq";
    const meta = takeMeta(root);
    const answerRaw = takeAnswer(root);
    const options = collectMcqOptions(root);
    const promptNodes = remainingPromptNodes(root);
    const promptText = promptNodes.map((n) => n.textContent).join(" ");
    const correct = parseAnswerLetters(answerRaw, options);
    const id = questionId(root, type, promptText, index);
    const name = `qf-${id}`;

    const body = document.createElement("div");
    body.className = "qf-options";
    const inputs = [];

    options.forEach((opt, i) => {
      const label = document.createElement("label");
      label.className = "qf-option";
      const input = document.createElement("input");
      input.type = multi ? "checkbox" : "radio";
      input.name = name;
      input.value = String(i);
      const letter = document.createElement("span");
      letter.className = "qf-letter";
      letter.textContent = opt.letter;
      const text = document.createElement("span");
      text.className = "qf-option-text";
      text.innerHTML = opt.html;
      label.append(input, letter, text);
      body.appendChild(label);
      inputs.push(input);
    });

    const selected = () =>
      new Set(inputs.map((input, i) => (input.checked ? i : -1)).filter((i) => i >= 0));

    const chrome = makeChrome({
      type,
      id,
      tags: meta.tags,
      promptNodes,
      body,
      onCheck: (setFeedback) => {
        const picked = selected();
        body.querySelectorAll(".qf-option").forEach((el) => {
          el.classList.remove("is-correct", "is-wrong", "is-missed");
        });
        if (!picked.size) {
          setFeedback(false, "Select an answer first.");
          return;
        }
        const ok = picked.size === correct.size && [...picked].every((i) => correct.has(i));
        inputs.forEach((input, i) => {
          const row = input.closest(".qf-option");
          if (correct.has(i) && picked.has(i)) row.classList.add("is-correct");
          else if (picked.has(i) && !correct.has(i)) row.classList.add("is-wrong");
          else if (correct.has(i) && !picked.has(i)) row.classList.add("is-missed");
        });
        setFeedback(
          ok,
          messageOrFallback(
            ok ? meta.correctMessage : meta.incorrectMessage,
            ok ? "Correct." : "Not quite. Check the highlighted choices."
          )
        );
      },
      onReset: () => {
        inputs.forEach((input) => {
          input.checked = false;
        });
        body.querySelectorAll(".qf-option").forEach((el) => {
          el.classList.remove("is-correct", "is-wrong", "is-missed");
        });
      },
    });

    root.replaceChildren(chrome.card);
    root.classList.add("qf-mounted");
  }

  function mountTf(root, index) {
    const meta = takeMeta(root);
    const answerRaw = takeAnswer(root);
    const promptNodes = remainingPromptNodes(root);
    const promptText = promptNodes.map((n) => n.textContent).join(" ");
    const id = questionId(root, "qf-tf", promptText, index);
    const truthy = /^(true|t|yes)$/i.test(answerRaw.trim());
    const falsy = /^(false|f|no)$/i.test(answerRaw.trim());
    const correct = truthy ? true : falsy ? false : null;

    const body = document.createElement("div");
    body.className = "qf-tf-row";
    const buttons = [true, false].map((value) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "qf-tf-btn";
      btn.dataset.value = String(value);
      btn.textContent = value ? "True" : "False";
      body.appendChild(btn);
      return btn;
    });

    let choice = null;
    buttons.forEach((btn) => {
      btn.addEventListener("click", () => {
        choice = btn.dataset.value === "true";
        buttons.forEach((b) => b.classList.toggle("is-selected", b === btn));
      });
    });

    const chrome = makeChrome({
      type: "qf-tf",
      id,
      tags: meta.tags,
      promptNodes,
      body,
      onCheck: (setFeedback) => {
        buttons.forEach((b) => b.classList.remove("is-correct", "is-wrong"));
        if (choice === null) {
          setFeedback(false, "Choose True or False first.");
          return;
        }
        const ok = choice === correct;
        buttons.forEach((b) => {
          const value = b.dataset.value === "true";
          if (value === correct) b.classList.add("is-correct");
          else if (value === choice) b.classList.add("is-wrong");
        });
        setFeedback(
          ok,
          messageOrFallback(ok ? meta.correctMessage : meta.incorrectMessage, ok ? "Correct." : "Not quite.")
        );
      },
      onReset: () => {
        choice = null;
        buttons.forEach((b) => b.classList.remove("is-selected", "is-correct", "is-wrong"));
      },
    });

    root.replaceChildren(chrome.card);
    root.classList.add("qf-mounted");
  }

  function parsePairs(root) {
    const table = root.querySelector(":scope > table");
    if (table) {
      const rows = [...table.querySelectorAll("tr")];
      const pairs = [];
      rows.forEach((tr, i) => {
        const cells = [...tr.children].map((c) => c.textContent.trim());
        if (cells.length < 2) return;
        if (i === 0 && /^(left|item|term)$/i.test(cells[0]) && /^(right|match|meaning)$/i.test(cells[1])) {
          return;
        }
        pairs.push({ left: cells[0], right: cells[1] });
      });
      table.remove();
      return pairs;
    }

    const pairs = [];
    [...root.querySelectorAll(":scope > p, :scope > li, :scope > ul > li, :scope > ol > li")].forEach((el) => {
      const chunks = el.innerHTML.split(/<br\s*\/?>/i).map((html) => {
        const tmp = document.createElement("div");
        tmp.innerHTML = html;
        return tmp.textContent.trim();
      });
      const lines = chunks.length > 1 ? chunks : [el.textContent.trim()];
      const found = [];
      lines.forEach((text) => {
        if (!text.includes("|")) return;
        const [left, right] = text.split("|").map((s) => s.trim());
        if (left && right) found.push({ left, right });
      });
      if (!found.length) return;
      pairs.push(...found);
      el.remove();
    });
    root.querySelectorAll(":scope > ul, :scope > ol").forEach((list) => {
      if (!list.children.length) list.remove();
    });
    return pairs;
  }

  function makeBlock(text, { draggable = true } = {}) {
    const el = document.createElement("div");
    el.className = "qf-block" + (draggable ? "" : " qf-block-static");
    el.draggable = draggable;
    el.innerHTML = `<div class="qf-block-row"><span class="qf-block-label"></span></div>`;
    el.querySelector(".qf-block-label").textContent = text;
    return el;
  }

  function enableDrag(el, getPayload, setPayload) {
    el.addEventListener("dragstart", (e) => {
      setPayload(getPayload());
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", "qf");
      requestAnimationFrame(() => el.classList.add("qf-dragging"));
    });
    el.addEventListener("dragend", () => {
      el.classList.remove("qf-dragging");
      setPayload(null);
      document.querySelectorAll(".qf-drop-indicator").forEach((n) => n.remove());
      document.querySelectorAll(".qf-drag-over").forEach((n) => n.classList.remove("qf-drag-over"));
    });
  }

  function mountMatch(root, index) {
    const meta = takeMeta(root);
    takeAnswer(root);
    const pairs = parsePairs(root);
    const promptNodes = remainingPromptNodes(root);
    if (!promptNodes.length) {
      const fallback = document.createElement("p");
      fallback.textContent = "Drag the items on the right so each row matches.";
      promptNodes.push(fallback);
    }
    const promptText = promptNodes.map((n) => n.textContent).join(" ");
    const id = questionId(root, "qf-match", promptText + pairs.map((p) => p.left).join("|"), index);

    const body = document.createElement("div");
    body.className = "qf-match-board";
    body.innerHTML = `
      <div class="qf-match-head">
        <div class="qf-section-label">Items</div>
        <div></div>
        <div class="qf-section-label">Matches</div>
      </div>
      <div class="qf-match-rows"></div>`;
    const rows = body.querySelector(".qf-match-rows");

    let order = [];
    let dragged = null;
    let selected = null;

    const render = () => {
      rows.innerHTML = "";
      pairs.forEach((pair, i) => {
        const row = document.createElement("div");
        row.className = "qf-match-row";

        const leftSlot = document.createElement("div");
        leftSlot.className = "qf-slot is-fixed";
        leftSlot.appendChild(makeBlock(pair.left, { draggable: false }));

        const arrow = document.createElement("div");
        arrow.className = "qf-match-arrow";
        arrow.setAttribute("aria-hidden", "true");
        arrow.textContent = "→";

        const slot = document.createElement("div");
        slot.className = "qf-slot";
        slot.dataset.index = String(i);
        const block = makeBlock(order[i]);
        block.dataset.value = order[i];
        enableDrag(
          block,
          () => ({ from: i, value: order[i], el: block }),
          (payload) => {
            dragged = payload;
          }
        );
        block.addEventListener("click", () => {
          if (selected === null) {
            selected = i;
            block.classList.add("is-picked");
            return;
          }
          if (selected === i) {
            selected = null;
            block.classList.remove("is-picked");
            return;
          }
          [order[selected], order[i]] = [order[i], order[selected]];
          selected = null;
          render();
        });
        slot.appendChild(block);
        slot.addEventListener("dragover", (e) => {
          e.preventDefault();
          slot.classList.add("qf-drag-over");
        });
        slot.addEventListener("dragleave", () => slot.classList.remove("qf-drag-over"));
        slot.addEventListener("drop", (e) => {
          e.preventDefault();
          slot.classList.remove("qf-drag-over");
          if (!dragged) return;
          const from = dragged.from;
          if (from === i) return;
          [order[from], order[i]] = [order[i], order[from]];
          render();
        });
        row.append(leftSlot, arrow, slot);
        rows.appendChild(row);
      });
    };

    const resetOrder = () => {
      order = shuffleUntilChanged(pairs.map((p) => p.right));
      selected = null;
      render();
    };
    resetOrder();

    const chrome = makeChrome({
      type: "qf-match",
      id,
      tags: meta.tags,
      promptNodes,
      body,
      onCheck: (setFeedback) => {
        let ok = true;
        [...rows.children].forEach((row, i) => {
          const block = row.querySelector(".qf-slot:not(.is-fixed) .qf-block");
          const match = order[i] === pairs[i].right;
          block.classList.toggle("is-correct", match);
          block.classList.toggle("is-wrong", !match);
          if (!match) ok = false;
        });
        setFeedback(
          ok,
          messageOrFallback(
            ok ? meta.correctMessage : meta.incorrectMessage,
            ok ? "Correct." : "Some matches are in the wrong row."
          )
        );
      },
      onReset: resetOrder,
    });

    root.replaceChildren(chrome.card);
    root.classList.add("qf-mounted");
  }

  function parseOrderItems(root) {
    const items = [];
    const list = root.querySelector(":scope > ul, :scope > ol");
    const source = list
      ? [...list.children].map((li) => li.textContent.trim())
      : [...root.querySelectorAll(":scope > p")].map((p) => p.textContent.trim());
    source.forEach((line) => {
      if (!line || isMetaLine(line) || /^question\s*:/i.test(line)) return;
      const fixed = /^\[fixed\]\s*/i.test(line);
      items.push({ text: line.replace(/^\[fixed\]\s*/i, ""), fixed });
    });
    if (list) list.remove();
    else {
      [...root.querySelectorAll(":scope > p")].forEach((p) => {
        const text = p.textContent.trim();
        if (!isMetaLine(text) && !/^question\s*:/i.test(text)) p.remove();
      });
    }
    return items;
  }

  function mountOrder(root, index) {
    const meta = takeMeta(root);
    takeAnswer(root);
    const items = parseOrderItems(root);
    const promptNodes = remainingPromptNodes(root);
    if (!promptNodes.length) {
      const fallback = document.createElement("p");
      fallback.textContent = "Drag the blocks into the correct order.";
      promptNodes.push(fallback);
    }
    const promptText = promptNodes.map((n) => n.textContent).join(" ");
    const id = questionId(root, "qf-order", promptText + items.map((it) => it.text).join("|"), index);

    const body = document.createElement("div");
    body.className = "qf-columns";
    body.innerHTML = `
      <div class="qf-col"><div class="qf-section-label">Blocks</div><div class="qf-palette"></div></div>
      <div class="qf-col"><div class="qf-section-label">Your plan</div><div class="qf-workspace"></div></div>`;
    const palette = body.querySelector(".qf-palette");
    const workspace = body.querySelector(".qf-workspace");

    const slots = items.map((item, i) => ({
      index: i,
      value: item.fixed ? item.text : null,
      fixed: item.fixed,
    }));
    let dragged = null;
    let picked = null;
    let paletteSeed = shuffle(items.filter((it) => !it.fixed).map((it) => it.text));

    const usedValues = () => new Set(slots.map((s) => s.value).filter(Boolean));

    const paletteOrder = (remaining) => {
      const set = new Set(remaining);
      return paletteSeed.filter((text) => set.has(text));
    };

    const place = (from, to) => {
      if (slots[to].fixed) return;
      if (from.kind === "palette") {
        slots[to].value = from.value;
      } else if (from.kind === "slot") {
        if (slots[from.index].fixed) return;
        const tmp = slots[to].value;
        slots[to].value = slots[from.index].value;
        slots[from.index].value = tmp;
      }
      picked = null;
      render();
    };

    const render = () => {
      palette.innerHTML = "";
      workspace.innerHTML = "";
      const remaining = items.filter((it) => !it.fixed && !usedValues().has(it.text)).map((it) => it.text);
      const visible = paletteOrder(remaining);
      if (!visible.length) {
        palette.innerHTML = `<p class="qf-empty">All blocks used</p>`;
      } else {
        visible.forEach((text) => {
          const block = makeBlock(text);
          block.dataset.value = text;
          if (picked && picked.kind === "palette" && picked.value === text) block.classList.add("is-picked");
          enableDrag(
            block,
            () => ({ kind: "palette", value: text, el: block }),
            (payload) => {
              dragged = payload;
            }
          );
          block.addEventListener("click", (e) => {
            e.stopPropagation();
            picked = picked && picked.kind === "palette" && picked.value === text
              ? null
              : { kind: "palette", value: text };
            render();
          });
          palette.appendChild(block);
        });
      }

      slots.forEach((slot, i) => {
        const row = document.createElement("div");
        row.className = "qf-slot" + (slot.fixed ? " is-fixed" : "") + (slot.value ? "" : " is-empty");
        row.dataset.index = String(i);
        const num = document.createElement("span");
        num.className = "qf-slot-num";
        num.textContent = String(i + 1);
        row.appendChild(num);

        if (slot.value) {
          const block = makeBlock(slot.value, { draggable: !slot.fixed });
          if (slot.fixed) block.classList.add("qf-block-fixed");
          if (picked && picked.kind === "slot" && picked.index === i) block.classList.add("is-picked");
          if (!slot.fixed) {
            const del = document.createElement("button");
            del.type = "button";
            del.className = "qf-block-delete";
            del.textContent = "\u00d7";
            del.addEventListener("click", (e) => {
              e.stopPropagation();
              slots[i].value = null;
              picked = null;
              render();
            });
            block.querySelector(".qf-block-row").appendChild(del);
            enableDrag(
              block,
              () => ({ kind: "slot", index: i, value: slot.value, el: block }),
              (payload) => {
                dragged = payload;
              }
            );
            block.addEventListener("click", (e) => {
              e.stopPropagation();
              if (picked) {
                place(picked, i);
                return;
              }
              picked = { kind: "slot", index: i, value: slot.value };
              render();
            });
          }
          row.appendChild(block);
        } else {
          const hint = document.createElement("span");
          hint.className = "qf-slot-hint";
          hint.textContent = "Drop here";
          row.appendChild(hint);
        }

        row.addEventListener("dragover", (e) => {
          if (slot.fixed) return;
          e.preventDefault();
          row.classList.add("qf-drag-over");
        });
        row.addEventListener("dragleave", () => row.classList.remove("qf-drag-over"));
        row.addEventListener("drop", (e) => {
          e.preventDefault();
          row.classList.remove("qf-drag-over");
          if (!dragged || slot.fixed) return;
          place(dragged, i);
        });
        row.addEventListener("click", () => {
          if (picked && !slot.fixed) place(picked, i);
        });
        workspace.appendChild(row);
      });
    };

    const resetSlots = () => {
      slots.forEach((slot, i) => {
        slot.value = items[i].fixed ? items[i].text : null;
      });
      paletteSeed = shuffle(items.filter((it) => !it.fixed).map((it) => it.text));
      picked = null;
      render();
    };
    resetSlots();

    palette.addEventListener("dragover", (e) => {
      e.preventDefault();
      palette.classList.add("qf-drag-over");
    });
    palette.addEventListener("dragleave", (e) => {
      if (!palette.contains(e.relatedTarget)) palette.classList.remove("qf-drag-over");
    });
    palette.addEventListener("drop", (e) => {
      e.preventDefault();
      palette.classList.remove("qf-drag-over");
      if (dragged && dragged.kind === "slot" && !slots[dragged.index].fixed) {
        slots[dragged.index].value = null;
        render();
      }
    });

    const chrome = makeChrome({
      type: "qf-order",
      id,
      tags: meta.tags,
      promptNodes,
      body,
      onCheck: (setFeedback) => {
        if (slots.some((s) => !s.value)) {
          setFeedback(false, "Place every block before checking.");
          return;
        }
        let ok = true;
        [...workspace.children].forEach((row, i) => {
          const block = row.querySelector(".qf-block");
          const match = slots[i].value === items[i].text;
          if (block) {
            block.classList.toggle("is-correct", match);
            block.classList.toggle("is-wrong", !match);
          }
          if (!match) ok = false;
        });
        setFeedback(
          ok,
          messageOrFallback(
            ok ? meta.correctMessage : meta.incorrectMessage,
            ok ? "Correct." : "The order is not right yet."
          )
        );
      },
      onReset: resetSlots,
    });

    root.replaceChildren(chrome.card);
    root.classList.add("qf-mounted");
  }

  function takeHidden(root) {
    const nested = root.querySelector(":scope > .qf-hidden, :scope > toggle");
    if (nested) {
      const html = nested.innerHTML;
      nested.remove();
      return html;
    }
    const found = takeMatchingLine(root, (text) => isHiddenLine(text) || isAnswerLine(text));
    if (found) return typeof found === "string" ? found : found.html || found.text;
    return root.dataset.answer || "";
  }

  function collectHiddenBlocks(root) {
    const blocks = [];
    [...root.querySelectorAll(":scope > .qf-hidden, :scope > toggle")].forEach((nested) => {
      blocks.push(nested.innerHTML);
      nested.remove();
    });
    [...root.querySelectorAll(":scope > p")].forEach((el) => {
      if (!isHiddenLine(el.textContent)) return;
      const html = el.innerHTML.replace(/^[\s\S]*?:\s*/, "");
      blocks.push(html || el.textContent.replace(/^[^:]+:\s*/, "").trim());
      el.remove();
    });
    return blocks;
  }

  function mountRevealLike(root, index, type) {
    const meta = takeMeta(root);
    const hiddenHtml = takeHidden(root);
    const promptNodes = remainingPromptNodes(root);
    const promptText = promptNodes.map((n) => n.textContent).join(" ");
    const id = questionId(root, type, promptText, index);

    const body = document.createElement("div");
    body.className = "qf-reveal-body";
    const answer = document.createElement("div");
    answer.className = "qf-reveal-answer";
    answer.hidden = true;
    answer.innerHTML = hiddenHtml || "<em>No answer provided.</em>";
    body.appendChild(answer);

    const chrome = makeChrome({
      type,
      id,
      tags: meta.tags,
      promptNodes,
      body,
      onCheck: (setFeedback) => {
        answer.hidden = false;
        setFeedback(true, messageOrFallback(meta.correctMessage, "Answer revealed."));
      },
      onReset: () => {
        answer.hidden = true;
      },
    });

    root.replaceChildren(chrome.card);
    root.classList.add("qf-mounted");
  }

  function mountExercise(root, index) {
    const meta = takeMeta(root);
    const hiddenBlocks = collectHiddenBlocks(root);
    const promptNodes = remainingPromptNodes(root);
    const promptText = promptNodes.map((n) => n.textContent).join(" ");
    const id = questionId(root, "qf-exercise", promptText, index);

    const body = document.createElement("div");
    body.className = "qf-exercise-body";
    hiddenBlocks.forEach((html) => {
      const wrap = document.createElement("div");
      wrap.className = "qf-exercise-hidden";
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "qf-btn qf-hint-toggle";
      toggle.textContent = "Show notes";
      const extra = document.createElement("div");
      extra.className = "qf-hint-hidden";
      extra.hidden = true;
      extra.innerHTML = html;
      toggle.addEventListener("click", () => {
        extra.hidden = !extra.hidden;
        toggle.textContent = extra.hidden ? "Show notes" : "Hide notes";
      });
      wrap.append(toggle, extra);
      body.appendChild(wrap);
    });

    const chrome = makeChrome({
      type: "qf-exercise",
      id,
      tags: meta.tags,
      promptNodes,
      body,
      showControls: false,
    });

    root.replaceChildren(chrome.card);
    root.classList.add("qf-mounted");
  }

  function mountCallout(root) {
    if (root.classList.contains("qf-mounted")) return;
    const kind = ["info", "warning", "definition", "hint"].find((k) => root.classList.contains(`qf-${k}`));
    const wrap = document.createElement("div");
    wrap.className = `qf-callout qf-callout-${kind}`;

    const label = document.createElement("div");
    label.className = "qf-callout-label";
    label.textContent = kind === "hint" ? "Hint" : kind[0].toUpperCase() + kind.slice(1);

    const content = document.createElement("div");
    content.className = "qf-callout-body";

    if (kind === "hint") {
      const hidden = root.querySelector(":scope > .qf-hidden, :scope > toggle");
      [...root.childNodes].forEach((node) => {
        if (node === hidden) return;
        content.appendChild(node);
      });
      wrap.append(label, content);
      if (hidden) {
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "qf-btn qf-hint-toggle";
        toggle.textContent = "Show hint";
        const extra = document.createElement("div");
        extra.className = "qf-hint-hidden";
        extra.hidden = true;
        extra.innerHTML = hidden.innerHTML;
        toggle.addEventListener("click", () => {
          extra.hidden = !extra.hidden;
          toggle.textContent = extra.hidden ? "Show hint" : "Hide hint";
        });
        wrap.append(toggle, extra);
      }
    } else {
      [...root.childNodes].forEach((node) => content.appendChild(node));
      wrap.append(label, content);
    }

    root.replaceChildren(wrap);
    root.classList.add("qf-mounted");
  }

  function mountQuestions() {
    document.querySelectorAll(CALLOUT_SELECTOR).forEach((root) => {
      if (!root.classList.contains("qf-mounted")) mountCallout(root);
    });

    [...document.querySelectorAll(QUESTION_SELECTOR)].forEach((root, index) => {
      if (root.classList.contains("qf-mounted")) return;
      if (root.classList.contains("qf-mcq-multi")) mountMcq(root, { multi: true, index });
      else if (root.classList.contains("qf-mcq")) mountMcq(root, { multi: false, index });
      else if (root.classList.contains("qf-tf")) mountTf(root, index);
      else if (root.classList.contains("qf-match")) mountMatch(root, index);
      else if (root.classList.contains("qf-order")) mountOrder(root, index);
      else if (root.classList.contains("qf-reveal")) mountRevealLike(root, index, "qf-reveal");
      else if (root.classList.contains("qf-exercise")) mountExercise(root, index);
    });
  }

  ready(mountQuestions);
  window.QuestionFormats = { mount: mountQuestions };
})();
