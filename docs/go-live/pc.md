# Prepare a PC to host the private beta

For whoever owns the PC. The beta runs on a Windows 11 Pro host, so it is up
only while that PC is on, Windows is signed in and Docker runs. This guide
makes that happen by itself as far as it safely can, and copies the backups
off the PC.

Do the parts in order; each step says how to check it and how to undo it.

- **PowerShell (admin)**: Start, type `powershell`, "Run as administrator".
- **Ubuntu**: Start, type `ubuntu`.
- In the commands, replace what stands between `<` and `>`, signs included.
- This repository is public. Never write a key, a password or what this guide
  finds on your PC into a file of it, an issue or a pull request.
- Prod's backup runs at 02:30. Restart nothing between 02:00 and 03:30.

| Part | What it gives | Your time |
| --- | --- | --- |
| 1 | the PC does not fall asleep, updates restart it only when you choose | 5 min |
| 2 | after an update's restart, everything starts without you; the disk is encrypted | 1 hour, prod down for a few minutes, twice |
| 3 | one command that says whether everything is up | 2 min |
| 4 | an encrypted copy of prod's backup off the PC, every day | 45 min, a new account |
| 5 | memory limits | 10 min, prod down for a few minutes |

## Part 1: power and updates

**1. Do not sleep.** While the PC sleeps, nobody can use the app. First write
down what Settings > System > Power says now about sleep and hibernation while
plugged in. Then, in PowerShell (admin):

```powershell
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
```

- Check: `powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE` shows
  `Current AC Power Setting Index: 0x00000000`. The screen may still turn off.
- Undo: the same two commands with the minutes you wrote down instead of 0.
- From now on, lock the PC (Windows + L) instead of shutting it down. It uses
  electricity day and night.

**2. Choose when updates may restart it.** Windows does not restart for
updates during "active hours", 18 at most. Choose an 18-hour window that covers
the backup (02:00 to 03:00) and the hours when people use the app: it can start
at 9 to 23, or at 0, 1 or 2. In PowerShell (admin):

```powershell
$start = <the hour it starts, a number from 0 to 23>
$p = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate'
if (-not (Test-Path $p)) { New-Item $p -Force | Out-Null }
Set-ItemProperty $p SetActiveHours 1 -Type DWord
Set-ItemProperty $p ActiveHoursStart $start -Type DWord
Set-ItemProperty $p ActiveHoursEnd (($start + 18) % 24) -Type DWord
```

- Check: Settings > Windows Update > Advanced options > Active hours shows
  your window.
- Undo: `Remove-ItemProperty $p SetActiveHours, ActiveHoursStart,
  ActiveHoursEnd` (after the line `$p = ...`). Your own setting is back.
- Do not switch updates off: this PC will be reachable from the internet.

## Part 2: starting by itself

What must come back, in order: Windows, a signed-in user, Docker Desktop (it
starts WSL), the kind cluster, the apps.

