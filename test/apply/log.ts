// Reading a Resource Manager apply job's log (30.19 (a)): an apply counts as made when the report step is its only
// failure.

/** The report step's address in the stack's state. */
export const REPORT = 'module.report.data.http.report';

/** The error blocks of a job's log that are not the report step's. */
export function errorsBesidesReport(log: string): string[] {
  return log
    .split(/\bError: /)
    .slice(1)
    .filter((block) => !block.includes(REPORT));
}

/** Whether the log shows the report step read, and every error its own: the rest of the stack was built. */
export function madeWithReportRefused(log: string): boolean {
  return log.includes(`${REPORT}: Reading...`) && log.includes('Error: ') && errorsBesidesReport(log).length === 0;
}
