// The report step (modules/report) with Terraform or OpenTofu against a local server, no cloud (30.7): one POST on
// each apply, a no-change apply included, carrying the bearer token and the body; none from a plan, a destroy plan or
// a destroy; one attempt only; an apply fails on anything but 200, naming a 4xx answer; the token never printed.
// Runs with the binary in TF_BIN (default `terraform`, the tool Resource Manager runs).
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const TF = process.env.TF_BIN ?? 'terraform';
const TOKEN = 'test-stack-token-not-a-secret';

interface Hit {
  method: string;
  path: string;
  authorization: string | undefined;
  body: string;
}

const hits: Hit[] = [];
let answer = { status: 200, body: '{"accepted":true}' };
let server: Server;
let dir = '';
let url = '';

function read(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c: Buffer) => (data += c.toString()));
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

/** Runs the tool in the copy, answering its exit code and its combined output; never throws on a non-zero exit. */
function tf(...args: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(
      TF,
      [...args, '-no-color'],
      { cwd: join(dir, 'test', 'report', 'fixture'), env: { ...process.env, TF_IN_AUTOMATION: '1' }, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
        resolve({ code, out: `${stdout}${stderr}` });
      },
    );
  });
}

const vars = () => ['-var', `url=${url}/stack/report`, '-var', `token=${TOKEN}`];
const apply = () => tf('apply', '-auto-approve', '-input=false', ...vars());

before(async () => {
  server = createServer((req, res) => {
    void read(req).then((body) => {
      hits.push({ method: req.method ?? '', path: req.url ?? '', authorization: req.headers.authorization, body });
      res.writeHead(answer.status, { 'Content-Type': 'application/json' });
      res.end(answer.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  dir = await mkdtemp(join(tmpdir(), 'gco-runners-report-'));
  await cp(join(repo, 'modules', 'report'), join(dir, 'modules', 'report'), { recursive: true });
  await cp(join(here, 'fixture'), join(dir, 'test', 'report', 'fixture'), { recursive: true });
  const init = await tf('init', '-input=false');
  assert.equal(init.code, 0, init.out);
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('a plan posts nothing', async () => {
  const plan = await tf('plan', '-input=false', ...vars());
  assert.equal(plan.code, 0, plan.out);
  assert.equal(hits.length, 0);
  assert.ok(!plan.out.includes(TOKEN), 'the plan prints the token');
});

test('an apply posts the body once, with the bearer token, and prints the answer', async () => {
  const run = await apply();
  assert.equal(run.code, 0, run.out);
  assert.deepEqual(hits, [
    {
      method: 'POST',
      path: '/stack/report',
      authorization: `Bearer ${TOKEN}`,
      body: '{"isPayg":true,"tenantId":"github:42"}',
    },
  ]);
  assert.match(run.out, /answer = "200 \{\\"accepted\\":true\}"/);
  assert.ok(!run.out.includes(TOKEN), 'the apply prints the token');
});

test('a no-change apply posts once more', async () => {
  const run = await apply();
  assert.equal(run.code, 0, run.out);
  assert.equal(hits.length, 2);
});

test('a 4xx answer fails the apply, naming it, after one attempt', async () => {
  for (const status of [401, 403, 404, 422]) {
    answer = { status, body: `{"code":"X${status}"}` };
    const before = hits.length;
    const run = await apply();
    assert.notEqual(run.code, 0, run.out);
    assert.match(run.out, new RegExp(`gco runners answered ${status}: \\{"code":"X${status}"\\}`));
    assert.equal(hits.length - before, 1, `${status}: one attempt`);
  }
  answer = { status: 200, body: '{"accepted":true}' };
});

// The provider takes a 5xx for a failed request: the job fails after its one attempt, and its log names the request,
// not gco runners' body.
test('a 5xx answer fails the apply after one attempt', async () => {
  answer = { status: 503, body: '{"code":"UNAVAILABLE"}' };
  const before = hits.length;
  const run = await apply();
  assert.notEqual(run.code, 0, run.out);
  assert.match(run.out, /giving up\s+after 1 attempt\(s\)/);
  assert.equal(hits.length - before, 1);
  answer = { status: 200, body: '{"accepted":true}' };
});

test('a destroy plan and a destroy post nothing', async () => {
  const before = hits.length;
  const plan = await tf('plan', '-destroy', '-input=false', ...vars());
  assert.equal(plan.code, 0, plan.out);
  const run = await tf('destroy', '-auto-approve', '-input=false', ...vars());
  assert.equal(run.code, 0, run.out);
  assert.equal(hits.length, before);
});
