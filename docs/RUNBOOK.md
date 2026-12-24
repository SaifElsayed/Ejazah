# Runbook

## Local setup

You need Node 24.7 or later within 24 (`engines` in `package.json`; pnpm only
warns on an older Node, so check `node --version`), pnpm 9, a container runtime
and `openssl`. No third-party credential is needed. From a fresh clone:

```bash
pnpm install
pnpm db:generate          # the database client is generated from prisma/schema, never committed
cp .env.example .env
openssl rand -base64 32   # paste the output into ENCRYPTION_KEY in .env
pnpm infra:up             # postgres and redis (docker-compose.yml), on 127.0.0.1:5432 and :6379
pnpm db:migrate           # every migration in prisma/migrations, as the owner role
pnpm db:seed              # subjects, settings and one administrator, the same on every machine
pnpm dev                  # api (request + worker processes) and admin; the phone app runs on its own (below, note under T076)
```

`ENCRYPTION_KEY` is required in every environment, development included, and
each machine generates its own. Every other value in `.env.example` works
locally as it is. Rerun `pnpm db:generate` after any change under
`prisma/schema/`.

The database has two roles (research R-5). Migrations run as the owner
(`DATABASE_URL_OWNER`); everything else connects as the application role
(`DATABASE_URL`). On a new volume, `docker/initdb` creates the application role
with its development password. A volume created before that script existed
needs `docker compose down -v` once.

**Check that your data matches everyone else's.** The seed plants fixed rows
with fixed identifiers and fixed timestamps, so every machine holds the same
data:

```bash
pnpm db:seed:checksum
```

It prints one SHA-256 over every row of every table except the migration
history. It leaves out only the administrator's password hash and MFA secret,
which are random on each machine. Compare the value with a teammate: it must be
identical, whatever the date, the machine's time zone or its `ENCRYPTION_KEY`.
Running `pnpm db:seed` again changes nothing, so the checksum stays the same.

**Run the phone app on a physical device.** The app carries native modules
(Google and Apple sign-in, secure storage), so it runs as a development build
installed on the device, never in Expo Go. Its settings go in
`apps/mobile/.env` (ignored, like the root one), which Expo reads when it
bundles:

```bash
EXPO_PUBLIC_API_URL=http://<this machine's LAN address>:3000   # the API's origin; without it the app stops at launch
EXPO_PUBLIC_DEV_SIGN_IN=true                                   # the fake provider, below
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=                              # the Web OAuth client's ID: Google sign-in, below
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=                              # the iOS OAuth client's ID; unused until iOS ships
```

With `pnpm dev` running and the device on the same network:

```bash
pnpm --filter @ijazah/mobile exec expo run:android --device   # Android over USB: builds, installs, starts Metro
pnpm --filter @ijazah/mobile exec expo run:ios --device       # iOS: on macOS with Xcode only
pnpm --filter @ijazah/mobile dev                              # later, when only JavaScript changed: Metro alone
```

`app.json` names the Android package and the iOS bundle identifier
(`com.ijazah.app`) and the EAS project (B18, T090). Without a cable or Android
Studio, EAS Build's free plan makes the same development build from `eas.json`'s
`development` profile, an internal APK with the development client:
`npx eas-cli build -p android --profile development`.

**A new native module means a new development build.** Metro reloads
JavaScript only; a package with native code reaches the phone only in a build
made after it was installed, so an older build fails when the code first
calls it. `expo-web-browser` (the hosted checkout, Phase 2 T001) is one: after
it, the development build is rebuilt on EAS with the `development` profile
(the command above) and the new APK installed on the device. It needs no
`plugins` entry in `app.json`: its config plugin does nothing unless asked
for an option this app does not use.

**The build with the video packages (Phase 3, T017).** LiveKit's packages are native, so the
phone needs EAS build `725d593f-1f7d-4bd0-ad0e-fbc80737f685` (`development` profile, the build
T019's device check passed on, with the service that keeps the room alive while sharing) or a later
one. A build before the video packages fails when the room first calls the SDK; one before the
service loses the room while the screen is shared. Install it over the old one
with `adb install -r`, which keeps the app's data. A signature mismatch is reported, never answered
with an uninstall, which would erase that data.

**The fake provider.** One switch on each side. The API's
`SIGN_IN_PROVIDER=fake` (the `.env.example` value) selects the stand-in that
accepts an unsigned token (`platform/ports/sign-in/fake.adapter.ts`);
`env.schema.ts` refuses it outside development and test. The phone's
`EXPO_PUBLIC_DEV_SIGN_IN=true` adds «دخول تجريبي للتطوير» to the welcome screen
(`features/shared/auth/dev-sign-in.ts`), which signs in as one fixed person,
`dev-phone@ijazah.test`; a release build never shows it (`__DEV__` is false).

**Google sign-in for real (002:T148).** On Android the phone asks Credential
Manager for Google's ID token through the local module `modules/google-id`,
with the server's nonce in it, and the API's `SIGN_IN_PROVIDER=live` verifies
the token against Google's published keys. Apple waits for iOS. The owner's
steps, once:

1. In Google Cloud, set up the project's OAuth consent screen.
2. Create a **Web** OAuth client. Its ID is the API's `GOOGLE_CLIENT_IDS` (root
   `.env`) and the phone's `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`
   (`apps/mobile/.env`).
3. Create an **Android** OAuth client for `com.ijazah.app` with the SHA-1 of
   every key that signs the app: the local debug keystore
   (`keytool -list -v -keystore ~/.android/debug.keystore`) and the EAS key (`npx eas-cli credentials`, Android,
   `development`). The phone sends this client's ID nowhere; Google matches it
   by the package and the SHA-1.
4. Put the values in the two `.env` files yourself; they are never printed or
   committed.
5. Make a new development build (the module is native; see «A new native
   module means a new development build» above) and install it.
6. Start the API with `SIGN_IN_PROVIDER=live` to try it.

**The store build (002:T182, R3).** The store's bundle is made on EAS from
`eas.json`'s `production` profile: an Android App Bundle
(`android.buildType: app-bundle`), `distribution: store`, the EAS environment
`production`, and no `autoIncrement` (`appVersionSource` stays `local`, so the
repository holds the number). The command, once the steps below are done:
`npx eas-cli build -p android --profile production`. The `development`
profile is unchanged.

The EAS environment `production` holds these variables, set by the owner on
expo.dev (values there only, never in a file or a message):

- `EXPO_PUBLIC_API_URL`, the hosted API's origin (the app stops at launch
  without it);
- `EXPO_PUBLIC_WEB_URL`, the public site's origin (002:T267), where the app
  opens the Terms and the privacy policy; without it they open on the API's.
  Set it only once the site answers (`https://<domain>/privacy`);
- `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, the Web OAuth client's ID;
- `EXPO_PUBLIC_SENTRY_DSN` and `EXPO_PUBLIC_SENTRY_ENVIRONMENT`, and the
  secrets `SENTRY_AUTH_TOKEN` and `SENTRY_ORG` («Errors: from crash to fix»);
- the **file** variable `GOOGLE_SERVICES_JSON`, push's Firebase file (below).

`EXPO_PUBLIC_DEV_SIGN_IN` is never set there. `apps/mobile/.env` is not
uploaded to EAS (it is ignored), so a value missing from the environment is
missing from the build.

**The trial on two phones, before the upload (the owner, 2026-12-22).** The
`trial` profile is the `production` one, its environment, its channel and its
EAS key included, built as an APK the phones install from a link: `npx eas-cli
build -p android --profile trial`, from `apps/mobile`. It spends no version
code, since nothing is uploaded to Play. It is not Play's internal test, whose
members do not get the closed test until they leave it. Three checks belong to it:

1. Its runtime version on expo.dev equals `npx expo-updates
   runtimeversion:resolve --platform android` here («A fix without the store»).
2. An update published to the channel `production` reaches it (T249), before any
   store build listens on that channel.
3. It is uninstalled from both phones before the app is installed from Play:
   Play signs with another key, so Android refuses one over the other.

**The version code.** `app.json`'s `version` is the name people see, semantic
(`1.0.0`; `1.0.x` a fix, `1.x.0` features). `android.versionCode` is the number
Play compares, and the one the minimum-build gate (T184) and Sentry's
`app.build` read from the binary:

1. Before each build that will be uploaded to Play, raise `versionCode` by
   exactly one, in a commit of its own that changes nothing else.
2. Never reuse or lower a number. A number uploaded to Play is spent, even if
   that release never rolls out. A build that failed on EAS uploaded nothing,
   so the next attempt keeps the same number.
3. After the upload, tag that commit `android-vc-N` (N the version code) and
   add a row below.

| N | Version | Tag | Date | Track |
|---|---|---|---|---|
| 1 | 1.0.0 | | | |

**Push's set-up (`expo-notifications`; the owner's steps, once).**

1. Make the owner's Firebase project and, in it, an Android app for
   `com.ijazah.app`. Download its `google-services.json`. The file is never
   committed (`.gitignore`).
2. Upload it to EAS as the file variable `GOOGLE_SERVICES_JSON` in the
   `production` and `development` environments. `apps/mobile/app.config.js`
   names it as `android.googleServicesFile` only when the variable is set, so a
   local run without it needs nothing.
3. In the Firebase project, make the service account key for FCM V1 and upload
   it to EAS's credentials (`npx eas-cli credentials`, Android, Google Service
   Account Key for push notifications). Expo's push service sends with it.
4. Make a new development build and check on the phones that a push arrives
   (the phones day). With the file present, the Google sign-in plugin also
   applies Google's services plugin to the build: check sign-in on that build
   too.

A build without the file has no push token: the app asks nothing more of the
person and registers nothing, and never shows an error. The push's
small icon is `assets/icon/notification-icon.png`, the mark in white on
transparent at 96×96: Android draws it in one colour, so the launcher icon would
show as a plain square.

**The store key's SHA-1.** Google matches the Android OAuth client by the
package and the SHA-1 of the key that signs the installed app. For the store,
that is Play's app signing key: once the Play app exists (after T148), copy its
SHA-1 from Play Console (App integrity, App signing) and add
it to the Android client for `com.ijazah.app`, beside the debug and EAS keys of
step 3 above.

**The 12/5 «R3 close».** T182 stays open until each is done and noted in the
close's commit:

1. The icon and the adaptive icon in `app.json`, and the notification icon
   (above). Done 2026-12-21: `assets/icon/` holds them, drawn from
   `docs/design/redesign/logo/` (the word logo, white with the green, one icon
   in both modes; the mark in white for the notification, tinted `#2F7A56`);
   the opening screen follows the phone's mode through `expo-splash-screen`.
