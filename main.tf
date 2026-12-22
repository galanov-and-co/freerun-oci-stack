# freerun's onboarding stack, applied by a tenancy admin through Oracle Resource Manager from the deploy link
# freerun makes.
#
# Everything is named after one freerun tenant, so the stacks of several tenants in one account never collide, and
# built in the tenancy's home region, through a provider pinned to the home region read from the tenancy. The last step
# reports the IDs freerun needs, on every apply and on no destroy (modules/report): the report is the only way they
# reach freerun, and applying again sends it again.

terraform {
  required_version = ">= 1.5"
  required_providers {
    oci = {
      source  = "oracle/oci"
      version = "9.16.0"
    }
  }
}

# The region the admin applied from. Used only to read the home region.
provider "oci" {
  region = var.region
}

data "oci_identity_region_subscriptions" "all" {
  tenancy_id = var.tenancy_ocid
}

locals {
  home_region = one([for r in data.oci_identity_region_subscriptions.all.region_subscriptions : r.region_name if r.is_home_region])
  name        = var.tenant_name
  # The key with its line breaks restored: a web form can drop them.
  public_key_body = replace(replace(var.public_key_pem, "/-----[A-Z ]+-----/", ""), "/\\s+/", "")
  public_key_pem = join("\n", concat(
    ["-----BEGIN PUBLIC KEY-----"], regexall(".{1,64}", local.public_key_body), ["-----END PUBLIC KEY-----", ""],
  ))
}

# Every resource below goes through this provider, pinned to the home region: IAM can be created only there, and
# Always Free A1 runs only there.
provider "oci" {
  alias  = "home"
  region = local.home_region
}

data "oci_identity_availability_domains" "home" {
  provider       = oci.home
  compartment_id = var.tenancy_ocid
}

# The compartment keeps the provider's default enable_delete = false: a destroy leaves it in place, empty, and a
# later apply under the same name adopts it.
resource "oci_identity_compartment" "tenant" {
  provider       = oci.home
  compartment_id = var.tenancy_ocid
  name           = local.name
  description    = "freerun hosts for tenant ${var.freerun_tenant_id} (${var.github_account})"
  freeform_tags  = local.tags
}

resource "oci_identity_user" "robot" {
  provider       = oci.home
  compartment_id = var.tenancy_ocid
  name           = "${local.name}-robot"
  description    = "freerun's robot for tenant ${var.freerun_tenant_id} (${var.github_account}); API key only"
  # Identity domains refuse a user without a primary email; the robot gets a non-routable one (RFC 2606 .invalid).
  email         = var.robot_email != "" ? var.robot_email : "${local.name}-robot@robots.freerun.invalid"
  freeform_tags = local.tags
}

resource "oci_identity_user_capabilities_management" "robot" {
  provider                     = oci.home
  user_id                      = oci_identity_user.robot.id
  can_use_api_keys             = true
  can_use_auth_tokens          = false
  can_use_console_password     = false
  can_use_customer_secret_keys = false
  can_use_smtp_credentials     = false
}

resource "oci_identity_api_key" "robot" {
  provider   = oci.home
  user_id    = oci_identity_user.robot.id
  key_value  = local.public_key_pem
  depends_on = [oci_identity_user.robot]
}

resource "oci_identity_group" "robots" {
  provider       = oci.home
  compartment_id = var.tenancy_ocid
  name           = "${local.name}-robots"
  description    = "freerun's robot for tenant ${var.freerun_tenant_id}"
  freeform_tags  = local.tags
  depends_on     = [oci_identity_user.robot]
}

resource "oci_identity_user_group_membership" "robot" {
  provider   = oci.home
  user_id    = oci_identity_user.robot.id
  group_id   = oci_identity_group.robots.id
  depends_on = [oci_identity_user.robot]
}

# The robot's calls are accepted only from Cloudflare's published ranges, where freerun calls from. Any Cloudflare
# address passes, so this narrows where a leaked key works; the key stays the secret.
resource "oci_identity_network_source" "cloudflare" {
  count              = var.restrict_to_cloudflare ? 1 : 0
  provider           = oci.home
  compartment_id     = var.tenancy_ocid
  name               = "${local.name}-cloudflare"
  description        = "Cloudflare's published ranges, the only addresses freerun's robot calls from"
  public_source_list = var.cloudflare_cidrs
  freeform_tags      = local.tags
  depends_on         = [oci_identity_user.robot]
}

