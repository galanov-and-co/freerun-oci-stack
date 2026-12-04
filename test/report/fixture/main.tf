# The report module alone, against a local server (test/report/report.test.ts copies it and the module, keeping their layout).
terraform {
  required_version = ">= 1.5"
}

variable "url" {
  type        = string
  description = "The local server's report URL."
}

# Not marked sensitive here, so the test sees whether the module itself keeps the token out of the output.
variable "token" {
  type        = string
  description = "A test token."
}

module "report" {
  source = "../../../modules/report"
  url    = var.url
  token  = var.token
  body   = jsonencode({ tenantId = "github:42", isPayg = true })
}

output "answer" {
  description = "The server's answer."
  value       = module.report.answer
}
