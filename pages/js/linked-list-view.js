// linked-list-view.js
// Interactive directed linked-list canvas. Toolbar, modal, and drawing
// follow the graph sandbox; edge picking enforces a single next pointer.

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7/+esm";
import { openPromptModal } from "./graph-view.js";

let linkedListViewSeq = 0;

/**
 * @param {import("./linked-list-engine.js").LinkedListEngine} engine
 * @param {HTMLElement} container
 * @param {{width?: number, height?: number, showToolbar?: boolean, layout?: "force" | "chain"}} options
 */
export function mountLinkedListView(engine, container, options = {}) {
  const width = options.width ?? 760;
  const height = options.height ?? 460;
  const showToolbar = options.showToolbar ?? true;
  const chainLayout = options.layout === "chain";

  container.innerHTML = "";
  container.classList.add("gv-root");

  let edgePickMode = null; // "add" | "update" | null
  let pendingEdgeSource = null;
  let updatingEdgeId = null;
  let addEdgeBtn = null;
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

    addEdgeBtn = mkButton("Edge", "Add Edge", () => {
      toggleEdgePickMode("add");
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
        [addNodeBtn, addEdgeBtn]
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
    if (addEdgeBtn) addEdgeBtn.classList.toggle("gv-btn-active", edgePickMode === "add");
    if (updateEdgeBtn) {
      updateEdgeBtn.classList.toggle("gv-btn-active", edgePickMode === "update");
    }
  }

  function nodeLabel(id) {
    return engine.nodes.get(id)?.label ?? id;
  }

  function updateStatus() {
    if (!statusEl) return;
    if (!edgePickMode) {
      statusEl.textContent = "";
      return;
    }
    const action = edgePickMode === "update" ? "Update Edge" : "Add Edge";
    if (!pendingEdgeSource) {
      statusEl.textContent = `${action}: click the first node`;
    } else {
      statusEl.textContent = `${action}: click the next node (from ${nodeLabel(pendingEdgeSource)})`;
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

  function describeReplace(result, sourceId, targetId) {
    if (!result?.replacedEdgeId) return;
    flash(
      `${nodeLabel(sourceId)} now points to ${nodeLabel(targetId)}; the previous next pointer was removed.`
    );
  }

  const canvasWrap = document.createElement("div");
  canvasWrap.className = "gv-canvas";
  container.appendChild(canvasWrap);

  const svg = d3
    .select(canvasWrap)
    .append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("class", "gv-svg");

  const markerId = `ll-arrow-${++linkedListViewSeq}`;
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

  const simulation = d3
    .forceSimulation()
    .force("charge", d3.forceManyBody().strength(-220))
    .force("center", d3.forceCenter(width / 2, height / 2))
    .force(
      "collide",
      d3.forceCollide().radius((d) => 16 + Math.min((d.degree || 0) * 2, 12))
    )
    .force(
      "link",
      d3
        .forceLink()
        .id((d) => d.id)
        .distance(120)
        .strength(0.4)
    )
    .on("tick", ticked);
  if (chainLayout) simulation.stop();

  engine.subscribe(render);

  function render(snapshot) {
    const liveIds = new Set(snapshot.nodes.map((n) => n.id));
    for (const id of [...simNodes.keys()]) {
      if (!liveIds.has(id)) simNodes.delete(id);
    }
    const degreeById = new Map(snapshot.nodes.map((n) => [n.id, 0]));
    snapshot.edges.forEach((e) => {
      degreeById.set(e.source, (degreeById.get(e.source) || 0) + 1);
      degreeById.set(e.target, (degreeById.get(e.target) || 0) + 1);
    });

    snapshot.nodes.forEach((n, i) => {
      const degree = degreeById.get(n.id) || 0;
      if (simNodes.has(n.id)) {
        Object.assign(simNodes.get(n.id), { label: n.label, degree });
      } else {
        const angle = (i / Math.max(1, snapshot.nodes.length)) * 2 * Math.PI;
        simNodes.set(n.id, {
          id: n.id,
          label: n.label,
          degree,
          x: n.x ?? width / 2 + 80 * Math.cos(angle) + (Math.random() - 0.5) * 20,
          y: n.y ?? height / 2 + 80 * Math.sin(angle) + (Math.random() - 0.5) * 20,
        });
      }
    });

    if (chainLayout) placeChain(snapshot);

    simLinks = snapshot.edges
      .map((e) => ({
        id: e.id,
        source: simNodes.get(e.source),
        target: simNodes.get(e.target),
      }))
      .filter((e) => e.source && e.target);

    drawEdges(snapshot);
    drawNodes(snapshot);

    const structureKey =
      snapshot.nodes.map((n) => n.id).join("\0") +
      "|" +
      snapshot.edges.map((e) => `${e.id}:${e.source}->${e.target}`).join("\0");
    if (structureKey !== lastStructureKey) {
      lastStructureKey = structureKey;
      if (chainLayout) {
        ticked();
      } else {
        simulation.nodes([...simNodes.values()]);
        simulation.force("link").links(simLinks);
        simulation.alpha(0.5).restart();
      }
    } else if (chainLayout) {
      ticked();
    }

    updateStatus();
  }

  function drawEdges(snapshot) {
    const sel = edgeLayer.selectAll("g.gv-edge").data(simLinks, (d) => d.id);
    sel.exit().remove();

    const enter = sel.enter().append("g").attr("class", "gv-edge");
    enter.append("line").attr("class", "gv-edge-line");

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
  }

  function drawNodes(snapshot) {
    const sel = nodeLayer.selectAll("g.gv-node").data([...simNodes.values()], (d) => d.id);
    sel.exit().remove();

    const currentNode = snapshot.viz?.currentNode ?? null;
    const currentNeighbor = snapshot.viz?.currentNeighbor ?? null;
    const enter = sel.enter().append("g").attr("class", "gv-node");
    if (!chainLayout) enter.call(drag(simulation));
    enter.append("circle").attr("r", 20);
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
      else if (currentNeighbor != null && d.id === currentNeighbor) cls += " gv-neighbour";
      else if (isSelected(snapshot, "node", d.id)) cls += " gv-selected";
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
    pendingEdgeSource = null;

    if (edgePickMode === "add") {
      if (engine.hasEdge(source, target)) {
        flash("That next pointer already exists.");
        return;
      }
      const result = engine.addEdge({ source, target });
      clearEdgePickMode();
      describeReplace(result, source, target);
      return;
    }

    if (edgePickMode === "update" && updatingEdgeId) {
      const current = engine.edges.get(updatingEdgeId);
      if (current && current.source === source && current.target === target) {
        clearEdgePickMode();
        return;
      }
      const result = engine.updateEdge(updatingEdgeId, { source, target });
      clearEdgePickMode();
      describeReplace(result, source, target);
    }
  }

  function isSelected(snapshot, type, id) {
    return snapshot.selection && snapshot.selection.type === type && snapshot.selection.id === id;
  }

  function placeChain(snapshot) {
    const count = snapshot.nodes.length;
    if (!count) return;
    const padX = 36;
    const padY = 52;
    const cols = Math.max(1, Math.min(count, Math.floor((width - padX * 2) / 72) + 1));
    const rows = Math.ceil(count / cols);
    const gapX = cols === 1 ? 0 : (width - padX * 2) / (cols - 1);
    const gapY = rows === 1 ? 0 : Math.min(96, (height - padY * 2) / Math.max(1, rows - 1));
    snapshot.nodes.forEach((node, i) => {
      const sim = simNodes.get(node.id);
      if (!sim) return;
      const col = i % cols;
      const row = Math.floor(i / cols);
      sim.x = cols === 1 ? width / 2 : padX + col * gapX;
      sim.y = rows === 1 ? height / 2 : padY + row * gapY;
      sim.fx = null;
      sim.fy = null;
    });
  }

  function ticked() {
    const pad = 16;
    edgeLayer
      .selectAll("g.gv-edge")
      .select("line")
      .attr("x1", (d) => Math.max(0, Math.min(width, d.source.x)))
      .attr("y1", (d) => Math.max(0, Math.min(height, d.source.y)))
      .attr("x2", (d) => Math.max(0, Math.min(width, d.target.x)))
      .attr("y2", (d) => Math.max(0, Math.min(height, d.target.y)));
    nodeLayer.selectAll("g.gv-node").attr("transform", (d) => {
      d.x = Math.max(pad, Math.min(width - pad, d.x));
      d.y = Math.max(pad, Math.min(height - pad, d.y));
      return `translate(${d.x},${d.y})`;
    });
  }

  function drag(sim) {
    function dragstarted(event, d) {
      if (!event.active) sim.alphaTarget(0.3).restart();
      d.fx = d.x;
      d.fy = d.y;
    }
    function dragged(event, d) {
      d.fx = event.x;
      d.fy = event.y;
    }
    function dragended(event, d) {
      if (!event.active) sim.alphaTarget(0);
      d.fx = null;
      d.fy = null;
    }
    return d3.drag().on("start", dragstarted).on("drag", dragged).on("end", dragended);
  }
}