locals {
  where = var.restrict_to_cloudflare ? " where request.networkSource.name = '${local.name}-cloudflare'" : ""
  in_c  = "in compartment id ${oci_identity_compartment.tenant.id}"
  # The robot's only rights: hosts, their volumes and their network, in its own compartment. No quota rights, so it
  # cannot lift the quota below, and no account-type read: the stack reads that with the admin's rights.
  statements = [
    "Allow group ${oci_identity_group.robots.name} to manage instance-family ${local.in_c}${local.where}",
    "Allow group ${oci_identity_group.robots.name} to manage volume-family ${local.in_c}${local.where}",
    "Allow group ${oci_identity_group.robots.name} to use virtual-network-family ${local.in_c}${local.where}",
  ]
}

resource "oci_identity_policy" "robot" {
  provider       = oci.home
  compartment_id = var.tenancy_ocid
  name           = "${local.name}-robot"
  description    = "freerun's robot for tenant ${var.freerun_tenant_id}: hosts in its own compartment only"
  statements     = local.statements
  freeform_tags  = local.tags
  depends_on     = [oci_identity_user.robot, oci_identity_network_source.cloudflare]
}

# Quotas our credential cannot change, so a bug or a leaked key can start no shape but A1: every other shape at zero,
# A1 at 16 OCPU / 96 GB in each availability domain. The quota covers only this compartment.
locals {
  ad_count = length(data.oci_identity_availability_domains.home.availability_domains)
}

resource "oci_limits_quota" "a1_only" {
  provider       = oci.home
  compartment_id = var.tenancy_ocid
  name           = "${local.name}-a1-only"
  description    = "freerun tenant ${var.freerun_tenant_id}: only A1 hosts, 16 OCPU / 96 GB per domain"
  statements = concat(
    [
      "zero compute-core quotas in compartment ${local.name}",
      "zero compute-memory quotas in compartment ${local.name}",
    ],
    flatten([for ad in data.oci_identity_availability_domains.home.availability_domains : [
      "set compute-core quota standard-a1-core-count to 16 in compartment ${local.name} where request.ad = '${ad.name}'",
      "set compute-memory quota standard-a1-memory-count to 96 in compartment ${local.name} where request.ad = '${ad.name}'",
    ]]),
    # The zero statements also zero A1's regional quotas, which a launch checks besides the per-domain ones;
    # the regional ones are set to the per-domain sum, so the per-domain ones bind.
    [
      "set compute-core quota standard-a1-core-regional-count to ${16 * local.ad_count} in compartment ${local.name}",
      "set compute-memory quota standard-a1-memory-regional-count to ${96 * local.ad_count} in compartment ${local.name}",
    ],
  )
  freeform_tags = local.tags
  depends_on    = [oci_identity_user.robot, oci_identity_compartment.tenant]
}

# The hosts' network: outbound only, no inbound rule.
resource "oci_core_vcn" "hosts" {
  provider       = oci.home
  compartment_id = oci_identity_compartment.tenant.id
  display_name   = "${local.name}-vcn"
  cidr_blocks    = ["10.80.0.0/16"]
  freeform_tags  = local.tags
  depends_on     = [oci_identity_user.robot]
}

resource "oci_core_internet_gateway" "hosts" {
  provider       = oci.home
  compartment_id = oci_identity_compartment.tenant.id
  vcn_id         = oci_core_vcn.hosts.id
  display_name   = "${local.name}-igw"
  freeform_tags  = local.tags
  depends_on     = [oci_identity_user.robot]
}

resource "oci_core_route_table" "hosts" {
  provider       = oci.home
  compartment_id = oci_identity_compartment.tenant.id
  vcn_id         = oci_core_vcn.hosts.id
  display_name   = "${local.name}-rt"
  route_rules {
    destination       = "0.0.0.0/0"
    network_entity_id = oci_core_internet_gateway.hosts.id
  }
  freeform_tags = local.tags
  depends_on    = [oci_identity_user.robot]
}

resource "oci_core_security_list" "hosts" {
  provider       = oci.home
  compartment_id = oci_identity_compartment.tenant.id
  vcn_id         = oci_core_vcn.hosts.id
  display_name   = "${local.name}-egress-only"
  egress_security_rules {
    destination = "0.0.0.0/0"
    protocol    = "all"
  }
  freeform_tags = local.tags
  depends_on    = [oci_identity_user.robot]
}

