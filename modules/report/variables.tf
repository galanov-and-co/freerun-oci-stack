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
  default     = 120000
  description = "How long the call waits for an answer. gco runners' own verify call is bounded at 60 s."
}
