# tflint's bundled Terraform rules, all on (no corpus rule covers Terraform or OpenTofu).
plugin "terraform" {
  enabled = true
  preset  = "all"
}
