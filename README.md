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

History groups tickets by pay week. A pay week runs Sunday through Saturday. Saturday is the last day in the week, and the next week starts Sunday. He does not work Sundays, so each week is labeled by its Monday–Saturday dates. A ticket dated Sunday still belongs to the week that starts that Sunday.

The seed date `2026-12-01` is a Tuesday, so it shows as **Week of Nov 30 – Dec 5, 2026**.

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

Tapping anywhere on a job row toggles it. The new value is written immediately to `ticket_jobs.checked` for the signed-in user. Refresh the page, focus the tab again, or open the same ticket on another computer with the same account to see it. The page also listens for Supabase realtime changes on `tickets` and `ticket_jobs`.

**Uncheck all** clears every job on the open ticket and saves that in one update.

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

The page loads `@supabase/supabase-js` 2.120.0 from `cdn.jsdelivr.net`. The shop network needs to allow that host.

Sign out on a shared computer when the list is done. To change the password, use Authentication → Users in the Supabase dashboard. This site has no sign-up form and no password-reset form.

## Local check

```bash
node logic.test.js
```

Serve the folder and open the site over http (a `file://` page cannot load the sign-in library):

```bash
python3 -m http.server 8765
```

With the placeholders still in `config.js`, the page says it is not configured. After the URL and anon key are filled in, the sign-in screen is the logged-out view.
