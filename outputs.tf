output "report" {
  description = "What the stack sent to freerun."
  value       = local.report
}

output "report_answer" {
  description = "freerun's answer to the report."
  value       = module.report.answer
}
