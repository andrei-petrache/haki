# Haki: privacy policy

> **DRAFT. NOT IN FORCE.** Nobody has approved this text and the app does not
> show it. It needs Andrei's approval, ideally after a lawyer reads it.
> `[CAPITALS IN BRACKETS]` are blanks to fill in. "Draft note" boxes and "Gap"
> numbers point to [README.md](README.md) and must be gone before publication.

Version: `[VERSION]`. In force from: `[DATE]`.

## 1. Who is responsible for your data

Haki is a small, free, private beta. One person runs it, from a computer at
home in Romania. That person is the "controller" of your data under the GDPR
(Regulation (EU) 2016/679), and is "I" in this text:

- Name: `[FULL NAME]`
- Postal address: `[POSTAL ADDRESS]`
- E-mail: `[CONTACT E-MAIL]`

There is no data protection officer. Write to the address above about anything
in this policy.

## 2. The short version

- Haki stores what you type into it: your e-mail address, your food diary, your
  workouts and, only if you agree, your body weight.
- There are no ads, no analytics and no tracking, and your data is not sold.
- You can download your data and delete your account yourself, in Profile.
- Some of this data says something about your health. Body weight has its own
  consent, which you can withdraw at any time.
- Haki is for people aged 16 or over.

## 3. What data, why, and on what legal basis

You give me this data yourself, except the estimates, which Haki calculates, and
the technical data in the last rows, which the service creates while you use it.

| Data | Why | Legal basis |
| --- | --- | --- |
| **Account**: e-mail address, password (only as a hash, which cannot be turned back into the password), when you last changed it, language, when the account was made | To give you an account, sign you in and keep others out | The contract with you, the terms of use: Art. 6(1)(b) |
| **Food**: your foods and their nutrition values, favourites, what you ate, how much, on which day and at which meal, quick entries, your daily calorie target | To keep your diary and add up your totals | The contract: Art. 6(1)(b). Where this counts as health data: your explicit consent, Art. 9(2)(a) |
| **Training**: exercises, workouts, sets, repetitions, weights lifted, programs, and the note you may add to a workout | To keep your training log | The contract: Art. 6(1)(b) |
| **Body weight** *(off unless you agree)*: your weigh-ins, the change in kg a week you aim for, and the weekly estimates Haki makes from your weight and your food diary | To show your trend, estimate the energy you use and suggest a calorie target | Your explicit consent: Art. 6(1)(a) and 9(2)(a) |
| **Record of your consent**: which text, version and language, when you gave it, when you withdrew it | To be able to prove it | Legal obligation: Art. 6(1)(c) with Art. 7(1) |
| **Password reset requests**: that you asked, and when | To limit how many are sent | The contract: Art. 6(1)(b) |
| **Messages you send me**: your address and what you write | To answer you | My legitimate interest in answering: Art. 6(1)(f). For a request about your rights, my legal obligation: Art. 6(1)(c) |
| **Server logs**: IP address, time, the address requested on the server (it can contain the words you searched for, a date or a scanned barcode), the page it came from, the result, browser type. An error report can also contain values you had just entered | To keep the service working and safe, and to find faults | My legitimate interest in a safe service: Art. 6(1)(f) |
| **Backups**: a copy of the whole database | To recover from a fault | My legitimate interest in not losing your data, and the duty to keep it safe: Art. 6(1)(f) and 32. For the health data in it: your explicit consent, Art. 9(2)(a) |
| **Deletion log**: your internal account number, when the account was made, what was deleted and when. No e-mail address | So that restoring a backup does not bring back what you deleted | My legitimate interest in making deletions last: Art. 6(1)(f) |

> **Draft note.** The app today asks for consent for body weight only. It does
> not ask before the food diary, so the "explicit consent" in the Food row is
> **not true yet** (Gap 1). Body weight, password reset and barcode scanning
> are switched off in production today. Delete a row if its feature stays off.
> Rewrite the Server logs row when the change to the logs is live (Gap 6).

