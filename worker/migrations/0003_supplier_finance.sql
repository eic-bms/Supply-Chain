ALTER TABLE users ADD COLUMN can_view_finance INTEGER NOT NULL DEFAULT 0 CHECK (can_view_finance IN (0, 1));
ALTER TABLE shipments ADD COLUMN supplier TEXT NOT NULL DEFAULT '';
ALTER TABLE shipments ADD COLUMN finance_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE attachments ADD COLUMN finance_only INTEGER NOT NULL DEFAULT 0 CHECK (finance_only IN (0, 1));
