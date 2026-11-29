import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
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
} from '../lib/supply-chain-graph.mjs';

const NOW = Date.parse('2026-11-12T18:00:00Z');
const iso = value => new Date(value).toISOString();

const TEST_COMPANY = {
  id: 'company-1',
  type: NODE_TYPES.COMPANY,
  name: 'Test Corp',
  identifiers: {cik: '0001234567', lei: '12345678901234567890'},
  location: {latitude: 37.7, longitude: -122.2},
  metadata: {sector: 'MANUFACTURING'}
};

const TEST_SUPPLIER = {
  id: 'company-2',
  type: NODE_TYPES.COMPANY,
  name: 'Supplier Inc',
  identifiers: {cik: '0007654321'},
  location: {latitude: 38.0, longitude: -121.5},
  metadata: {sector: 'MANUFACTURING'}
};

const TEST_FACILITY = {
  id: 'facility-1',
  type: NODE_TYPES.FACILITY,
  name: 'Main Plant',
  identifiers: {epaRegistryId: '110000123456'},
  location: {latitude: 37.7, longitude: -122.2},
  metadata: {parentCompany: 'company-1'}
};

const TEST_PORT = {
  id: 'port-1',
  type: NODE_TYPES.PORT,
  name: 'Port of Oakland',
  identifiers: {unLocode: 'USOAK'},
  location: {latitude: 37.8, longitude: -122.3},
  metadata: {}
};

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'supply-chain-graph-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const filename = join(directory, 'graph.json');
  return {filename, now: () => new Date(NOW)};
}

test('validateNode accepts valid company', () => {
  const result = validateNode(TEST_COMPANY);
  assert.equal(result.id, 'company-1');
  assert.equal(result.type, NODE_TYPES.COMPANY);
  assert.equal(result.name, 'Test Corp');
});

test('validateNode accepts valid facility', () => {
  const result = validateNode(TEST_FACILITY);
  assert.equal(result.id, 'facility-1');
  assert.equal(result.type, NODE_TYPES.FACILITY);
});

test('validateNode rejects invalid id', () => {
  assert.throws(() => validateNode({...TEST_COMPANY, id: '123-invalid'}), {message: /valid id/});
});

test('validateNode rejects invalid type', () => {
  assert.throws(() => validateNode({...TEST_COMPANY, type: 'INVALID'}), {message: /valid type/});
});

test('validateNode rejects missing name', () => {
  assert.throws(() => validateNode({...TEST_COMPANY, name: ''}), {message: /requires name/});
});

test('validateNode rejects invalid location', () => {
  assert.throws(() => validateNode({...TEST_COMPANY, location: {latitude: 100, longitude: -122.2}}), {message: /valid latitude/});
});

test('validateValidityWindow accepts valid window', () => {
  const result = validateValidityWindow({effective: '2026-01-01', end: '2026-12-31'});
  assert.equal(result.effective, '2026-01-01');
  assert.equal(result.end, '2026-12-31');
});

test('validateValidityWindow accepts window without end', () => {
  const result = validateValidityWindow({effective: '2026-01-01'});
  assert.equal(result.effective, '2026-01-01');
  assert.equal(result.end, null);
});

test('validateValidityWindow rejects end before effective', () => {
  assert.throws(() => validateValidityWindow({effective: '2026-12-31', end: '2026-01-01'}), {message: /end must be on or after/});
});

test('validateLegalRights accepts valid rights', () => {
  const result = validateLegalRights({ownership: 100, control: 100, voting: 100, contractual: 'Full ownership'});
  assert.equal(result.ownership, 100);
  assert.equal(result.control, 100);
  assert.equal(result.voting, 100);
});

test('validateLegalRights clamps values to 0-100', () => {
  const result = validateLegalRights({ownership: 150, control: -10, voting: 50, contractual: 'test'});
  assert.equal(result.ownership, null);
  assert.equal(result.control, null);
  assert.equal(result.voting, 50);
});

test('validateSourceCitation accepts valid citation', () => {
  const result = validateSourceCitation('SEC_FILING:0001234567-26-000001:exhibit-10.1');
  assert.equal(result, 'SEC_FILING:0001234567-26-000001:exhibit-10.1');
});

test('validateSourceCitation rejects invalid format', () => {
  assert.throws(() => validateSourceCitation('invalid citation!'), {message: /citation format/});
});