You are not obliged by law to give me any data. Without an e-mail address and a
password there is no account. Everything else is up to you: what you do not
enter, Haki does not have.

Please do not write health details, such as injuries or illnesses, in workout
notes or in the names of foods. Haki does not need them.

## 4. Health data and your consent

Body weight is health data. Haki stores it only after you read a short text and
press "I agree".

You can withdraw that consent at any time, in Profile, without giving a reason
and without your password. Haki then deletes your weigh-ins and the estimates
at once, and your calorie target goes back to the number you set yourself. What
was done before stays lawful. The rest of the app keeps working. Copies in
backups go later: see section 6.

> **Draft note.** The weekly goal in kg is not deleted on withdrawal today
> (Gap 3).

**The adaptive target.** If you turn it on, a formula compares what you logged
with how your weight changed, over about three weeks, and suggests a daily
calorie number. This is automated, and it is "profiling" in the GDPR's words.
It changes nothing but the number the app shows you: no one decides anything
about you with it. You can turn it off at any time and set your own number.

## 5. Who gets your data

I run the database, so I am technically able to read what is in it. I do so
only when I must, to fix a fault or to answer your request.

I do not sell your data or give it to anyone for their own use. Other users
cannot see it. An authority can receive data only where the law obliges me to
give it.

> **Draft note.** None of the services below is in use today. Keep only those
> that are live on the day this text is published, with the provider's name,
> and only after a data processing agreement is in place (Gap 12).

| Service | What it would receive | Where |
| --- | --- | --- |
| **[NOT LIVE YET]** Cloudflare (the connection between you and the server) | Your IP address, and everything that passes between you and the app, which it decrypts and encrypts again on the way | Worldwide, including the USA. Safeguards: `[EU-US DATA PRIVACY FRAMEWORK / STANDARD CONTRACTUAL CLAUSES: CONFIRM ON THE DAY]` |
| **[NOT LIVE YET]** Backup store outside the home: `[PROVIDER]` | Backup files `[ENCRYPTED BEFORE UPLOAD: YES/NO]` | `[COUNTRY]` |
| **[NOT LIVE YET]** E-mail provider: `[PROVIDER]` | Your e-mail address and the password reset message | `[COUNTRY]` |
| **[NOT LIVE YET]** Mailbox for `[CONTACT E-MAIL]`: `[PROVIDER]` | The messages you send me and my answers | `[COUNTRY]` |
| **[NOT LIVE YET]** Uptime check: `[PROVIDER]` | Nothing about you: it only asks whether the site answers | `[COUNTRY]` |

**Open Food Facts [NOT LIVE YET].** When you scan a barcode, my server asks the
public database Open Food Facts about it. It sends the barcode only: not your
name, account or IP address. The product is then kept in a list shared by all
users, without your name or account.

Today no user data leaves the European Union. `[CHECK AGAIN ON THE DAY OF
PUBLICATION: NOT TRUE ONCE CLOUDFLARE IS IN USE, OR IF AN AI ASSISTANT READS
PRODUCTION DATA: GAP 12, GAP 17]`

## 6. How long data is kept

| Data | Kept until |
| --- | --- |
| Account, food, training | You delete the item or your account. There is no automatic deletion of unused accounts |
| Body weight and estimates | You delete them, withdraw the consent or delete your account |
| Records of consent | You delete your account |
| Password reset requests | Your next request, if they are over an hour old, or until you delete your account |
| Messages you send me | `[SET A LIMIT]` |
| Server logs | Newer lines push them out (about 50 MB for each part of the service) or that part is replaced. There is no fixed number of days `[SET A LIMIT: GAP 6]` |
| Nightly backups | Normally under 30 days. Old files are deleted by the next backup that works, so a file can stay longer while the computer is off or backups are failing |
| Backups made by hand before risky changes | `[SET A LIMIT: GAP 7]` |
| Deletion log | No end date today `[SET A LIMIT: GAP 8]` |

When you delete something, it disappears from the live database at once.
Backups made before that still hold it until they are deleted. If I ever
restore a backup, deleted accounts and withdrawn body weight data are deleted
again before anyone can use the restored copy. Single items you deleted, such
as one meal, could come back after a restore.

