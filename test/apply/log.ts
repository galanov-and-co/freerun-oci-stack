// Reading a Resource Manager apply job's log (30.19 (a)): an apply counts as made when the report step is its only
// failure.

/** The report step's address in the stack's state. */
export const REPORT = 'module.report.data.http.report';

/**
 * Where an error block names the report step. Resource Manager's Terraform 1.5.x writes a data source's postcondition
 * failure with only its source location (`on modules/report/main.tf line N, in data "http" "report":`), no
 * `with <address>,` line, so a block is the report's when it carries either.
 */
const REPORT_SITE = /\bon modules\/report\/main\.tf line \d+, in data "http" "report":/;

/**
 * Where an error block starts: `Error: ` at the start of a line, after Resource Manager's `[ERROR]` console prefix
 * when the log has one. Text inside a block, such as gco runners' answer, sits on `[INFO]` lines, so an `Error: ` in it
 * starts no block.
 */
const ERROR_START = /^(?:\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}\[TERRAFORM_CONSOLE\] \[ERROR\] )?Error: /m;

const isReportBlock = (block: string): boolean => block.includes(REPORT) || REPORT_SITE.test(block);

/** The error blocks of a job's log. */
function errorBlocks(log: string): string[] {
  return log.split(ERROR_START).slice(1);
}

/** The error blocks of a job's log that are not the report step's. */
export function errorsBesidesReport(log: string): string[] {
  return errorBlocks(log).filter((block) => !isReportBlock(block));
}

/** Whether the log shows the report step read, and every error its own: the rest of the stack was built. */
export function madeWithReportRefused(log: string): boolean {
  return log.includes(`${REPORT}: Reading...`) && errorBlocks(log).length > 0 && errorsBesidesReport(log).length === 0;
}
