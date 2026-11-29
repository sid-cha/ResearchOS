/**
 * EXP-005: Supply chain and ownership relationship graph
 * Source-cited supplier/customer, shipping routes, subsidiary links with validity windows and legal rights
 * Separate documented vs inferred edges
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const copy = value => structuredClone(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const plain = (value, max = 200) => typeof value === 'string' ? value.slice(0, max * 4).replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : null;
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value ? value : null;
const instant = value => typeof value === 'string' && !Number.isNaN(Date.parse(value)) && value.length < 40 ? value : null;
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

const EDGE_TYPES = Object.freeze({
  SUPPLIER: 'SUPPLIER',
  CUSTOMER: 'CUSTOMER',
  SUBSIDIARY: 'SUBSIDIARY',
  SHIPPING_ROUTE: 'SHIPPING_ROUTE',
  JOINT_VENTURE: 'JOINT_VENTURE'
});

const EDGE_EVIDENCE = Object.freeze({
  DOCUMENTED: 'DOCUMENTED',
  INFERRED: 'INFERRED'
});

const NODE_TYPES = Object.freeze({
  COMPANY: 'COMPANY',
  FACILITY: 'FACILITY',
  PORT: 'PORT',
  JURISDICTION: 'JURISDICTION',
  COMMODITY: 'COMMODITY'
});

const NODE_ID = /^[A-Za-z][A-Za-z0-9._-]{1,63}$/;
const EDGE_ID = /^[A-Za-z][A-Za-z0-9._-]{1,63}$/;
const CITATION_ID = /^[A-Za-z0-9_.:/-]{1,160}$/;

function validateNode(node) {
  if (!object(node)) throw fail('Node must be an object');
  const id = node.id;
  if (!id || !NODE_ID.test(id)) throw fail('Node requires valid id');
  const type = plain(node.type, 20);
  if (!type || !Object.values(NODE_TYPES).includes(type)) throw fail('Node requires valid type');
  const name = plain(node.name, 120);
  if (!name) throw fail('Node requires name');
  const identifiers = node.identifiers || {};
  if (!object(identifiers)) throw fail('Node identifiers must be an object');
  const location = node.location;
  if (location !== undefined && location !== null) {
    if (!object(location) || !finite(location.latitude) || !finite(location.longitude) ||
        location.latitude < -90 || location.latitude > 90 || location.longitude < -180 || location.longitude > 180) {
      throw fail('Node location must have valid latitude/longitude');
    }
  }
  const metadata = node.metadata || {};
  if (!object(metadata)) throw fail('Node metadata must be an object');
  return {id, type, name, identifiers, location, metadata};
}

function validateValidityWindow(window) {
  if (!object(window)) throw fail('Validity window must be an object');
  const effective = day(window.effective);
  if (!effective) throw fail('Validity window requires effective date');
  const end = window.end ? day(window.end) : null;
  if (end && end < effective) throw fail('Validity window end must be on or after effective date');
  return {effective, end};
}

function validateLegalRights(rights) {
  if (!object(rights)) throw fail('Legal rights must be an object');
  const ownership = boundedNumber(rights.ownership, 0, 100);
  const control = boundedNumber(rights.control, 0, 100);
  const voting = boundedNumber(rights.voting, 0, 100);
  const contractual = plain(rights.contractual, 500);
  return {ownership, control, voting, contractual};
}

function validateSourceCitation(citation) {
  if (!citation || !CITATION_ID.test(citation)) throw fail('Source citation required and must match citation format');
  return citation;
}

function validateEdge(edge, nodes) {
  if (!object(edge)) throw fail('Edge must be an object');
  const id = edge.id;
  if (!id || !EDGE_ID.test(id)) throw fail('Edge requires valid id');
  const type = plain(edge.type, 20);
  if (!type || !Object.values(EDGE_TYPES).includes(type)) throw fail('Edge requires valid type');
  const from = edge.from;
  const to = edge.to;
  if (!from || !nodes.has(from)) throw fail('Edge from node must exist');
  if (!to || !nodes.has(to)) throw fail('Edge to node must exist');
  if (from === to) throw fail('Edge cannot connect node to itself');
  const evidence = plain(edge.evidence, 20);
  if (!evidence || !Object.values(EDGE_EVIDENCE).includes(evidence)) throw fail('Edge requires documented or inferred evidence flag');
  const validityWindow = edge.validityWindow ? validateValidityWindow(edge.validityWindow) : {effective: null, end: null};
  const legalRights = edge.legalRights ? validateLegalRights(edge.legalRights) : {ownership: null, control: null, voting: null, contractual: null};
  let sourceCitation = null;
  if (evidence === EDGE_EVIDENCE.DOCUMENTED) {
    sourceCitation = validateSourceCitation(edge.sourceCitation);
  } else if (edge.sourceCitation !== undefined) {
    throw fail('Inferred edges must not have source citation');
  }
  const properties = edge.properties || {};
  if (!object(properties)) throw fail('Edge properties must be an object');
  const confidence = boundedNumber(edge.confidence, 0, 1);
  return {id, type, from, to, evidence, validityWindow, legalRights, sourceCitation, properties, confidence};
}

function validateGraph(graph) {
  if (!object(graph)) throw fail('Graph must be an object');
  const nodes = new Map();
  for (const node of graph.nodes || []) {
    const validated = validateNode(node);
    if (nodes.has(validated.id)) throw fail('Duplicate node id: ' + validated.id);
    nodes.set(validated.id, validated);
  }
  const edges = [];
  const edgeIds = new Set();
  for (const edge of graph.edges || []) {
    const validated = validateEdge(edge, nodes);
    if (edgeIds.has(validated.id)) throw fail('Duplicate edge id: ' + validated.id);
    edgeIds.add(validated.id);
    edges.push(validated);
  }
  return {nodes, edges};
}

function createSupplyChainGraph({filename, now = () => new Date(), maxNodes = 5000, maxEdges = 20000} = {}) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename)) throw new TypeError('Absolute local graph file required');
  let serial = Promise.resolve();
  const work = fn => { const t = serial.then(fn); serial = t.catch(() => {}); return t; };

  async function read() {
    let x;
    try { x = JSON.parse(await fs.readFile(filename, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return {version: 1, revision: 0, nodes: [], edges: []}; throw fail('Local supply chain graph unreadable', 409); }
    if (x?.version !== 1 || !Number.isSafeInteger(x.revision) || x.revision < 0 ||
        !Array.isArray(x.nodes) || x.nodes.length > maxNodes ||
        !Array.isArray(x.edges) || x.edges.length > maxEdges) {
      throw fail('Local supply chain graph schema or capacity mismatch', 409);
    }
    return x;
  }

  async function listNodes({type, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let nodes = db.nodes;
      if (type) nodes = nodes.filter(n => n.type === type);
      nodes = nodes.sort((a, b) => a.id.localeCompare(b.id));
      const start = cursor ? nodes.findIndex(n => n.id === cursor) + 1 : 0;
      const page = nodes.slice(start, start + limit);
      return {nodes: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: nodes.length};
    });
  }

  async function listEdges({type, evidence, from, to, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let edges = db.edges;
      if (type) edges = edges.filter(e => e.type === type);
      if (evidence) edges = edges.filter(e => e.evidence === evidence);
      if (from) edges = edges.filter(e => e.from === from);
      if (to) edges = edges.filter(e => e.to === to);
      edges = edges.sort((a, b) => a.id.localeCompare(b.id));
      const start = cursor ? edges.findIndex(e => e.id === cursor) + 1 : 0;
      const page = edges.slice(start, start + limit);
      return {edges: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: edges.length};
    });
  }

  async function addNode(input) {
    const node = validateNode(input);
    return work(async () => {
      const db = await read();
      if (db.nodes.length >= maxNodes) throw fail('Node registry capacity reached', 409);
      if (db.nodes.some(n => n.id === node.id)) return {status: 'ALREADY_EXISTS', id: node.id, revision: db.revision};
      const item = {id: node.id, createdAt: now().toISOString(), evidenceHash: sha(node), ...node};
      db.nodes.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addEdge(input) {
    const db = await read();
    const nodes = new Map(db.nodes.map(n => [n.id, n]));
    const edge = validateEdge(input, nodes);
    return work(async () => {
      const currentDb = await read();
      if (currentDb.edges.length >= maxEdges) throw fail('Edge registry capacity reached', 409);
      if (currentDb.edges.some(e => e.id === edge.id)) return {status: 'ALREADY_EXISTS', id: edge.id, revision: currentDb.revision};
      const item = {id: edge.id, createdAt: now().toISOString(), evidenceHash: sha(edge), ...edge};
      currentDb.edges.push(item);
      currentDb.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(currentDb), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: currentDb.revision};
    });
  }

  async function getNode(id) {
    return work(async () => {
      const db = await read();
      const node = db.nodes.find(n => n.id === id);
      if (!node) throw fail('Node not found', 404);
      return copy(node);
    });
  }

  async function getEdge(id) {
    return work(async () => {
      const db = await read();
      const edge = db.edges.find(e => e.id === id);
      if (!edge) throw fail('Edge not found', 404);
      return copy(edge);
    });
  }

  async function getSubgraph({from, to, maxDepth = 3, edgeTypes, evidence} = {}) {
    return work(async () => {
      const db = await read();
      const nodes = new Map(db.nodes.map(n => [n.id, n]));
      const edges = db.edges.filter(e => {
        if (edgeTypes && !edgeTypes.includes(e.type)) return false;
        if (evidence && e.evidence !== evidence) return false;
        return true;
      });
      const adj = new Map();
      for (const edge of edges) {
        if (!adj.has(edge.from)) adj.set(edge.from, []);
        adj.get(edge.from).push(edge);
      }
      const visited = new Set();
      const resultNodes = new Map();
      const resultEdges = [];
      const queue = [{id: from, depth: 0}];
      while (queue.length > 0) {
        const {id, depth} = queue.shift();
        if (visited.has(id) || depth > maxDepth) continue;
        visited.add(id);
        const node = nodes.get(id);
        if (node) resultNodes.set(id, node);
        if (id === to) continue;
        const outgoing = adj.get(id) || [];
        for (const edge of outgoing) {
          resultEdges.push(edge);
          if (!visited.has(edge.to)) queue.push({id: edge.to, depth: depth + 1});
        }
      }
      return {nodes: [...resultNodes.values()].map(copy), edges: resultEdges.map(copy)};
    });
  }

  async function findPaths({from, to, maxDepth = 5, edgeTypes, evidence} = {}) {
    return work(async () => {
      const db = await read();
      const nodes = new Map(db.nodes.map(n => [n.id, n]));
      const edges = db.edges.filter(e => {
        if (edgeTypes && !edgeTypes.includes(e.type)) return false;
        if (evidence && e.evidence !== evidence) return false;
        return true;
      });
      const adj = new Map();
      for (const edge of edges) {
        if (!adj.has(edge.from)) adj.set(edge.from, []);
        adj.get(edge.from).push(edge);
      }
      const paths = [];
      const stack = [{path: [], node: from, depth: 0}];
      while (stack.length > 0) {
        const {path, node, depth} = stack.pop();
        if (depth > maxDepth) continue;
        if (node === to) {
          paths.push({nodes: [...path, node], edges: path.slice(1).map((n, i) => {
            const edge = edges.find(e => e.from === path[i] && e.to === n);
            return edge;
          }).filter(Boolean)});
          continue;
        }
        const outgoing = adj.get(node) || [];
        for (const edge of outgoing) {
          if (path.includes(edge.to)) continue;
          stack.push({path: [...path, node], node: edge.to, depth: depth + 1});
        }
      }
      return paths.slice(0, 100).map(p => ({nodes: p.nodes.map(copy), edges: p.edges.map(copy)}));
    });
  }

  async function getUpstreamSuppliers(nodeId, {maxDepth = 3, evidence} = {}) {
    return work(async () => {
      const db = await read();
      const edges = db.edges.filter(e => e.type === EDGE_TYPES.SUPPLIER && (!evidence || e.evidence === evidence));
      const adj = new Map();
      for (const edge of edges) {
        if (!adj.has(edge.to)) adj.set(edge.to, []);
        adj.get(edge.to).push(edge);
      }
      const visited = new Set();
      const result = [];
      const queue = [{id: nodeId, depth: 0}];
      while (queue.length > 0) {
        const {id, depth} = queue.shift();
        if (visited.has(id) || depth >= maxDepth) continue;
        visited.add(id);
        const incoming = adj.get(id) || [];
        for (const edge of incoming) {
          result.push(edge);
          if (!visited.has(edge.from)) queue.push({id: edge.from, depth: depth + 1});
        }
      }
      return result.map(copy);
    });
  }

  async function getDownstreamCustomers(nodeId, {maxDepth = 3, evidence} = {}) {
    return work(async () => {
      const db = await read();
      const edges = db.edges.filter(e => e.type === EDGE_TYPES.CUSTOMER && (!evidence || e.evidence === evidence));
      const adj = new Map();
      for (const edge of edges) {
        if (!adj.has(edge.from)) adj.set(edge.from, []);
        adj.get(edge.from).push(edge);
      }
      const visited = new Set();
      const result = [];
      const queue = [{id: nodeId, depth: 0}];
      while (queue.length > 0) {
        const {id, depth} = queue.shift();
        if (visited.has(id) || depth >= maxDepth) continue;
        visited.add(id);
        const outgoing = adj.get(id) || [];
        for (const edge of outgoing) {
          result.push(edge);
          if (!visited.has(edge.to)) queue.push({id: edge.to, depth: depth + 1});
        }
      }
      return result.map(copy);
    });
  }

  async function getSubsidiaries(parentId, {maxDepth = 3, evidence} = {}) {
    return work(async () => {
      const db = await read();
      const edges = db.edges.filter(e => e.type === EDGE_TYPES.SUBSIDIARY && (!evidence || e.evidence === evidence));
      const adj = new Map();
      for (const edge of edges) {
        if (!adj.has(edge.from)) adj.set(edge.from, []);
        adj.get(edge.from).push(edge);
      }
      const visited = new Set();
      const result = [];
      const queue = [{id: parentId, depth: 0}];
      while (queue.length > 0) {
        const {id, depth} = queue.shift();
        if (visited.has(id) || depth >= maxDepth) continue;
        visited.add(id);
        const outgoing = adj.get(id) || [];
        for (const edge of outgoing) {
          result.push(edge);
          if (!visited.has(edge.to)) queue.push({id: edge.to, depth: depth + 1});
        }
      }
      return result.map(copy);
    });
  }

  async function getShippingRoutes({from, to, evidence} = {}) {
    return work(async () => {
      const db = await read();
      let edges = db.edges.filter(e => e.type === EDGE_TYPES.SHIPPING_ROUTE);
      if (from) edges = edges.filter(e => e.from === from);
      if (to) edges = edges.filter(e => e.to === to);
      if (evidence) edges = edges.filter(e => e.evidence === evidence);
      return edges.map(copy);
    });
  }

  async function getJointVentures(nodeId, {evidence} = {}) {
    return work(async () => {
      const db = await read();
      let edges = db.edges.filter(e => e.type === EDGE_TYPES.JOINT_VENTURE && (e.from === nodeId || e.to === nodeId));
      if (evidence) edges = edges.filter(e => e.evidence === evidence);
      return edges.map(copy);
    });
  }

  async function getEdgesAtDate(nodeId, date, {direction = 'both'} = {}) {
    const targetDate = day(date);
    if (!targetDate) throw fail('Valid date required');
    return work(async () => {
      const db = await read();
      let edges = db.edges.filter(e => {
        const valid = e.validityWindow;
        if (!valid.effective) return false;
        if (valid.effective > targetDate) return false;
        if (valid.end && valid.end < targetDate) return false;
        return true;
      });
      if (direction === 'incoming') edges = edges.filter(e => e.to === nodeId);
      else if (direction === 'outgoing') edges = edges.filter(e => e.from === nodeId);
      else edges = edges.filter(e => e.from === nodeId || e.to === nodeId);
      return edges.map(copy);
    });
  }

  async function getDocumentedEdges() {
    return work(async () => {
      const db = await read();
      return db.edges.filter(e => e.evidence === EDGE_EVIDENCE.DOCUMENTED).map(copy);
    });
  }

  async function getInferredEdges() {
    return work(async () => {
      const db = await read();
      return db.edges.filter(e => e.evidence === EDGE_EVIDENCE.INFERRED).map(copy);
    });
  }

  async function getGraphStats() {
    return work(async () => {
      const db = await read();
      const byType = {};
      const byEvidence = {DOCUMENTED: 0, INFERRED: 0};
      for (const edge of db.edges) {
        byType[edge.type] = (byType[edge.type] || 0) + 1;
        byEvidence[edge.evidence]++;
      }
      return {nodes: db.nodes.length, edges: db.edges.length, byType, byEvidence, revision: db.revision};
    });
  }

  return {
    listNodes,
    listEdges,
    addNode,
    addEdge,
    getNode,
    getEdge,
    getSubgraph,
    findPaths,
    getUpstreamSuppliers,
    getDownstreamCustomers,
    getSubsidiaries,
    getShippingRoutes,
    getJointVentures,
    getEdgesAtDate,
    getDocumentedEdges,
    getInferredEdges,
    getGraphStats
  };
}

export {
  EDGE_TYPES,
  EDGE_EVIDENCE,
  NODE_TYPES,
  createSupplyChainGraph,
  validateNode,
  validateEdge,
  validateGraph,
  validateValidityWindow,
  validateLegalRights,
  validateSourceCitation
};