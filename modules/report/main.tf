# The stack's report step (gco runners Phase 30, 30.7): one POST of the stack's IDs to gco runners on every apply, and
# none at destroy.
#
# A data source alone is read on every plan, so it would also post during a destroy's refresh, and from a plan job.
# This one depends on `terraform_data.run`, which `timestamp()` replaces on every apply: a data source whose dependency
# has a change to make is read during the apply, after it, and never during a plan. A destroy only plans the
# replacement it then discards, so the report is never read. Measured with OpenTofu 1.12.6 and Terraform 1.5.7 (the
# version Resource Manager runs): an apply posts once, a no-change apply posts once more, and a plan, a destroy plan
# and a destroy post nothing (`test/report`).

terraform {
  required_version = ">= 1.5"
  required_providers {
    http = {
      source  = "hashicorp/http"
      version = "3.6.3"
    }
  }
}

resource "terraform_data" "run" {
  triggers_replace = timestamp()
}

# No `retry` block: the provider makes one attempt, so an apply sends at most one report. Any answer but 200 fails the
# apply: a 4xx through the postcondition, which writes gco runners' answer to the job's log; a 5xx, or no answer within
# the timeout, as a failed request ("giving up after 1 attempt(s)"), since the provider takes a 5xx for one. A failed
# apply does not prove the report unstored: gco runners reads that from its own log line.
data "http" "report" {
  url                = var.url
  method             = "POST"
  request_body       = var.body
  request_timeout_ms = var.timeout_ms
  request_headers = {
    Content-Type  = "application/json"
    Authorization = "Bearer ${var.token}"
  }
  depends_on = [terraform_data.run]

  lifecycle {
    postcondition {
      condition     = self.status_code == 200
      error_message = "gco runners answered ${self.status_code}: ${self.response_body}. The stack's resources stay; apply the stack again to report again."
    }
  }
}