2. `npx expo-doctor` (it downloads itself: the owner's word), with no finding
   left unexplained.
3. The EAS `production` build.
4. The built bundle's merged manifest listed in the close's pull request
   (`bundletool dump manifest --bundle <file>.aab`): `SYSTEM_ALERT_WINDOW`,
   `READ_EXTERNAL_STORAGE` and `WRITE_EXTERNAL_STORAGE` must be absent. The
   release manifest is the proof: a development build's debug manifest keeps
   `SYSTEM_ALERT_WINDOW` for React Native's own overlays.
5. The Play signing key's SHA-1 on the Google Android client (above).
6. The source maps: the first event of that build in Sentry reads at the source
   line.
7. One device run on that build.
8. Play Console, App content, Foreground service: a declaration for
   `mediaProjection` (a teacher sharing the screen) and for `microphone` (the
   keep-alive while sharing), each with a link to a short video of the steps
   in the app, filmed on the phones day. Since 004:T104 the `microphone`
   declaration reads: «the lesson's live audio call kept running while the
   participant switches to another app, from joining the lesson until leaving
   or its end; a notification («الحلقة جارية») stays for the whole lesson»;
   its video shows a join, the app left, and the notification.
9. Play Console, Data safety: the table «The Data safety form» below, whole; it
   must say what the privacy policy says. «Encrypted in transit: yes»; a person can
   ask for deletion: in the app, and at `https://<domain>/delete-account`.
10. If the target audience includes ages under 13: Sentry's and Firebase's
    SDKs checked against the Families policy's self-certified SDKs first.
11. The version code's row above, and the tag `android-vc-1` after the
    upload.
12. Play Console, Countries, for the closed test and for production alike: never
    «all countries». The account is declared Non-trader, which Google allows only
    for an app not offered in the **European Economic Area and the United
    Kingdom**: leave out those 31 countries (the 27 of the European Union, Iceland,
    Liechtenstein, Norway and the United Kingdom).

**The Data safety form** (read from the code, 2026-12-23; Google asks the form and
the privacy policy to agree, for a closed test too). «Shared»: no, for every row:
the companies that hold data work for the platform. A new kind of data in the app
changes this table, the form and `/privacy` together.

| Google's type | Collected | Purpose | Optional |
|---|---|---|---|
| Name | yes: the shown name; a teacher's legal name; the name on a certificate | App functionality, Account management | no |
| Email address | yes | Account management, App functionality, Security | no |
| User IDs | yes: the account's id, on crash reports and in the video room too | App functionality, Analytics | no |
| Phone number | no, until the teacher's contact number is built; then yes | App functionality | no |
| Other personal info | yes: birth date, gender, time zone, the Google Play country, a teacher's bio, qualification and years | App functionality, Security | no |
| User payment info | yes: the saved card's brand, last four digits and token; a teacher's payout account, from the gateway's contract on. The full number is typed on the gateway's page and never reaches the app | App functionality | the card, yes |
| Purchase history | yes | App functionality | no |
| Other in-app messages | yes: the chat | App functionality | yes |
| Photos | yes: the profile photo, pictures in the chat | App functionality | yes |
| Videos; Voice or sound recordings | yes, «processed ephemerally»: only while the lesson runs, never stored | App functionality | the camera, yes |
| Files and docs | yes: identity and ijazah documents, a signature, files in the chat | App functionality, Security | a student's, yes |
| Other user-generated content | yes: a teacher's notes, reports, complaints | App functionality, Security | yes |
| Other actions | yes: bookings and attendance | App functionality | no |
| Crash logs, Diagnostics | yes (Sentry, with the account's id) | Analytics | no |
| Device or other IDs | yes: the push token, Firebase's installation id | App functionality | yes |
| Location, contacts, calendar, health, web history, installed apps, search history | no: the country is Google Play's, and a search is answered and not stored | | |

**A fix without the store (002:T249).** The store build carries
`expo-updates`: at each launch the app asks EAS for an update on its build's
channel (`production`) and runs it from the next launch on, never in the middle
of a lesson or a payment. An update reaches only a build whose native part it
matches (`runtimeVersion`'s `fingerprint` policy), so a change to a native
package, a permission, `app.json`'s icon, splash or plugins, a script in
`apps/mobile/package.json` or `google-services.json` needs a Play build; a change
to the screens, the texts or the app's JavaScript does not. The
fingerprint does not see `google-services.json`, so remember that one by hand:
`apps/mobile/.fingerprintignore` leaves out the folder EAS writes it to, since it
is on the build machine only and would give every build a fingerprint no update
made here can match.

`eas update` reads its `EXPO_PUBLIC_*` values from the EAS environment it names,
never from `.env`. So `development` and `production` each hold
`EXPO_PUBLIC_API_URL` and the others the app reads, with the visibility «plain
text» or «sensitive»: a «secret» one cannot be read here, and without the API's
address the update stops at launch. In both the address is https, the hosted
API's: an update is a release bundle, which refuses development's
`http://<LAN address>:3000`.

The steps, run from `apps/mobile`:

1. Commit the fix; it passes CI like any change.
2. `npx expo-updates runtimeversion:resolve --platform android` prints the same
   runtime version as the store build's page on expo.dev. If it does not, the
   update would reach nobody: a Play build is needed. Check it on the first build
   above all.
3. Try it on the owner's phone first: `npx eas-cli update --platform android
   --channel development --environment development --message "<what it
   fixes>"`. A development build never asks for an update by itself: open it from
   the development launcher's Updates screen, signed in to Expo.
4. Then the testers: `npx eas-cli update --platform android --channel production
   --environment production --message "<what it fixes>"`. The app fetches it at
   the next launch and runs it from the one after, so a person sees it at the
   second opening.
5. Sentry: upload that update's maps (`npx sentry-expo-upload-sourcemaps dist`,
   with `SENTRY_AUTH_TOKEN` and `SENTRY_ORG` set) so its crashes read at the
   source line. On Windows, first set `SENTRY_CLI_EXECUTABLE`, or it stops with
   `ENOENT`, to (from `apps/mobile`)
   `../../node_modules/.pnpm/@sentry+cli-win32-x64@3.8.0/node_modules/@sentry/cli-win32-x64/bin/sentry-cli.exe`.
6. If it breaks something: `npx eas-cli update:republish` the update before it on
   the same channel (expo.dev, the project, Updates, lists them). If it was that
   build's first update there is none before it: `npx eas-cli
   update:roll-back-to-embedded --platform android --channel production` returns to what the build carries.

The free plan serves 1,000 people a month who download an update; past them the
rest keep what they have, and the app runs on (EAS's Starter plan, $19 a month,
serves 3,000). Updates are not signed end to end (that is EAS's Production
plan, $199 a month): the Expo account's two-step sign-in is what keeps anyone
else from publishing to the channel, so its recovery codes stay outside the
computer. An update never changes the version code, so it never passes the
floor below.

**Raising the floor.** The minimum build admitted (`min_app_build`, T184)
blocks every older build until it is updated from Play, so it is raised only
by its rule, the one the setting's «i» in the panel states: for a security,
money or contract reason only; only once the new build is at 100% on every
Play track in use; only after its release health in Sentry is checked; and
never together with a change of the lowest Android version the app runs on.

**Where the mails land.** With `NODE_ENV=development` and
`EMAIL_PROVIDER=fake`, the email stand-in sends nothing and writes each mail,
one-time codes and invite links included, as a text file under
`<STORAGE_LOCAL_ROOT>/mail/` (`platform/ports/email/index.ts`). The path is
relative to the API's working directory: under `pnpm dev`, with the default
`.storage`, that is `apps/api/.storage/mail/`. A test run writes no mail.
The live sender is `EMAIL_PROVIDER=resend` (Resend, 002:T177), which a hosted
server runs as «Hosted deploy», «E-mail», says.

## Reset the local database

**A diverged database is rebuilt from the migrations, never patched (R-DB-2).**
A database has diverged when it holds anything the migrations in
`prisma/migrations/` did not create: a column, index or grant added by hand, a
`prisma db push`, a migration from another branch, or rows you added while
testing. Do not repair it with a hand-written `ALTER`, and never edit a merged
migration to match it (R-DB-1). Rebuild it:

```bash
docker compose down -v    # removes the containers and the postgres-data volume: every row is gone
pnpm infra:up             # a new volume, so docker/initdb creates the application role again
pnpm db:migrate
pnpm db:seed
pnpm db:seed:checksum     # must match a teammate's again
```

`pnpm db:reset` (`prisma migrate reset --force`, run as the owner) rebuilds in
place without recreating the volume: it empties the database and applies every
migration again. It does not run the seed, so run `pnpm db:seed` after it.
Before running it, check that `DATABASE_URL_OWNER` in `.env` points at your
local database: `--force` asks nothing, and every row there is deleted.

How to tell that a database has diverged: `pnpm db:seed:checksum` differs from
a teammate's on a database that holds only the seed. `prisma migrate status` is
not the test: it reads only the migration history, so it still reports
"Database schema is up to date!" after a column is added by hand.

## Migration workflow

A migration is **generated, extended by hand, reviewed, merged, then never
touched** (research R-6, R-DB-1). The schema is one file per module under
`prisma/schema/` (`base.prisma` holds the datasource, the generator and every
enum), and the migrations are folders under `prisma/migrations/`, applied in
name order. They run as the owner role: `prisma.config.ts` connects with
`DATABASE_URL_OWNER`, never the application role.

1. **Start from a clean database.** It must hold exactly the migrations on your
   branch, all applied (`pnpm db:migrate`), and nothing else; rebuild it if it
   diverged (above).
2. **Change the schema.** Edit the module's file in `prisma/schema/`. A new
   table must first exist in the ERD and in `packages/config/module-tables.json`
   (ERD §0).
3. **Generate the SQL** into a new folder, named with the UTC time and what the
   migration does, as the existing ones are:

   ```bash
   pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema --script \
     --output prisma/migrations/<YYYYMMDDHHMMSS>_<what_it_does>/migration.sql
   ```

   This compares the database `DATABASE_URL_OWNER` names with the schema and
   writes no database. `--from-migrations` would need a shadow database, which
   `prisma.config.ts` does not configure. The initial migration was generated
   the same way, from empty; its header names the command.

4. **Extend it by hand** with what the schema language cannot express, each
   statement under a `-- Hand-written` comment naming the rule it serves, as in
   `20261007000000_init`. The existing migrations show every kind: the `citext`
   extension and the check constraints of data-model.md §6
   (`20261007000000_init`); the two roles, their grants, `REVOKE DELETE` on the
   five tables and the default privileges
   (`20261007000100_roles_and_privileges`); partial unique indexes
   (`20261007000200_partial_unique_indexes`); the partial index on scheduled
   sessions (`20261007000300_scheduled_sessions_index`); the `btree_gist`
   extension and the two exclusion constraints on `sessions`
   (`20261007000400_booking_overlap`); and `REVOKE UPDATE, DELETE, TRUNCATE` on
   the append-only tables (`20261007000500_append_only_tables`). A migration
   that is only hand-written SQL, like the last five, is a folder you create and
   write yourself. A new table receives SELECT, INSERT, UPDATE and DELETE for
   the application role from the default privileges, so its migration revokes
   DELETE when the table carries `deleted_at`, and UPDATE, DELETE and TRUNCATE
   when it is append-only. Migrations carry no password (see the production
   roles below).
5. **Apply and check it:**

   ```bash
   pnpm db:migrate
   pnpm db:schema:check     # the ERD conventions, read from the live catalogue
   pnpm db:generate         # the client follows the schema
   pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema --script
   ```

   The last command must print `-- This is an empty migration.`: the schema and
   the migrations now describe the same database. Run `pnpm test:db-integrity`
   when the migration touches a constraint or a privilege.

6. **Review.** The reviewer reads every statement, generated and hand-written,
   against the ERD.
7. **Merge, then never touch it.** A mistake found later is fixed by a new
   migration (R-DB-1). Stage 3 of the pipeline holds this rule
   (`pnpm check:migrations`, T071): it compares the migrations with the base
   branch. It refuses a merged migration that was edited, deleted or renamed,
   and a new one whose name sorts before the base's last, naming R-DB-1.

**Why editing a generated migration is not editing a generated file.** R-PROC-9
forbids editing a generated file: the Prisma client, tRPC types, a lockfile by
hand. Those are rebuilt from a source of truth, so a hand edit is lost on the
next rebuild or leaves the copy disagreeing with its source. A migration is
generated once, as a draft. From the moment its folder exists, it is the source
of truth for the database: nothing regenerates it, and step 4 writes into that
source. Once merged, R-DB-1 makes it immutable. So the two rules never apply to
the same file at the same time: R-PROC-9 governs the generated client, which
`pnpm db:generate` rebuilds and nobody edits or commits, and R-DB-1 governs the
migration.

**A hosted deploy: migrate, then seed** (R2 T180). With the API and the
worker stopped, and before they start on a new release, a hosted deploy runs `pnpm db:migrate` (the
owner role, `DATABASE_URL_OWNER`) and then `pnpm db:seed` (the application
role, `DATABASE_URL`), in that order: a release's new settings reach the
database only through the seed, and a key no row holds throws at its first
read (FR-034). The seed inserts only the rows that are absent
(`ON CONFLICT DO NOTHING`, `prisma/seed.ts:315-322`), so a value an
administrator changed in the panel is never rewritten
(`tests/seed/seed.spec.ts:378-390`), and it is safe on every deploy. At
start-up the API and the worker each read the stored keys once against the
settings registry: a warn line with `reason` `settings_missing` names every
key no row holds, which means the seed was skipped: run it.
`settings_report_failed` means the keys could not be read. Neither line stops
the process.

## Add a module

A backend module arrives with two things before any code: its **ownership
statement** (the README's Owns and Never) and its **manifest entry**
(`packages/config/module-tables.json`). The lint rules read the manifest and
reviewers read the README, so a module without them is a module nothing checks.

The twelve modules are the ERD's twelve domains (ERD §1, ARCHITECTURE §4). A new
module, or a table moving between modules, changes those documents first,
through an ADR as ADR 0005 D2 and ADR 0007 D4 did, and only then the code
(R-PROC-2). A capability that would own no table is a service inside the
module whose tables it reads, as discovery is inside `catalog`.

1. **Manifest entry.** Add the module to `packages/config/module-tables.json`,
   keyed by its folder name, listing exactly the tables the ERD gives it. Each
   table belongs to exactly one key: `api/table-ownership` (R-API-6) refuses to
   load when a table has two owners, reports a database delegate whose table is
   in no entry, and refuses a repository that reaches a table its module does
   not own. `tests/seed/migrate-from-empty.spec.ts` also compares the migrated
   database's tables with the manifest, so a table missing from it fails there
   too.
2. **Folder and ownership statement.** Create `apps/api/src/modules/<name>/`
   with a `README.md` written before any code, in the shape the existing ones
   share (for example `apps/api/src/modules/booking/README.md`):
   - **Owns**: the manifest's tables for this module, and the line saying they
     are listed in `packages/config/module-tables.json`.
   - **Never**: what the module must not do, each prohibition with its rule id:
     whose tables it never writes, which module's internals it never reaches,
     which money, gender or time rule binds it.
   - **Shape**: which file holds the rules, which the queries, which the
     procedures, and what `index.ts` exports.
   - **Requirement ids**: the SRS and spec ids it implements, filled as they
     land.
3. **Public entry.** Add `index.ts`. It starts as `export {};` and is the only
   path into the module: `boundaries/no-deep-module-import` (R-API-3) refuses
   any import of a file below it from outside the module. What another module
   needs is exported here, with its own test.
4. **Code, as it is needed.** Rules go in a `*.service.ts`, queries in a
   `*.repository.ts` (the only kind of file that may import the database client,
   `api/no-orm-outside-repository`, R-API-2), procedures in a thin `*.router.ts`
   (`api/no-logic-in-router`, R-API-1), each spec beside its file. Files are
   named after the module, or after the aggregate when a module has several, as
   `modules/admin` does with `settings.service.ts` and `audit.repository.ts`. A
   file arrives with the task that first needs it, not as an empty shell.
5. **Wiring.** There is no registration in `app.module.ts`. A module's router
   joins the record in `apps/api/src/surfaces/app.router.ts` (the user surface)
   or `apps/api/src/surfaces/admin.router.ts` (the administrator surface, admin
   only, R-API-11), and its services are built where they are used, in
   `apps/api/src/main.ts` or `apps/api/src/worker.ts`. Outside the admin module,
   nothing imports `modules/admin` except those two entry points and
   `surfaces/admin.router.ts` (`boundaries/no-upward-admin-import`, R-API-4).
6. **Schema and coverage.** Its tables live in `prisma/schema/<name>.prisma` and
   reach the database through the migration workflow above. It joins the
   per-path coverage floor when it is created (ARCHITECTURE §13); the floors are
   configured by T086, still open.

## Common operations

**Provision the database roles in production** — migrations carry no
password. Before the first `pnpm db:migrate`, create the application role
(`CREATE ROLE ijazah_app LOGIN PASSWORD '…'`) with a password from the secret
store, or let the T065 migration create it without one and set it afterwards
with `ALTER ROLE ijazah_app PASSWORD '…'`. The owner role runs the migrations;
if the migration is to create the application role, the owner needs
`CREATEROLE`. The owner must also own the database, so that it owns schema
`public` through `pg_database_owner` and holds CREATE on the database: the
migrations grant usage on `public` and create the trusted extensions `citext`
and `btree_gist`, and both fail otherwise. In development the owner is the
container's superuser, so neither requirement shows there. Never give the application role ownership of anything or
membership in the owner role.

**Switch a port's adapter** — set the driver value in `.env` (for example
`STORAGE_DRIVER=s3`) and restart. No code change; every adapter is chosen in
`platform/ports/ports.module.ts`, including the payment gateway adapter
(`PAYMENT_GATEWAY`). The platform never holds money; it creates gateway orders
and confirms enrollments from signed webhooks (ADR 0007). Storage is `local`
by default, which writes the documents to disk as plaintext: outside
development and test it is refused at startup, naming `STORAGE_DRIVER` (002:T147),
so a hosted server sets `STORAGE_DRIVER=s3` with the five `S3_*` values.

**Switch the payment mode to live** (003:T109; SRS DEC-87, ADR 0025 D7) —
`PAYMENT_MODE` is required, `test` or `live`. In `test`, the closed test's
mode, only gateway keys without the live marks start, and the phone (at the
foot of «حسابي») and the console show «نسخة تجريبية». At the contract, which the gateway signs only
once the app is in production, set
`PAYMENT_MODE=live` with the gateway's live keys (`sk_live…`, `pk_live…`) and
`PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID` from contracting, check that every
teacher's payout account is verified (in `live` a checkout with no payee is
refused), and restart; no code change. **In `test` an approved teacher is shown
and booked with no payout account (002:T251, SRS DEC-166); from the restart in
`live` every teacher whose account the gateway has not verified disappears from
the students' app**, so the onboarding (003:T128) and the teachers' own accounts
come first. A mismatch refuses to start, naming the
key, never its value. The closed test's data is not carried to launch: the
database starts clean.

**Open the public site** (002:T290; the gateway approves an account only with a published site) — on
`https://<domain>`: one page, with links to the legal ones. Until it is opened the bare domain opens the
privacy policy. It carries no price (the owner, 2026-12-24), and the gateway's message of 2026-12-16 asks
for clear prices in pounds: ask it whether those inside the app are enough. On the server:

1. Only if the gateway asks to see a phone on the site itself: `ijazah-set-env PUBLIC_SITE_PHONE`, digits
   and spaces with a `+` first at most. Unset, the page gives the mail and the place (the owner, 2026-12-24).
2. Only if the gateway asks for the whole address: `ijazah-set-env PUBLIC_SITE_ADDRESS`. Unset, the page
   says «الجيزة، مصر».
3. Only once the app is in production on Google Play: `ijazah-set-env PUBLIC_SITE_STORE_URL`,
   `https://play.google.com/store/apps/details?id=com.ijazah.app`, which shows its buttons.
4. `ijazah-set-env PUBLIC_SITE`, the word `on`; `systemctl restart ijazah-api`; then
   `curl -sI https://<domain>/` answers 200.

To close it: the same with `off`.

**The support phone** (002:T290) — `ijazah-set-env SUPPORT_PHONE`, in the same form, then `systemctl restart
ijazah-api`. It shows in the privacy policy, §1, where the app opens it (`?from=app`), and neither on the site
nor on the policy the site and Google Play link. A build made before 002:T290 does not ask for it. To change it:
the same again. To take it away: `sed -i '/^SUPPORT_PHONE=/d' /etc/ijazah/api.env` and the restart. Neither
needs a new version of the app.

Before `live`, in this order:

1. **The store reviewer's booking is ended, and the panel's payments page is
   empty.** An order keeps no mode, so one made on a test card would stand among the
   real ones, its teacher's share due in «تحويلات المعلمين» for money nobody took.
2. **Paymob's written answer to two questions** (deep review 3, L4-3): when our
   answer to a callback times out or is not 200, does it send the callback again, how
   many times and for how long; and does the inquiry by our order answer on the live
   account. Until an order asks the gateway once before it is called expired (not
   built), a payment whose callback was lost shows as an expired order.
3. Until that is built, once a day: Paymob's list of paid orders beside the panel's
   payments. One that is paid there and expired here is settled from Paymob
   (the callback sent again from its dashboard, or a refund).

Then the keys and the restart above, and «الحجوزات الجديدة» on last.

**Before production: what the closed test changed goes back** (002:T253; the
owner, 2026-12-22). Done in this order and ticked in T253, each checked on the
phone or in the panel. Nothing is applied for on Play before 1 to 6 are done.

| # | During the closed test | Before production |
|---|---|---|
| 1 | testers' accounts, teachers, bookings, chats and **files** | a clean database: a backup first, its two «ok» lines read. Then, before the new database: **empty the bucket `ijazah-documents`** in Cloudflare's dashboard (R2, the bucket, «Empty bucket»), and flush Redis's queue (`redis-cli` with its password, `FLUSHALL`, both services stopped). ⚠️ No way back 14 days later, when the backup drops its copies too, so the owner does it himself; never after the reviewer's accounts are made. Then migrate, seed, the administrators and the reviewer's accounts again. The reviewer's booking is a **free assessment**: no order, so nothing falls due; his teacher's packages are turned off after it |
| 2 | settings changed for a trial | none carried: the seed's values, then the owner's prices and countries |
| 3 | bookings open, paid with test cards | «الحجوزات الجديدة» **off** in the panel until `PAYMENT_MODE=live`: otherwise anyone books without paying. After 1 and 2, since the seed turns bookings on; **tried from the phone last, right before applying** |
| 4 | Google's consent screen in «Testing», the owner's address as its support | «In production», with an address that is not personal |
| 5 | reports marked `closed-test` | `production` in `SENTRY_ENVIRONMENT`, `VITE_SENTRY_ENVIRONMENT` and EAS's `EXPO_PUBLIC_SENTRY_ENVIRONMENT`; the panel built again and a **new** store build, since both carry the value inside |
| 6 | an approved teacher shown with no payout account (T251, DEC-166) | the owner decides for the days between production and the contract: leave it (the app shows its teachers, booking off) or require the account again (no teacher is shown), which is a code change: the mode alone decides it today |
| 7 | `PAYMENT_MODE=test`, «نسخة تجريبية» at the foot of «حسابي», a trial country, no «حساب الاستلام» on a teacher's phone (T255) | at the contract, not before: «Switch the payment mode to live» above; it ends all four, and T251, by itself; look at the approved teacher's screen and account once after it |

**After Google Play has approved the production release:** turn on «جهاز واحد لكل
حساب» in the panel's settings (002:T284). It is off until then because the
reviewers sign in to one test account from several devices; the panel's home
says so at the top until it is on. Nobody is signed out by turning it on: each
account meets the rule at its next sign-in, and a device whose app is open is
asked first (002:T285).

**Someone cannot sign in because another device refuses them** (002:T285). With a
password: «نسيت كلمة المرور؟», which signs every device out. With Google or
Apple, or when the device is lost: once support is sure who is asking, the
person's page in the panel, «تسجيل الخروج من كل الأجهزة», with a reason; they
sign in again at once.

T252's limits are not the test's: they stay. The countries chosen in Play Console stay
as well: never the European Economic Area nor the United Kingdom (step 12 of
the store build's list above).

**Switch on prices in the student's currency** (the country batch, 006:T053 to
T066; ADR 0031) — in this order, on each database:

1. **Migrate, then seed.** The migration inserts the twenty countries, all on,
   and Egypt's 50% discount; it makes every active package inactive, since a
   price in pounds is no longer sold. The seed inserts the two assessment fees
   at 0 and the exchange rates' settings.
2. **The countries, off.** In the panel, turn every country off before anything
   else: they start on, and the first rate, fee and gateway would open payment to
   students whose app is still the old one. Turning one off refuses new holds and
   renewals' payments there at once; what is already paid goes on.
3. **The rates' source.** `EXCHANGE_RATE_PROVIDER=frankfurter` in the
   environment of both processes. It asks for no key; a hosted server refuses
   to start on `fake`.
4. **The first fetch.** Restart both processes; the worker's
   `fetch-exchange-rates` runs hourly at :15 and stores the day's rates. Look
   at the panel's exchange rates before going on: each currency has a rate in
   force, and the Lebanese, Syrian and Yemeni ones are near the market's. A
   reference rate far from it is set by hand there, with a reason. A currency
   with no rate cannot be paid in, and with none for the pound none can.
5. **The fees.** In the settings, two a track, in US cents: Egypt's
   (`assessment_price_egypt_usd_cents`,
   `recitation_assessment_price_egypt_usd_cents`) and every other country's
   (`assessment_price_usd_cents`, `recitation_assessment_price_usd_cents`).
   Egypt's discount (6) is taken off its fee too. While either of a track's
   two is 0 the track is not offered. Teachers then type their packages' prices in dollars and make them
   active again.
6. **Egypt's discount.** Check that it reads 50%, borne by the teacher and the
   platform, with no end, and enabled.
7. **The gateway, currency by currency.** Each currency needs its card,
   saved-card and split integrations. The pound's are the four keys of before;
   the others' card integrations are `PAYMENT_GATEWAY_CURRENCY_INTEGRATIONS`
   (`SAR=…,KWD=…`). In the same form, `PAYMENT_GATEWAY_CURRENCY_SPLIT_INTEGRATIONS`
   are their split ones: in `live` the server refuses to start while a currency
   of the first has none there, and in `test` its orders go unsplit.
   `PAYMENT_GATEWAY_CURRENCY_MOTO_INTEGRATIONS` are those their saved cards are
   charged on: without one, the currency has no automatic charge and the student
   pays each month by hand. A country whose currency has no card integration
   cannot pay, and the panel says why.
   Before the first order in a currency, settle with Paymob, in writing:
   - the unit of `amount_cents` in a currency of three decimals (KWD, BHD, OMR,
     JOD, TND, IQD, LYD): hundredths or thousandths, for a refund as for a
     charge. Leave such a currency out until one real test charge and one real
     refund of it have shown both;
   - which field of the callback, or of the transaction's inquiry, says the
     pounds a foreign order brought. None is read today, so an administrator
     records them for every such order (below);
   - whether the split and the saved card work in that currency, and on an
     integration of their own.
8. **The app's build.** The country comes from Google Play, read by a build that
   has the billing library. A build without it sends none, so its student sees
   dollars and cannot pay. Publish the new build to every Play track in use.
9. **The floor.** Raise `min_app_build` to that build by its rule («Raising the
   floor», above), so no student is left on a build that cannot pay.
10. **The countries, on, last.** In the panel, turn on each country to be sold in.
    This is what opens payment; the panel says why a country that is on still
    cannot pay.

**Record the pounds a foreign order brought** (FR-813) — while Paymob's callback
does not say them, an administrator does this for every paid order in another
currency; until then nothing of it falls due to the teacher, and the student's
sessions go on.

1. On the panel's home, open «مبالغ تنتظر التسجيل بالجنيه»: the paid orders that
   wait.
2. In Paymob's dashboard, find the transaction by the order's reference and read
   the pounds it settled.
3. On the order's panel, type that figure and the reason, check it beside the
   student's charge, and confirm. No money moves.
4. A wrong figure is corrected on the same panel while no release computed from
   the order is marked paid. Once one is, undo that mark first if it was made in
   error («التراجع عن الصرف»); if the teacher was really paid, the figure stays.

**A refund for lessons the student missed** (deep review 3, L1-1) — the app never
makes one: a lesson the student missed and the teacher attended is the teacher's
(SRS DEC-187). If an administrator refunds it all the same, as goodwill, in the
gateway's dashboard, the teacher's release takes its share of the refund off, as of
any refund. Example: 8 lessons of 200 EGP at 70 %, the last two missed; the teacher is
due 1,120; after a refund of 400 the panel shows 840. Add the difference (here 280) to
the transfer by hand, and write it in the release's reference.

**The store reviewer's account** — Google's reviewer opens the app from any
country, perhaps one not supported. In the panel, set the review account's
country to Egypt, with the reason, before each submission: an administrator's
country is taken before the one Google Play gives, in the app's next request.

**Open a webhook tunnel for a device run** — a cloudflared quick tunnel to a
proxy, never to the API: the API runs with `SIGN_IN_PROVIDER=fake` in
development, so anyone holding the tunnel's address could sign in as anyone.
The proxy passes only `POST /webhooks/payment` and, from Phase 3,
`POST /webhooks/video`, with the raw body and query unchanged, refuses a body
over 64 KB and answers 404 to everything else. Before giving a dashboard the
address, check from outside that `GET /health` answers 404 and that an
unsigned POST to each path is refused by the API itself. Afterwards close the
tunnel, the proxy, the API and the worker, set the gateway's callback back to
its default and delete the video provider's webhook
(`specs/003-booking/quickstart.md`, `specs/004-sessions/quickstart.md`
prerequisites; amended 2026-11-05).

**Branches** — cut every task branch from `develop` and name it
`Ejazah_app/<phase>/<task>`, for example `Ejazah_app/001-foundations/T001`
(a range: `Ejazah_app/001-foundations/T001-T005`). Open the pull request into
`develop`; `develop` merges into `main` by release pull request. Commit
subjects are `Ejazah_app(<phase>): <task id or range> description`, for
example `Ejazah_app(001-foundations): T001 create the pnpm workspace root`.

**Rebuild design tokens** — edit `tokens.json`, run
`pnpm --filter @ijazah/mobile tokens:build`, commit both files.

**Give the seeded administrator a password** — the seed writes it with no
usable password. On a development machine:

```bash
pnpm exec tsx scripts/dev/admin-invite.ts
```

It refuses unless `NODE_ENV` is `development`, `EMAIL_PROVIDER` is `fake` and
`ADMIN_PANEL_ORIGIN` is set, so it never sends a real mail. It only queues the
invite: the worker (`pnpm dev` starts it) writes the mail where the mails land
(Local setup). The link opens the panel's `/set-password`, then the second
factor's setup; save the recovery codes it shows once. Run it again for a fresh
link after `admin_invite_ttl_hours`; once a password is set it queues nothing.
When nobody knows an existing administrator's password, invite a new one the
same way (T097): `pnpm exec tsx scripts/dev/admin-invite.ts --email <x> --name <y>`
writes the row `admins.add` writes, with SQL, invited by nobody and with no audit
entry, refuses an address another administrator holds, and queues the invite.
A hosted server uses neither: its owner runs `scripts/ops/first-admin.ts`
(«The first administrator» and «When no administrator can sign in», under
«Hosted deploy»).
The panel calls the API at `VITE_API_URL` (in `apps/admin/.env`), and the API
answers it only when `ADMIN_ALLOWED_ORIGINS` lists `http://localhost:5173`.

**Reset an administrator's second factor** — another administrator does it,
never the one locked out (refused as `FORBIDDEN`): Settings → Admins, the
administrator, "Reset two-step verification", with a reason. It clears the
enrolment, rotates the secret, deletes the recovery codes and ends every open
session (`admins.resetMfa`, FR-173); the action is audited as
`admin.reset_mfa`, and the next sign-in repeats the setup. With a single
administrator nobody can do it, so add a second ("Add admin" on the same page,
its invite mail in the same folder) before you need one.

**Scale the profile photos stored before 002:T216** — `POST /uploads/photos`
stores a photo at 512 pixels on its long edge since that task; the ones stored
earlier keep their size until this runs, once, on that database:

```bash
pnpm exec tsx scripts/ops/scale-photos.ts           # counts, writes nothing
pnpm exec tsx scripts/ops/scale-photos.ts --apply   # scales them
```

`--apply` writes each smaller photo under its own key, so no row changes, and
there is no way back: the large originals are gone for good. It can run beside
the API (a photo replaced meanwhile leaves no file) and again (the second run
scales nothing). It prints counts only; a photo it could not read is counted
as failed and left as it was. A hosted server has nothing to scale: the route
scaled its first photo already.

## Capacity

**Password and one-time-code checks are expensive on purpose.** One Argon2id
verification (`platform/crypto/hashing.ts`, T069) costs about 51 ms, so one
process verifies about 33 a second under load. It scales by adding processes,
not threads. The rate limits `rate_limit_authentication` and
`rate_limit_one_time_code` (T103) must therefore stand in front of every
identity procedure that verifies: sign-in, the one-time-code check and password
reset. A verifying procedure without its limit lets one client take a whole
process.

**Reverse proxy and the live channel** (added 2026-11-05, the owner's decision;
`specs/004-sessions/research.md` R-324; PLAN.md, Phase 6, carries the same
notes for choosing the host). `GET /trpc/live.events` is a Server-Sent Events
stream that stays open while the app is in the foreground. The API sends a
ping comment every 25 s; the phone restarts a stream it hears nothing on for
60 s. A proxy in front of the API must therefore not buffer it, not compress
it, and not time it out between two reads in less than the ping.

- nginx (`proxy_http_version` defaults to 1.0 before nginx 1.29.7, so set it):

  ```nginx
  location /trpc/ {
      proxy_pass http://api:3000;
      proxy_http_version 1.1;
      proxy_set_header Connection "";
      proxy_buffering off;          # tRPC also sends X-Accel-Buffering: no
      proxy_cache off;
      proxy_read_timeout 120s;      # between two reads; must exceed the 25 s ping (default 60 s)
      proxy_send_timeout 120s;
      gzip off;                     # never compress text/event-stream
  }
  events { worker_connections 8192; }   # Debian and Ubuntu ship 768; each stream holds two
  worker_rlimit_nofile 16384;
  ```

- Caddy: `reverse_proxy api:3000` flushes `text/event-stream` at once and has
  no read timeout by default; do not apply `encode` to `text/event-stream`.
- Cloudflare in front, if ever: its 100 s idle limit is met by the 25 s ping.
- Serve the phone over HTTP/2 at the proxy, so the stream and the calls share
  one connection.
- Docker: `ulimits: nofile: 65536` on the proxy and the API services. Node
  needs no timeout change.
- A deploy's SIGTERM ends every live stream before the server closes (the
  owner's hard condition, `onShutdown` in `apps/api/src/main.ts`), so the
  deploy never waits on one; phones come back within 1 to 15 s.
- One API process only, until Redis pub/sub between processes lands (Not
  scheduled in `specs/004-sessions/tasks.md`): a second API process would miss
  the other's events. Scaling the API by adding processes waits for it.
- Memory: 10 to 30 KB per stream at the proxy is still an assumption. **Measured in
  Node** (T063 of `specs/004-sessions/tasks.md`, 2026-11-08, Node 24 on Windows,
  the process's working set, 500 streams of one account, no event sent): 200,528 KiB
  before, 273,252 KiB with the streams open, 214,904 KiB after they closed: about
  145 KiB per stream, above the 100 KB assumed until then.

## Hosted deploy

What 002:T147 asks of every hosted server (staging and production, from the
deploy days of 12/1 to 12/5). The configuration refuses a server that misses
the first two at startup, naming the key.

**Storage** — `STORAGE_DRIVER=s3` with the five `S3_*` values. `local` writes
the files to disk as plaintext and is refused outside development and test.
A `Retry-After` from S3 can stretch the client's one retry past the hourly
purge's 5 s transaction, which then rolls back (the owner's Q-A3 (a)): the
next run deletes the row, and an S3 DELETE of an object already gone is
harmless.

**The proxy and the client's address** — one proxy (Caddy, below) stands in
front of the API, and the API's port is reachable through the proxy only (the
note under T018): bind the API to the private network or to `127.0.0.1`, and
let no firewall rule open its port to the internet. Then set both keys:

- `TRUSTED_PROXY=X-Forwarded-For`, the header Caddy's `reverse_proxy` sends
  with the client's address as its last hop (the person's, behind Cloudflare's
  proxy too: «Cloudflare's address ranges»);
- `TRUSTED_PROXY_ADDRESS`, the proxy's own IP address as the API's socket
  sees it: `127.0.0.1` when Caddy runs on the same machine, the proxy
  container's address on a Docker network (give it a fixed one in the compose
  file). The API refuses `TRUSTED_PROXY` without it.

