# Haki on the internet, from the home PC

How to give the private beta a public `https://` address through a
**Cloudflare Tunnel**: a small program in the cluster (`cloudflared`) opens a
connection from the PC out to Cloudflare, and Cloudflare sends visitors down
that connection. No port is opened on the home router, and the home address
stays hidden.

Prices, limits and terms were read on **22 December 2026**; the sources are at
the end. `haki.example.com` stands for the address you choose.

**Today nothing is public.** The files wait in `k8s/components/tunnel/`, which
no environment uses. It takes all of steps 1 to 6 to change that.

## What you decide first

1. **Cloudflare, or not?** Cloudflare decrypts all traffic, body weight and
   passwords included ("What Cloudflare can see"). The alternative that cannot
   is Tailscale Funnel ("Alternatives").
2. **The name.** Choose it once. A phone ties the installed app, the sign-in
   and entries not yet sent to the exact address; after a change everyone
   installs and signs in again, and unsent entries are lost.
3. **Who may sign up.** Today anyone who reaches the app can create an
   account, and the tunnel does not change that. Decide how sign-up is closed
   to people you did not invite; it must work before step 6.

Steps 1 to 5 open nothing. **Step 6 does, and starts with a checklist:** do not
go past it with a box unticked.

## What it costs

| What | Price |
|---|---|
| Cloudflare account, Tunnel, certificate | 0 (Free plan) |
| Domain at Cloudflare, `.com` | $11.17 a year |
| Domain at Cloudflare, `.app` | $8.20 the first year, then $14.20 |
| Domain at Cloudflare, `.dev` | $8.20 the first year, then $12.20 |
| `.ro`, bought from RoTLD | 12 EUR + VAT a year (RoTLD's 2017 announcement; check today's price). Cloudflare does not sell `.ro`: you would point it to Cloudflare's name servers at RoTLD |

The Cloudflare prices come from a price list that is not Cloudflare's own
(`.com` matches the registry's fee plus ICANN's); the checkout page shows the
real one, and VAT may be added. The PC's electricity is extra: the app is up
only while the PC is on, awake and online.

**Suggestion:** a `.app` or `.com` bought at Cloudflare: one account, one bill,
no name servers to set. Browsers open every `.app` address over HTTPS only.

## Step by step

You do steps 1, 2, 3, 5 and 6. Claude prepares step 4. Each step ends with how
to undo it.

### 1. Account and domain (costs money)

