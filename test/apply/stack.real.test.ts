// The apply test on the stack as shipped, run on demand from the operator machine
// with the operator's OCI CLI login, never in CI: `pnpm test:apply`, with STACK_RELEASE_TAG naming the release to
// check.
//
// It applies the release's zip through Resource Manager for the fixed test tenant `gco-runners-check-real`, reads the
// home region, makes a non-A1 launch the quota must refuse, applies again (the report step runs again), and
// destroys, which must post no report. `gco-runners-check-real` is no gco runners tenant and carries no valid stack
// token, so gco runners refuses its report and each apply job fails at its report step: an apply counts as made when
// the report step is its job's only failure, read from its log, and an apply job that succeeds fails the run. The
// destroy leaves the test tenant's compartment in place, empty, for the next run to adopt.
//
// Not run here: the robot's own call (the network source refuses it from this machine, so the launch is made with
// the operator's login, which the compartment's quota refuses for every principal); an apply from a region other than
// the home region, which the provider pin should still build in the home region (the tenancy has one subscribed
// region, so there is no other region to apply from). Both are printed as not run.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';

import { errorsBesidesReport, madeWithReportRefused, REPORT } from './log.ts';
import { JOB_CANCEL_AFTER_MS, JOB_LEFT_AFTER_CANCEL_MS, RUN_BOUND_MS } from './bounds.ts';

const TENANT = 'gco-runners-check-real';
const ASSET = 'gco-runners-oci-stack.zip';
const RELEASES = 'https://github.com/galanov-and-co/gco-runners-oci-stack/releases/download';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Json = Record<string, unknown>;

function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`${name} is not set`);
  return v;
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error === null) resolve(stdout);
      else reject(new Error(`${cmd} ${args.slice(0, 4).join(' ')}: ${(stderr || stdout || error.message).slice(0, 2000)}`));
    });
  });
}

async function oci(args: string[]): Promise<Json | null> {
  const out = (await run('oci', [...args, '--output', 'json'])).trim();
  return out === '' ? null : (JSON.parse(out) as Json);
}

const data = (r: Json | null): unknown => r?.data;
const list = (r: Json | null): Json[] => {
  const d = data(r);
  if (Array.isArray(d)) return d as Json[];
  const items = (d as Json | undefined)?.items;
  return Array.isArray(items) ? (items as Json[]) : [];
};

type JobState = 'SUCCEEDED' | 'FAILED' | 'CANCELED' | 'LEFT';

/** One Resource Manager job, bounded: cancelled 30 min after it starts, left 30 min after a cancel. */
async function job(stackId: string, kind: 'apply' | 'destroy', label: string): Promise<{ id: string; state: JobState }> {
  const made = await oci([
    'resource-manager', 'job', kind === 'apply' ? 'create-apply-job' : 'create-destroy-job',
    '--stack-id', stackId, '--execution-plan-strategy', 'AUTO_APPROVED', '--display-name', label,
  ]);
  const id = String((data(made) as Json).id);
  const start = Date.now();
  let cancelledAt = 0;
  for (;;) {
    const state = String((data(await oci(['resource-manager', 'job', 'get', '--job-id', id])) as Json)['lifecycle-state']);
    if (state === 'SUCCEEDED' || state === 'FAILED' || state === 'CANCELED') return { id, state };
    if (cancelledAt === 0 && Date.now() - start > JOB_CANCEL_AFTER_MS) {
      await oci(['resource-manager', 'job', 'cancel', '--job-id', id, '--force']);
      cancelledAt = Date.now();
    }
    if (cancelledAt !== 0 && Date.now() - cancelledAt > JOB_LEFT_AFTER_CANCEL_MS) return { id, state: 'LEFT' };
    await sleep(5_000);
  }
}

function jobLog(id: string): Promise<string> {
  return run('oci', ['resource-manager', 'job', 'get-job-logs-content', '--job-id', id, '--query', 'data', '--raw-output']);
}

/** Throws unless the apply job failed and its log shows the report step as its only failure, after a read. */
async function assertMadeWithReportRefused(a: { id: string; state: JobState }, label: string): Promise<string> {
  assert.notEqual(a.state, 'SUCCEEDED', `${label} job ${a.id} succeeded: gco runners accepted a report it must refuse`);
  assert.equal(a.state, 'FAILED', `${label} job ${a.id} ${a.state}`);
  const log = await jobLog(a.id);
  assert.ok(log.includes(`${REPORT}: Reading...`), `${label} job ${a.id}: the report step did not run`);
  assert.deepEqual(errorsBesidesReport(log), [], `${label} job ${a.id}: a failure besides the report step`);
  assert.ok(madeWithReportRefused(log), `${label} job ${a.id}: not made`);
  console.log(`${label} job ${a.id}: made; the report step was refused (${/gco runners answered \d+/.exec(log)?.[0] ?? 'no answer named'})`);
  return log;
}

