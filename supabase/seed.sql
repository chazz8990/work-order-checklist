-- Seed the first ticket.
-- 1. In Authentication → Users, copy the user id.
-- 2. Replace PASTE_USER_UUID below.
-- 3. Run this file in the SQL editor after supabase/schema.sql.
-- Running it again skips this id, so checks already saved are left as they are.
-- The JSON matches seed/tickets.json.

select private.import_tickets(
  'PASTE_USER_UUID'::uuid,
  $json$
[
  {
    "id": "2026-12-01-2025-subaru-crosstrek-wilderness",
    "date": "2026-12-01",
    "vehicle": "2025 Subaru Crosstrek Wilderness",
    "jobs": [
      { "name": "Oil change", "hours": 0.3 },
      { "name": "Spark plugs", "hours": 1.8 },
      { "name": "Coolant flush", "hours": 0.8 },
      { "name": "CVT fluid exchange", "hours": 0.8 },
      { "name": "Front diff service", "hours": 0.7 },
      { "name": "Rear diff service", "hours": 0.7 },
      { "name": "Brake fluid exchange", "hours": 0.7 },
      { "name": "Vehicle inspection", "hours": 0.5 }
    ]
  }
]
$json$::jsonb
);