The header is then read only from that address, and its last hop only when it
is an IP address; any other peer, or a last hop that is not an address, counts
as the socket's own address, and the request logs once at warn, «The trusted
proxy's header was set aside for the socket's peer», with `reason`
`peer_not_proxy` or `hop_not_an_address`. Many such lines after a deploy mean
`TRUSTED_PROXY_ADDRESS` is not the proxy's address as the API sees it (check
the address the proxy connects from), or the port is open to others.

**E-mail** — the live sender is Resend (002:T177, SRS DEC-108), from the
sending domain `send.ijazahapp.com`, verified in Resend on 2026-11-26. Set
`EMAIL_PROVIDER=resend`, `EMAIL_FROM=no-reply@send.ijazahapp.com`,
`EMAIL_FROM_NAME=إجازة` and `SUPPORT_EMAIL=support@ijazahapp.com`, where
replies go; and `EMAIL_PROVIDER_KEY`, which the owner makes in Resend's
dashboard and sets on the server, never written anywhere by value. The API
refuses `resend` without the key, and a hosted server refuses the stand-in.
Resend's free tier sends 100 mails a day (3,000 a month); past it, a one-time
code is not delivered, the API logs one warn line, and no mail goes until the
quota resets at midnight UTC, so a launch needs the paid tier.

