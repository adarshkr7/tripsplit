-- Grant schema, table, and RPC privileges to authenticated users (including Anonymous Auth sessions)
-- Row-Level Security (RLS) policies on every table still strictly enforce per-trip membership.

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
