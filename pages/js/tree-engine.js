// tree-engine.js
// Directed tree model built on GraphEngine. Each node has at most one left
// child and one right child, and at most one parent. A pointer may not
// create a cycle.

import { GraphEngine } from "./graph-engine.js";

function normalizeSide(side) {
  const value = String(side ?? "").trim().toLowerCase();
  return value === "right" || value === "r" ? "right" : "left";
}

export class TreeEngine extends GraphEngine {
  /**
   * @param {{nodes: Array, edges: Array}} initialData
   */
  constructor(initialData = { nodes: [], edges: [] }) {
    super(initialData, { directed: true });
    this.viz.currentLeft = null;
    this.viz.currentRight = null;
    this._normalizeTree();
  }

  snapshot() {
    const snap = super.snapshot();
    snap.viz.currentLeft = this.viz.currentLeft ?? null;
    snap.viz.currentRight = this.viz.currentRight ?? null;
    return snap;
  }

  _insertEdge(edge) {
    const id = super._insertEdge(edge);
    const stored = this.edges.get(id);
    stored.side = normalizeSide(edge.side ?? edge.label);
    stored.label = stored.side === "right" ? "R" : "L";
    return id;
  }

  /** Edge id of `source`'s left or right child pointer, or null. */
  outgoingEdgeId(sourceId, side, exceptEdgeId = null) {
    const want = normalizeSide(side);
    for (const edge of this.edges.values()) {
      if (edge.source === sourceId && edge.side === want && edge.id !== exceptEdgeId) {
        return edge.id;
      }
    }
    return null;
  }

  getChildId(sourceId, side) {
    const edgeId = this.outgoingEdgeId(sourceId, side);
    return edgeId ? this.edges.get(edgeId).target : null;
  }

  parentEdgeId(targetId, exceptEdgeId = null) {
    for (const edge of this.edges.values()) {
      if (edge.target === targetId && edge.id !== exceptEdgeId) return edge.id;
    }
    return null;
  }

  getParentId(targetId) {
    const edgeId = this.parentEdgeId(targetId);
    return edgeId ? this.edges.get(edgeId).source : null;
  }

  /** True if `target` is `source`, or `source` already sits under `target`. */
  wouldCycle(sourceId, targetId, exceptEdgeId = null) {
    if (sourceId === targetId) return true;
    const seen = new Set();
    const stack = [targetId];
    while (stack.length) {
      const id = stack.pop();
      if (id === sourceId) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const edge of this.edges.values()) {
        if (edge.id === exceptEdgeId) continue;
        if (edge.source === id) stack.push(edge.target);
      }
    }
    return false;
  }

  /**
   * Add a left or right child pointer. Replaces an existing child on that
   * side, and reparents `target` if it already had a parent.
   * @returns {{id: string, replacedEdgeId: string|null, replacedTarget: string|null, reparentedFrom: string|null}}
   */
  addEdge(edge) {
    if (!this.nodes.has(edge.source) || !this.nodes.has(edge.target)) {
      throw new Error("Both endpoints must exist before adding an edge");
    }
    const side = normalizeSide(edge.side);
    if (this.wouldCycle(edge.source, edge.target)) {
      throw new Error("That pointer would create a cycle");
    }

    const existingSame = this.findChildEdgeId(edge.source, edge.target, side);
    if (existingSame) {
      return {
        id: existingSame,
        replacedEdgeId: null,
        replacedTarget: null,
        reparentedFrom: null,
      };
    }

    const replacedEdgeId = this.outgoingEdgeId(edge.source, side);
    const replacedTarget = replacedEdgeId
      ? this.edges.get(replacedEdgeId).target
      : null;
    if (replacedEdgeId) this.edges.delete(replacedEdgeId);

    const parentEdgeId = this.parentEdgeId(edge.target);
    const reparentedFrom = parentEdgeId
      ? this.edges.get(parentEdgeId).source
      : null;
    if (parentEdgeId) this.edges.delete(parentEdgeId);

    const id = this._insertEdge({
      source: edge.source,
      target: edge.target,
      side,
    });
    this._notify();
    return { id, replacedEdgeId, replacedTarget, reparentedFrom };
  }

  /**
   * Retarget an existing child pointer. The same left/right and parent rules
   * as addEdge apply.
   */
  updateEdge(id, patch) {
    const edge = this.edges.get(id);
    if (!edge) return null;

    const nextSource = patch.source ?? edge.source;
    const nextTarget = patch.target ?? edge.target;
    const nextSide = normalizeSide(patch.side ?? edge.side);
    if (!this.nodes.has(nextSource) || !this.nodes.has(nextTarget)) {
      throw new Error("Both endpoints must exist before updating an edge");
    }
    if (this.wouldCycle(nextSource, nextTarget, id)) {
      throw new Error("That pointer would create a cycle");
    }

    const duplicateId = this.findChildEdgeId(nextSource, nextTarget, nextSide);
    if (duplicateId && duplicateId !== id) {
      this.edges.delete(id);
      if (this.selection && this.selection.type === "edge" && this.selection.id === id) {
        this.selection = { type: "edge", id: duplicateId };
      }
      this._notify();
      return {
        id: duplicateId,
        replacedEdgeId: id,
        replacedTarget: edge.target,
        reparentedFrom: null,
      };
    }

    const replacedEdgeId = this.outgoingEdgeId(nextSource, nextSide, id);
    const replacedTarget = replacedEdgeId
      ? this.edges.get(replacedEdgeId).target
      : null;
    if (replacedEdgeId) this.edges.delete(replacedEdgeId);

    const parentEdgeId = this.parentEdgeId(nextTarget, id);
    const reparentedFrom = parentEdgeId
      ? this.edges.get(parentEdgeId).source
      : null;
    if (parentEdgeId) this.edges.delete(parentEdgeId);

    Object.assign(edge, patch, {
      source: nextSource,
      target: nextTarget,
      side: nextSide,
      label: nextSide === "right" ? "R" : "L",
    });
    this._notify();
    return { id, replacedEdgeId, replacedTarget, reparentedFrom };
  }

  findChildEdgeId(sourceId, targetId, side) {
    const want = normalizeSide(side);
    for (const edge of this.edges.values()) {
      if (edge.source === sourceId && edge.target === targetId && edge.side === want) {
        return edge.id;
      }
    }
    return null;
  }

  replace(data = {}) {
    if (data.directed !== undefined) this.directed = !!data.directed;
    if (data.showWeights !== undefined) this.showWeights = !!data.showWeights;
    this.nodes = new Map();
    this.edges = new Map();
    this.selection = null;
    this._nodeSeq = 0;
    this._edgeSeq = 0;
    (data.nodes || []).forEach((n) => this._insertNode(n));
    (data.edges || []).forEach((e) => this._insertEdge(e));
    this._normalizeTree();
    this._notify();
  }

  _normalizeTree() {
    const usedSide = new Set();
    const usedChild = new Set();
    for (const edge of [...this.edges.values()]) {
      edge.side = normalizeSide(edge.side ?? edge.label);
      edge.label = edge.side === "right" ? "R" : "L";
      const sideKey = `${edge.source}\0${edge.side}`;
      if (
        usedSide.has(sideKey) ||
        usedChild.has(edge.target) ||
        edge.source === edge.target ||
        !this.nodes.has(edge.source) ||
        !this.nodes.has(edge.target)
      ) {
        this.edges.delete(edge.id);
        continue;
      }
      usedSide.add(sideKey);
      usedChild.add(edge.target);
    }
  }
}