**Crash reports** (R3 T183) — `SENTRY_DSN` (the `ijazah-api` project's), and
the two optional keys `SENTRY_ENVIRONMENT` (`closed-test` or `production`)
and `SENTRY_RELEASE` (the deploy's git SHA); see «Errors: from crash to fix».

**Alarms** (002:T221) — three outside checks tell the owner when the server
goes quiet, which nothing running on it can do. Any free monitor with a web
check and any free «cron» check will do; proposed, on two accounts the owner
makes: UptimeRobot for the first, Healthchecks.io for the other two (read their
free plans on the day).

| Alarm | What calls what | Set it to |
|---|---|---|
| The API or its database is down | the monitor calls `GET https://<api host>/ready` | every 5 minutes; mail after two failures |
| The worker or Redis stopped | the worker's job `beat-heartbeat` calls `WORKER_HEARTBEAT_URL` (the check's ping address, in the worker's environment) | a period of 5 minutes, 10 minutes' grace |
| The backup did not finish | its systemd unit calls `BACKUP_HEARTBEAT_URL` (in `backup.env`), only after both commands succeeded | a period of 6 hours, 1 hour's grace |

A ping address is its check's only secret: whoever holds it can hide an outage.
Check each once: stop the worker for 16 minutes, and the mail comes. A beat
that does not arrive writes one warn line, «The worker’s beat did not arrive»,
with `reason`; the alarm is the outside mail. To silence the worker's alarm,
pause the check at the service: with the key removed, the schedule already in
Redis goes on and every run fails as an unknown job.

Two more come through Sentry, whose rules for a new issue and a regression
(«Errors: from crash to fix») mail them at once:

- `WebhookRefusedError`: a webhook (payment or video) refused an event. The
  first is reported at once, then at most one an hour with the count since.
  One alone may be a stranger's; many mean a changed or wrong secret
  (`PAYMENT_GATEWAY_WEBHOOK_SECRET`, the `LIVEKIT_*` keys), and paid orders
  or lessons are not being recorded. The log's warn lines carry the code.
- `DeliveryRefusedError`: the service that sends for us refused. Reported as
  above. `mail`: 429 is the day's or the month's quota spent, 401 or 403 the
  key or the domain; until it is mended nobody gets a sign-up code, and the
  app still says one was sent. `push`: `InvalidCredentials` or
  `MismatchSenderId` is the push key, and no phone gets a notification.
- `PaidOrderUnconfirmedError`: an order was paid five minutes ago and its
  enrollment is still not confirmed. The error line beside it names the
  `paymentId`; read why `confirm-enrollment` failed for it. Reported once for
  an order, and once more after a restart of the worker.

**After reading any alarm, press «Resolve» in Sentry.** Sentry joins the next one to
the same open issue and mails nobody; after «Resolve» it is a regression, and mails.
The same for `VideoEventsMissingError` and for the refused mails and pushes
(002:T275).

**The panel's host** — `deploy/Caddyfile` holds the panel's site block (research
R-18): Caddy serves the panel's build as static files with the browser
security headers and a closed Content Security Policy (SRS NFR-SEC-11). The
file names its eight values as environment placeholders, so the final domain
needs no change to it. The steps of 12/1, on the host:

1. Build the panel with the API's origin: `VITE_API_URL=https://<api host>
   pnpm --filter @ijazah/admin build` (the build lands in `apps/admin/build`;
   without the value the panel refuses to start).
2. Set the eight values in the Caddy service's environment: `ADMIN_SITE` (the
   panel's host, e.g. `admin.<domain>`), `ADMIN_BUILD_ROOT` (the build's path
   on the host), `API_ORIGIN` and `STORAGE_ORIGIN` (each `https://` and a
   host, no path), `SENTRY_ORIGIN` (`https://` and the host of
   `VITE_SENTRY_DSN`, so the panel's crash reports leave the browser; unset,
   they are refused and nothing else changes), `API_SITE` (the API's host,
   e.g. `api.<domain>`), `WEB_SITE` (the public site, the domain itself: its own
   page, the Terms, the privacy policy and the deletion page answer there, and
   nothing else of the API's; its DNS record comes first, or Caddy cannot get
   its certificate; unset, that site alone answers nobody: leave the line out, never
   set it empty, since Caddy then refuses the whole file) and `API_UPSTREAM` (the API's own address, as Caddy
   reaches it).
3. `caddy validate --config deploy/Caddyfile` with those values set: it must
   answer «Valid configuration». Then reload Caddy.
4. `curl -sI https://<admin host>/` and check each header the file sends:
   `content-security-policy` exactly as in the file with the three origins
   filled in, `x-content-type-options: nosniff`, `referrer-policy:
   no-referrer`, `strict-transport-security: max-age=31536000`,
   `x-frame-options: DENY`, and no `server` header. `curl -sI
   https://<admin host>/applications` answers the same page (the router's
   paths).
5. Open the panel in a browser, sign in, open a document and a dialog, and
   read the browser console for Content Security Policy violations: none may
   appear except Radix's dialog scroll-lock style, which the policy refuses on
   purpose (`style-src 'self'`, the owner's Q-A4 (a); the comment in
   `deploy/Caddyfile`), and, when a document opens, pdf.js's WebAssembly
   refusals: the policy has no `'wasm-unsafe-eval'` (`deploy/Caddyfile`),
   and pdf.js catches each one and draws the page with its JavaScript
   decoders (R2 T181). Any other one names a source the file must allow or
   code that must change.

The API's own site block is in the same file (T188): its `reverse_proxy` to
`API_UPSTREAM`, with the person's address as the only `X-Forwarded-For`
(«Cloudflare's address ranges», below), and nothing compressed (the live
channel's notes under «Capacity»).

**The documents bucket's CORS rule** (R2 T181) — the panel's document viewer
fetches a document's signed link from the browser (`apps/admin/src/lib/pdf.ts`,
`withCredentials: false`), so the documents bucket (`S3_BUCKET`) allows `GET`
from the panel's origin only, `ADMIN_PANEL_ORIGIN` exactly (scheme and host, no
path):

