output "report" {
  description = "What the stack sent to gco runners."
  value       = local.report
}

output "report_answer" {
  description = "gco runners' answer to the report."
  value       = module.report.answer
}