async function stackResources(stackId: string): Promise<string[]> {
  const r = await oci(['resource-manager', 'associated-resource-summary', 'list-stack-associated-resources', '--stack-id', stackId, '--all']);
  return list(r).map((i) => `${String(i['resource-type'])} ${String(i['resource-name'])}`);
}

async function keptStacks(tenancy: string): Promise<string[]> {
  const r = await oci(['resource-manager', 'stack', 'list', '-c', tenancy, '--display-name', TENANT, '--lifecycle-state', 'ACTIVE', '--all']);
  return list(r).map((s) => String(s.id));
}

/** Destroys a stack's resources, then deletes the stack; throws, naming what remains, unless the destroy succeeded. */
async function destroyAndDelete(stackId: string, label: string): Promise<string> {
  const d = await job(stackId, 'destroy', label);
  if (d.state !== 'SUCCEEDED') {
    const left = await stackResources(stackId);
    throw new Error(`destroy job ${d.id} ${d.state}; stack ${stackId} kept with: ${left.join(', ') || 'no resources'}`);
  }
  const log = await jobLog(d.id);
  await oci(['resource-manager', 'stack', 'delete', '--stack-id', stackId, '--force']);
  return log;
}

/** The test tenant's IAM, quota and budget objects that a stackless tenancy must not hold. */
async function leftovers(tenancy: string): Promise<string[]> {
  const named = async (args: string[], field: string, name: string) =>
    list(await oci([...args, '-c', tenancy, '--all']))
      .filter((x) => x[field] === name && x['lifecycle-state'] !== 'DELETED')
      .map(() => `${args.slice(0, -1).join(' ')} ${name}`);
  return [
    ...(await named(['iam', 'user', 'list'], 'name', `${TENANT}-robot`)),
    ...(await named(['iam', 'group', 'list'], 'name', `${TENANT}-robots`)),
    ...(await named(['iam', 'policy', 'list'], 'name', `${TENANT}-robot`)),
    ...(await named(['iam', 'network-sources', 'list'], 'name', `${TENANT}-cloudflare`)),
    ...(await named(['limits', 'quota', 'list'], 'name', `${TENANT}-a1-only`)),
    ...(await named(['budgets', 'budget', 'budget', 'list'], 'display-name', `${TENANT}-budget`)),
  ];
}

/** The release's zip, checked against the sha256 the release publishes beside it. */
async function releaseZip(tag: string, dir: string): Promise<string> {
  const get = async (name: string) => {
    const res = await fetch(`${RELEASES}/${encodeURIComponent(tag)}/${name}`);
    assert.equal(res.status, 200, `${tag}/${name}: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  };
  const zip = await get(ASSET);
  const sum = (await get(`${ASSET}.sha256`)).toString('utf8').trim().split(/\s+/)[0];
  assert.equal(createHash('sha256').update(zip).digest('hex'), sum, `${tag}: the zip does not match its sha256`);
  const path = join(dir, ASSET);
  await writeFile(path, zip);
  return path;
}

/** The managed resources of a stack's state, by address. */
async function stateResources(stackId: string, dir: string): Promise<Map<string, Json>> {
  const file = join(dir, `state-${Date.now()}.json`);
  await oci(['resource-manager', 'stack', 'get-stack-tf-state', '--stack-id', stackId, '--file', file]);
  const state = JSON.parse(await readFile(file, 'utf8')) as { resources?: Json[] };
  const byAddress = new Map<string, Json>();
  for (const r of state.resources ?? []) {
    if (r.mode !== 'managed') continue;
    const instance = (r.instances as Json[] | undefined)?.[0];
    if (instance !== undefined) byAddress.set(`${String(r.type)}.${String(r.name)}`, instance.attributes as Json);
  }
  return byAddress;
}

/** The tenancy of the OCI CLI's profile (DEFAULT, or OCI_CLI_PROFILE). */
async function cliTenancy(): Promise<string> {
  const file = process.env.OCI_CLI_CONFIG_FILE ?? join(homedir(), '.oci', 'config');
  const profile = process.env.OCI_CLI_PROFILE ?? 'DEFAULT';
  const section = (await readFile(file, 'utf8')).split(/^\[/m).find((s) => s.startsWith(`${profile}]`)) ?? '';
  const tenancy = /^tenancy\s*=\s*(.+)$/m.exec(section)?.[1]?.trim();
  if (tenancy === undefined) throw new Error(`OCI CLI profile ${profile} names no tenancy`);
  return tenancy;
}

let tenancy = '';
let home = '';

before(async () => {
  env('STACK_RELEASE_TAG');
  const regions = list(await oci(['iam', 'region-subscription', 'list']));
  home = String(regions.find((r) => r['is-home-region'] === true)?.['region-name'] ?? '');
  assert.ok(home, 'no home region in the region subscriptions');
  tenancy = await cliTenancy();
  // A stack an earlier run kept is destroyed and deleted first; anything left with no stack fails the run.
  for (const id of await keptStacks(tenancy)) await destroyAndDelete(id, `${TENANT}-preclean`);
  const left = await leftovers(tenancy);
  assert.deepEqual(left, [], `${TENANT} objects remain with no stack`);
  console.log(`not run: the robot's own call (the network source refuses this machine)`);
  console.log(`not run: an apply from outside the home region (${regions.length} subscribed region(s))`);
});