test('validateEdge accepts documented supplier edge', () => {
  const nodes = new Map([[TEST_COMPANY.id, TEST_COMPANY], [TEST_SUPPLIER.id, TEST_SUPPLIER]]);
  const edge = {
    id: 'edge-1',
    type: EDGE_TYPES.SUPPLIER,
    from: TEST_SUPPLIER.id,
    to: TEST_COMPANY.id,
    evidence: EDGE_EVIDENCE.DOCUMENTED,
    validityWindow: {effective: '2026-01-01', end: '2026-12-31'},
    legalRights: {ownership: 0, control: 0, voting: 0, contractual: 'Supply agreement'},
    sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1',
    properties: {commodity: 'steel', volume: 10000},
    confidence: 0.9
  };
  const result = validateEdge(edge, nodes);
  assert.equal(result.id, 'edge-1');
  assert.equal(result.type, EDGE_TYPES.SUPPLIER);
  assert.equal(result.evidence, EDGE_EVIDENCE.DOCUMENTED);
  assert.ok(result.sourceCitation);
});

test('validateEdge accepts inferred customer edge', () => {
  const nodes = new Map([[TEST_COMPANY.id, TEST_COMPANY], [TEST_SUPPLIER.id, TEST_SUPPLIER]]);
  const edge = {
    id: 'edge-2',
    type: EDGE_TYPES.CUSTOMER,
    from: TEST_COMPANY.id,
    to: TEST_SUPPLIER.id,
    evidence: EDGE_EVIDENCE.INFERRED,
    validityWindow: {effective: '2026-01-01'},
    legalRights: {ownership: null, control: null, voting: null, contractual: null},
    properties: {commodity: 'widgets'},
    confidence: 0.6
  };
  const result = validateEdge(edge, nodes);
  assert.equal(result.evidence, EDGE_EVIDENCE.INFERRED);
  assert.equal(result.sourceCitation, null);
});

test('validateEdge rejects inferred edge with source citation', () => {
  const nodes = new Map([[TEST_COMPANY.id, TEST_COMPANY], [TEST_SUPPLIER.id, TEST_SUPPLIER]]);
  const edge = {
    id: 'edge-3',
    type: EDGE_TYPES.SUPPLIER,
    from: TEST_SUPPLIER.id,
    to: TEST_COMPANY.id,
    evidence: EDGE_EVIDENCE.INFERRED,
    sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'
  };
  assert.throws(() => validateEdge(edge, nodes), {message: /Inferred edges must not have source citation/});
});

test('validateEdge rejects self-loop', () => {
  const nodes = new Map([[TEST_COMPANY.id, TEST_COMPANY]]);
  const edge = {
    id: 'edge-4',
    type: EDGE_TYPES.SUPPLIER,
    from: TEST_COMPANY.id,
    to: TEST_COMPANY.id,
    evidence: EDGE_EVIDENCE.DOCUMENTED,
    sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'
  };
  assert.throws(() => validateEdge(edge, nodes), {message: /cannot connect node to itself/});
});

test('validateEdge rejects missing from node', () => {
  const nodes = new Map([[TEST_COMPANY.id, TEST_COMPANY]]);
  const edge = {
    id: 'edge-5',
    type: EDGE_TYPES.SUPPLIER,
    from: 'missing-node',
    to: TEST_COMPANY.id,
    evidence: EDGE_EVIDENCE.DOCUMENTED,
    sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'
  };
  assert.throws(() => validateEdge(edge, nodes), {message: /from node must exist/});
});

