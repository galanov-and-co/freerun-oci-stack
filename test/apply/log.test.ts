// The apply test's reading of a job's log (test/apply/log.ts), on logs shaped as Resource Manager's.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { errorsBesidesReport, madeWithReportRefused } from './log.ts';

const reportRead = 'module.report.data.http.report: Reading...\n';
const reportError = `
Error: Resource postcondition failed

  with module.report.data.http.report,
  on modules/report/main.tf line 47, in data "http" "report":

gco runners answered 422: {"code":"VALIDATION_FAILED"}.
`;
const otherError = `
Error: 409-NotAuthorizedOrNotFound

  with oci_identity_user.robot,
  on main.tf line 53, in resource "oci_identity_user" "robot":
`;

test('a log whose only failure is the report step counts as made', () => {
  assert.equal(madeWithReportRefused(`${reportRead}${reportError}`), true);
  assert.deepEqual(errorsBesidesReport(`${reportRead}${reportError}`), []);
});

// Resource Manager's own shape (Terraform 1.5.x, 2026-12-04 run): no `with` line, one console prefix per line.
const rm = (lines: string[]): string => lines.map((l) => `2026/12/04 20:20:19[TERRAFORM_CONSOLE] ${l}\n`).join('');
const rmReportRead = rm([`[INFO] ${reportRead.trimEnd()}`]);
const rmReportError = rm([
  '[ERROR] Error: Resource postcondition failed',
  '[INFO] ',
  '[INFO]   on modules/report/main.tf line 42, in data "http" "report":',
  '[INFO]   42:       condition     = self.status_code == 200',
  '[INFO]     │ self.status_code is 404',
  '[INFO] gco runners answered 404: <!DOCTYPE html>',
]);
const rmOtherError = rm([
  '[ERROR] Error: 409-NotAuthorizedOrNotFound',
  '[INFO] ',
  '[INFO]   on main.tf line 53, in resource "oci_identity_user" "robot":',
]);
// The report module's other resource, in the report's own file: not the report step.
const rmRunError = rm([
  '[ERROR] Error: Provider produced inconsistent result after apply',
  '[INFO] ',
  '[INFO]   on modules/report/main.tf line 21, in resource "terraform_data" "run":',
  '[INFO] When applying changes to module.report.terraform_data.run, the report was not reached.',
]);

test("Resource Manager's report error, which names only its source location, counts as made", () => {
  const log = `${rmReportRead}${rmReportError}`;
  assert.deepEqual(errorsBesidesReport(log), []);
  assert.equal(madeWithReportRefused(log), true);
});

test("another resource's failure beside Resource Manager's report error is named", () => {
  const log = `${rmReportRead}${rmReportError}${rmOtherError}`;
  assert.equal(madeWithReportRefused(log), false);
  assert.equal(errorsBesidesReport(log).length, 1);
  assert.match(errorsBesidesReport(log)[0] ?? '', /oci_identity_user" "robot"/);
});

test("a failure of the report module's other resource, in the report's own file, is not the report's", () => {
  const log = `${rmReportRead}${rmReportError}${rmRunError}`;
  assert.equal(madeWithReportRefused(log), false);
  assert.equal(errorsBesidesReport(log).length, 1);
  assert.match(errorsBesidesReport(log)[0] ?? '', /terraform_data" "run"/);
});

test("an `Error: ` inside gco runners' answer starts no block of its own", () => {
  const answer = rm(['[INFO] Error: token refused', '[INFO] Error: see the docs.']);
  const log = `${rmReportRead}${rmReportError}${answer}`;
  assert.deepEqual(errorsBesidesReport(log), []);
  assert.equal(madeWithReportRefused(log), true);
});

test("another resource's failure does not count as made, and is named", () => {
  const log = `${reportRead}${reportError}${otherError}`;
  assert.equal(madeWithReportRefused(log), false);
  assert.equal(errorsBesidesReport(log).length, 1);
  assert.match(errorsBesidesReport(log)[0] ?? '', /oci_identity_user\.robot/);
});

test('a log where the report step never ran does not count as made', () => {
  assert.equal(madeWithReportRefused(otherError), false);
});

test('an error naming the report step before any read does not count as made', () => {
  const planError = '\nError: Invalid reference\n\n  with module.report.data.http.report,\n';
  assert.equal(madeWithReportRefused(planError), false);
});

test('a log with no failure does not count as made', () => {
  assert.equal(madeWithReportRefused(`${reportRead}Apply complete! Resources: 1 added, 0 changed, 1 destroyed.\n`), false);
});