test('the shipped stack applies, refuses a non-A1 host, reports on each apply and on no destroy', { timeout: RUN_BOUND_MS }, async () => {
  const tag = env('STACK_RELEASE_TAG');
  const dir = await mkdtemp(join(tmpdir(), 'gco-runners-stack-apply-'));
  const zip = await releaseZip(tag, dir);
  console.log(`release ${tag}: ${RELEASES}/${tag}/${ASSET}`);
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  await writeFile(
    join(dir, 'variables.json'),
    JSON.stringify({
      gco_runners_tenant_id: TENANT,
      github_account: 'gco-runners-check',
      tenant_name: TENANT,
      public_key_pem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      gco_runners_api_url: env('GCO_RUNNERS_API_URL', 'https://runners-stg.galanov.co/api'),
      gco_runners_stack_token: 'not-a-stack-token',
      tenancy_ocid: tenancy,
      region: home,
    }),
  );
  const stack = await oci([
    'resource-manager', 'stack', 'create', '-c', tenancy, '--config-source', zip,
    '--variables', `file://${join(dir, 'variables.json')}`, '--display-name', TENANT, '--terraform-version', '1.5.x',
    '--freeform-tags', JSON.stringify({ 'gco-runners-check': 'stack-apply' }),
  ]);
  const stackId = String((data(stack) as Json).id);

  let failure: unknown;
  try {
    await assertMadeWithReportRefused(await job(stackId, 'apply', `${TENANT}-apply-1`), 'apply-1');

    // Everything lands in the home region.
    const state = await stateResources(stackId, dir);
    const subnet = state.get('oci_core_subnet.hosts');
    const compartment = state.get('oci_identity_compartment.tenant');
    assert.ok(subnet && compartment, `state: ${[...state.keys()].join(', ')}`);
    const read = await oci(['network', 'subnet', 'get', '--subnet-id', String(subnet.id), '--region', home]);
    assert.equal((data(read) as Json).id, subnet.id);

    // A non-A1 launch is refused by the compartment's quota, whoever asks.
    const ad = String(list(await oci(['iam', 'availability-domain', 'list', '-c', tenancy, '--region', home]))[0]?.name);
    const image = String(list(await oci([
      'compute', 'image', 'list', '-c', tenancy, '--region', home, '--shape', 'VM.Standard.E4.Flex',
      '--operating-system', 'Oracle Linux', '--sort-by', 'TIMECREATED', '--limit', '1',
    ]))[0]?.id);
    let launched: string | undefined;
    let refusal = '';
    try {
      const made = await oci([
        'compute', 'instance', 'launch', '--region', home, '--availability-domain', ad,
        '--compartment-id', String(compartment.id), '--shape', 'VM.Standard.E4.Flex',
        '--shape-config', JSON.stringify({ ocpus: 1, memoryInGBs: 8 }), '--subnet-id', String(subnet.id),
        '--image-id', image, '--display-name', `${TENANT}-non-a1`,
      ]);
      launched = String((data(made) as Json).id);
    } catch (e) {
      refusal = e instanceof Error ? e.message : String(e);
    }
    if (launched !== undefined) {
      await oci(['compute', 'instance', 'terminate', '--instance-id', launched, '--region', home, '--force']);
      assert.fail(`a non-A1 host was launched (${launched}, terminated)`);
    }
    assert.match(refusal, /QuotaExceeded|LimitExceeded/, `non-A1 launch: ${refusal}`);
    console.log('non-A1 launch refused by the quota');

    // A second apply runs the report step again, and changes nothing else.
    const log2 = await assertMadeWithReportRefused(await job(stackId, 'apply', `${TENANT}-apply-2`), 'apply-2');
    assert.deepEqual(log2.match(/\boci_[a-z_]+\.[a-z0-9_]+(\[\d+\])?: (Creating|Modifying|Destroying)\.\.\./g) ?? [], []);
  } catch (e) {
    failure = e;
  }

  // The destroy runs whatever the outcome, posts no report, and the stack is deleted only once it succeeded.
  let destroyLog = '';
  try {
    destroyLog = await destroyAndDelete(stackId, `${TENANT}-destroy`);
  } catch (e) {
    const cause = failure === undefined ? '' : `; the run had failed first: ${String(failure)}`;
    throw new Error(`${e instanceof Error ? e.message : String(e)}${cause}`);
  }
  if (failure !== undefined) throw failure;
  assert.ok(!destroyLog.includes(`${REPORT}: Reading`), 'the destroy read the report step');
  assert.deepEqual(await leftovers(tenancy), []);
});
