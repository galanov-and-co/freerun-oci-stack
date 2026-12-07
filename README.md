# gco-runners-oci-stack

The Oracle Cloud stack a tenancy applies to connect to [gco runners](https://runners.galanov.co). gco runners runs your
GitHub Actions jobs on Arm (A1) hosts in your own Oracle Cloud account. This stack gives gco runners a robot user that
can start those hosts in one compartment, and nothing else.

You apply it once, as a tenancy administrator, from the **Deploy to Oracle Cloud** link on gco runners' setup page. The
link opens Oracle Resource Manager with this stack and gco runners' settings filled in.

## The form

| Field | What it is |
| --- | --- |
| GitHub account | The GitHub account gco runners will run jobs for. gco runners fills it in; check it is yours. |
| Budget alert email | Optional. Oracle emails this address when charges in gco runners' compartment pass the budget. Leave it empty for no budget. |

gco runners sets the rest and the form does not show them:
- the tenant ID and name;
- gco runners' public key;
- the API URL and a stack token that gco runners checks on each report;
- the network restriction.

## What it creates

Everything is built in your tenancy's home region and named after your gco runners tenant (`gco-runners-github-<id>`):

- **A compartment** for gco runners' hosts.
- **A network** in that compartment: a VCN, a subnet, a route to the internet and an egress-only security list. Hosts
  have no inbound access.
- **A robot user** that can sign in with gco runners' API key only (no console password, auth tokens or other
  credentials). The key's private half never leaves gco runners.
- **A group and a policy.** The robot can manage instances and volumes and use the network, in that compartment
  only. Its calls are accepted only from Cloudflare's published address ranges, where gco runners runs.
- **Quotas** on the compartment: every compute shape but A1 set to zero, and A1 capped at 16 OCPUs and 96 GB of
  memory per availability domain. The robot cannot change them.
- **A budget and an alert** on the compartment, if you gave an email.

The stack's last step sends gco runners the IDs it needs:
- the tenancy, compartment and robot user;
- the key's fingerprint;
- the home region and the tenancy's name;
- whether the account is Pay As You Go.

It reads the account type with your rights. gco runners shows the tenancy as ready only on Pay As You Go. The step runs
on every apply and on no destroy.

If the step fails, the job fails and its log shows gco runners' answer. Everything else the stack built stays, and you
can **Apply** again to send the report again.

## Removing it

In Resource Manager, open the stack and run **Destroy**, then delete the stack. The destroy removes everything the
stack made except the compartment. Oracle keeps a compartment unless deletion is enabled. It is left in place, empty,
and you can delete it from the Identity console. Applying the stack again later reuses it.

gco runners can no longer reach your account once the robot user is gone.

## Releases

Each release publishes `gco-runners-oci-stack.zip` and its `gco-runners-oci-stack.zip.sha256`. gco runners' link uses
the newest release. To check a zip you downloaded:

```sh
sha256sum -c gco-runners-oci-stack.zip.sha256
```

## Development

- `pnpm quality:local`: the guards, the check for plan references, `tofu fmt`, `tofu validate`, tflint, the type check
  and the tests. `TF_BIN` chooses the binary for the report step's test, `terraform` by default.
- `pnpm build:zip`: the release asset, in `dist/`.
- `pnpm test:apply`: the apply test against a real tenancy. It runs on demand only, from a machine with the OCI CLI
  signed in, with `STACK_RELEASE_TAG` naming the release to check.

## Licence

Apache-2.0. See [LICENSE](LICENSE).
