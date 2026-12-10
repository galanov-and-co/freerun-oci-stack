variable "url" {
  type        = string
  description = "Where the report is sent."
}

variable "token" {
  type        = string
  sensitive   = true
  description = "The tenant's stack token, sent as the bearer token."
}

variable "body" {
  type        = string
  description = "The report, as JSON."
}

variable "timeout_ms" {
  type        = number
  default     = 300000
  description = "How long the call waits for an answer, ms. Must exceed freerun's verify bound (OCI_VERIFY_TIMEOUT_MS in freerun's tenant Worker, 240 s today), which retries while OCI spreads the stack's new API key."
}