```json
[
  {
    "AllowedOrigins": ["https://<admin host>"],
    "AllowedMethods": ["GET"]
  }
]
```

On Cloudflare R2 it is set in the dashboard (the bucket, Settings, CORS
Policy), or with `npx wrangler r2 bucket cors set <bucket> --file cors.json`,
whose file wraps the same rule in Wrangler's own shape:
`{"rules":[{"allowed":{"origins":["https://<admin host>"],"methods":["GET"]}}]}`.
No other origin and no other method: the phone never reads the bucket from a
browser, and nothing writes to it but the API. The backup bucket (below) has
no CORS rule at all.

**The API's bind address** (R2 T181, Q-7 (a)) — `API_BIND_ADDRESS` is the one
address the API listens on; unset, it listens on every interface, as the phone
on a development network needs. By the server's shape:

- **The API on the host directly:** `API_BIND_ADDRESS=127.0.0.1`, and Caddy on
  the same host proxies to it.
- **The API in a container:** leave `API_BIND_ADDRESS` unset (inside a
  container `127.0.0.1` is the container's own loopback, which neither a
  published port nor Caddy can reach). Then either publish no port at all and
  run Caddy on the same Docker network, `TRUSTED_PROXY_ADDRESS` set to the
  Caddy container's fixed address on it; or publish the port as
  `127.0.0.1:<PORT>:<PORT>` only. Never `<PORT>:<PORT>`: Docker's own
  publishing writes its firewall rules ahead of ufw's, so a port Docker
  publishes on every interface is open to the internet whatever ufw says.

**The proxy check after a deploy** (R2 T181) — the API's site block proxies to
the API's own address (`API_UPSTREAM`: `127.0.0.1:<PORT>` on the host, the API
container's name and port on a Docker network). After the deploy, make one
call to a tRPC procedure through the proxy (sign in to the panel, or open the
phone app; `/health` does not read the header), then read the API's log since
the restart: no line «The trusted
proxy's header was set aside for the socket's peer» with `reason`
`peer_not_proxy` may appear. One means `TRUSTED_PROXY_ADDRESS` is not the
address the API's socket sees (see «The proxy and the client's address»): fix
it before opening the server to anyone, since every rate limit keyed on the
client's address would otherwise count the proxy.

**Cloudflare** (R2 T181, Q-9 (a)) — when the domain's DNS is on Cloudflare:

- SSL/TLS mode **Full (strict)**, never **Flexible**: Flexible sends Cloudflare's
  request to the server over plain HTTP, which Caddy answers with a redirect to
  HTTPS, so every page loops, and the hop to the server is unencrypted.
- **Email Address Obfuscation** (Security, Settings) is **off** before the proxy
  goes on: it rewrites the support address on `/privacy` and `/terms`, and the
  script that would put it back is refused by those pages' policy, so people
  would read `[email protected]`.
- Resend's records (the sending domain's SPF, DKIM and return-path records)
  are **DNS only** (the grey cloud), as Resend's dashboard gives them.
- The gateway's webhook reaches the API through Cloudflare's proxy like any
  request; its HMAC signature guards it, checked on the raw body. Nothing of
  Cloudflare's may answer it in the API's place: no challenge page or bot rule
  on the webhook's path.
- The live channel's ping stays under 60 s (it is 25 s,
  `LIVE_PING_INTERVAL_MS`), inside Cloudflare's 100 s idle timeout, so a quiet
  stream is not cut (see «Reverse proxy and the live channel» under
  «Capacity»).
- The proxy (the orange cloud) is switched on for the API's host only after the
  `deploy/Caddyfile` of T188 is loaded on the server («Cloudflare's address
  ranges», next). Without it every per-address limit counts Cloudflare's edges,
  many people sharing one count.

**Cloudflare's address ranges** (T188) — `deploy/Caddyfile` trusts only these
ranges as a proxy in front of it, and only from them takes the person's address
from `CF-Connecting-IP`; it then sends that address to the API as the only
`X-Forwarded-For`. With the proxy off, Caddy's client is the person, and
nothing changes.

- **Source:** <https://www.cloudflare.com/ips/>, 15 IPv4 and 7 IPv6 ranges.
- **Date:** read on 2026-12-08; the page says «Last updated: Sep 28, 2023».
- **How it is updated:** open the page before each deploy and on the first of
  each month, and compare its list with the one in `deploy/Caddyfile`. When the
  list or its «Last updated» date is not the one here, change the ranges in
  `deploy/Caddyfile` and in `tests/deploy/caddyfile.spec.ts`, and the dates there
  and here, in one commit; on the server run `caddy validate --config
  deploy/Caddyfile`, then reload Caddy. A new range that is missing
  opens nothing: the people behind it are counted by Cloudflare's address. A
  range that Cloudflare gave up must go, since its new owner could write any
  address in the header.

