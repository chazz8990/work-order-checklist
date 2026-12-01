# Work order checklist

A static checklist for labor jobs on a vehicle. Open it on a shop computer, sign in, and check jobs off. Checks save immediately and show up on any computer signed in to the same account.

The published site is [https://chazz8990.github.io/work-order-checklist/](https://chazz8990.github.io/work-order-checklist/). GitHub Pages serves this repo from the `main` branch root. There is no build step.

## Privacy

A ticket stores only a date, the vehicle year/make/model, job names, and labor hours, plus whether each job is checked.

Do not put any of these in the repo, in `seed/tickets.json`, or in a ticket:

- a person's name
- a mailing address
- a phone number
- an email address
- a VIN
- a license plate
- a repair-order number
- a price

The sign-in email lives in Supabase Auth only. It is not a column on a ticket. Do not commit that email, the password, or the `service_role` key.

## Link format

An empty hash opens the history list. `#new` opens the add form. Any other hash is a ticket id.

```text
https://chazz8990.github.io/work-order-checklist/#<id>
```

The id is the date, a hyphen, then the vehicle slug:

```text
YYYY-MM-DD-vehicle-slug
```

Build the slug from the vehicle year, make, and model:

1. Trim it and lowercase it.
2. Replace every run of characters that is not a letter or digit with one hyphen.
3. Remove hyphens at the ends.

The seed ticket:

| Field | Value |
| --- | --- |
| Date | `2026-12-01` |
| Vehicle | `2025 Subaru Crosstrek Wilderness` |
| Id | `2026-12-01-2025-subaru-crosstrek-wilderness` |
| Link | `https://chazz8990.github.io/work-order-checklist/#2026-12-01-2025-subaru-crosstrek-wilderness` |

The add form builds this id the same way. Labor hours are stored to one decimal and added in tenths, so that ticket's total displays as **6.3**.

## Pay weeks

History credits finished hours to the pay week when the job was checked. A pay week runs Sunday through Saturday in America/Chicago. Saturday is the last day in the week, and the next week starts Sunday. He does not work Sundays, so each week is labeled by its Monday–Saturday dates. A job checked on Sunday counts in the week that starts that Sunday. Hours that are not checked stay in the Open total at the top until the ticket is fully done.

A job checked on Tuesday `2026-12-01` shows under **Week of Nov 30 – Dec 5, 2026**.

| Ticket date | Week label |
| --- | --- |
| `2026-11-29` (Sunday) | Week of Nov 30 – Dec 5, 2026 |
| `2026-12-01` (Tuesday) | Week of Nov 30 – Dec 5, 2026 |
| `2026-12-05` (Saturday) | Week of Nov 30 – Dec 5, 2026 |
| `2026-12-06` (Sunday) | Week of Dec 7 – 12, 2026 |

Dates are calendar days in America/Chicago. A `YYYY-MM-DD` value is never run through UTC, so the day on the ticket stays on that day. The add form defaults the date to today in America/Chicago. Newest week first. Each week shows its tickets (vehicle, date, hours, and how many jobs are checked) and the week's total hours. Each day under the week has a subtotal.

## Add a ticket in the app

Sign in, choose **Add ticket**, and enter the vehicle, the date, and each job with its hours. Save. The new ticket opens on its own link.

## Add a ticket from JSON or SQL

`seed/tickets.json` is the plain list. Put new tickets at the top. Each object looks like this:

```json
{
  "id": "2026-12-01-2025-subaru-crosstrek-wilderness",
  "date": "2026-12-01",
  "vehicle": "2025 Subaru Crosstrek Wilderness",
  "jobs": [
    { "name": "Oil change", "hours": 0.3 }
  ]
}
```

`id` follows the link rule above. `date` is `YYYY-MM-DD`. `hours` uses one decimal. Leave checks out of the file. New jobs start unchecked, and the database keeps the checks after that.

To load the file, open the Supabase SQL editor and run:

```sql
select private.import_tickets(
  'PASTE_USER_UUID'::uuid,
  $json$
  PASTE THE CONTENTS OF seed/tickets.json HERE
  $json$::jsonb
);
```

Replace `PASTE_USER_UUID` with the user id from Authentication → Users. Ids that already exist are skipped, so running the import again does not clear checks.

`supabase/seed.sql` is that same call with the Crosstrek ticket already filled in. Run it once after setup.

To redo a ticket that has not been used yet, delete it and import again:

```sql
delete from public.tickets where id = 'the-ticket-id';
```

Jobs on that ticket are removed with it.

## Checks

Tapping the job name toggles it. The hours button, **Edit name**, and **Delete** do not toggle the check. A new check is written immediately to `ticket_jobs.checked`. Hours and the job name save the same way, and the ticket total and the week total both follow the new hours. **Add a job** on an open ticket appends one labor line. Refresh the page, focus the tab again, or open the same ticket on another computer with the same account to see it.

**Uncheck all** clears every job on the open ticket and saves that in one update.

## Add from photo

On **Add ticket**, use **Add photos**. The picker offers the photo library, the camera, and files. Large or HEIC pictures are drawn onto a canvas in the browser and scaled down before reading. The pictures are then discarded. They are not uploaded, not saved in Supabase, and not written to localStorage. A 9-digit article number is labor: the first two digits are the hours (03 is 0.3, 18 is 1.8). Numbers that start with 00 are skipped. The form fills in so you can correct a misread before saving. A line marked **Check this line** had a low-confidence number.

## Passwords

**Forgot password?** on the sign-in screen sends a reset link back to `https://chazz8990.github.io/work-order-checklist/`. An invite or recovery link opens **Set your password** (8 characters, entered twice) and then the history list. A ticket link such as `#2026-12-01-2025-subaru-crosstrek-wilderness` is not treated as a sign-in link.

## Invite someone

A signed-in person can open **Invite someone**, create a link, and send it. The link looks like `https://chazz8990.github.io/work-order-checklist/?invite=CODE`. Opening it shows **Sign up**. One code creates one account. Confirm-email stays on, and the confirmation link returns to the site.

Run this on the live project after the owner account already exists. In the SQL editor, paste and run the whole file:

`supabase/migrations/20261201180000_invites.sql`

Then, in Authentication → Providers → Email:

- Turn **Allow new users to sign up** ON. The database trigger is what actually allows or blocks the account.
- Leave **Confirm email** ON.

In Authentication → URL Configuration, set the Site URL and add a redirect URL, both:

`https://chazz8990.github.io/work-order-checklist/`

Sign-up with no code, a wrong code, a used code, or an expired code is rejected. Each person still only sees their own tickets.

## Setup

Do these in order on a new Supabase project. Leave public sign-ups off before the anon key is published with the site.

1. Create a Supabase project.
2. Open the SQL editor, paste `supabase/schema.sql`, and run it. That creates `tickets` and `ticket_jobs`, turns on row level security, and keeps each row readable and writable only when `user_id` is the signed-in user (`auth.uid()`).
3. Open Authentication → Providers (or Sign In / Up) → Email.
   - Turn the Email provider on.
   - Turn public sign-ups off. The control is labeled "Allow new users to sign up" or "Enable sign ups".
4. Open Authentication → Users → Add user. Create the one account. Turn on Auto Confirm so the account can sign in immediately. Keep the email and password in a password manager. Do not put them in this repo.
5. Copy that user's id. In `supabase/seed.sql`, replace `PASTE_USER_UUID` with it, then run the file in the SQL editor. The result `1` means the Crosstrek ticket was inserted.
6. Open Project Settings → API. Copy the project URL and the anon public key. Do not copy the `service_role` key.
7. In Authentication → URL Configuration, set the Site URL to `https://chazz8990.github.io/work-order-checklist/`.
8. Edit `config.js`. Set `SUPABASE_URL` and `SUPABASE_ANON_KEY`. The anon key is public; row level security is what keeps tickets private. The page shows **Not configured** until both placeholders are replaced.
9. On GitHub, open Settings → Pages → Build and deployment. Choose Deploy from a branch, branch `main`, folder `/ (root)`, and save.

Until Pages is enabled, the site is only the files in the repo. After it is enabled, the checklist is at `https://chazz8990.github.io/work-order-checklist/`.

The page loads `@supabase/supabase-js` 2.120.0 from `cdn.jsdelivr.net`. The shop network needs to allow that host. Photo reading also loads Tesseract.js from that host. Only the reader is downloaded. The photos are not.

On a foldable phone the folded screen is one column. Unfolded portrait puts the ticket list above the open ticket. Unfolded landscape puts the list on one side and the open ticket on the other, with a gap on the hinge. Browsers that understand viewport segments use `horizontal-viewport-segments`, `vertical-viewport-segments`, and `env(viewport-segment-*)` so the gap matches the fold.

Sign out on a shared computer when the list is done. After the invites migration, new accounts come from **Invite someone**. **Forgot password?** sends the reset link.

## Local check

```bash
node logic.test.js
```

GitHub Pages caches `app.js`, `logic.js`, `styles.css`, and `config.js` for about ten minutes. `index.html` loads them with `?v=20261201f`. After each change to those files, bump that value in `index.html` (for example `?v=20261202a`) so a phone loads the new copy.

Done hours on the history page count in the Sunday–Saturday week when the job was checked, in America/Chicago. Unfinished tickets stay under Open tickets. Before using that, run `supabase/migrations/20261201190000_checked_at.sql` in the SQL editor. It adds `checked_at` if the column is missing and fills it for jobs that are already checked.

Serve the folder and open the site over http (a `file://` page cannot load the sign-in library):

```bash
python3 -m http.server 8765
```

With the placeholders still in `config.js`, the page says it is not configured. After the URL and anon key are filled in, the sign-in screen is the logged-out view.