1. Open <https://dash.cloudflare.com/sign-up>, sign up, confirm the e-mail.
   **Signing up also accepts the data processing agreement:** Cloudflare makes
   it part of its self-serve agreement, with nothing separate to sign. Read
   [it](https://www.cloudflare.com/cloudflare-customer-dpa/) first, and keep a
   PDF of it with the date you signed up.
2. In your profile, under **Authentication**, turn on two-factor
   authentication. Whoever gets into this account can read and redirect the
   app's traffic.
3. In **Register domains**, search the name, **Purchase**, pay. Confirm the
   e-mail that follows, or the domain is suspended. It renews by itself.

**Undo:** in **Manage Domains**, turn off **Auto-renew**, at least 30 days
before the year ends. The year already paid is not refunded.

### 2. Create the tunnel (nothing is public yet)

1. **Networking → Tunnels → Create a tunnel**, name it `haki-prod`.
2. The next page offers a command to install the connector. **Do not run it**
   and leave the page: our cluster runs the connector. Open the tunnel from
   the list; on its **Overview** tab, the **Tunnel token** card holds a long
   text starting with `eyJ`. Copy it. It is a password; never put it in a
   chat, an issue or a file of the project.
3. In the Ubuntu terminal, paste this line, press Enter, then paste the token
   and press Enter (nothing shows while you paste):

   ```bash
   read -rsp 'Token: ' t; printf %s "$t" | kubectl --context kind-haki -n haki create secret generic haki-tunnel --from-file=token=/dev/stdin; unset t
   ```

   It answers `secret/haki-tunnel created`. Do this before step 4: without the
   Secret `cloudflared` does not start, and the promotion never finishes.

**Undo:** delete the tunnel in the dashboard, then
`kubectl --context kind-haki -n haki delete secret haki-tunnel`.

### 3. Allow the new kind of object

ArgoCD refuses kinds that are not on prod's list, and the tunnel brings one:
a NetworkPolicy, the wall that keeps `cloudflared` away from the database.
Without this step the promotion in step 4 fails. The change is one line in
`k8s/argocd/project-prod.yaml`, at the end of `namespaceResourceWhitelist`:

```yaml
    - { group: networking.k8s.io, kind: NetworkPolicy }
```

Claude opens the pull request, you merge it, then in the updated project
folder:

```bash
kubectl --context kind-haki apply -f k8s/argocd/project-prod.yaml
```

**Check:** this prints one line with `NetworkPolicy`; nothing printed means the
change is not in the cluster, so do not go on to step 4:

```bash
kubectl --context kind-haki -n argocd get appproject haki-prod -o yaml | grep 'kind: NetworkPolicy'
```

**Undo:** it does nothing by itself and may stay. To take it back, a pull
request removes the line, and you run the same `apply` again.

### 4. The pull request that switches it on

Ask Claude for it. It contains three edits:

1. `k8s/overlays/prod/kustomization.yaml`: `- ../../components/tunnel` under
   `components:`;
2. `k8s/scripts/check-manifests.sh`: `tunnel_overlay=k8s/overlays/prod`
   instead of `tunnel_overlay=""`, which lets prod, and only prod, have it;
3. `k8s/components/tunnel/kustomization.yaml`: the real address instead of
   `https://haki.example.com`. The checks refuse the placeholder.

CI rehearses these edits on every pull request
(`k8s/scripts/check-tunnel-switch-on.sh`), so they are known to pass.

**The project is public, so this pull request makes the address public too,**
before the app is there. Nobody can open it until step 6, but from then on
expect strangers to try it: that is why sign-up must be closed first.

You merge it, then run **Promote to prod** as always.

**Check:** `kubectl --context kind-haki -n haki get pods` shows
`haki-cloudflared` with `1/1`, and the dashboard shows the tunnel as healthy.
**Still nothing is public:** the tunnel has no address yet.

**Undo:** "For good", below. The published address cannot be taken back out of
the project's history.

### 5. Settings before the first visitor

In the domain's pages at Cloudflare:

| Where | Setting | Why |
|---|---|---|
| SSL/TLS → Edge Certificates | **Always Use HTTPS**: on | `http://` goes to `https://` |
| the same page | **Minimum TLS Version**: 1.2 | refuses old encryption |
| Caching → Configuration | **Browser Cache TTL**: Respect Existing Headers | otherwise phones may keep an old version of the app |
| Network | **Pseudo IPv4**: off (as it comes) | on, it would replace visitors' addresses with invented ones |
| Speed, Security, Analytics | leave off Rocket Loader, Bot Fight Mode, Web Analytics | they can add scripts to the pages, which our security rules block |

Add **HSTS** (same page as the first) only after a good week: 1 month, no
subdomains, no preload. It makes browsers refuse `http://` for that long, even
if you change your mind.

**Undo:** set each one back in the same place. Only HSTS cannot be undone at
once: browsers remember it for the month.

### 6. Open the door

Every box, on the same day, before the route:

- [ ] **Data processing agreement with Cloudflare** accepted (step 1), and the
      dated copy kept.
- [ ] **Privacy policy** approved by you and shown in the app. It names
      Cloudflare and says that data then leaves the European Union, with the
      safeguards; the sentence "Today no user data leaves the European Union"
      is gone (`docs/legal/README.md`).
- [ ] **Health-data consent, version 2,** in prod. Version 1 says Haki "shows
      it to no one else", which is no longer true once traffic passes through
      Cloudflare.
- [ ] **HTTPS:** Always Use HTTPS is on (step 5). Passwords must never travel
      over plain `http://`.
- [ ] **Sign-up closed:** you decided how, it is in prod, and you tried it:
      someone without an invitation cannot create an account.
- [ ] **No search words in the logs** (#337), in prod.
- [ ] **Logging out logs out every tab,** in prod. Since #326 a login lasts
      days, not 30 minutes, so a tab left open matters more.
- [ ] **The nightly backup works:** this prints last night's date:
      `kubectl --context kind-haki -n haki get cronjob haki-backup -o jsonpath='{.status.lastSuccessfulTime}{"\n"}'`
- [ ] **Alerts reach you** (#325): a test alert arrived on your phone.

"In prod" means promoted, not only merged: ask Claude to check each one
against the commit prod runs. The rest of the list for opening to other people
is in `docs/legal/README.md`, section 2, the rows marked "Before the beta".

Then: **Networking → Tunnels → haki-prod → Routes → Add route → Published
application**: pick the domain (and a subdomain, one level at most), and as
**Service URL**:

```text
http://envoy-haki-haki-0a8a4d78.envoy-gateway-system.svc.cluster.local:80
```

Select **Add route**. **From this moment the app is public.** Do the checks
below at once.

**Undo:** delete the route ("Switch it off at once").

## Check that it works

1. **On the phone, Wi-Fi off:** open `https://haki.example.com`; it has the
   padlock, and signing in works.
2. `http://haki.example.com` changes to `https://` by itself.
3. **The limit counts each person.** On the phone (Wi-Fi off), sign in with a
   wrong password 8 times quickly, until it says to wait. On the PC, at the
   same public address, signing in still works.
4. **Nobody can fake an address.** In the Ubuntu terminal:

   ```bash
   curl -s -o /dev/null -H 'CF-Connecting-IP: 192.0.2.1' -H 'X-Forwarded-For: 192.0.2.1' https://haki.example.com/api/ready
   kubectl --context kind-haki -n haki logs deploy/haki-frontend --tail=20 | grep /api/ready
   ```

   The log line starts with your home's public address. If it starts with
   `192.0.2.1`, switch the tunnel off and tell Claude. (No line at all means
   Cloudflare refused the forged request, which is fine too.)

## Switch it off at once

| From | How | Effect |
|---|---|---|
| Any phone or browser | Cloudflare dashboard → Networking → Tunnels → `haki-prod` → Routes → delete the route | the address stops reaching the app |
| The PC | `kubectl --context kind-haki -n haki scale deployment/haki-cloudflared --replicas=0` | the connection closes; ArgoCD does not start it again. Back on: `--replicas=1` |
| Anywhere, if all else fails | turn off the PC or its internet | everything stops |

The app stays usable on the PC, as today.

The second row is the one change made to prod by hand: Git does not hold the
number of `cloudflared` pods, exactly so that this works.

**If the token leaks:** in the tunnel's **Overview**, **Rotate token** with
**Also disconnect existing replicas**. Then delete the Secret
(`kubectl --context kind-haki -n haki delete secret haki-tunnel`), repeat
step 2.3 with the new token, and restart it:
`kubectl --context kind-haki -n haki delete pod -l app.kubernetes.io/name=haki-cloudflared`.

### Before a rollback

**If prod must go back to a commit from before the tunnel, switch the tunnel
off first** (the second row above). A rollback deletes nothing in prod, so
`cloudflared` would keep running and bringing visitors in, while the rules that
tell their addresses apart are gone: everyone shares one login limit, and one
person's wrong passwords lock everyone out.

1. `kubectl --context kind-haki -n haki scale deployment/haki-cloudflared --replicas=0`
2. The rollback, through **Promote to prod**.
3. The app stays off the internet. Turn the tunnel back on (`--replicas=1`)
   only after promoting a commit that has the tunnel again.

A rollback to a commit that already has the tunnel needs none of this.

### For good

In this order, for the same reason:

1. Delete the route, and scale to 0 as above.
2. Ask Claude for the pull request that reverts **all three edits** of step 4
   (with only the first one taken back, CI refuses it), and promote it.
3. Prod never deletes on its own, so delete what is left by hand:
   `kubectl --context kind-haki -n haki delete deployment/haki-cloudflared networkpolicy/haki-cloudflared secret/haki-tunnel`
4. Delete the tunnel in the dashboard and turn off the domain's renewal.

## What Cloudflare can see

The visitor's encryption ends at Cloudflare, which encrypts again for the way
to the PC. In between it handles everything in the clear: passwords as they are
typed, sign-in tokens, food, workouts and, once the feature is on, body
weight. **Body weight is health data (GDPR Art. 9), and the food diary may be
too.** The Free plan does not let you
choose the country where this happens (that is Regional Services, a separate
paid product).

What its documents say:

- **Data agreement.** Cloudflare acts as our processor. Its Data Processing
  Addendum (v6.4, 3 April 2026) is part of the free agreement; it foresees
  special categories of data, health included, and covers transfers outside
  the EU (Data Privacy Framework, standard clauses). Subprocessors are listed
  publicly.
- **"Protected health information" is forbidden** without Cloudflare's written
  consent (2.2.1 i). That is a term of US law for data held by healthcare
  providers, insurers and their partners. Haki does not look like one, but
  have whoever reviews the privacy policy confirm it.
- **No card payments** may be collected on a site with the free services
  (2.2.1 h). It matters if Haki ever takes payments on its own pages.
- **They can stop the service** at any time, with or without notice (8), with
  no liability for the free services (2.6). Keep the backups independent of it.
- **Video and large files:** the CDN may be limited for a site that mostly
  serves them. Haki does not.
- A new version of the agreement starts on **15 January 2027**; the health and
  suspension clauses read the same in it.

**For the privacy policy:** name Cloudflare as a processor through which all
traffic passes decrypted, and the transfer outside the EU (the drafts in
`docs/legal/` have the row ready, marked "not live yet"). Both are on the
checklist of step 6.

## IP addresses in our logs

An IP address is personal data. Without the tunnel our logs hold only addresses
from inside the cluster. **With it they hold every visitor's real address:**

| Log | Visitor's address |
|---|---|
| Envoy | yes, next to the time, path and browser, as long as its access log is on. #337 turns it off: then nothing |
| Nginx | yes, next to the time, path and browser, and so which addresses hit the login limit |
| Backend | no (it sees Nginx's) |
| `cloudflared`, on the PC | not expected: tunnel events and errors at level `info`. `debug` writes requests with their headers, and the checks refuse it |
| `cloudflared`'s live stream, in Cloudflare's dashboard | **yes, with the headers of every request, sign-in tokens included,** while someone watches it |
| Database, Prometheus | no |

**The live stream** has its own level, `debug` unless the viewer picks another,
whatever ours is. In your Cloudflare account it opens for whoever may edit the
tunnel and, since 22 October 2026, also for a role that cannot change
anything: **Granular Tunnel Read And Monitor** ("Cloudflare Tunnel - Granular
Connector cloudflared Read And Monitor"). **Do not give anyone that role, nor
any other role on the tunnel:** whoever watches the stream can take a user's
sign-in token and use their account. `cloudflared` has no documented
setting that turns it off (ours, `TUNNEL_MANAGEMENT_DIAGNOSTICS`, covers only
profiles and metrics). So keep two-factor authentication on, stay the only
member of the account, and do not open the stream to look around. We store
nothing from it.

**Search words.** Until #337 (`fix/log-privacy`) is in prod, the path in these
logs includes what was typed in the food and exercise search, next to the
address. With it, Nginx leaves that out. It is on the checklist of step 6.
Passwords and sign-in tokens are not in the logs on the PC, and reset links keep
their token after `#`, which browsers never send.

Nothing collects these logs elsewhere. Kubernetes keeps, per container, at most
5 files of 10 MiB and deletes them with the pod: a limit by size, not by time.
**For the privacy policy:** addresses are kept in technical logs for security
(the login limit, abuse), on our server. A promise like "at most 30 days" needs
a cleanup we do not have yet. Cloudflare keeps its own logs, with no fixed term
in its policy.

## Everything that depends on the public address

| What | Where it is set | With the tunnel |
|---|---|---|
| Encryption (TLS) | Cloudflare | Ends at Cloudflare's edge, on a free certificate that renews itself; covers the domain and one level below it. Encrypted again to `cloudflared`; plain HTTP only inside the PC |
| `http` → `https`, HSTS | Cloudflare (step 5) | Not in Nginx: it also serves the local `http://127.0.0.1` addresses |
| Links in password-reset e-mails | `PUBLIC_BASE_URL`, in the component | The public address. Never taken from the request, so a forged Host cannot change a link. Reset itself stays off in prod until there is an e-mail provider |
| Sign-in | none | No cookies: a token in the browser's storage, tied to the exact address |
| CORS | none, nothing to set | App and API share one address (`/api`), and the backend allows no other |
| Allowed hosts | the route in step 6 | Cloudflare sends only the published name. Nginx and the backend accept any name and use it for nothing that matters |
| Installed app (PWA) | `manifest.webmanifest`, `sw.js`: paths only | Works on any address. Its scope is the whole address, so give Haki a (sub)domain of its own, never a path |
| Security headers (CSP) | `frontend/nginx.conf.template`: `'self'` | Follows the address by itself |
| API documentation | FastAPI's default | `/api/openapi.json` becomes public. The code already is |

Known and harmless: `/assets` typed without the final slash redirects to
`http://…:8080`, which does not open. Nothing in the app links there.

## How a visitor's real address reaches the login limit

Nginx allows each address 6 sign-in attempts at once, then 5 a minute. Behind a
tunnel every visitor would arrive from `cloudflared`'s address, and one
person's wrong passwords would lock everyone out (reproduced in a test). So:

```text
visitor ─► Cloudflare ─► cloudflared ─► Envoy ─► Nginx ─► backend
             writes        passes        believes it   limits by it,
             the address   it on         from a pod    logs it
                                         only
```

- Cloudflare writes the address in `CF-Connecting-IP`, over anything the
  visitor sent. Envoy replaces `X-Forwarded-For` with it and gives Nginx that
  one address.
- Envoy believes the header only on a connection from a pod. A
  `kubectl port-forward` comes from `127.0.0.1`: whatever headers it carries,
  it counts as `127.0.0.1`.
- `k8s/scripts/check-client-ip.sh` proves it on the cluster, in a temporary
  namespace, with a stand-in for `cloudflared`. Run it before step 4.
- What stays open, as before the tunnel: another pod inside the cluster could
  forge an address. Whoever runs pods there has the whole app already.

An IPv6 home has billions of addresses, so Nginx counts its network (/64), not
the single address.

## Alternatives

| | Cost | Who can read the traffic | For the beta |
|---|---|---|---|
| **Cloudflare Tunnel, own domain** | about $8–14 a year | Cloudflare | Stable, own name, home address hidden. Prepared here |
| **Tailscale Funnel** | 0 | **Only the PC**: the certificate is on it | Name like `pc.something.ts.net`; still beta, with a speed limit nobody can change; the free plan is for non-commercial use. The best answer if Cloudflare must not see health data. It needs its own work for visitors' addresses |
| Cloudflare quick tunnel | 0 | Cloudflare | No: a new random name at every start, for tests only by its documentation |
| ngrok, free | 0 | ngrok | No: 1 GB and 20,000 requests a month, and a warning page before the app |
| Open a port on the router | about $8–14 a year | Only the PC | No: shows the home address, takes attacks directly, and many providers do not give a public address |
| Rented server (e.g. Hetzner) | 5.49 EUR a month + VAT for the smallest (1 GB of memory; sold out when checked). Haki with its cluster needs a larger one, which costs more | The server's company, in principle | The step after the beta: does not depend on the home PC |

## Sources

Read on 22 December 2026.

- Tunnel: [create](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/),
  [token](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/remote-tunnel-permissions/),
  [ports](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/tunnel-with-firewall/),
  [live log stream](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/monitor-tunnels/logs/),
  [the role that reads it](https://developers.cloudflare.com/changelog/post/2026-10-22-granular-read-and-monitor-ga/)
  and [what `debug` writes](https://github.com/cloudflare/cloudflared/blob/2026.12.2/proxy/logger.go),
  [free plan](https://www.cloudflare.com/plans/zero-trust-services/),
  [quick tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/)
- Settings: [visitor headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/),
  [certificate](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/),
  [Always Use HTTPS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/),
  [HSTS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/http-strict-transport-security/),
  [browser cache](https://developers.cloudflare.com/cache/how-to/edge-browser-cache-ttl/set-browser-ttl/),
  [Pseudo IPv4](https://developers.cloudflare.com/network/pseudo-ipv4/)
- Terms: [agreement](https://www.cloudflare.com/terms/) and
  [its version of 15 January 2027](https://www.cloudflare.com/terms-update/),
  [CDN terms](https://www.cloudflare.com/service-specific-terms-application-services/),
  [data processing addendum](https://www.cloudflare.com/cloudflare-customer-dpa/)
  and [how it applies](https://www.cloudflare.com/trust-hub/gdpr/),
  [privacy policy](https://www.cloudflare.com/privacypolicy/)
- Domains: [registering](https://developers.cloudflare.com/registrar/get-started/register-domain/),
  [renewal and refunds](https://developers.cloudflare.com/registrar/faq/),
  [price list (unofficial, 21 December 2026)](https://cfdomainpricing.com/),
  [RoTLD's yearly fee](https://rotld.ro/static/media/uploads/anunt_introducere_serviciu_mentenanta_anuala.pdf)
- Alternatives: [Tailscale Funnel](https://tailscale.com/kb/1223/funnel),
  [Tailscale plans](https://tailscale.com/pricing),
  [ngrok's free plan](https://ngrok.com/docs/pricing-limits/free-plan-limits/),
  [Hetzner Cloud](https://www.hetzner.com/cloud/regular-performance/)