**First start** (002:T222; the owner's decisions 18, 24 and 30 of 2026-12-16) —
the whole order, once, on a new server. A step written elsewhere is named, not
repeated. The accounts, the keys and the payments are the owner's own steps.

1. **The machine.** Updates on; SSH by key only, passwords off; the firewall
   open on 22, 80 and 443 alone; Node by `.nvmrc` and pnpm by `package.json`;
   PostgreSQL 18 and Redis 7 or later, both on `127.0.0.1` only, Redis with a
   password; the Typst CLI at 0.15.1, its path in `TYPST_BIN`. Check from
   another machine that 5432, 6379 and the API's port do not answer. As done on
   the first server (Ubuntu 26.04, 2026-12-21; 002:T182's note of that day):
   Ubuntu's own PostgreSQL 18 and Redis 8 (it has no Redis 7, and 8 serves);
   Node 24 from NodeSource (Ubuntu's 22 is below `.nvmrc`) and pnpm by
   `npm i -g pnpm@<package.json's version>`; a 2 GB swap file (`/swapfile`,
   swappiness 10), so a build on a 4 GB machine does not run out of memory.
2. **The names.** DNS, TLS and «Cloudflare» (above). Check that the API's name
   and the panel's answer over HTTPS.
3. **The two buckets**, as «The two buckets and their two tokens» has them
   («Backups and restore»): jurisdiction `eu`, closed to the public, the CORS
   rule on the documents' alone, the 13-day lock on `db/` of the backups' alone.
4. **The environment file**, owner root, mode 0600, one for both processes. Every
   key of `.env.example` is read by name; on a hosted server these must be set,
   and a process started without one refuses, naming it:
   - `NODE_ENV=production`, `PORT`, `DATABASE_URL`, `REDIS_URL`,
     `ENCRYPTION_KEY`, `SUPPORT_EMAIL`; `DATABASE_POOL_MAX` and
     `DATABASE_SETTINGS_POOL_MAX` have defaults, and each process opens the sum
     of the two;
   - the four that only a hosted server asks for: `ADMIN_ALLOWED_ORIGINS` and
     `ADMIN_PANEL_ORIGIN` (the panel), `API_PUBLIC_ORIGIN` (the API),
     `TYPST_BIN`; beside them `WEB_PUBLIC_ORIGIN`, the public site, which a
     mail's link names (unset, the API's origin);
   - the proxy (`TRUSTED_PROXY`, `TRUSTED_PROXY_ADDRESS`; `API_BIND_ADDRESS` by
     the server's shape), the documents (`STORAGE_DRIVER=s3` and the five
     `S3_*`, `S3_ENDPOINT` being the `eu` one and `S3_REGION=auto`);
   - the live providers: `EMAIL_PROVIDER=resend` with its key and senders,
     `SIGN_IN_PROVIDER=live` with `GOOGLE_CLIENT_IDS`, `PUSH_PROVIDER=expo`,
     `EXCHANGE_RATE_PROVIDER=frankfurter`, `VIDEO_PROVIDER=livekit` with the
     three `LIVEKIT_*` and `VIDEO_MEDIA_KEY_SECRET`;
   - the gateway: `PAYMENT_GATEWAY=paymob`, `PAYMENT_MODE`, the
     `PAYMENT_GATEWAY_*` keys and `PUBLIC_WEBHOOK_ORIGIN` (the API's origin);
   - not refused when missing, and wanted: `SENTRY_DSN`, `SENTRY_ENVIRONMENT`,
     `SENTRY_RELEASE`, `WORKER_HEARTBEAT_URL`.

   `DATABASE_URL_OWNER` is not in it: only the shell that migrates holds it.
5. **The code.** `pnpm install --frozen-lockfile`, then `pnpm build` (with
   `VITE_API_URL` and `VITE_SENTRY_DSN` for the panel's build). The API's compile
   needs about 3.1 GB, more than Node allows itself on a 4 GB machine (it aborts
   with exit code 134): there, stop the API and the worker first, and build one
   package at a time with `NODE_OPTIONS=--max-old-space-size=4096 pnpm
   --recursive --workspace-concurrency=1 run build`.
6. **The database.** The two roles («Provision the database roles in
   production»), then migrate, then seed, as «Each deploy» (below) has them.
7. **The two processes**, as two systemd units; neither reads an environment
   file of its own, so the unit gives it:

   ```ini
   # /etc/systemd/system/ijazah-api.service; the worker's is the same with
   # Description=Ijazah worker and ExecStart=<node> dist/worker.js
   [Unit]
   Description=Ijazah API
   After=network-online.target postgresql.service redis-server.service
   Wants=network-online.target

   [Service]
   User=ijazah
   WorkingDirectory=<checkout>/apps/api
   EnvironmentFile=/etc/ijazah/api.env
   ExecStart=<node> dist/main.js
   Restart=always
   RestartSec=5

   [Install]
   WantedBy=multi-user.target
   ```

   `systemctl enable --now ijazah-api ijazah-worker`. Check `curl
   http://127.0.0.1:<PORT>/ready`, the line «Worker started» in the worker's
   journal, and no `settings_missing` line in either.
8. **Caddy**, and the checks of «The panel's host» and «The proxy check after a
   deploy». `deploy/Caddyfile` needs Caddy 2.7 or later; Ubuntu 26.04's own
   package is 2.6.2, so Caddy comes from Caddy's own apt repository
   (caddyserver.com, «Install», Debian/Ubuntu).
9. **The administrators.** «The first administrator», then a second from the
   panel.
10. **The video.** A LiveKit project of its own for production, «Automatically
    create rooms» off, its webhook `https://<api host>/webhooks/video`, its keys in
    the environment file. Then **one trial lesson on two phones, and its record in
    the panel shows both parties.** Without the webhook every lesson ends «لم يحضر
    أحد»: after three in a row with no video event an error report says so
    (`VideoEventsMissingError`), and nothing else does.
11. **The logs.** Both processes write to the journal and Caddy to its own log;
    the privacy policy promises they are gone within 90 days, so
    `MaxRetentionSec=90day` in `/etc/systemd/journald.conf` and `roll_keep_for
    2160h` on Caddy's log.
12. **The backup.** The timer, then one run by hand and its two lines read, then
    the restore drill, then the lock's check («Backups and restore»).
13. **The alarms.** «Alarms» (above): the monitor and the two beats, each tried
    once.
14. **The prices.** «Switch on prices in the student's currency». Its test charge
    while the countries are off: nobody can pay while every country is off. On
    the gateway's test keys, turn Egypt alone on, pay once with Paymob's test card
    from a test account, refund it from its case, and turn Egypt off. On the live
    keys do the same once with a real small payment, before the app is open to
    anyone. A currency of three decimals is tried from Paymob's own dashboard, and
    only once the gateway charges it: today it charges pounds alone (006:T067).
15. **Going back.** «If an update stops half way», below.

**Each deploy** (R2 T180) — stop the worker and the API, migrate, then seed,
then start the API and the worker. The old code never runs on the new tables
(002:T222): phones retry, and come back within seconds of the start. On the server, in this order:

```bash
pnpm db:migrate   # the owner role (DATABASE_URL_OWNER)
pnpm db:seed      # the application role (DATABASE_URL); inserts only absent rows
```

Before them `systemctl stop ijazah-worker ijazah-api`; after them `systemctl
start ijazah-api ijazah-worker`.

The whole order: write down the commit that runs (`git rev-parse HEAD`) and take a
backup, its two «ok» lines read; stop; the new code; install, generate and build,
**with `apps/api/dist` deleted first**, so that a build that failed cannot leave
yesterday's files looking like today's; migrate; seed; start; then `/ready` answers
200, the worker's journal says «Worker started», and neither journal says
`settings_missing`. A command whose output is cut with `tail` hides its failure
unless the shell runs with `set -o pipefail`.

Two things a deploy does not do by itself:

- **`deploy/Caddyfile`.** Where the release changed it (`git diff --stat <the commit
  written down> HEAD -- deploy/Caddyfile`), put the new file in its place on the
  server, after the API's start: any value it names for the first time is set
  before it, then step 3 of «The panel's host», `caddy validate` and the reload.
  The old file goes on serving the old pages, and no log says so.
- **The assessments' fees.** The release that gives Egypt a fee of its own
  (006:T085) inserts it at 0 for both tracks, and a track with either of its two
  fees at 0 is not offered in any country. The log has no line for it, since the
  rows exist: type Egypt's two in the settings at once («Switch on prices in the
  student's currency», 5).

**If an update stops half way** (deep review 3, L8-1) — the database never goes back:

1. Run the step that stopped once more. The likely causes, memory and the network,
   pass by themselves.
2. It stops again at the install or the build: check out the commit written down
   first, then the same install, generate, build and start. The old code runs on the
   new tables: a migration is never undone, so a release must be able to run on
   the tables of the one after it. If it cannot, go forward with a fix.
3. The migration stops: PostgreSQL undoes that migration's own statements, but
   Prisma keeps its name as failed and refuses every later one (`P3009`). Go back to
   the old commit as in 2, so that the platform runs; read the error; once its cause is
   gone, `pnpm prisma migrate resolve --rolled-back <the migration's name>` with
   the owner role's address, then `pnpm db:migrate` again. Check first that nothing
   of it was left (a migration with `CREATE INDEX CONCURRENTLY` can leave an
   invalid index: drop it).
4. Never restore a backup for this: it would lose the hours since it was taken.

The seed never rewrites a setting an administrator changed («A hosted deploy:
migrate, then seed» under «Migration workflow»). After the restart, neither
process's log may hold a warn line with `reason` `settings_missing`: one names
the keys no row holds, so the seed did not run on this database; run it.

**The first administrator** — after «migrate, then seed», with the worker
running and the live e-mail sender set, the server's owner runs, on the
server:

```bash
pnpm exec tsx scripts/ops/first-admin.ts --email <x> --name <y>
```

It is refused while any active administrator who can sign in exists (a
password set; a temporary lock still counts; the seeded `admin@ijazah.invalid`
never does), without the seeded administrator (run `pnpm db:seed` first),
without `ADMIN_PANEL_ORIGIN`, which the invitation's link is built from, and
without `REDIS_URL`, `DATABASE_URL` or `ENCRYPTION_KEY` (`redis_url_missing`,
`database_url_missing`, `encryption_key_missing`). It writes the administrator
as "Add admin" does, invited by nobody, records one audit entry,
`admin.bootstrap`, under the seeded administrator, which stands
for the platform, and queues the invitation; it prints the administrator's id,
never the address. The worker sends the mail. Its link opens the panel's
`/set-password` for `admin_invite_ttl_hours` (48 h): set the password, then the
second factor (scan the code into an authenticator app), and keep the recovery
codes it shows once in the password manager. Then add a second administrator
from the panel (Settings → Admins, "Add admin"), so that each can reset the
other's second factor («Reset an administrator's second factor»). If it
answers `invitation_not_queued`, the administrator is written and audited
but the queue failed or did not answer within 5 seconds: once Redis does, run
`--recover` (below) for that address.

**When no administrator can sign in** — when the last administrator who could
sign in has lost the password, the second factor, or both, the server's
owner runs, on the server, with the worker running:

```bash
pnpm exec tsx scripts/ops/first-admin.ts --recover --email <x> --reason <r>
```

In one transaction it clears that administrator's password and its date, the
second factor's enrolment (with a new secret), the recovery codes, the lock
and its count, and ends every open session; then it queues a new invitation,
and the next sign-in repeats the whole setup from its link. There is no way
back: the old password, second factor and codes are gone. It refuses an
unknown or a disabled administrator. The audit log records one entry,
`admin.recover`, under the seeded administrator, with the reason as typed
(the panel shows «استعادة مشرف من الخادم»): name the cause, never a password
or a code. While another administrator can sign in, this is not the way: he
resets a lost second factor, and sends a new invitation for a lost password or
an expired invitation, from the panel (Settings → Admins; SRS DEC-159).

## Backups and restore

R2 T179 (SRS DEC-100, DEC-108; ADR 0015). The database is dumped every 6 hours
(002:T222; nightly until then), encrypted, sent to a bucket of its own and kept
14 days; the documents keep a
second copy that ages out after an erasure. Everything below the script is the
server owner's outside step, taken once the buckets exist.

**What runs every 6 hours** — two commands of `scripts/ops/backup.ts`, as root on the
server, from **a checkout of its own that only root can write** (below), with `deploy/backup.env` loaded (copy
`deploy/backup.env.example` to `/etc/ijazah/backup.env`, owner root, mode 0600,
and fill it there):

- `dump`: `pg_dump --format=custom` as the owner role, piped into
  `gpg --symmetric --cipher-algo AES256` with the passphrase file, into a
  temporary file only root reads (removed in every case), uploaded to the
  backup bucket as `db/<UTC instant>.dump.gpg`; then every `db/` dump older
  than 14 days is deleted, the newest never.
- `copy-documents`: every object of the documents bucket that has no copy under
  `docs/` in the backup bucket is copied there; a copy whose document is gone
  (erased) moves to `docs-gone/` at that run, and a `docs-gone/` copy older than
  14 days is deleted.

Each prints one line to the journal, counts and the backup bucket's object
keys, or `failed (<reason>)` / `refused (<reason>)` and exit code 1; never a
URL, a key or the passphrase, and not the programs' own messages (run the
failing program by hand to see one). A systemd timer runs them, `dump` first:

```ini
# /etc/systemd/system/ijazah-backup.service
[Unit]
Description=Ijazah backup

[Service]
Type=oneshot
WorkingDirectory=<checkout>
EnvironmentFile=/etc/ijazah/backup.env
Environment=HOME=/root TMPDIR=/var/tmp
ExecStart=<pnpm> exec tsx scripts/ops/backup.ts dump
ExecStart=<pnpm> exec tsx scripts/ops/backup.ts copy-documents
ExecStartPost=/usr/bin/curl -fsS -m 10 --retry 3 -o /dev/null ${BACKUP_HEARTBEAT_URL}

# /etc/systemd/system/ijazah-backup.timer
[Unit]
Description=Ijazah backup, every 6 hours

[Timer]
OnCalendar=*-*-* 00/6:30:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
```

**The backup's own checkout** (deep review 3, L5-7) — the API's checkout belongs to the
user the API runs as; root must not run files that user can change, or a hole in the API
becomes the whole server. So `<checkout>` above is a second one (about 0.7 GB):

```bash
# --branch: until the first release reaches `main`, `main` has no backup script
git clone --depth 1 --branch develop https://github.com/SaifElsayed/Ejazah.git /opt/ijazah-backup
cd /opt/ijazah-backup && HUSKY=0 pnpm install --frozen-lockfile --ignore-scripts --filter ijazah --filter '@ijazah/api...'
chmod -R go-w /opt/ijazah-backup
```

An update of the platform does not touch it. Bring it forward by hand (`git fetch
--depth 1 origin develop && git checkout --detach FETCH_HEAD`, with `main` for
`develop` once the first release is there, then the same install) only when
`scripts/ops/backup.ts` or the version of PostgreSQL changes, and take one backup by
hand after it. The restore runs from it too.

Then `systemctl daemon-reload && systemctl enable --now ijazah-backup.timer`;
`systemctl list-timers ijazah-backup.timer` shows the next run and `journalctl
-u ijazah-backup` each run's lines. A failed `dump` fails the unit, so that
run's `copy-documents` waits for the next. The host needs Node 24 and pnpm (the
script runs with `tsx`), `gpg` (Ubuntu's own), and `pg_dump`/`pg_restore` of at
least the database's major version (PostgreSQL's own apt repository); or the
database container's own through `BACKUP_PG_DUMP=docker exec -i -e PGPASSWORD
<postgres container> pg_dump` (and the same for `BACKUP_PG_RESTORE`), as the
drill below did.

**The two buckets and their two tokens:**

- **The documents bucket** (`S3_BUCKET`, the API's own): the API's token reads
  and writes it. The backup reads it with a second token, **Object Read** only,
  scoped to that bucket (`DOCUMENTS_S3_*`), so the backup can never change a
  document.
- **The backup bucket** (e.g. `ijazah-backups`), holding `db/`, `docs/` and
  `docs-gone/`: its own token, **Object Read & Write** on that bucket only
  (`BACKUP_S3_*`), which only `/etc/ijazah/backup.env` holds; the API never
  has it, so a leaked API key cannot delete a backup. Never public, no CORS
  rule, no lifecycle rule (the script deletes by age; Cloudflare R2 has no
  versioning, hence the copy).
- **A bucket lock of 13 days on the prefix `db/` of the backup bucket**, and on
  nothing else (002:T222): a leaked backup token then deletes no dump younger than
  that, and the script's own prune at 14 days still passes. Never on `docs/` or
  `docs-gone/`: an erasure moves and deletes there. After the first run, check that
  deleting the fresh dump with the backup's own token is refused: R2 answers 409,
  `ObjectLockedByBucketPolicy`.
- **The region: Cloudflare R2, jurisdiction `eu`, for both buckets** (the owner,
  2026-12-17; research R-19). A jurisdiction bucket has its own endpoint,
  `https://<ACCOUNT_ID>.eu.r2.cloudflarestorage.com`, unreachable from the
  default one, so `S3_ENDPOINT`, `BACKUP_S3_ENDPOINT` and
  `DOCUMENTS_S3_ENDPOINT` all name it, with the region `auto`. A bucket's
  jurisdiction cannot change after it is created; its files can be copied to a
  new one. Public access off on both, and two-step sign-in on the Cloudflare
  account. The script names nothing else: any S3-compatible service works.

**What is kept, and for how long** — 14 days (DEC-100): the dumps of the last
14 days, about 56; the newest is never deleted, so a dump failing for days, or a clock
gone wrong, never takes the last good one. A document has its copy under
`docs/` while it exists; erased, its copy moves to `docs-gone/` at the next run and
is deleted 14 days later, so an erased file leaves every copy within about 15
days, and an erased person's rows leave the dumps within 14 (ADR 0015: within
30 days).

**The two secrets, and their second copies** — without both, nothing restores:

- **The passphrase**: `openssl rand -base64 32 > /etc/ijazah/backup.passphrase`,
  owner root, mode 0400 (`BACKUP_PASSPHRASE_FILE`). Without it no dump
  decrypts.
- **`ENCRYPTION_KEY`**: a restored database's seven `*_encrypted` columns (the
  second factors, the payout references, the push tokens, …; «Leaked
  credential») read only under the key they were written with.

The second copy of each is kept in the owner's password manager, under the
deployment's entry (with `ENCRYPTION_KEY`'s and `VIDEO_MEDIA_KEY_SECRET`'s),
never written here or anywhere else by value. After a rotation of either, the
old value stays in that entry until the last dump made under it is past 14 days.

**Restore** — into a new, named database, never over the running one:

1. On the server, load the environment: `set -a; . /etc/ijazah/backup.env;
   set +a`. The dump to restore is named in the journal's `object=db/…` lines
   (or the bucket's listing in the provider's dashboard).
2. Create an empty database owned by the owner role, e.g. `CREATE DATABASE
   ijazah_restored OWNER ijazah_owner;` as a role allowed to create databases
   (the roles exist as «Provision the database roles in production» made
   them).
3. Run, with that database's URL, never with a password in it: the
   password comes from root's `~/.pgpass`, or, when the URL names the owner's
   user, host and port as `DATABASE_URL_OWNER` writes them, from
   `DATABASE_URL_OWNER` itself, which the script gives `pg_restore` as
   `PGPASSWORD` only:

   ```bash
   pnpm exec tsx scripts/ops/backup.ts restore \
     --target-url postgresql://ijazah_owner@<host>:5432/ijazah_restored \
     --object db/<instant>.dump.gpg
   ```

   It refuses without `--target-url`, a target whose database is the one
   `DATABASE_URL_OWNER` or `DATABASE_URL` names (on any host), a target URL
   carrying a password (`target_has_password`) or a query string or fragment
   (`target_has_query`), and an object outside `db/`. It downloads the dump
   into a temporary file only root reads, decrypts it and restores it in one
   transaction (`pg_restore --single-transaction --exit-on-error`), so a
   failure leaves the target empty.