There is one limit. The list of those deletions is copied once a night. If the
database is lost before the next copy, the deletions made since the last one may
be missing from the list, and that data would come back. I would then tell users,
and ask anyone who deleted something in that time to do it again.

> **Draft note.** Before publication, check that a nightly backup has worked in
> production (Gap 7).

## 7. What is stored on your device

Haki sets no cookies. It keeps these things in your browser's storage, because
the app needs them to do what you ask:

- the key that keeps you signed in (it expires after 30 minutes);
- meals you logged without a connection, until they are sent;
- a workout you have not saved yet;
- the rest timer and its last length;
- your choice of kilograms or pounds, and of language;
- how far you got in the first setup (until you close the tab);
- a copy of the app itself, so it opens without a connection. It holds none of
  your data.

Logging out removes the key and the setup step. **Unsent meals and unsaved
workouts stay on the device** until you sign in again and send, save or discard
them. On a shared computer, do that before you log out. Deleting your account
removes them from the device you delete it on, not from your other devices. You
can clear everything in your browser's settings.

## 8. Your rights

| Right | How |
| --- | --- |
| **Access** and **a copy to take with you** | Profile, "Download my data": one JSON file, after you type your password. It leaves out your password hash and the date you changed the password, the server logs, the deletion log and the backups. Write to me about those |
| **Correction** | Change or delete entries in the app. To change your e-mail address, write to me: the app cannot do it yet |
| **Deletion** | Profile, "Delete account": at once, for good, after you type your password |
| **Withdrawing consent** | Profile, "Withdraw consent" |
| **Restriction** (keeping your data without using it, for example while we settle whether it is correct) | Write to me |

### Your right to object

**You can object at any time, for reasons to do with your own situation, to what
I do on the basis of my legitimate interest: the server logs, the backups, the
deletion log and the messages you send me.** Write to me. I then stop using that
data, unless I have compelling reasons that weigh more than yours, or need it for
a legal claim.

### How to write to me, and complaints

Write to `[CONTACT E-MAIL]`. It costs nothing. I answer within one month. The
law allows two more months for difficult requests; if I need them, I tell you
within the first month. I may ask you to write from the account's e-mail
address, so that I do not give your data to someone else.

**Complaints.** Please write to me first, so I can put it right. You can always
complain to the Romanian authority, or to the one in the EU country where you
live or work:

> Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter
> Personal (ANSPDCP), B-dul G-ral. Gheorghe Magheru 28-30, Sector 1, 010336
> București, [www.dataprotection.ro](https://www.dataprotection.ro/)

You can also go to court.

## 9. Age

Haki is for people aged 16 or over. Please do not make an account if you are
younger. If I learn that someone younger has one, I delete it.

> **Draft note.** Signup does not ask about age today (Gap 4).

## 10. Security

- Passwords are stored only as Argon2 hashes. I cannot read them.
- A sign-in lasts 30 minutes. Changing your password signs out your other
  devices.
- Sign-in attempts are limited, to slow down guessing.
- Downloading your data and deleting your account ask for your password.
- Each request reaches only the data of the account that makes it, and
  automatic tests check this.
- The database cannot be reached from the internet.
- Nightly backup files can be read only by the backup's own system account, and
  by me, as the computer's administrator. They are on the same computer as the
  database.

This is one person's project on a home computer. No system is perfectly safe,
and this one has no team watching it day and night. If a leak is likely to put
you at high risk, I will tell you without undue delay, as the law requires.

> **Draft note.** The connection is not encrypted by Haki itself today. Do not
> open the app to anyone before it runs over HTTPS, then add that here.

## 11. Changes to this policy

The current version and its date are always `[WHERE]`. If a change matters to
you, such as new data, a new purpose or a new service that receives data, I
tell you before it applies, by `[E-MAIL / A NOTICE IN THE APP]`. If the change
concerns something you consented to, I ask for your consent again.
