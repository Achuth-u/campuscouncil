-- Add admin-managed campus news module
-- Run this in Supabase SQL Editor

CREATE TABLE IF NOT EXISTS news_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  news_type VARCHAR(50) NOT NULL CHECK (news_type IN ('winner', 'event', 'voting', 'general')) DEFAULT 'general',
  related_topic VARCHAR(255),
  priority VARCHAR(50) NOT NULL CHECK (priority IN ('low', 'medium', 'high')) DEFAULT 'medium',
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_news_posts_type ON news_posts(news_type);
CREATE INDEX IF NOT EXISTS idx_news_posts_priority ON news_posts(priority);
CREATE INDEX IF NOT EXISTS idx_news_posts_published ON news_posts(is_published);
CREATE INDEX IF NOT EXISTS idx_news_posts_created_at ON news_posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_news_posts_author ON news_posts(author_id);

ALTER TABLE news_posts ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON news_posts TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON news_posts TO authenticated;

DROP POLICY IF EXISTS "Public can view published news" ON news_posts;
CREATE POLICY "Public can view published news" ON news_posts
  FOR SELECT USING (
    is_published = TRUE
    OR COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', '') = 'admin'
    OR EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Admins can insert news" ON news_posts;
CREATE POLICY "Admins can insert news" ON news_posts
  FOR INSERT WITH CHECK (
    auth.uid()::text = author_id::text
    AND (
      COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', '') = 'admin'
      OR EXISTS (
        SELECT 1 FROM users u
        WHERE u.id = auth.uid() AND u.role = 'admin'
      )
    )
  );

DROP POLICY IF EXISTS "Admins can update news" ON news_posts;
CREATE POLICY "Admins can update news" ON news_posts
  FOR UPDATE USING (
    COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', '') = 'admin'
    OR EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.role = 'admin'
    )
  )
  WITH CHECK (
    COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', '') = 'admin'
    OR EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Admins can delete news" ON news_posts;
CREATE POLICY "Admins can delete news" ON news_posts
  FOR DELETE USING (
    COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', '') = 'admin'
    OR EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.role = 'admin'
    )
  );
