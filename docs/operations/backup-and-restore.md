# Backups and restore

Two layers (Design Document Sections 11–13):

1. **Supabase daily backups**: only on the paid Pro plan (USD 25/month). Required before any real patient data.
2. **GitHub Actions daily backup** (`.github/workflows/backup.yml`): an encrypted database dump every night at 02:00 Pakistan time, kept for 30 days as a workflow artifact.

## How the GitHub backup protects patient data

- The dump is encrypted on the runner with a **public key** before it is uploaded.
- The **private key never goes to GitHub**. It stays offline with the founder (USB stick in a safe, plus a paper copy of its passphrase in a different place).
- So someone who gets into the GitHub account sees only encrypted files.
- What is included: database roles, schema and all table data (including `auth` users and MFA factors).
- What is **not** included: uploaded report files in Supabase Storage. Supabase Pro backups cover those; a storage export is a later task.

## One-time setup (founder)

1. On your own computer, create the backup key pair (choose a long passphrase):
   ```
   gpg --quick-gen-key "MamaCare backups" rsa4096 encrypt never
   gpg --armor --export "MamaCare backups" > mamacare-backup-public.asc
   gpg --armor --export-secret-keys "MamaCare backups" > mamacare-backup-PRIVATE.asc
   ```
2. Move `mamacare-backup-PRIVATE.asc` to an encrypted USB stick kept offline. Delete it from the computer. Write the passphrase on paper and store it separately.
3. In GitHub, open the repository, then **Settings → Secrets and variables → Actions → New repository secret**, and add:
   - `BACKUP_GPG_PUBLIC_KEY`: the whole content of `mamacare-backup-public.asc`.
   - `SUPABASE_DB_URL`: Supabase dashboard → **Connect** → **Session pooler** connection string (port 5432), with the database password filled in. Never paste it into chat or commit it.
4. **Actions → Daily database backup → Run workflow** once by hand, and check that it finishes green.

## Restore drill (do it once before the pilot, then every 3 months)

Always restore into a **new, empty** Supabase project, never on top of production.

1. Download the artifact from the workflow run and unzip it, which gives you `mamacare-db-<date>.tar.gz.gpg`.
2. Decrypt (asks for the private key passphrase):
   ```
   gpg --import mamacare-backup-PRIVATE.asc
   gpg --decrypt mamacare-db-<date>.tar.gz.gpg | tar -xzf - -C restore/
   ```
3. Load into the new project (needs the PostgreSQL client `psql`):
   ```
   psql "$NEW_DB_URL" -v ON_ERROR_STOP=1 -f restore/roles.sql
   psql "$NEW_DB_URL" -v ON_ERROR_STOP=1 -f restore/schema.sql
   psql "$NEW_DB_URL" -v ON_ERROR_STOP=1 -c "SET session_replication_role = replica" -f restore/data.sql
   ```
4. Point a preview deployment at the new project and sign in with a test account. Run `npm test` against it only if it holds fake data.
5. Delete the decrypted files (`restore/`) when done.

Restore takes about 15 minutes for a small clinic database. Write the date of each drill in the pilot log.

## Exporting one clinic on request

When a Clinic Admin asks in writing for their records (moving systems, offboarding, a lost device), export only that clinic:

```bash
npm run export:clinic -- <clinic_id> --key backup-public.asc
```

- Reads every clinic table with the secret key, filtered by that `clinic_id` only.
- Writes `exports/clinic-<id>-<time>.json.gpg`, encrypted to the backup public key. Plain JSON never touches the disk. `exports/` is gitignored.
- Logs `clinic_export` in the platform audit log.
- Decrypt with the private key on the founder's computer only to hand the file to that clinic's admin; then delete local copies.

The Super Admin never browses patient records in the app; backups and exports are the only way platform staff touch clinic data.
