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

A ticket's full hours count in the pay week when it is marked complete. A pay week runs Sunday through Saturday in America/Chicago. Saturday is the last day in the week, and the next week starts Sunday. He does not work Sundays, so each week is labeled by its Monday–Saturday dates. A ticket marked complete on Sunday counts in the week that starts that Sunday. Open tickets stay at the top, with their total hours, and do not count in a week until he marks them complete.

A ticket marked complete on Tuesday `2026-12-01` shows under **Week of Nov 30 – Dec 5, 2026**. On **Add ticket**, **Already completed** records an older finish date, and **RTI** records an older RTI date. Each date is stored as noon in America/Chicago. If both are set, the RTI week is the one that is paid. The date cannot be in the future. The ticket date itself can be in the past. A completed ticket has **Edit completed date** for the completion date.

| Completed on | Week label |
| --- | --- |
| `2026-11-29` (Sunday) | Week of Nov 30 – Dec 5, 2026 |
| `2026-12-01` (Tuesday) | Week of Nov 30 – Dec 5, 2026 |
| `2026-12-05` (Saturday) | Week of Nov 30 – Dec 5, 2026 |
| `2026-12-06` (Sunday) | Week of Dec 7 – 12, 2026 |

Dates are calendar days in America/Chicago. A `YYYY-MM-DD` value is never run through UTC, so the day on the ticket stays on that day. The add form defaults the date to today in America/Chicago. Newest week first. Open tickets show total hours and progress. Each completed week shows **Completed X hrs** for the full hours of tickets marked complete in that week.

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

Tapping the job name toggles it. The hours button, **Edit name**, and **Delete** do not toggle the check. A new check is written immediately to `ticket_jobs.checked`. Hours and the job name save the same way, and the ticket total and the week total both follow the new hours. **Add job** at the bottom of a ticket is a single row with a chevron, like the Fluids pill. It is closed until tapped, then the name, hours, **Add job** button, and **Add photo** show. It closes again after a job is added. Refresh the page, focus the tab again, or open the same ticket on another computer with the same account to see it.

**Uncheck all** clears every job on the open ticket and saves that in one update.

## Add from photo

**Add ticket** opens the phone's photo menu (library, camera, or files) with no capture lock, then reads the pages. **Add another page** uses that same menu. The add screen still has **Camera**, which offers **Take photos** or **Choose photos**. Choose photos lets you pick two or more from the library at once. A parsed ticket over 12 hours, or any job over 4.0 hours, is saved with **Check the hours** and highlighted yellow instead of looking finished. The pages are read in order, then a review screen opens so a low-confidence line can be edited before the ticket is saved. Before the page is read, this phone fills the top-left customer area with black and the words Blocked for privacy. The vehicle and the job table stay visible. The review screen shows that blocked picture. Drag the corner to resize it. The block stays in the top-left corner, and this phone remembers the size. The preview keeps the photo's real shape. The pictures are discarded. They are not saved in Supabase and not written to localStorage. Only the blocked picture may be sent to the reader, and the reader does not store it. If that reader is unavailable, this phone reads the blocked picture. If the photo has no labor lines, nothing is saved. The screen stays put and says **Couldn't read that, try again closer and flatter**, with **Take photos** and **Choose photos** still available. A 9-digit article number is labor: the first two digits are the hours (05 is 0.5). Numbers that start with 00 are skipped. The Google reader only transcribes each bold section header and the raw article number on every line under it; `laborFromSections` in `logic.js` computes the hours, so an hours number Google states is never used. On a page with any 9-digit article, 7-digit part lines, Qty, quarts, and dollars never count as hours, and part lines never become jobs. An article number that is hard to read is flagged yellow instead of guessed. A WO Revision uses 7-digit articles and an **FRH Hours** column. The reader still counts a line when the decimal is missing (`05` is 0.5, `O.5` is 0.5) or when the hours sit on the next line, and when **FRH** and **Hours** wrap onto two lines. Those hours are added once per line, and Qty is ignored. The photo is turned gray, the contrast is lifted, the tilt is straightened, and a small photo is scaled to about 2000 pixels wide before the page is read. Article numbers get a second pass that looks only for digits, and O, l, and S are repaired when they were read as digits. A line with no FRH value, such as a discount, a no-charge rotation, a part, or a battery test, is not labor. An unsure vehicle shows **Check vehicle** on the ticket, and an unsure hours read is highlighted. Tap the vehicle name, the hours, **Edit name**, **Delete**, or **Fluids** to fix them. **Complete vehicle inspection** is named **CVI**. A **Car care package** is named **Car care package w/ rotate**. A rotate note under that package is not a separate job. A **Tire rotation** header with a real labor article still is. Renaming a scanned job, or changing hours away from the article number, remembers that name for the next scan. Run `supabase/migrations/20261202010000_job_name_rules.sql` before those memories can be saved.

## Passwords

**Forgot password?** on the sign-in screen sends a reset link back to `https://chazz8990.github.io/work-order-checklist/`. An invite or recovery link opens **Set your password** (8 characters, entered twice) and then the history list. A ticket link such as `#2026-12-01-2025-subaru-crosstrek-wilderness` is not treated as a sign-in link.

The sign-in form is a normal email and password form, so iPhone can offer to save it and fill it later with Touch ID or Face ID. The session is stored in this site's local storage under a fixed key and the refresh token keeps it signed in after the tab is closed. Closing the tab, the `?v=` cache query, an invite link, and a ticket hash do not sign the account out. **Home** in the green bar, and the **Work orders** title, both return to the ticket list. Safari's Share menu can add the site to the Home Screen.

