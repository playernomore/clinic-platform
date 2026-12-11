# Migrations

Run in file-name order. Each file is idempotent (safe to run twice).

- Two files share the number 027. They were applied to the hosted database in
  this order and must stay that way: `027_plan_limits_site.sql`, then
  `027_staff_chat.sql` (alphabetical order gives the same result). Don't rename
  them: the hosted database has already run both.
- From 029 on, every number is used once.
- Each migration that changes permissions or RPCs has a test in
  `supabase/tests/`, run by `supabase/tests/run-local.sh` (locally and in CI).
