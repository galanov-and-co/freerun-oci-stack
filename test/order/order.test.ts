// The report step depends on every other resource of the stack (Phase 30 Behaviours; test/order/order.ts).
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkOrder, stackSources } from './order.ts';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test("the stack's report step depends on each of its resources, and on nothing else", async () => {
  const sources = await stackSources(repo);
  assert.ok(sources.length > 0);
  assert.deepEqual(checkOrder(sources), { missing: [], unknown: [] });
});

const stack = (deps: string, extra = '') => `
resource "oci_core_vcn" "hosts" {
  cidr_blocks = ["10.80.0.0/16"] # a comment with "quotes"
}
resource "oci_budget_budget" "tenant" {
  count = 0
}
${extra}
module "report" {
  source     = "./modules/report"
  depends_on = [${deps}]
}
`;

test('names a resource left out', () => {
  assert.deepEqual(checkOrder([stack('oci_core_vcn.hosts')]), {
    missing: ['oci_budget_budget.tenant'],
    unknown: [],
  });
});

test('names a module left out', () => {
  const extra = 'module "network" {\n  source = "./modules/network"\n}';
  assert.deepEqual(checkOrder([stack('oci_core_vcn.hosts, oci_budget_budget.tenant', extra)]), {
    missing: ['module.network'],
    unknown: [],
  });
});

test('reads every file, and names an entry that names nothing', () => {
  const second = 'resource "oci_core_subnet" "hosts" {\n}\n';
  assert.deepEqual(checkOrder([stack('oci_core_vcn.hosts, oci_budget_budget.tenant, oci_core_vcn.gone'), second]), {
    missing: ['oci_core_subnet.hosts'],
    unknown: ['oci_core_vcn.gone'],
  });
});

test('ignores a commented-out resource', () => {
  const extra = '# resource "oci_core_subnet" "old" {\n// resource "oci_core_subnet" "older" {';
  assert.deepEqual(checkOrder([stack('oci_core_vcn.hosts, oci_budget_budget.tenant', extra)]), {
    missing: [],
    unknown: [],
  });
});

test('does not count a commented-out depends_on entry', () => {
  assert.deepEqual(checkOrder([stack('oci_core_vcn.hosts,\n    # oci_budget_budget.tenant,\n')]), {
    missing: ['oci_budget_budget.tenant'],
    unknown: [],
  });
});

test('refuses a stack with no report step', () => {
  assert.throws(() => checkOrder(['resource "a" "b" {\n}\n']), /no module "report" block/);
});
