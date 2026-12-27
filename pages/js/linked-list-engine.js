// linked-list-engine.js
// Directed linked-list model built on GraphEngine. Reuses node/edge storage,
// selection, and pub/sub, then adds the linked-list rule: each node has at
// most one outgoing next pointer. Several nodes may still point at the same
// next node.

import { GraphEngine } from "./graph-engine.js";

export class LinkedListEngine extends GraphEngine {
  /**
   * @param {{nodes: Array, edges: Array}} initialData
   */
  constructor(initialData = { nodes: [], edges: [] }) {
    super(initialData, { directed: true });
    this._dropExtraOutgoingEdges();
  }

  /** Edge id of `source`'s current next pointer, or null. */
  outgoingEdgeId(sourceId, exceptEdgeId = null) {
    for (const edge of this.edges.values()) {
      if (edge.source === sourceId && edge.id !== exceptEdgeId) return edge.id;
    }
    return null;
  }

  getNextId(sourceId) {
    const edgeId = this.outgoingEdgeId(sourceId);
    return edgeId ? this.edges.get(edgeId).target : null;
  }

  /**
   * Add a directed next pointer. If `source` already points somewhere else,
   * that old next pointer is removed first.
   * @returns {{id: string, replacedEdgeId: string|null, replacedTarget: string|null}}
   */
  addEdge(edge) {
    if (!this.nodes.has(edge.source) || !this.nodes.has(edge.target)) {
      throw new Error("Both endpoints must exist before adding an edge");
    }

    const existingSame = this.findEdgeId(edge.source, edge.target);
    if (existingSame) {
      return { id: existingSame, replacedEdgeId: null, replacedTarget: null };
    }

    const replacedEdgeId = this.outgoingEdgeId(edge.source);
    const replacedTarget = replacedEdgeId
      ? this.edges.get(replacedEdgeId).target
      : null;
    if (replacedEdgeId) this.edges.delete(replacedEdgeId);

    const id = this._insertEdge({
      source: edge.source,
      target: edge.target,
      label: edge.label ?? "",
    });
    this._notify();
    return { id, replacedEdgeId, replacedTarget };
  }

  /**
   * Retarget an existing next pointer. The same out-degree rule as addEdge
   * applies to the (possibly new) source node.
   */
  updateEdge(id, patch) {
    const edge = this.edges.get(id);
    if (!edge) return null;

    const nextSource = patch.source ?? edge.source;
    const nextTarget = patch.target ?? edge.target;
    if (!this.nodes.has(nextSource) || !this.nodes.has(nextTarget)) {
      throw new Error("Both endpoints must exist before updating an edge");
    }

    const duplicateId = this.findEdgeId(nextSource, nextTarget);
    if (duplicateId && duplicateId !== id) {
      this.edges.delete(id);
      if (this.selection && this.selection.type === "edge" && this.selection.id === id) {
        this.selection = { type: "edge", id: duplicateId };
      }
      this._notify();
      return { id: duplicateId, replacedEdgeId: id, replacedTarget: edge.target };
    }

    const replacedEdgeId = this.outgoingEdgeId(nextSource, id);
    const replacedTarget = replacedEdgeId
      ? this.edges.get(replacedEdgeId).target
      : null;
    if (replacedEdgeId) this.edges.delete(replacedEdgeId);

    Object.assign(edge, patch, {
      source: nextSource,
      target: nextTarget,
    });
    this._notify();
    return { id, replacedEdgeId, replacedTarget };
  }

  _dropExtraOutgoingEdges() {
    const seen = new Set();
    for (const edge of [...this.edges.values()]) {
      if (seen.has(edge.source)) this.edges.delete(edge.id);
      else seen.add(edge.source);
    }
  }
}