4. Check it: the tables' row counts look like the day's, and the panel's
   sign-in works against it (a second factor decrypts only under the right
   `ENCRYPTION_KEY`).
5. Switch to it in a stopped window: stop the API and the worker, rename
   (`ALTER DATABASE ijazah RENAME TO ijazah_before_restore; ALTER DATABASE
   ijazah_restored RENAME TO ijazah;`) or point `DATABASE_URL` and
   `DATABASE_URL_OWNER` at it, keep the same `ENCRYPTION_KEY`, then «migrate,
   then seed» and start both.
6. A lost document is put back from its copy under `docs/<key>` (or
   `docs-gone/<key>`) with the provider's own tools; the script has no command
   for it.
7. **The hours it lost** (deep review 3, L5-8). A dump is up to 6 hours old, and what
   happened after it is gone from the platform, not from the world:
   - *Payments* (in `live`): in Paymob's dashboard, the paid orders since the dump's
     instant, beside the panel's payments. One the panel does not have was paid for
     nothing: refund it there and write to the student to book again. No job finds
     it, since every job starts from a row.
   - *Deletions*: an account whose deletion was confirmed in those hours is open again.
     Read the support mailbox, and ask by mail anyone who wrote about it.
   - *Bookings, moves, messages*: tell the users the hours, in one mail, and ask them to
     look at their next lessons.

**The drill** — the restore was run once on the development machine on
2026-11-26 (Q-6 (a)): `ijazah_integrity` (synthetic data) dumped by `dump`
through `gpg` with a throwaway passphrase (44,991,282 bytes, no Postgres
signature left in it), downloaded and restored by `restore` into
`ijazah_restore_drill`, created for the run and dropped by name after it; 54
tables and 809,798 rows compared, every count equal; one encrypted column
(`admin_users.mfa_secret_encrypted` of the seeded administrator) read from the
restored copy with the integrity database's `ENCRYPTION_KEY`. The programs ran
inside the database container; the upload, the prune and the documents' copy
are proved against an in-memory S3 (`tests/ops/backup.spec.ts`). On the
server, 2026-12-22: the first run against the real buckets, that dump restored
into a new database (68 tables, every count equal; dropped after), and the
lock's refusal.

## Leaked credential

**Rotate first, investigate second (R-SEC-10, FR-067).** A credential is
leaked once it has been anywhere outside `.env` and the secret store: a commit
pushed to GitHub, a chat, Jira, a screenshot, a log, a Spec Kit file (R-SEC-1).
Deleting the commit or the message does not handle it. Whoever saw the value
may have copied it, and Git history, forks and caches keep it.

1. **Rotate, now.** Issue a new value at its source, install it, restart the API
   and the worker (both read their configuration only at start), then revoke
   the old value. If the new value cannot be installed quickly, revoke the old
   one anyway: an outage costs less than an open credential.
2. **Investigate, after.** How it leaked, where it went, what it could reach,
   and what the provider's own records show was done with it between the leak
   and the revocation.
3. **Clean up last.** Removing the value from Git history rewrites shared
   branches, so it needs the team's agreement. It is housekeeping and never
   replaces step 1.

Deployed values live on the server, in files only root reads: `/etc/ijazah/api.env`
(the API and the worker), `/etc/ijazah/backup.env` and `backup.passphrase`,
`/etc/ijazah/admin-build.env`, `/etc/caddy/caddy.env`. "Install" there means the new
value in its file, typed so that it never shows on the screen, then
`systemctl restart ijazah-api ijazah-worker`; on a developer's machine it means `.env`.

**What each credential is and how it is rotated** (the keys of `.env.example`):

- **`DATABASE_URL`**, the application role's password. Set a new value from the
  secret store with `ALTER ROLE ijazah_app PASSWORD '…'`, as the role that set
  it before (see "Provision the database roles in production"), update
  `DATABASE_URL`, then restart the API and the worker so their connections
  reopen with it.
- **`DATABASE_URL_OWNER`**, the owner role's password. The owner can change its
  own with `ALTER ROLE ijazah_owner PASSWORD '…'`, or the database host's console
  can; then update the value wherever migrations run. The development values
  (`owner` and `app`, in `.env.example` and `docker/initdb`) are public on
  purpose and protect only a container on 127.0.0.1; a deployed environment
  never uses them.
- **`ENCRYPTION_KEY`**. Every key derived from it changes with it: the column
  key, the one-time-code pepper, the local storage link signature, the
  webhook secrets of the payment stand-in (when
  `PAYMENT_GATEWAY_WEBHOOK_SECRET` is empty) and the video stand-in, and the
  banned-identifier key (T097).
  In development and test with `VIDEO_MEDIA_KEY_SECRET` empty, the session media keys' stand-in
  changes with it too (004:T084); a hosted server never uses that stand-in.
  The pepper, the link signature and the stand-in secrets protect only
  short-lived values: codes already sent stop verifying, and links and
  stand-in events already signed are refused. The banned-identifier key is
  different: its hashes are stored and cannot be carried over (step 1). The
  seven `*_encrypted` columns, every one in `prisma/schema`, are kept by steps 2 to 5 (T155):
  `programme_cards.token_encrypted`,
  `admin_users.mfa_secret_encrypted`,
  `teacher_profiles.payout_account_ref_encrypted`,
  `device_push_tokens.token_encrypted`,
  `auth_identities.provider_refresh_token_encrypted`,
  `verification_documents.storage_key_encrypted` and
  `payments.checkout_url_encrypted` (Phase 2's T004).
  1. **Decide about the banned identifiers before anything else (T097,
     FR-155).** `banned_identifiers` holds a banned person's email and
     provider accounts, kept after they deleted their account, as HMACs under a
     key derived from ENCRYPTION_KEY. An HMAC cannot be recomputed without the
     address it was made from, and the platform no longer has the address, so
     no step below carries these rows over: after the rotation every row is
     unmatched, and every banned person who deleted their account can sign up
     again with the same email or Google or Apple account. Count the rows
     (`SELECT count(*) FROM banned_identifiers`). If there are none, go on. If
     there are some, the owner decides before step 2: accept that those bans
     lapse (after a leak this may be the lesser harm), or postpone the rotation.
     Record the decision and the count in the incident notes.
  2. Generate a new key (`openssl rand -base64 32`). Set
     `ENCRYPTION_KEY_PREVIOUS` to the current value and `ENCRYPTION_KEY` to the
     new one, for the API and the worker together, and restart both. If they
     refuse to start because the two keys share a key id, generate another new
     key; this happens about once in 256.
  3. Every value is now written under the new key, and both keys read. The
     worker's `reencrypt-columns` sweep runs every ten minutes and writes each
     value still under the old key again under the new one, one column at a
     time.
  4. Wait for the worker to log "Every encrypted value is under ENCRYPTION_KEY;
     ENCRYPTION_KEY_PREVIOUS can be removed" with a `startedAt` later than the
     restart of the last process from step 2, so the run began once no process
     could still write under the old key. If the sweep fails instead, naming
     columns with values under neither key, those values were written under a
     key nobody holds any more: stop and raise it with the team.
  5. Remove `ENCRYPTION_KEY_PREVIOUS` and restart both processes. The old key is
     retired. After a leak, the leaked key still reads values until this step,
     so take it as soon as the log line appears.

  In development, generating a new key and rebuilding the database (see "Reset
  the local database") is still the shorter way.

- **`PAYMENT_GATEWAY_API_KEY`** and **`PAYMENT_GATEWAY_WEBHOOK_SECRET`**. Issued
  in the gateway's dashboard (Paymob: Settings, Developers, the secret and public
  keys; Account Info, the HMAC secret). Regenerate there, install, restart. Once the
  webhook secret changes, an event signed with the old one is refused with 401; replay
  it from the gateway's dashboard. A replay is safe, because
  `payment_events.provider_event_id` is unique (R-MONEY-8).
- **`LIVEKIT_API_KEY`** and **`LIVEKIT_API_SECRET`**, with `LIVEKIT_URL` (not a
  secret), in `.env.example` since B34's adapter task (T009 of
  `specs/004-sessions/tasks.md`; ADR 0003, Consequences, amended 2026-11-05),
  read only while `VIDEO_PROVIDER=livekit`. Issued in the LiveKit Cloud project's settings:
  create a new key pair, install both values, restart the API and the worker,
  then delete the old pair. LiveKit has no separate webhook secret: the API secret signs the
  tokens and verifies the webhooks (`specs/004-sessions/research.md` R-302).
  Replaying an attendance webhook is safe
  (`session_participant_events.provider_event_id` is unique).
- **`VIDEO_MEDIA_KEY_SECRET`**, the platform's own secret every session's media key is made from
  (HMAC-SHA-256 of the session's id; 004:T084, SRS DEC-102, NFR-SEC-13), never LiveKit's and never
  sent to LiveKit. Required outside development and test: the API refuses to start without it.
  Generate it with `openssl rand -base64 32`, install it, restart the API and the worker. Its second
  copy is kept in the owner's password manager, under the deployment's entry beside
  `ENCRYPTION_KEY`'s (T179), never written here or anywhere else by value. Whoever holds it can
  derive any session's key and read a recorded stream, so a leak is rotated at once; a rotation
  changes every session's key from the next join, so two participants who joined on either side of
  the restart hear and see nothing of each other until both rejoin. Nothing is stored under it, so
  nothing is re-encrypted.
- **The server's SSH key** (the owner's laptop). Make a new pair, add its public half to
  `/root/.ssh/authorized_keys` from the hosting company's browser terminal, sign in
  with it once, then delete the old line. The key's passphrase alone does not save a
  copied key for long.
- **The monitors' ping addresses** (`WORKER_HEARTBEAT_URL`, `BACKUP_HEARTBEAT_URL`).
  Whoever has one can hide an outage. Make a new check at the service, install its
  address, restart, then delete the old check.
- **`SMS_PROVIDER_KEY`** and **`EXPO_ACCESS_TOKEN`**. Issued by the SMS provider
  (not chosen yet) and in the Expo account's access tokens.
- **`EMAIL_PROVIDER_KEY`**, Resend's API key (002:T177), read only while
  `EMAIL_PROVIDER=resend`. Issued in Resend's dashboard (API Keys): create a
  new key, install it, restart the API and the worker, then revoke the old one.
  Mails sent with the old key are not affected; until the restart, a code mail
  or an invitation sent with a revoked key fails, and the invitation's job
  retries.
- **`S3_ACCESS_KEY_ID`** and **`S3_SECRET_ACCESS_KEY`**. Issued by the storage
  provider. Links already signed with the old pair stop working when it is
  deleted; they are short-lived anyway.
- **`BACKUP_S3_ACCESS_KEY_ID`** / **`BACKUP_S3_SECRET_ACCESS_KEY`** and
  **`DOCUMENTS_S3_ACCESS_KEY_ID`** / **`DOCUMENTS_S3_SECRET_ACCESS_KEY`** (the
  backup script's, `deploy/backup.env.example`, 002:T179; the API never reads
  them). Two tokens of the storage provider: the backup bucket's read-write,
  the documents' read-only. Make a new token, put it in the script's
  environment on the server, run `dump` (or `copy-documents`) once, then
  delete the old token.
- **The backup passphrase** (the file `BACKUP_PASSPHRASE_FILE` names). Whoever
  holds it opens every dump made under it. Make a new one, write it to the file
  and to the owner's password manager (by place, never by value), run `dump`
  once; keep the old one in the password manager until the last dump made under
  it is past the 14 days («Backups and restore»), then remove it.
- **`SENTRY_DSN`**. Not a password, but it lets anyone send events into the
  project. Create a new client key in the Sentry project's settings, install it,
  then disable the old one.
- **`SENTRY_AUTH_TOKEN`** (002:T182, T183), the token the phone's EAS build and
  the panel's build upload their source maps with. Whoever holds it can write
  releases and maps into the organization. Revoke it in Sentry's settings
  (Auth Tokens), make a new one with the same scope, and replace it in EAS's
  environments and on the panel's build host; until then a build uploads no
  maps.
- **The FCM key** (002:T182), the Firebase service account key EAS's
  credentials hold for push. Whoever holds it can send pushes to the app's
  devices. Revoke it in the Google Cloud console (IAM, Service accounts, the
  key), make a new one, upload it to EAS's credentials
  (`npx eas-cli credentials`, Android, the push key), then remove the old one
  there. Until the new key is uploaded, pushes are not delivered.
- **`REDIS_URL`**, when it carries a password. Changed at the Redis host (R-18).
- **GitHub tokens.** A personal access token or a `gh` login token is revoked
  in the owner's GitHub settings and replaced. The workflows hold one stored
  secret, `DEPENDABOT_ALERTS_TOKEN` (T090): a fine-grained token of the
  repository owner's account, for this repository only, with the single
  permission "Dependabot alerts: Read-only". To rotate it, generate a new token
  with that same permission and replace the repository secret (Settings,
  Secrets and variables, Actions), then delete the old token. It also has an
  expiry date: when it expires, the `dependency-alerts` job fails until it is
  replaced. From fourteen days before that date, the job warns on every run
  and names the date (T158; `scripts/dependency-alerts.ts` since T160). Every other job uses GitHub's own
  short-lived, read-only token.

