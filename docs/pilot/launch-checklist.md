# Pilot launch checklist (Week 12)

Goal: 2–3 clinics live on MamaCare under doctor supervision for at least 4 weeks (Design Document Sections 12–14).

**Hard rule: no real patient data until every item in section A is ticked.** Until then, the pilot runs on fake data (demo and training only).

## A. Before the first real patient (blocking)

### Paid hosting: founder decides and pays
- [ ] **Supabase Pro** (USD 25/month) for a **new, separate production project**. Daily backups, no auto-pause. The current free project stays the test project with fake data.
- [ ] **Vercel Pro** (USD 20/month), Option A in Section 11. The Hobby plan does not allow commercial use. Option B (own VPS + Coolify) is cheaper but must be self-managed.
- [ ] Domain `mamacare.pk` (plus `admin.` subdomain later) pointed at Vercel.
- [ ] Production project set up from migrations only (`supabase db push`). **No seed script on production**: the seed refuses to run without `ALLOW_FAKE_SEED`; keep that unset there.
- [ ] Production secrets set in Vercel's production environment only. The service key never leaves the server.
- [ ] Supabase Auth: public signup disabled, site URL and redirect URLs set to the production domain, email templates checked.
- [ ] Super admin account created by SQL on production, with 2-step login.

### Backups
- [ ] Backup key pair created and private key stored offline (see `docs/operations/backup-and-restore.md`).
- [ ] `SUPABASE_DB_URL` (production) and `BACKUP_GPG_PUBLIC_KEY` secrets added in GitHub; one manual run is green.
- [ ] One restore drill done into a throwaway project.

### Legal and privacy (Section 12)
- [ ] A Pakistani lawyer has reviewed the **Terms of Service**, **Privacy Policy** (drafts in `docs/legal/`) and the **patient consent form** (patient profile → "Print consent form (Urdu)").
- [ ] Urdu wording of all three checked by a native speaker.
- [ ] Clinic contract signed by each pilot clinic: the clinic owns its patient data; the platform operator does not access it.
- [ ] At least one gynecologist appointed as medical advisor.
- [ ] Consent form signed by every patient before her record is entered; signed copies filed at the clinic.

### Accounts and security
- [ ] Resend account with the sending domain verified (SPF/DKIM). `RESEND_API_KEY`, `EMAIL_FROM` and a fresh random `LOGIN_CODE_SECRET` set in Vercel **production** (see `docs/operations/email-and-printers.md`). One test login code received on a real phone.
- [ ] Real admin accounts created with `npm run seed:admins` (env-driven); links sent privately; `.admin-links.local.json` deleted afterwards.
- [ ] Super admin recovery tested once: sign in with the password, then `npm run recover:admin -- <email>` from the founder's computer accepts that sign-in. The secret key stays only on that computer.
- [ ] Supabase dashboard access limited to the founder (Section 5: "never browse real patient data there").
- [ ] Each Clinic Admin signs in once with the emailed code and knows where to find it (check spam the first time).

## B. Pilot week 1

- [ ] Onboard each clinic from the admin panel: plan **Pro**, status **pilot**, pilot end date 2–3 months out (free during the pilot).
- [ ] Clinic Admin invites staff; each person sets their own password.
- [ ] 1-hour training at the clinic: receptionist (register, queue, reminders, billing), doctor (visits, pregnancy, reports), dispenser (sales, stock).
- [ ] Install the app on the clinic phones: open the site in Chrome, then use **Install app** (Android) or **Share → Add to Home Screen** (iPhone).
- [ ] Set each phone's language (English / اردو switch at the bottom of the menu).
- [ ] Load the price list and medicine stock with the clinic.
- [ ] WhatsApp group with each Clinic Admin for bug reports. Note every issue with its date.

## C. During the pilot (at least 4 weeks)

- [ ] Weekly check-in with each Clinic Admin.
- [ ] Watch: missed check-ups (Reports page), reminders sent, repeat visits. These feed the case study (Section 14).
- [ ] Check the backup workflow is green every morning.
- [ ] Fix bugs in small commits; CI (isolation tests) must pass before every deployment.

## D. Known limits to explain to pilot clinics

- Internet is needed: the app installs like an app, but offline mode comes later.
- Urdu covers menus, page titles, main buttons and form labels; some detailed text is still English and will be translated during the pilot.
- WhatsApp sending is by one-tap "Send on WhatsApp" from the clinic phone (the automatic WhatsApp assistant comes from Week 13).