Supabase's JavaScript client can register a passkey, but that has to be turned on for the project first. This page does not add a separate passkey button.

## Invite someone

A signed-in person can open **Invite someone**, create a link, and send it. **Share** includes the full URL, with a short “Make your account here:” message, when the phone can share. Otherwise **Copy link** copies `https://chazz8990.github.io/work-order-checklist/?invite=CODE`. The code is remembered for the tab if a redirect drops `?invite=`. **Have an invite? Create account** on Sign in accepts the full link or just the code. A fresh code opens **Sign up**, with **Already have an account? Log in** underneath. That link removes `?invite=` from the address. A code that was already used opens **Sign in** instead, and says only that the invite was used. It does not show who used it. After a successful sign-up, or when someone is already signed in, the page removes `?invite=` so Add to Home Screen does not keep the invite link. The home-screen manifest starts at `./` with no query. Confirm-email stays on, and the confirmation link returns to the site.

Run `supabase/migrations/20261201210000_invite_status.sql` in the SQL editor so a used code can be recognized. Until that function exists, a fresh invite still opens sign-up and the Log in link is there. The function returns only `open`, `used`, `missing`, `expired`, or `invalid`.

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

The header and the page fill the width of the screen. On iPhone Duo the outer display's layout viewport is narrower than the glass because Safari keeps controls in a strip on the side. That strip is not a safe-area inset. The page draws under it so the slate bar and the cards meet the edge of the glass, and the header buttons stay in the tappable area. The fold is left alone.

Sign out on a shared computer when the list is done. After the invites migration, new accounts come from **Invite someone**. **Forgot password?** sends the reset link.

## Local check

```bash
node logic.test.js
```

GitHub Pages caches `app.js`, `logic.js`, `styles.css`, and `config.js` for about ten minutes. `index.html` loads them with `?v=20261207c`. After each change to those files, bump that value in `index.html` (for example `?v=20261202a`) so a phone loads the new copy.

The Menu label is `Version 0.NN`. `VERSION` is the count of shipped updates: the first merged checklist is 1, shown as Version 0.01. Each release PR sets `VERSION` to one more than the squash-merged updates already on main. `logic.test.js` checks that number against `git log`, so it does not have to be guessed.

A ticket that is already **Completed** can be marked **RTI** on a chosen date. Its hours then count in that RTI week, and **Undo RTI** puts them back in the completed week.

Each labor line has a drag handle on the right, a slate tab with three grip lines. Hold it for two seconds. A blue and white glow builds, then a ripple crosses the row, and the card lifts. Moving more than about 10 pixels, or letting go early, cancels the hold so the page can scroll. The new order is saved in the `position` column.

A job read from a photo can keep the fluids listed under it, such as **0W-20 synthetic: 5 qt**. Filters and other parts are left out. An oil change, coolant flush, transmission or CVT fluid, diff, transfer case, brake fluid, or power steering job always shows a **Fluids** pill, even when nothing is saved yet. Collapsed, the pill says **Fluids**. The list shows only after it is opened. Use **+ Add fluid** for the name, amount, and unit. Other jobs have a small **+ Fluids** link. Photos are not stored, so an older ticket cannot be filled from the database. **Add photo** on that ticket opens **Take photos** or **Choose photos** again, including after a miss, and fills fluids or missing jobs without duplicating a job. **Delete ticket** on the ticket screen asks first, then deletes that ticket and its jobs. Run `supabase/migrations/20261201230000_job_fluids.sql` before saving those lines. Until that column exists, saving fluids reports that they are not available yet.

The vehicle line is read from the **Vehicle Details** block at the top right of the first photo, not from a stray number. A year such as 2025 and a known make become **2025 Subaru Crosstrek Wilderness**. If that read is unsure, the field stays filled and is marked **Check vehicle** instead of keeping a fragment like 20.

A tire rotation header is named from that header. **Tire rotation w/ balance** is used when the header or any line under it says balance. **Tire rotation** has no balance, and **Tire balance** is balance alone. A tire install or package still uses **Tires** or a count such as **4 low profile tires**.

**Menu** in the green bar holds **Invite someone** and **Sign out**. **Home** stays in the bar. Tap outside the menu to close it.

A tire count is the quantity after the labor article number and the two-digit technician number. If that quantity is not there, the name stays **Low profile tires** instead of guessing. A courtesy check stays **Courtesy check** even at 0.1 hours, without the check-this-line warning.

An **Alignment check** at 0.6 hours has **Sold alignment**. That changes the line to **Alignment (sold)** at 1.2 hours and keeps the check mark. **Undo sold** puts the 0.6 check back. A lifetime **Alignment recheck** stays 0.8 hours with no Sold button. A full **Alignment** keeps the hours from its article number, normally 1.2, also with no Sold button. The button is also on the add-ticket review list before the ticket is saved.

A finished car can wait for pickup. Those hours are listed under Waiting for pickup and are not in a pay week. **RTI** pays the full hours in the week RTI was marked, and that week wins even if the car is also marked picked up. Before using it, run `supabase/migrations/20261201220000_pause_rti.sql`. It adds `paused_at` and `rti_at` if they are missing.

Week totals use `tickets.completed_at`. Before using that, run `supabase/migrations/20261201200000_ticket_completed_at.sql` in the SQL editor. It adds `completed_at` if the column is missing. Existing tickets stay open until they are marked complete.

Serve the folder and open the site over http (a `file://` page cannot load the sign-in library):

```bash
python3 -m http.server 8765
```

With the placeholders still in `config.js`, the page says it is not configured. After the URL and anon key are filled in, the sign-in screen is the logged-out view.
