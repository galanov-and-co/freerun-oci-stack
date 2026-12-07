output "answer" {
  description = "freerun's answer to the report: its status and body."
  value       = "${data.http.report.status_code} ${data.http.report.response_body}"
}
