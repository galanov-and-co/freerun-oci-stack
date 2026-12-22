# freerun-oci-stack

The Oracle Cloud stack a tenancy applies to connect to [freerun](https://freerun.dev). freerun runs your
GitHub Actions jobs on Arm (A1) hosts in your own Oracle Cloud account. This stack gives freerun a robot user that
can start those hosts in one compartment, and nothing else.

You apply it once, as a tenancy administrator, from the **Deploy to Oracle Cloud** link on freerun's setup page. The
link opens Oracle Resource Manager with this stack and freerun's settings filled in.

## The form

| Field | What it is |
| --- | --- |
| GitHub account | The GitHub account freerun will run jobs for. freerun fills it in; check it is yours. |
| Budget alert email | Optional. Oracle emails this address when charges in freerun's compartment pass the budget. Leave it empty for no budget. |

The form also shows five values under "Filled in by freerun": your freerun account ID, the compartment's name,
freerun's public key, freerun's address and a setup token that freerun checks on each report. Leave them as they are.
If any of them is empty, open the link on freerun's setup page again instead of creating the stack.

## What it creates

Everything is built in your tenancy's home region and named after your freerun tenant (`freerun-github-<id>`):

- **A compartment** for freerun's hosts.
- **A network** in that compartment: a VCN, a subnet, a route to the internet and an egress-only security list. Hosts
  have no inbound access.
- **A robot user** that can sign in with freerun's API key only (no console password, auth tokens or other
  credentials). The key's private half never leaves freerun.
- **A group and a policy.** The robot can manage instances and volumes and use the network, in that compartment
  only. Its calls are accepted only from Cloudflare's published address ranges, where freerun runs.
- **Quotas** on the compartment: every compute shape but A1 set to zero, and A1 capped at 16 OCPUs and 96 GB of
  memory per availability domain. The robot cannot change them.
- **A budget and an alert** on the compartment, if you gave an email.

The stack's last step sends freerun the IDs it needs:
- the tenancy, compartment and robot user;
- the key's fingerprint;
- the home region and the tenancy's name;
- whether the account is Pay As You Go.

It reads the account type with your rights. freerun shows the tenancy as ready only on Pay As You Go. The step runs
on every apply and on no destroy.

If the step fails, the job fails and its log shows freerun's answer. Everything else the stack built stays, and you
can **Apply** again to send the report again.

## Removing it

Before you start, change `runs-on` in your workflows back to the label you had:
[freerun's site](https://freerun.dev/en/docs/leaving/) shows how.

Uninstall the freerun App on GitHub first. While the robot user exists, freerun can stop and remove its hosts; once
the stack is destroyed it can't, and hosts left behind keep running and cost money.

1. **Uninstall the App** in your GitHub account's or organization's settings, under GitHub Apps. freerun then stops
   your hosts and removes them.
2. **Wait until every instance in the compartment shows Terminated**, about 6 minutes. If one still does not after
   10 minutes, terminate it yourself and delete its boot volume.
3. **Destroy the stack.** In Resource Manager, open the stack and run **Destroy**, then delete the stack. That removes
   freerun's access and everything the stack made except the compartment.

Oracle keeps a compartment unless deletion is enabled. It is left in place, empty, and costs nothing; you can delete it
from the Identity console. Applying the stack again later reuses it.

## Releases

Each release publishes `freerun-oci-stack.zip` and its `freerun-oci-stack.zip.sha256`. freerun's link uses
the newest release. To check a zip you downloaded:

```sh
sha256sum -c freerun-oci-stack.zip.sha256
```

## Development

- `pnpm quality:local`: the guards, the check for plan references, `tofu fmt`, `tofu validate`, tflint, the type check
  and the tests. `TF_BIN` chooses the binary for the report step's test, `terraform` by default.
- `pnpm build:zip`: the release asset, in `dist/`.
- `pnpm test:apply`: the apply test against a real tenancy. It runs on demand only, from a machine with the OCI CLI
  signed in, with `STACK_RELEASE_TAG` naming the release to check.

## Licence

Apache-2.0. See [LICENSE](LICENSE).
