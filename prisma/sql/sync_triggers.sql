-- =============================================================================
-- Mori Sync Cursor Sequence & Triggers
-- Run after `prisma migrate dev` / `prisma db push` against Neon PostgreSQL.
-- =============================================================================

-- Shared monotonic sequence for notes, tags, and tasks
CREATE SEQUENCE IF NOT EXISTS sync_cursor_seq;

-- Defaults for new inserts
ALTER TABLE "Note" ALTER COLUMN "syncCursor" SET DEFAULT nextval('sync_cursor_seq');
ALTER TABLE "Tag"  ALTER COLUMN "syncCursor" SET DEFAULT nextval('sync_cursor_seq');
ALTER TABLE "Task" ALTER COLUMN "syncCursor" SET DEFAULT nextval('sync_cursor_seq');

-- Trigger function: bump syncCursor & updatedAt on every UPDATE
CREATE OR REPLACE FUNCTION bump_sync_cursor()
RETURNS TRIGGER AS $$
BEGIN
  NEW."syncCursor" := nextval('sync_cursor_seq');
  NEW."updatedAt" := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_note_sync_cursor ON "Note";
CREATE TRIGGER trg_note_sync_cursor
  BEFORE UPDATE ON "Note"
  FOR EACH ROW
  EXECUTE FUNCTION bump_sync_cursor();

DROP TRIGGER IF EXISTS trg_tag_sync_cursor ON "Tag";
CREATE TRIGGER trg_tag_sync_cursor
  BEFORE UPDATE ON "Tag"
  FOR EACH ROW
  EXECUTE FUNCTION bump_sync_cursor();

DROP TRIGGER IF EXISTS trg_task_sync_cursor ON "Task";
CREATE TRIGGER trg_task_sync_cursor
  BEFORE UPDATE ON "Task"
  FOR EACH ROW
  EXECUTE FUNCTION bump_sync_cursor();

-- Tombstone tracking: minimum valid cursor
INSERT INTO "SyncMeta" (key, value)
VALUES ('minValidCursor', 0)
ON CONFLICT (key) DO NOTHING;