test('validateGraph accepts valid graph', () => {
  const graph = {
    nodes: [TEST_COMPANY, TEST_SUPPLIER, TEST_FACILITY],
    edges: [
      {id: 'edge-1', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'},
      {id: 'edge-2', type: EDGE_TYPES.SUBSIDIARY, from: TEST_COMPANY.id, to: TEST_FACILITY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000002:exhibit-10.2'}
    ]
  };
  const result = validateGraph(graph);
  assert.equal(result.nodes.size, 3);
  assert.equal(result.edges.length, 2);
});

test('validateGraph rejects duplicate node id', () => {
  const graph = {nodes: [TEST_COMPANY, {...TEST_COMPANY, name: 'Other'}], edges: []};
  assert.throws(() => validateGraph(graph), {message: /Duplicate node id/});
});

test('validateGraph rejects duplicate edge id', () => {
  const graph = {
    nodes: [TEST_COMPANY, TEST_SUPPLIER],
    edges: [
      {id: 'edge-1', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'},
      {id: 'edge-1', type: EDGE_TYPES.CUSTOMER, from: TEST_COMPANY.id, to: TEST_SUPPLIER.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'}
    ]
  };
  assert.throws(() => validateGraph(graph), {message: /Duplicate edge id/});
});

test('createSupplyChainGraph records and retrieves nodes', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  const added = await graph.addNode(TEST_COMPANY);
  assert.equal(added.status, 'RECORDED');
  const listed = await graph.listNodes();
  assert.equal(listed.total, 1);
  assert.equal(listed.nodes[0].id, 'company-1');
});

test('createSupplyChainGraph records and retrieves edges', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  const edge = {
    id: 'edge-1',
    type: EDGE_TYPES.SUPPLIER,
    from: TEST_SUPPLIER.id,
    to: TEST_COMPANY.id,
    evidence: EDGE_EVIDENCE.DOCUMENTED,
    sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'
  };
  const added = await graph.addEdge(edge);
  assert.equal(added.status, 'RECORDED');
  const listed = await graph.listEdges();
  assert.equal(listed.total, 1);
  assert.equal(listed.edges[0].type, EDGE_TYPES.SUPPLIER);
});

test('createSupplyChainGraph filters edges by type', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await graph.addNode(TEST_FACILITY);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  await graph.addEdge({id: 'edge-2', type: EDGE_TYPES.SUBSIDIARY, from: TEST_COMPANY.id, to: TEST_FACILITY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000002:exhibit-10.2'});
  const supplierEdges = await graph.listEdges({type: EDGE_TYPES.SUPPLIER});
  assert.equal(supplierEdges.total, 1);
  const subsidiaryEdges = await graph.listEdges({type: EDGE_TYPES.SUBSIDIARY});
  assert.equal(subsidiaryEdges.total, 1);
});

test('createSupplyChainGraph filters edges by evidence', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  await graph.addEdge({id: 'edge-2', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.INFERRED});
  const documented = await graph.listEdges({evidence: EDGE_EVIDENCE.DOCUMENTED});
  assert.equal(documented.total, 1);
  const inferred = await graph.listEdges({evidence: EDGE_EVIDENCE.INFERRED});
  assert.equal(inferred.total, 1);
});

test('createSupplyChainGraph getSubgraph returns connected nodes', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await graph.addNode(TEST_FACILITY);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  await graph.addEdge({id: 'edge-2', type: EDGE_TYPES.SUBSIDIARY, from: TEST_COMPANY.id, to: TEST_FACILITY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000002:exhibit-10.2'});
  const subgraph = await graph.getSubgraph({from: TEST_SUPPLIER.id, maxDepth: 2});
  assert.equal(subgraph.nodes.length, 3);
  assert.equal(subgraph.edges.length, 2);
});

test('createSupplyChainGraph findPaths returns paths between nodes', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await graph.addNode(TEST_FACILITY);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  await graph.addEdge({id: 'edge-2', type: EDGE_TYPES.SUBSIDIARY, from: TEST_COMPANY.id, to: TEST_FACILITY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000002:exhibit-10.2'});
  const paths = await graph.findPaths({from: TEST_SUPPLIER.id, to: TEST_FACILITY.id, maxDepth: 3});
  assert.equal(paths.length, 1);
  assert.equal(paths[0].nodes.length, 3);
  assert.equal(paths[0].edges.length, 2);
});

test('createSupplyChainGraph getUpstreamSuppliers returns suppliers', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  const suppliers = await graph.getUpstreamSuppliers(TEST_COMPANY.id, {maxDepth: 2});
  assert.equal(suppliers.length, 1);
  assert.equal(suppliers[0].from, TEST_SUPPLIER.id);
});

test('createSupplyChainGraph getDownstreamCustomers returns customers', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.CUSTOMER, from: TEST_COMPANY.id, to: TEST_SUPPLIER.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  const customers = await graph.getDownstreamCustomers(TEST_COMPANY.id, {maxDepth: 2});
  assert.equal(customers.length, 1);
  assert.equal(customers[0].to, TEST_SUPPLIER.id);
});

test('createSupplyChainGraph getSubsidiaries returns subsidiaries', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_FACILITY);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.SUBSIDIARY, from: TEST_COMPANY.id, to: TEST_FACILITY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  const subsidiaries = await graph.getSubsidiaries(TEST_COMPANY.id, {maxDepth: 2});
  assert.equal(subsidiaries.length, 1);
  assert.equal(subsidiaries[0].to, TEST_FACILITY.id);
});

test('createSupplyChainGraph getShippingRoutes returns shipping routes', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_FACILITY);
  await graph.addNode(TEST_PORT);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.SHIPPING_ROUTE, from: TEST_FACILITY.id, to: TEST_PORT.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  const routes = await graph.getShippingRoutes({from: TEST_FACILITY.id});
  assert.equal(routes.length, 1);
  assert.equal(routes[0].type, EDGE_TYPES.SHIPPING_ROUTE);
});

