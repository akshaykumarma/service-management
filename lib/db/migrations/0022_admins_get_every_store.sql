-- Owner decision (2026-12): every Admin has access to every store (branch).
-- Backfill: give each existing Admin every existing store. New stores are assigned to all
-- Admins when they are created (lib/admin/stores.ts createStore).
INSERT INTO "user_stores" ("user_id", "store_id")
SELECT u."id", s."id" FROM "users" u CROSS JOIN "stores" s
WHERE u."role" = 'admin'
ON CONFLICT DO NOTHING;