**The nets that catch a secret before it leaks** (research R-15):

- `.husky/pre-commit` runs Gitleaks over the staged change before anything else,
  and refuses to commit on a machine without Gitleaks. When it refuses, the value
  has not left your machine: take it out of the change and keep it in `.env`.
  Never commit with `--no-verify` to get past it.
- The `secret-scan` job in `.github/workflows/ci.yml` scans every commit of every
  fetched branch and tag, `specs/` included. When it fails, the value is already
  on GitHub: it is leaked, so rotate first.
- Both run Gitleaks with `--redact`, so their output does not repeat the value.
- GitHub push protection: the repository has been public since 2026-12-20, so it is
  free. Its owner turns it on once: Settings, Advanced Security, «Secret Protection»
  and «Push protection». It knows the big providers' key shapes only; the two
  Gitleaks nets above stay.

## Errors: from crash to fix

The phone, the panel and the API report an unexpected error to Sentry (R3
T183; `docs/ARCHITECTURE.md` §12): one organization, Developer (free) plan, in
the EU (Frankfurt) region, with three projects, `ijazah-mobile`,
`ijazah-admin` and `ijazah-api`. Each surface is off while its DSN is unset,
so development, the tests and a build without the key send nothing.

What a report carries: the error, its stack (read through the uploaded source
maps), the release, the environment (`development`, `closed-test` or
`production`), the account's id and nothing else of the person, and the tags
`surface` (`app`, `admin`), `app.build` (the phone's version code), `route`
(the screen's route name, never its values) and `error.code` (an error's own
code). Every event and breadcrumb passes the API's redaction list
(`apps/api/src/platform/logging/logger.ts`, the phone's and the panel's copies
held equal by `tests/pipeline/scrub-parity.spec.ts`), without the request's
body, cookies or query. Not reported: a refusal carrying the API's code
(`UPDATE_REQUIRED` among them; the API reports what it did not expect itself),
and a call with no answer (offline, aborted, past its timeout). No replay,
screenshot, view hierarchy or tracing; release health is on. There is no
correlation id on the phone's or the panel's report: the API does not return
its own to the client, so a phone event and the API's are matched by time and
route.

**Once, by the owner** (each grant to a third party is the owner's word):

1. Make the Sentry account and its organization in the **EU (Frankfurt)** data
   region. The region is chosen once, at sign-up, and never changes; moving
   means a new organization.
2. Make the three projects: `ijazah-mobile` (React Native), `ijazah-admin`
   (React) and `ijazah-api` (Node).
3. In each project, three alert rules by e-mail, for `production` and
   `closed-test`: a new issue is created; an issue changes from resolved to
   unresolved (a regression); an issue is escalating.
4. Turn on spike protection (Settings, Spike Protection).
5. Set a rate limit on the phone's client key (`ijazah-mobile`, Client Keys).
6. Only on the owner's word: the GitHub integration (suspect commits; it reads
   the repository), and the Sentry MCP server for agents, limited to
   `?skills=inspect` (read only, one project at a time).

**The keys, by place** (values only in their place, never in a file or a
message):

- **EAS**, in the `production` environment (and `development` for the
  development build): `EXPO_PUBLIC_SENTRY_DSN` (the `ijazah-mobile` DSN),
  `EXPO_PUBLIC_SENTRY_ENVIRONMENT` (`closed-test` or `production`),
  `SENTRY_AUTH_TOKEN` (secret visibility: the release build uploads its maps
  with it) and `SENTRY_ORG` (the organization's slug; `app.json` names the
  project and the EU address, `https://de.sentry.io/`). Release and dist stay
  the SDK's own (`com.ijazah.app@<version>+<version code>`, the version code):
  check that the first closed-test event shows them.
- **The panel's build** on the host: `VITE_SENTRY_DSN` (the `ijazah-admin`
  DSN), `VITE_SENTRY_ENVIRONMENT`, `SENTRY_AUTH_TOKEN` and `SENTRY_ORG`. Without
  the token the build writes no source map at all; with it the maps are hidden,
  uploaded to `ijazah-admin` and deleted from `apps/admin/build`. After each
  build, `find apps/admin/build -name '*.map'` must list nothing.
- **The server**: `SENTRY_DSN` (the `ijazah-api` DSN), `SENTRY_ENVIRONMENT`
  and `SENTRY_RELEASE` (the deploy's git SHA, `git rev-parse HEAD`). The worker
  reads the same three keys, so its reports carry the same environment and
  release.

**From crash to fix:**

1. **Capture.** The SDK catches an unexpected error (a render error the root's
   boundary shows as «حدث خطأ», another JavaScript error, a native crash or
   freeze, or an error the API's filter marks unexpected), scrubbed as above.
2. **Group.** Sentry reads the stack through the uploaded maps and groups the
   events into an issue.
3. **Reach us.** An alert rule (new, regression, escalating) e-mails the owner.
   Nothing else is needed to notice.
4. **Triage** (the owner, or an agent through the MCP server's `inspect`): the
   stack trace at the source line, the release (which build, which commit),
   the breadcrumbs, the route, how many people, and whether it is new in this
   release.
5. **Record.** An issue that needs work becomes a `tasks.md` follow-up line
   first, naming the Sentry issue's id. No fix outside it.
6. **Fix through the process.** A red test reproducing the stack, the fix, the
   review, the merge; nothing changes in production outside a pull request.
   Mark the issue «Resolved in next release».
7. **Ship.** A new phone build raises the version code (T182's rule); the panel
   and the API deploy with a new SHA as their release.
8. **Verify.** Release health shows the new release's crash-free rate. If the
   issue comes back in a newer release, the regression alert fires (step 3).
9. **Old builds.** Only when the fix must reach everyone (a security, money or
   contract reason), raise `min_app_build` by T184's rule; otherwise leave the
   old builds alone.

## Incidents

**Redis is down** — Redis holds only the queue and the rate-limit counts, so
nothing that matters is lost (ARCHITECTURE §2). Neither process exits; each
retries for as long as Redis is away, with a delay that grows by 50 ms per
attempt up to 2 s. What you see:

- The API's `/ready` still answers ready, because it checks only the database.
  A call behind a rate limit (none yet; each identity, catalog and payments task
  applies its own) is refused as the internal error (500 `INTERNAL`, logged and
  reported) within about two seconds, because the limiter's client gives up a
  count after one reconnection attempt (`maxRetriesPerRequest: 1` in
  `platform/guards/rate-limit.guard.ts`). It fails closed: nothing passes
  unlimited. Calls without a limit are unaffected. From the first limited call
  on, the API logs the warning `Rate-limit counter unreachable` on every
  reconnection attempt.
- The worker runs no job. Started while Redis is down, it does not log
  `Worker started` until Redis answers, and meanwhile prints an unstructured
  `AggregateError [ECONNREFUSED]` stack about once a second. Already running, it
  logs `The queue worker failed` at error level, and reports it, about twice a
  second, beside the same unstructured stacks. The error's `code` field reads
  `[redacted]`, because the logger redacts every key named `code`; the message
  names the address (`connect ECONNREFUSED 127.0.0.1:6379`).

What to do: bring Redis back (locally `pnpm infra:up`). Both processes
reconnect on their own and the errors stop; no line announces it. Do not
restart them for that. One exception: if Redis came back empty (a new
container, or its data lost), restart the worker, because it registers its
scheduled sweeps only when it starts. Rate-limit counts start again from zero.

**Holds stuck, slots unavailable** — the worker frees them every minute
(`expire-holds`), so stuck holds mean the worker is not running: `systemctl restart
ijazah-worker`, then «Worker started» in `journalctl -u ijazah-worker -n 20`. Every
sweep is idempotent and starts again by itself; no job is run by hand.

**Gateway says paid but the enrollment is still pending** — the webhook was
missed or the `confirm-enrollment` job failed. Replay the webhook from the
gateway dashboard; `payment_events.provider_event_id` is unique, so a replay
cannot double-insert, and the job is idempotent. Never set `confirmed_at` by
hand — there is exactly one write path (R-HONEST-1).

**Attendance missing for a finished session** — the video provider webhook was
missed. The lesson is settled from what was recorded within minutes of its end, and
that is not done again. LiveKit sends an event again by itself for a short while and has
no button for it. So: read both parties' word, and correct the lesson's outcome in the
panel (the lesson, «تصحيح النتيجة», with the reason). Then find why the events stopped
(«A video event refused or not attributed», below).

**Room does not open** — check `VIDEO_PROVIDER`, `LIVEKIT_URL`,
`LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` (the API refuses to start with
`VIDEO_PROVIDER=livekit` and any of the three missing), and the session status and its join period: a
token is issued only for a scheduled session, from the early-join lead before
its start until its scheduled end, and a settled or cancelled session never
re-issues one (amended 2026-11-05).

LiveKit Cloud's project setting **«Automatically create rooms» must be off** in every project the platform uses, production included (T009's check, 2026-11-07): with it on, a token minted before `endRoom` re-creates the room, with no participant limit, after the platform ended it; with it off, such a token is refused and only `createRoom` opens a room. Check it whenever a project is created or its keys are rotated. The room's `maxParticipants` is not enforced by LiveKit Cloud (the same check): the server's join, which issues a token only to the session's two parties, is what keeps a third person out.

**A video event refused or not attributed** — nothing reaches the database
for either, so look in two places (`specs/004-sessions/research.md` R-323,
GAP-10; added 2026-11-05, the owner's decision). A refused event (no or wrong
signature: 401; a signed body the port cannot read: 400) is one API log line
at warn with its errorCode, `Video webhook refused`, the video webhook's
counterpart of `Payment webhook refused` (which carries `errorCode` too),
counted by the webhook signature alert (ARCHITECTURE §12); its body and header
are never logged. Many of them: check that `LIVEKIT_API_KEY` and
`LIVEKIT_API_SECRET` match the project that sends the webhook, and that the
tunnel's proxy passes the body unchanged. An event that names no session, or
a participant who is not one of its two, is answered 200, written nowhere and
reported to error tracking (the report names the provider's event id and the
session's id, never the identity), with one API log line at warn:

- a `participant_joined` from someone who is not a party:
  `Video webhook: someone who is not a party joined the room; nothing was recorded`,
  with `{ sessionId, eventId }` (the session's id and the provider's event id)
  and no other field; LiveKit Cloud does not enforce `maxParticipants`, so
  this is a third person in the room;
- any other event not recorded (a `participant_left` from someone who is not
  a party, or an event naming no session):
  `Video webhook acknowledged an event it did not record`,
  with `{ reason }`, `not_a_party` or `unknown_session`, and no id.

Compare the room's name with the session's id. Attendance missing because of
either: «Attendance missing for a finished session» above.

**Certificate render failed** — in the panel, the ijazah's page, «إعادة الإخراج», which draws
the certificate again (`ijazahs.rerender`). The grant is the source of truth; the PDF is
derived and disposable.

**The disk is full** (deep review 3, L8-2) — PostgreSQL then refuses every write, while
`/ready`, which only reads, still answers 200. What tells of it: the app's «حدث خطأ» on
every act, Sentry's mails, and the backup's alarm. Look: `df -h /`. What may be deleted:
`journalctl --vacuum-time=7d`; `apt-get clean`; old packages, with `sudo -u ijazah -H
pnpm store prune`; what a stopped backup left in `/var/tmp`. **Never** anything under
`/var/lib/postgresql`, `/etc/ijazah` or `/etc/caddy`. Then `systemctl restart
postgresql ijazah-api ijazah-worker`. Above 80 % on an ordinary day, do the same early.

**Someone cannot sign in** (deep review 3, L8-2) — ask for the words on the screen, then:

| What he sees | Why | What to do |
|---|---|---|
| No code comes | the mail's free plan sends 100 a day; or the spam folder | the spam folder first; then the mail service's dashboard, «Emails»: refused, or the day's limit reached. It opens again the next day |
| the code is refused with a wait beside it | three wrong codes | wait two minutes, then a new code |
| A screen that asks for an update | his build is under the panel's least version | he updates from Google Play |
| No package or price, or payment closed | his Google Play country is not one of the open ones | the panel's countries; a review account's country is set by hand |
| «حسابك موقوف مؤقتًا» | an administrator suspended it | the panel, the person's page, the reason |
| Google's button fails | the phone's Google account asks to sign in again | the phone's settings, Google; or the e-mail and a new password |

**A student cancels within 14 days** (the Terms, §7: the lessons not held are refunded
within 7 days) — he writes to support. In the panel, in this order:

1. «الاشتراكات والحلقات», the subscription, «إنهاء الاشتراك»; the cause «الطالب قرر التوقف», the
   reason (both parties read it), «إنهاء الاشتراك». It cancels the lessons left, opens
   the compensation case by itself, and offers the weekly time to others at once.
2. In the case, read the amount beside «يُرد للطالب»: the lessons not held. Refund that amount in
   the gateway's dashboard; no button of the panel moves money. The gateway then says so, and the
   payment's page shows it.
3. Back in the case, «حسم القضية» with a note of what was refunded. Never «رفض القضية»: that says
   nothing is owed.

Never «فتح قضية على هذا الاشتراك» for this: a case opened by hand ends no subscription, so its
lessons stay booked (PR #186's review, m3).
