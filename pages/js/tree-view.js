// tree-view.js
// Interactive tree canvas. Toolbar and drawing follow the linked-list
// sandbox. Layout is a stable left/right tree: the root stays near the top
// centre, and nodes keep their place unless the structure changes.

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7/+esm";
import { openPromptModal } from "./graph-view.js";

let treeViewSeq = 0;

const NODE_R = 20;
const X_GAP = 64;
const Y_GAP = 78;
const TOP_PAD = 48;
const SIDE_PAD = 36;

/**
 * @param {import("./tree-engine.js").TreeEngine} engine
 * @param {HTMLElement} container
 * @param {{width?: number, height?: number, showToolbar?: boolean}} options
 */
export function mountTreeView(engine, container, options = {}) {
  const width = options.width ?? 760;
  const height = options.height ?? 460;
  const showToolbar = options.showToolbar ?? true;

  container.innerHTML = "";
  container.classList.add("gv-root", "tv-root");

  let edgePickMode = null; // "add-left" | "add-right" | "update" | null
  let pendingEdgeSource = null;
  let updatingEdgeId = null;
  let addLeftBtn = null;
  let addRightBtn = null;
  let updateEdgeBtn = null;
  let statusEl;

  if (showToolbar) {
    const toolbar = document.createElement("div");
    toolbar.className = "gv-toolbar";

    const addNodeBtn = mkButton("Node", "Add Node", async () => {
      const value = await openPromptModal({
        title: "Add node",
        message: "Leave blank to use an auto-generated value.",
        placeholder: "Node value",
        submitLabel: "Add",
      });
      if (value == null) return;
      engine.addNode(value ? { label: value } : {});
    });

    addLeftBtn = mkButton("Left", "Add Left", () => {
      toggleEdgePickMode("add-left");
    });

    addRightBtn = mkButton("Right", "Add Right", () => {
      toggleEdgePickMode("add-right");
    });

    const updateNodeBtn = mkButton("Node", "Update Node", async () => {
      const sel = engine.selection;
      if (!sel || sel.type !== "node") {
        flash("Select a node first, then Update Node.");
        return;
      }
      const current = engine.nodes.get(sel.id);
      const value = await openPromptModal({
        title: "Update node",
        message: "Enter a new value for this node.",
        defaultValue: current?.label ?? "",
        placeholder: "Node value",
        submitLabel: "Update",
      });
      if (value != null) engine.updateNode(sel.id, { label: value });
    });

    updateEdgeBtn = mkButton("Edge", "Update Edge", () => {
      const sel = engine.selection;
      if (!sel || sel.type !== "edge") {
        flash("Select an edge first, then Update Edge.");
        return;
      }
      toggleEdgePickMode("update", sel.id);
    });

    const deleteNodeBtn = mkButton("Node", "Delete Node", () => {
      const sel = engine.selection;
      if (!sel || sel.type !== "node") {
        flash("Select a node first, then Delete Node.");
        return;
      }
      engine.deleteNode(sel.id);
    });

    const deleteEdgeBtn = mkButton("Edge", "Delete Edge", () => {
      const sel = engine.selection;
      if (!sel || sel.type !== "edge") {
        flash("Select an edge first, then Delete Edge.");
        return;
      }
      engine.deleteEdge(sel.id);
    });

    toolbar.appendChild(
      mkGroup(
        "Add",
        `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
        [addNodeBtn, addLeftBtn, addRightBtn]
      )
    );
    toolbar.appendChild(
      mkGroup(
        "Update",
        `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 2.5l2 2L6 12H4v-2l7.5-7.5zM3 13.5h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
        [updateNodeBtn, updateEdgeBtn]
      )
    );
    toolbar.appendChild(
      mkGroup(
        "Delete",
        `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 5h9M6 5V3.5h4V5M5.5 5l.5 8h4l.5-8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
        [deleteNodeBtn, deleteEdgeBtn]
      )
    );

    statusEl = document.createElement("div");
    statusEl.className = "gv-status";
    toolbar.appendChild(statusEl);
    container.appendChild(toolbar);
  }

  function mkButton(text, ariaLabel, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "gv-btn";
    b.textContent = text;
    b.setAttribute("aria-label", ariaLabel);
    b.title = ariaLabel;
    b.addEventListener("click", onClick);
    return b;
  }

  function mkGroup(label, iconSvg, buttons) {
    const group = document.createElement("div");
    group.className = "gv-btn-group";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", label);

    const badge = document.createElement("span");
    badge.className = "gv-btn-group-badge";
    badge.innerHTML = iconSvg + `<span class="gv-btn-group-label">${label}</span>`;
    group.appendChild(badge);

    const cluster = document.createElement("div");
    cluster.className = "gv-btn-cluster";
    buttons.forEach((b) => cluster.appendChild(b));
    group.appendChild(cluster);

    return group;
  }

  function pickSide() {
    if (edgePickMode === "add-right") return "right";
    if (edgePickMode === "add-left") return "left";
    if (edgePickMode === "update" && updatingEdgeId) {
      return engine.edges.get(updatingEdgeId)?.side ?? "left";
    }
    return "left";
  }

  function toggleEdgePickMode(mode, edgeId = null) {
    const sameMode =
      edgePickMode === mode && (mode !== "update" || updatingEdgeId === edgeId);
    if (sameMode) {
      clearEdgePickMode();
      return;
    }
    edgePickMode = mode;
    pendingEdgeSource = null;
    updatingEdgeId = mode === "update" ? edgeId : null;
    syncModeButtons();
    updateStatus();
    engine.clearSelection();
    if (mode === "update" && edgeId) engine.select("edge", edgeId);
  }

  function clearEdgePickMode() {
    edgePickMode = null;
    pendingEdgeSource = null;
    updatingEdgeId = null;
    syncModeButtons();
    updateStatus();
  }

  function syncModeButtons() {
    if (addLeftBtn) addLeftBtn.classList.toggle("gv-btn-active", edgePickMode === "add-left");
    if (addRightBtn) addRightBtn.classList.toggle("gv-btn-active", edgePickMode === "add-right");
    if (updateEdgeBtn) {
      updateEdgeBtn.classList.toggle("gv-btn-active", edgePickMode === "update");
    }
  }

  function nodeLabel(id) {
    return engine.nodes.get(id)?.label ?? id;
  }

  function actionName() {
    if (edgePickMode === "update") return "Update Edge";
    if (edgePickMode === "add-right") return "Add Right";
    if (edgePickMode === "add-left") return "Add Left";
    return "";
  }

  function updateStatus() {
    if (!statusEl) return;
    if (!edgePickMode) {
      statusEl.textContent = "";
      return;
    }
    const action = actionName();
    const side = pickSide();
    if (!pendingEdgeSource) {
      statusEl.textContent = `${action}: click the parent node`;
    } else {
      statusEl.textContent = `${action}: click the ${side} child (from ${nodeLabel(pendingEdgeSource)})`;
    }
  }

  function flash(msg) {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.classList.add("gv-status-flash");
    setTimeout(() => {
      statusEl.classList.remove("gv-status-flash");
      updateStatus();
    }, 1500);
  }

  function describeChange(result, sourceId, targetId, side) {
    if (result?.replacedEdgeId && result.replacedTarget) {
      flash(
        `${nodeLabel(sourceId)}.${side} is now ${nodeLabel(targetId)}; the previous ${side} child was disconnected.`
      );
      return;
    }
    if (result?.reparentedFrom) {
      flash(
        `${nodeLabel(targetId)} moved under ${nodeLabel(sourceId)}.`
      );
    }
  }

  const canvasWrap = document.createElement("div");
  canvasWrap.className = "gv-canvas";
  container.appendChild(canvasWrap);

  const svg = d3
    .select(canvasWrap)
    .append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("class", "gv-svg");

  const markerId = `tree-arrow-${++treeViewSeq}`;
  svg
    .append("defs")
    .append("marker")
    .attr("id", markerId)
    .attr("viewBox", "0 -5 10 10")
    .attr("refX", 22)
    .attr("refY", 0)
    .attr("markerWidth", 7)
    .attr("markerHeight", 7)
    .attr("orient", "auto")
    .append("path")
    .attr("d", "M0,-5L10,0L0,5")
    .attr("class", "gv-arrowhead");

  const edgeLayer = svg.append("g").attr("class", "gv-edge-layer");
  const nodeLayer = svg.append("g").attr("class", "gv-node-layer");

  svg.on("click", (event) => {
    if (event.target === svg.node()) {
      engine.clearSelection();
    }
  });

  const simNodes = new Map();
  let simLinks = [];
  let lastStructureKey = "";

  engine.subscribe(render);

  function render(snapshot) {
    const liveIds = new Set(snapshot.nodes.map((n) => n.id));
    for (const id of [...simNodes.keys()]) {
      if (!liveIds.has(id)) simNodes.delete(id);
    }

    snapshot.nodes.forEach((n) => {
      if (simNodes.has(n.id)) {
        Object.assign(simNodes.get(n.id), { label: n.label });
      } else {
        simNodes.set(n.id, {
          id: n.id,
          label: n.label,
          x: width / 2,
          y: TOP_PAD,
        });
      }
    });

    const structureKey =
      snapshot.nodes.map((n) => n.id).join("\0") +
      "|" +
      snapshot.edges.map((e) => `${e.id}:${e.source}-${e.side ?? e.label}->${e.target}`).join("\0");
    if (structureKey !== lastStructureKey) {
      lastStructureKey = structureKey;
      placeTree(snapshot);
    }

    simLinks = snapshot.edges
      .map((e) => ({
        id: e.id,
        side: e.side ?? (e.label === "R" ? "right" : "left"),
        source: simNodes.get(e.source),
        target: simNodes.get(e.target),
      }))
      .filter((e) => e.source && e.target);

    drawEdges(snapshot);
    drawNodes(snapshot);
    paint();
    updateStatus();
  }

  function drawEdges(snapshot) {
    const sel = edgeLayer.selectAll("g.gv-edge").data(simLinks, (d) => d.id);
    sel.exit().remove();

    const enter = sel.enter().append("g").attr("class", "gv-edge");
    enter.append("line").attr("class", "gv-edge-line");
    enter
      .append("text")
      .attr("class", "gv-edge-label")
      .attr("text-anchor", "middle");

    const merged = enter.merge(sel);
    merged.attr("data-id", (d) => d.id);
    merged
      .select("line")
      .attr("class", (d) => {
        let cls = "gv-edge-line";
        if (isSelected(snapshot, "edge", d.id)) cls += " gv-selected";
        return cls;
      })
      .attr("marker-end", `url(#${markerId})`)
      .on("click", (event, d) => {
        event.stopPropagation();
        if (edgePickMode) return;
        engine.select("edge", d.id);
      });
    merged.select("text").text((d) => (d.side === "right" ? "R" : "L"));
  }

  function drawNodes(snapshot) {
    const sel = nodeLayer.selectAll("g.gv-node").data([...simNodes.values()], (d) => d.id);
    sel.exit().remove();

    const currentNode = snapshot.viz?.currentNode ?? null;
    const currentLeft = snapshot.viz?.currentLeft ?? null;
    const currentRight = snapshot.viz?.currentRight ?? null;
    const enter = sel.enter().append("g").attr("class", "gv-node");
    enter.append("circle").attr("r", NODE_R);
    enter.append("text").attr("class", "gv-node-label").attr("text-anchor", "middle").attr("dy", "0.32em");
    enter
      .append("text")
      .attr("class", "ll-curr-label")
      .attr("text-anchor", "middle")
      .attr("dy", "-1.55em");

    const merged = enter.merge(sel);
    merged.attr("data-id", (d) => d.id);
    merged.select("circle").attr("class", (d) => {
      let cls = "gv-node-circle";
      if (currentNode != null && d.id === currentNode) cls += " gv-selected";
      else if (
        (currentLeft != null && d.id === currentLeft) ||
        (currentRight != null && d.id === currentRight)
      ) {
        cls += " gv-neighbour";
      } else if (isSelected(snapshot, "node", d.id)) cls += " gv-selected";
      if (edgePickMode && pendingEdgeSource === d.id) cls += " gv-pending";
      return cls;
    });
    merged.select("text.gv-node-label").text((d) => d.label);
    merged
      .select("text.ll-curr-label")
      .text((d) => (currentNode != null && d.id === currentNode ? "curr" : ""));

    merged.on("click", (event, d) => {
      event.stopPropagation();
      if (edgePickMode) {
        handleEdgePickClick(d.id);
        return;
      }
      engine.select("node", d.id);
    });
  }

  function handleEdgePickClick(nodeId) {
    if (!pendingEdgeSource) {
      pendingEdgeSource = nodeId;
      updateStatus();
      render(engine.snapshot());
      return;
    }

    const source = pendingEdgeSource;
    const target = nodeId;
    const side = pickSide();
    pendingEdgeSource = null;

    if (source === target) {
      flash("A node cannot be its own child.");
      return;
    }

    try {
      if (edgePickMode === "add-left" || edgePickMode === "add-right") {
        if (engine.findChildEdgeId(source, target, side)) {
          flash(`That ${side} pointer already exists.`);
          return;
        }
        const result = engine.addEdge({ source, target, side });
        clearEdgePickMode();
        describeChange(result, source, target, side);
        return;
      }

      if (edgePickMode === "update" && updatingEdgeId) {
        const current = engine.edges.get(updatingEdgeId);
        if (current && current.source === source && current.target === target) {
          clearEdgePickMode();
          return;
        }
        const result = engine.updateEdge(updatingEdgeId, { source, target, side });
        clearEdgePickMode();
        describeChange(result, source, target, side);
      }
    } catch (err) {
      flash(err?.message || "Could not update that pointer.");
    }
  }

  function isSelected(snapshot, type, id) {
    return snapshot.selection && snapshot.selection.type === type && snapshot.selection.id === id;
  }

  function placeTree(snapshot) {
    const children = new Map();
    const parentOf = new Map();
    snapshot.nodes.forEach((n) => children.set(n.id, { left: null, right: null }));
    snapshot.edges.forEach((e) => {
      const side = e.side === "right" || e.label === "R" ? "right" : "left";
      if (!children.has(e.source) || !snapshot.nodes.some((n) => n.id === e.target)) return;
      children.get(e.source)[side] = e.target;
      parentOf.set(e.target, e.source);
    });

    const roots = snapshot.nodes.filter((n) => !parentOf.has(n.id)).map((n) => n.id);
    if (!roots.length && snapshot.nodes.length) roots.push(snapshot.nodes[0].id);

    const placed = new Set();
    const forests = [];
    roots.forEach((rootId) => {
      const slots = [];
      assignSlots(rootId, 0, children, placed, slots);
      if (slots.length) forests.push({ rootId, slots });
    });
    snapshot.nodes.forEach((n) => {
      if (placed.has(n.id)) return;
      const slots = [];
      assignSlots(n.id, 0, children, placed, slots);
      if (slots.length) forests.push({ rootId: n.id, slots });
    });

    if (!forests.length) return;

    const mainRootId =
      forests.find((forest) => forest.slots.length > 1)?.rootId ?? forests[0].rootId;

    let cursor = 0;
    const laidOut = [];
    forests.forEach((forest, index) => {
      if (index) cursor += 1.4;
      const minSlot = Math.min(...forest.slots.map((s) => s.slot));
      forest.slots.forEach((s) => {
        laidOut.push({
          id: s.id,
          slot: cursor + (s.slot - minSlot),
          depth: s.depth,
        });
      });
      cursor += Math.max(...forest.slots.map((s) => s.slot - minSlot)) + 1;
    });

    const maxSlot = Math.max(...laidOut.map((p) => p.slot), 0);
    const maxDepth = Math.max(...laidOut.map((p) => p.depth), 0);
    const usableW = Math.max(1, width - SIDE_PAD * 2);
    const usableH = Math.max(1, height - TOP_PAD - 28);
    const gapX = maxSlot === 0 ? 0 : Math.min(X_GAP, usableW / maxSlot);
    const gapY = maxDepth === 0 ? 0 : Math.min(Y_GAP, usableH / maxDepth);

    const rootPlace = laidOut.find((p) => p.id === mainRootId) ?? laidOut[0];
    let originX = width / 2 - rootPlace.slot * gapX;
    const minX = originX + Math.min(...laidOut.map((p) => p.slot)) * gapX;
    const maxX = originX + Math.max(...laidOut.map((p) => p.slot)) * gapX;
    if (minX < SIDE_PAD) originX += SIDE_PAD - minX;
    if (maxX > width - SIDE_PAD) originX -= maxX - (width - SIDE_PAD);
    if (maxSlot === 0) originX = width / 2;

    laidOut.forEach((p) => {
      const sim = simNodes.get(p.id);
      if (!sim) return;
      sim.x = originX + p.slot * gapX;
      sim.y = TOP_PAD + p.depth * gapY;
    });
  }

  function assignSlots(id, depth, children, placed, slots) {
    if (!id || placed.has(id)) return;
    placed.add(id);
    const ch = children.get(id) || { left: null, right: null };
    assignSlots(ch.left, depth + 1, children, placed, slots);
    const slot = slots.length ? Math.max(...slots.map((s) => s.slot)) + 1 : 0;
    slots.push({ id, slot, depth });
    assignSlots(ch.right, depth + 1, children, placed, slots);
  }

  function paint() {
    edgeLayer.selectAll("g.gv-edge").each(function (d) {
      const group = d3.select(this);
      group
        .select("line")
        .attr("x1", d.source.x)
        .attr("y1", d.source.y)
        .attr("x2", d.target.x)
        .attr("y2", d.target.y);
      group
        .select("text")
        .attr("x", (d.source.x + d.target.x) / 2)
        .attr("y", (d.source.y + d.target.y) / 2 - 6);
    });
    nodeLayer.selectAll("g.gv-node").attr("transform", (d) => `translate(${d.x},${d.y})`);
  }
}
