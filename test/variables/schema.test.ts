// Oracle's form drops a deploy link's value for a variable that schema.yaml hides, so a hidden variable with no default
// fails the apply with "No value for required variable". Resource Manager sets tenancy_ocid and region itself.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

const repo = join(import.meta.dirname, '..', '..');
const SET_BY_ORACLE = ['region', 'tenancy_ocid'];

test('the form shows every variable that has no default, except those Oracle sets', async () => {
  const variables = await readFile(join(repo, 'variables.tf'), 'utf8');
  const required = [...variables.matchAll(/^variable "(\w+)" \{\n([\s\S]*?)^\}/gm)]
    .filter(([, , body]) => !/^ {2}default\s*=/m.test(body ?? ''))
    .map(([, name]) => name ?? '');
  assert.ok(required.includes('freerun_stack_token'), 'variables.tf was not read');

  const schema = await readFile(join(repo, 'schema.yaml'), 'utf8');
  const groups = (schema.split(/^variables:$/m)[0] ?? '').split(/^ {2}- title:/m).slice(1);
  const entries = (schema.split(/^variables:$/m)[1] ?? '').split(/^ {2}(?=\w+:$)/m);
  const shown = groups
    .filter((group) => !/^ {4}visible: false$/m.test(group))
    .flatMap((group) => [...group.matchAll(/^ {6}- (\w+)$/gm)].map(([, name]) => name ?? ''))
    .filter((name) => !entries.some((entry) => entry.startsWith(`${name}:`) && /^ {4}visible: false$/m.test(entry)));

  assert.deepEqual(
    required.filter((name) => !shown.includes(name)).sort(),
    SET_BY_ORACLE,
  );
});
