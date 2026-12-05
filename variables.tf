# Set by Resource Manager.
variable "tenancy_ocid" {
  type        = string
  description = "The tenancy the stack is applied in."
}

variable "region" {
  type        = string
  description = "The region the stack was applied from. Everything is built in the home region whatever this is."
}

# Preset in gco runners' deploy link (zipUrlVariables).
variable "gco_runners_tenant_id" {
  type        = string
  description = "The gco runners tenant this stack connects."
}

variable "github_account" {
  type        = string
  description = "The GitHub account gco runners will run jobs for, shown so the admin sees whom they grant."
}

variable "tenant_name" {
  type        = string
  description = "The name of this tenant's compartment; its IAM resources take it as a prefix."
  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]{2,60}$", var.tenant_name))
    error_message = "tenant_name is lower-case letters, digits and hyphens."
  }
}

variable "public_key_pem" {
  type        = string
  description = "gco runners' public key for this tenant; the private half never leaves gco runners."
}

variable "gco_runners_api_url" {
  type        = string
  description = "gco runners' API base URL; the report goes to <this>/stack/report."
  validation {
    # The report carries the stack token as a bearer token, so it goes over TLS; plain http only to a local gco runners.
    condition     = can(regex("^(https://|http://localhost(:[0-9]+)?(/|$))", var.gco_runners_api_url))
    error_message = "gco_runners_api_url is an https URL, or http://localhost for a local gco runners."
  }
}

variable "gco_runners_stack_token" {
  type        = string
  sensitive   = true
  description = "The tenant's stack token, which gco runners checks on each report. Not shown in the form."
}

# Filled in by the admin.
variable "budget_alert_email" {
  type        = string
  default     = ""
  description = "Where the budget alert goes (V23). Empty: no budget and no alert."
}

# Defaults the form does not show.
variable "restrict_to_cloudflare" {
  type        = bool
  default     = true
  description = "Accept the robot's calls only from Cloudflare's published ranges (V12)."
}

variable "cloudflare_cidrs" {
  type        = list(string)
  description = "Cloudflare's published ranges, https://www.cloudflare.com/ips/ (read 2026-11-19)."
  default = [
    "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18",
    "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17",
    "162.158.0.0/15", "104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
    "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32",
    "2a06:98c0::/29", "2c0f:f248::/32",
  ]
}

variable "budget_amount" {
  type        = number
  default     = 1
  description = "The monthly budget for the compartment, in the account's currency."
}

variable "budget_alert_percent" {
  type        = number
  default     = 1
  description = "The alert fires when actual spend passes this percentage of the budget."
}

variable "robot_email" {
  type        = string
  default     = ""
  description = "The robot user's primary email, which identity domains require. Empty: a non-routable address under .invalid."
}