resource "oci_core_subnet" "hosts" {
  provider          = oci.home
  compartment_id    = oci_identity_compartment.tenant.id
  vcn_id            = oci_core_vcn.hosts.id
  display_name      = "${local.name}-hosts"
  cidr_block        = "10.80.0.0/20"
  route_table_id    = oci_core_route_table.hosts.id
  security_list_ids = [oci_core_security_list.hosts.id]
  freeform_tags     = local.tags
  depends_on        = [oci_identity_user.robot]
}

# A budget alert to the tenant as a backstop, only when the admin gives an address.
resource "oci_budget_budget" "tenant" {
  count          = var.budget_alert_email == "" ? 0 : 1
  provider       = oci.home
  compartment_id = var.tenancy_ocid
  display_name   = "${local.name}-budget"
  description    = "freerun tenant ${var.freerun_tenant_id}: spend in its compartment"
  amount         = var.budget_amount
  reset_period   = "MONTHLY"
  target_type    = "COMPARTMENT"
  targets        = [oci_identity_compartment.tenant.id]
  freeform_tags  = local.tags
  depends_on     = [oci_identity_user.robot]
}

resource "oci_budget_alert_rule" "tenant" {
  count          = var.budget_alert_email == "" ? 0 : 1
  provider       = oci.home
  budget_id      = oci_budget_budget.tenant[0].id
  display_name   = "${local.name}-actual"
  type           = "ACTUAL"
  threshold      = var.budget_alert_percent
  threshold_type = "PERCENTAGE"
  recipients     = var.budget_alert_email
  message        = "freerun: Oracle charges in compartment ${local.name} passed the budget"
  depends_on     = [oci_identity_user.robot]
}

# Readiness check, which launches nothing: the account type, read with the admin's rights. A type it
# cannot read is not Pay As You Go: the list leaves no PAYG item, so `isPayg` is false and freerun's Ready stays
# blocked.
data "oci_tenantmanagercontrolplane_subscriptions" "account" {
  provider       = oci.home
  compartment_id = var.tenancy_ocid
}

# The tenancy's name, which freerun's confirm question shows ("Connect tenancy `acme`?"); the tenancy ID binds.
data "oci_identity_tenancy" "this" {
  tenancy_id = var.tenancy_ocid
}

locals {
  tags = { "freerun-tenant" = var.freerun_tenant_id }
  subscriptions = flatten([
    for c in data.oci_tenantmanagercontrolplane_subscriptions.account.subscription_collection : c.items
  ])
  # freerun's `StackReport` (its contract, packages/openapi/common.yaml).
  report = {
    tenantId       = var.freerun_tenant_id
    tenancyId      = var.tenancy_ocid
    userId         = oci_identity_user.robot.id
    compartmentId  = oci_identity_compartment.tenant.id
    homeRegion     = local.home_region
    keyFingerprint = oci_identity_api_key.robot.fingerprint
    isPayg         = contains([for s in local.subscriptions : s.payment_model], "PAYG")
    tenancyName    = data.oci_identity_tenancy.this.name
  }
}

# The stack's last step: send the IDs to freerun on every apply, after every other resource is built, so a report is
# stored only from an apply that built the rest. `test/order` fails if a resource is missing from this list.
module "report" {
  source = "./modules/report"
  url    = "${trimsuffix(var.freerun_api_url, "/")}/stack/report"
  token  = var.freerun_stack_token
  body   = jsonencode(local.report)
  depends_on = [
    oci_identity_compartment.tenant,
    oci_identity_user.robot,
    oci_identity_user_capabilities_management.robot,
    oci_identity_api_key.robot,
    oci_identity_group.robots,
    oci_identity_user_group_membership.robot,
    oci_identity_network_source.cloudflare,
    oci_identity_policy.robot,
    oci_limits_quota.a1_only,
    oci_core_vcn.hosts,
    oci_core_internet_gateway.hosts,
    oci_core_route_table.hosts,
    oci_core_security_list.hosts,
    oci_core_subnet.hosts,
    oci_budget_budget.tenant,
    oci_budget_alert_rule.tenant,
  ]
}