- **Docker Desktop starts when a user signs in**, not before
  ([setting](https://docs.docker.com/desktop/settings-and-maintenance/settings/)).
- **The cluster starts with Docker.** kind gives its container the restart
  policy `on-failure:1`. Docker's documentation says that policy does not
  survive a restart of Docker, but
  [kind chose it because it does](https://github.com/kubernetes-sigs/kind/blob/main/pkg/cluster/internal/providers/docker/provision.go),
  and so it was when we looked. Kubernetes then starts the apps.
- **So the only gap is the sign-in.** Two ways to close it:

| | Docker Desktop, with Windows signing you in (recommended) | Docker Engine inside WSL, started by a scheduled task |
| --- | --- | --- |
| Needs a signed-in user | yes; Windows does it after an update | no, on paper |
| Work to get there | one setting | a new cluster: prod's database, the Secrets and ArgoCD moved by hand |
| Risk | what signs you in is on the disk until the next start | WSL shuts itself down when nothing in Windows uses it, and Microsoft calls it [made for development](https://learn.microsoft.com/en-us/windows/wsl/faq#can-i-use-wsl-for-production-scenarios); people report [tasks that fail](https://github.com/microsoft/WSL/issues/10732) with nobody signed in |

**3. Docker Desktop at sign-in.** Docker Desktop > Settings > General: "Start
Docker Desktop when you sign in to your computer" is ticked. Undo: untick it.

**4. Check that the account has a password** (Settings > Accounts > Sign-in
options > Password). Without one, anyone at the keyboard is inside prod.

**Do not forget a new password.** For a local account, only the security
questions you set can help you back in;
[Microsoft's support cannot](https://support.microsoft.com/en-us/windows/reset-your-windows-local-account-password-86912508-e584-37cc-86eb-6e9b0542b5ba).
Resetting Windows instead removes the programs, and prod with them.

- Before you set it, save it in a password manager that you can open on your
  phone. If Windows asks for security questions, save those answers too.
- Check, before you go on: lock the PC (Windows + L) and sign in with the
  password itself, not with a PIN or a fingerprint.
- Undo: change it in the same place, while you are signed in.

**5. Check that the disk is encrypted (BitLocker).** Prod's database holds
health data, and step 6 leaves on the disk what signs you in. Without
encryption, whoever has the disk has both.

**The danger is the recovery key**, 48 digits. Windows asks for it when
something about the PC's start changes, such as a BIOS update or setting.
**Without it the PC cannot open its own disk: Windows, prod and the backups on
it are lost**, and
[Microsoft cannot recreate it](https://support.microsoft.com/en-us/windows/back-up-your-bitlocker-recovery-key-e63607b4-77fb-4ad3-8022-d6dc428fbd0d).
So go in this order, and do not go on when a check fails:

1. Start, type `BitLocker`, open **Manage BitLocker**. If BitLocker is on for
   C:, choose **Back up your recovery key**. If it is off, choose **Turn on
   BitLocker**; it asks where to save the key before it encrypts.
2. Save the key in **two places outside this PC**: for example your Microsoft
   account (if that choice is there) and a printout with your documents, or a
   USB stick kept elsewhere. A file on this PC does not count.
3. If you are turning it on: "Encrypt entire drive", "New encryption mode",
   keep the BitLocker system check, Continue. Do not restart yet. If it asks
   how to unlock the drive at startup, choose **Let BitLocker automatically
   unlock my drive**: with a PIN or a USB stick, every restart would wait for
   you.
4. **Compare.** In PowerShell (admin):

   ```powershell
   manage-bde -protectors -get C:
   ```

   Under "Numerical Password" it shows an `ID`. **Both** saved keys must carry
   the same one ("Identifier" or "Key ID"). The 48 digits under it are the key
   itself: no screenshot, and never into a chat. If there is no "Numerical
   Password", or its ID is another, your saved key does not open this disk:
   save it again with "Back up your recovery key" and compare again.
5. **Restart once**, with both keys at hand. Windows must start without asking
   for the key. If it asks, type it in, and ask for help before you go on.
6. **Wait** until `manage-bde -status C:` in PowerShell (admin) shows both
   `Percentage Encrypted: 100.0%` and `Protection Status: Protection On`. That
   can take hours; the PC and prod run meanwhile. Do not start step 6 or 7
   below before both are there.

**Before every visit to the BIOS**, and before a BIOS update, pause BitLocker
for one restart. In PowerShell (admin):

```powershell
Suspend-BitLocker -MountPoint C: -RebootCount 1
```

It [protects again by itself](https://learn.microsoft.com/en-us/powershell/module/bitlocker/suspend-bitlocker)
after that restart; check with `manage-bde -status C:`. Changed your mind:
`Resume-BitLocker -MountPoint C:`.

Undo step 5: undo step 6 first, then Manage BitLocker > **Turn off BitLocker**
(or `Disable-BitLocker -MountPoint C:`). It decrypts the disk, which takes
hours; nothing is lost. Keep the recovery key until `manage-bde -status C:`
says `Fully Decrypted`.

**6. Sign in by itself after an update.** Windows can sign the last user in
after an update's restart and lock the screen at once
([ARSO](https://learn.microsoft.com/en-us/windows-server/identity/ad-ds/manage/component-updates/winlogon-automatic-restart-sign-on--arso-)).
Your programs run behind the lock. In PowerShell (admin):

```powershell
$p = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
Set-ItemProperty $p DisableAutomaticRestartSignOn 0 -Type DWord
Set-ItemProperty $p AutomaticRestartSignOnConfig 0 -Type DWord
```

- The second 0 means: only while BitLocker is on and not paused. The value 1
  would do it without BitLocker too; Microsoft advises that only where nobody
  can steal the PC.
- **On a PC that no company manages, it is not only for updates:** it also
  works when you choose Restart or Shut down yourself. Windows keeps what it
  needs to sign you in on the disk until the next start, which ends signed in
  and locked, and then deletes it. Sign out before you shut down a PC that you
  give away or send to repair.
- It works only if you were signed in before the restart. Locked is fine;
  signed out is not.
- Undo: `Remove-ItemProperty $p DisableAutomaticRestartSignOn,
  AutomaticRestartSignOnConfig` (after the line `$p = ...`).

**7. Test it**, at a time when prod may be down for a few minutes, after part
3. Save your work, then in PowerShell:

```powershell
shutdown /g /t 0
```

This restarts as an update does. Note the time and **do not touch the PC for
10 minutes**. Then sign in and run the check of part 3. It worked if "kind
node ... up since" shows a time before you typed your password. If it shows a
later time, the sign-in did not happen: undo step 6 and plan to sign in
yourself after updates.

**What this does not cover: a power cut or a crash.** After those, Windows
waits at the sign-in screen until somebody signs in.

- In the BIOS, "Restore on AC power loss" (the name differs) set to "On" at
  least starts the PC again. **Pause BitLocker first**, as step 5 says.
- Microsoft's [Autologon](https://learn.microsoft.com/en-us/sysinternals/downloads/autologon)
  would also sign you in every time. **Not recommended.** Anyone who presses
  the power button gets your open desktop: prod's database, the cluster, your
  browser's accounts. And any program with administrator rights can read the
  stored password.

## Part 3: is everything up?

**8. Install the scripts.** In Ubuntu; it does not touch your checkout. Run it
again to update them:

```bash
haki_install() (
  cd ~/projects/haki && git fetch https://github.com/andrei-petrache/haki main || exit 1
  mkdir -p ~/.local/bin
  for s in pc-health offsite-backup offsite-restore-test; do
    f=~/.local/bin/haki-$s
    git show FETCH_HEAD:scripts/$s.sh > $f.new && [ -s $f.new ] && bash -n $f.new \
      && chmod 755 $f.new && mv $f.new $f || exit 1
  done
)
haki_install && echo "OK: installed" || echo "FAILED: run it again"
```

It must end with `OK: installed`. After `FAILED` (no internet, for example) the
scripts you had are still there and still work.

Undo: `rm ~/.local/bin/haki-pc-health ~/.local/bin/haki-offsite-backup
~/.local/bin/haki-offsite-restore-test`.

**9. Check**, after every restart. It only reads, and waits up to 15 minutes:

```bash
haki-pc-health --wait 15
```

The last line says `RESULT: prod, staging and ArgoCD are up`, or `something is
DOWN` with the first broken layer above it. Once part 4 is done, it adds `but
the copy of the backup off the PC needs you` when that is so.

| DOWN | Do |
| --- | --- |
| Docker | start Docker Desktop, wait 2 minutes |
| kind node | `docker start haki-control-plane` |
| Kubernetes, haki, argocd | wait 5 minutes; then ask Claude, with the output |
| app haki-prod Degraded, all else ok | the app works; last night's backup probably failed |

## Part 4: a copy of the backup off the PC

The nightly backup is on the same disk as the database: a dead or stolen PC
takes both. `offsite-backup.sh` runs every hour. It takes the newest dump and
its erasure log (who deleted their account, as numbers), checks both, encrypts
them on the PC, uploads them, reads them back, and deletes copies that are 29
days old. A dump over 26 hours old is never uploaded.

**Old copies go even when no new ones come.** The privacy text promises that
backups go within 30 days, so deleting does not wait until copying works again.
If copying fails for about four weeks, **no copy is left off the PC**. From the
third day without a new copy, the status and `haki-pc-health` say `WARNING`,
with the date after which there may be none.

### Where to

Prices from the official pages on 22 December 2026. A copy is far below 1 GB,
so both clouds should cost 0.

| | Cloudflare R2 (recommended) | Backblaze B2 | USB disk or another PC |
| --- | --- | --- | --- |
| Free | [10 GB, 1 million writes a month](https://developers.cloudflare.com/r2/pricing/); above: $0.0185 per GB a month | [10 GB](https://www.backblaze.com/cloud-storage/pricing); above: $6.95 per TB a month | the disk's price |
| In the EU | [yes, guaranteed per bucket](https://developers.cloudflare.com/r2/reference/data-location/) | [yes, Amsterdam](https://www.backblaze.com/docs/cloud-storage-data-regions), chosen when the account is made, for good | where you keep it |
| Account | Cloudflare, with an R2 subscription (a checkout, even at 0) | Backblaze | none |
| Deleting | deleted is gone | [old versions stay](https://www.backblaze.com/docs/cloud-storage-lifecycle-rules) unless the bucket keeps only the last one | deleted is gone, but only while the PC is on and the disk plugged in |
| Fire, theft | safe | safe | lost with the PC if it is in the same place |

R2, because deleting really deletes and the EU guarantee is per bucket.
Whichever you choose stores users' data for you, encrypted: the privacy policy
must name it.

### Set it up

**10. The tools.** In Ubuntu: `sudo apt install age rclone`. Check: `age
--version`. Undo: `sudo apt remove age rclone`.

**11. The key pair. The most important step of this part.** In Ubuntu:

```bash
age-keygen
```

It makes two keys on this PC and prints them, but saves nothing:

- `age1...` is the **public** key. It only locks. It goes on the PC.
- `AGE-SECRET-KEY-1...` is the **private** key. It opens every copy. Save it in
  two places that are not this PC: your password manager, and on paper with
  your documents. Then close the window. You paste it on this PC again for
  step 16, but **never save it here**: not in a file, a note or a screenshot.

**If you lose the private key, the copies are lost.** Nobody can open them, not
Cloudflare, not Claude. In both cases, lost or seen by someone else, make a new
pair:

1. Run `age-keygen` again and save the new private key as above.
2. `nano ~/.config/haki/offsite.env`: change **only** the line `AGE_RECIPIENT=`,
   to the new `age1...`. Leave the other lines: one is the secret of step 13,
   which Cloudflare does not show again.
3. Step 15: it must say `copying ... again for the new key`, then `OK`. If it
   says the backup is too old to send, that happens after the next nightly one.
   Then step 16, with the new key.

**The old key still opens the older copies**, until they are deleted, up to 29
days later. Keep it that long if you still have it. If someone else has it, also
make a new token (step 13) and delete the old one, so that they cannot get at
those copies with it.

**12. The bucket.** On dash.cloudflare.com: R2 > add the subscription > Create
bucket. Name `haki-backups`; Location: Specify jurisdiction > **European
Union** (it cannot be changed later). Leave public access off.

Then the bucket's Settings > Object Lifecycle Rules > Add rule: delete objects
**27 days** after upload. It works while the PC is off, too. Why 27: a dump is
at most 26 hours old when it is uploaded, and R2 deletes it
[typically within 24 hours](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)
of its day. Together that is 29 days and 2 hours at most.

**13. Its key.** R2 > Manage API Tokens > Create: permission **Object Read &
Write**, only for the bucket `haki-backups`. Keep the page open: the Secret
Access Key is shown once. Undo for 12 and 13: delete the token, then the bucket.

**14. The settings.** In Ubuntu:

```bash
f=~/.config/haki/offsite.env
mkdir -p ~/.config/haki && cd ~/projects/haki
[ -s $f ] || { git fetch https://github.com/andrei-petrache/haki main \
  && git show FETCH_HEAD:scripts/offsite.env.example > $f.new \
  && chmod 600 $f.new && mv $f.new $f; }
nano $f
```

It never replaces settings that are already there. If nano opens an empty file,
the download failed: leave with Ctrl+X and run it again. Replace the four values: the public key (`age1...`), the account ID in the
endpoint (keep `.eu.`), the Access Key ID and the Secret Access Key. Save with
Ctrl+O, Enter, Ctrl+X. For a USB disk, set `OFFSITE_REMOTE` to a folder on it
instead. Undo: `rm ~/.config/haki/offsite.env`.

**15. The first copy.** `haki-offsite-backup` ends with `OK: the backup of ...
is off the PC`. Check: the bucket shows two files ending in `.age`.

**16. Prove that it can be restored**, now and then once a month:

```bash
haki-offsite-restore-test
```

It asks for the private key (from the password manager; it is not shown and
not saved), restores the copy into a throwaway database in memory, and removes
it. `RESTORE OK` at the end, with the number of rows per table: `users` must be
about what you expect.

**17. Every hour, by itself.** In PowerShell, not admin:

```powershell
$a = New-ScheduledTaskAction -Execute 'C:\Program Files\WSL\wslg.exe' -Argument "-d Ubuntu -- bash -lc '~/.local/bin/haki-offsite-backup'"
$t = New-ScheduledTaskTrigger -Once -At '00:50' -RepetitionInterval (New-TimeSpan -Hours 1)
$s = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName 'Haki backup copy' -Action $a -Trigger $t -Settings $s
Start-ScheduledTask 'Haki backup copy'
```

- Check, a few minutes later: `haki-pc-health` shows the copy's last run, just
  now, with `OK`, and `Get-ScheduledTaskInfo 'Haki backup copy'` shows
  `LastTaskResult : 0`.
- Undo: `Unregister-ScheduledTask 'Haki backup copy'`, and in Ubuntu `kubectl
  --context kind-haki -n monitoring delete lease haki-offsite-copy`, which ends
  its alert.

### When it fails

Every run writes `~/.local/state/haki-offsite/status.txt`: `OK ...` or
`FAILED: <why>`, and `haki-pc-health` prints it. It also warns when that file
is over a day old: then the task itself does not run.

- **There is an alert.** `HakiProdBackupCopyOld` (critical) fires when the
  newest backup off the PC has been more than 26 hours old for some hours; the
  table of alerts in [`k8s/README.md`](../../k8s/README.md), "Monitoring", says
  how many. It reaches your phone once "Alerts on Telegram" there is done. It
  reads the Lease `haki-offsite-copy` in the namespace `monitoring`, which the
  first good copy creates: before that, it is silent.
- It goes by the dump's age, not the last run's, so it also fires when the copy
  works but the nightly backup does not. `HakiProdBackupOld` then says so too.
- **Nothing on the PC can alert while the PC is off.** "When the PC is off" in
  the same file has the check from outside.
- `status.prom`, next to `status.txt`, holds the same result as metrics.
  Nothing reads it today.

| `status.txt` says | Do |
| --- | --- |
| stopped while listing the copies | is the internet there, or the disk plugged in? Does the key of step 13 still exist? |
| the newest nightly backup is ... hours old | the nightly backup is the problem, not the copy: `k8s/README.md`, "Nightly backups" |
| could not be checked ... Docker did not run the check | Docker, not the backup: is Docker Desktop running? The reason is in the brackets |
| ... is damaged | that backup is bad, not the copy: ask Claude today, with the line |
| named for a time that has not come | the PC's clock is or was wrong. Set it right (Settings > Time & language > Date & time > Sync now). If it is right already, ask Claude before you move that file |
| ... files are 29 days old or more | normal after days with the PC off. Otherwise check the clock at once: when it is far ahead, every copy looks old, and each run deletes two nights |
| stopped by SIG... | the PC was shutting down, or the run took over 30 minutes. The next run tries again |

### Restore for real

On any PC with `age` and Docker: download the newest `haki-*.dump.age` and the
newest `erasures-*.jsonl.age` from the bucket, put the private key in a file
`key.txt`, then:

```bash
age -d -i key.txt -o haki.dump haki-<date>.dump.age
age -d -i key.txt -o erasures.jsonl erasures-<date>.jsonl.age
```

and go on with "Restore a backup" in [`k8s/README.md`](../../k8s/README.md).
Delete `key.txt` and both open files afterwards. Someone who deleted their
account after the last copy is not in its erasure log: usually at most a day's
deletions, to be repeated by hand.

What the copy does not protect from: someone who takes over this PC can delete
the copies too, with the key of step 13. They cannot read them, unless they are
there while you paste the private key. R2's bucket
locks would prevent that; that is a later, larger step.

## Part 5: memory

WSL, and Docker in it, may use
[half of the host's memory by default](https://learn.microsoft.com/en-us/windows/wsl/wsl-config#main-wsl-settings).
That is enough for prod alone. It can run out when other heavy work, such as
test runs, shares the PC. The first remedy is less of that on the PC that hosts
prod; the second is a little more room.

**18. Set the limits.** Settings > System > About shows the installed RAM. Take
half the host's RAM plus a little: with 16 GB, 9. Much more, and Windows itself
runs short, which is just as bad for prod. In PowerShell (not admin); a file
that is already there is kept, with a copy next to it:

```powershell
$f = "$env:USERPROFILE\.wslconfig"
if (-not (Test-Path $f)) { Set-Content $f '[wsl2]' -Encoding ascii }
elseif (-not (Test-Path "$f.before-haki")) { Copy-Item $f "$f.before-haki" }
notepad $f
```

Under the line `[wsl2]`, write these two lines (add `[wsl2]` too if it is not
there). If a line that starts with `memory=` or `swap=` is there already,
change it instead. Leave all other lines alone, and save:

```ini
memory=<half plus a little>GB
swap=8GB
```

**19. Apply it.** This stops prod for a few minutes, and `wsl --shutdown` ends
**everything that runs in Ubuntu**: open terminals, editors, tests, Claude
sessions. Save and close those first, and do not do it between 02:00 and 03:30,
around the backup. Then: right-click the Docker icon by the clock > Quit Docker
Desktop, `wsl --shutdown` in PowerShell, start Docker Desktop, and
`haki-pc-health --wait 15` in Ubuntu.

- Check: `free -g` in Ubuntu shows about your number under total memory (one
  less is normal) and 8 under Swap.
- Undo, in PowerShell, then step 19 again:

  ```powershell
  $f = "$env:USERPROFILE\.wslconfig"
  if (Test-Path "$f.before-haki") { Move-Item "$f.before-haki" $f -Force } else { Remove-Item $f }
  ```

## Tested, and not

CI runs `scripts/test-offsite-backup.sh` with made-up data on every pull
request: copy, deletion and restore against a local folder and a local S3
server, a run stopped halfway, old copies and a wrong clock, and the other
failures. Not tested before you do it: BitLocker (step 5), the restart (step 7
is that test), the real R2 (step 15), and the scheduled task once registered
(step 17).
