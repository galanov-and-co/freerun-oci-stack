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
  description = "How long the call waits for an answer, ms. freerun retries its own verify call for up to 240 s while OCI spreads the stack's new API key, so this waits past that bound."
}