test('createSupplyChainGraph getJointVentures returns joint ventures', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.JOINT_VENTURE, from: TEST_COMPANY.id, to: TEST_SUPPLIER.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  const jvs = await graph.getJointVentures(TEST_COMPANY.id);
  assert.equal(jvs.length, 1);
  assert.equal(jvs[0].type, EDGE_TYPES.JOINT_VENTURE);
});

test('createSupplyChainGraph getEdgesAtDate returns edges valid at date', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1', validityWindow: {effective: '2026-01-01', end: '2026-06-30'}});
  await graph.addEdge({id: 'edge-2', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000002:exhibit-10.2', validityWindow: {effective: '2026-07-01', end: '2026-12-31'}});
  const edges = await graph.getEdgesAtDate(TEST_COMPANY.id, '2026-03-15');
  assert.equal(edges.length, 1);
  assert.equal(edges[0].id, 'edge-1');
});

test('createSupplyChainGraph getDocumentedEdges returns only documented', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  await graph.addEdge({id: 'edge-2', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.INFERRED});
  const documented = await graph.getDocumentedEdges();
  assert.equal(documented.length, 1);
  assert.equal(documented[0].evidence, EDGE_EVIDENCE.DOCUMENTED);
});

test('createSupplyChainGraph getInferredEdges returns only inferred', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  await graph.addEdge({id: 'edge-2', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.INFERRED});
  const inferred = await graph.getInferredEdges();
  assert.equal(inferred.length, 1);
  assert.equal(inferred[0].evidence, EDGE_EVIDENCE.INFERRED);
});

test('createSupplyChainGraph getGraphStats returns statistics', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  await graph.addEdge({id: 'edge-2', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.INFERRED});
  const stats = await graph.getGraphStats();
  assert.equal(stats.nodes, 2);
  assert.equal(stats.edges, 2);
  assert.equal(stats.byType.SUPPLIER, 2);
  assert.equal(stats.byEvidence.DOCUMENTED, 1);
  assert.equal(stats.byEvidence.INFERRED, 1);
});

test('createSupplyChainGraph enforces node capacity', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 2, maxEdges: 10});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await assert.rejects(graph.addNode(TEST_FACILITY), {message: /capacity reached/});
});

test('createSupplyChainGraph enforces edge capacity', async t => {
  const {filename, now} = await setup(t);
  const graph = createSupplyChainGraph({filename, now, maxNodes: 10, maxEdges: 2});
  await graph.addNode(TEST_COMPANY);
  await graph.addNode(TEST_SUPPLIER);
  await graph.addEdge({id: 'edge-1', type: EDGE_TYPES.SUPPLIER, from: TEST_SUPPLIER.id, to: TEST_COMPANY.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'});
  await graph.addEdge({id: 'edge-2', type: EDGE_TYPES.CUSTOMER, from: TEST_COMPANY.id, to: TEST_SUPPLIER.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000002:exhibit-10.2'});
  await assert.rejects(graph.addEdge({id: 'edge-3', type: EDGE_TYPES.SUBSIDIARY, from: TEST_COMPANY.id, to: TEST_SUPPLIER.id, evidence: EDGE_EVIDENCE.DOCUMENTED, sourceCitation: 'SEC_FILING:0001234567-26-000003:exhibit-10.3'}), {message: /capacity reached/});
});

test('EDGE_TYPES constants are correct', () => {
  assert.equal(EDGE_TYPES.SUPPLIER, 'SUPPLIER');
  assert.equal(EDGE_TYPES.CUSTOMER, 'CUSTOMER');
  assert.equal(EDGE_TYPES.SUBSIDIARY, 'SUBSIDIARY');
  assert.equal(EDGE_TYPES.SHIPPING_ROUTE, 'SHIPPING_ROUTE');
  assert.equal(EDGE_TYPES.JOINT_VENTURE, 'JOINT_VENTURE');
});

test('EDGE_EVIDENCE constants are correct', () => {
  assert.equal(EDGE_EVIDENCE.DOCUMENTED, 'DOCUMENTED');
  assert.equal(EDGE_EVIDENCE.INFERRED, 'INFERRED');
});

test('NODE_TYPES constants are correct', () => {
  assert.equal(NODE_TYPES.COMPANY, 'COMPANY');
  assert.equal(NODE_TYPES.FACILITY, 'FACILITY');
  assert.equal(NODE_TYPES.PORT, 'PORT');
  assert.equal(NODE_TYPES.JURISDICTION, 'JURISDICTION');
  assert.equal(NODE_TYPES.COMMODITY, 'COMMODITY');
});