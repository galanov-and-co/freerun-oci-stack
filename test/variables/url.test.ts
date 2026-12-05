// The stack's gco_runners_api_url check (variables.tf): the report carries the stack token as a bearer token, so the
// URL is https, or plain http only to a local gco runners. The variables alone are planned in a copy, so no provider is
// needed. Runs with the binary in TF_BIN (default `terraform`, the tool Resource Manager runs).
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TF = process.env.TF_BIN ?? 'terraform';
let dir = '';

function tf(...args: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(TF, [...args, '-no-color'], { cwd: dir, env: { ...process.env, TF_IN_AUTOMATION: '1' } }, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
      resolve({ code, out: `${stdout}${stderr}` });
    });
  });
}

const plan = (url: string) =>
  tf(
    'plan',
    '-input=false',
    ...['tenancy_ocid=ocid1.tenancy.oc1..test', 'region=eu-frankfurt-1', 'gco_runners_tenant_id=github:42', 'github_account=test']
      .concat(['tenant_name=test-tenant', 'public_key_pem=test', `gco_runners_api_url=${url}`, 'gco_runners_stack_token=test'])
      .flatMap((v) => ['-var', v]),
  );

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'gco-runners-variables-'));
  await copyFile(join(repo, 'variables.tf'), join(dir, 'variables.tf'));
  const init = await tf('init', '-input=false', '-backend=false');
  assert.equal(init.code, 0, init.out);
});

test('accepts an https URL and a local http one', async () => {
  for (const url of ['https://runners-stg.galanov.co/api', 'http://localhost:8787']) {
    const run = await plan(url);
    assert.equal(run.code, 0, `${url}: ${run.out}`);
  }
});

test('refuses plain http to any other host', async () => {
  for (const url of ['http://example.com', 'http://localhost.evil.com', 'http://evil.example/?u=https://x']) {
    const run = await plan(url);
    assert.notEqual(run.code, 0, `${url} was accepted`);
    assert.match(run.out, /gco_runners_api_url is an https URL/, url);
  }
});
