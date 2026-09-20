-- Add folder_path column to media_items
ALTER TABLE media_items ADD COLUMN IF NOT EXISTS folder_path VARCHAR(255) NOT NULL DEFAULT '/';

-- Indexes for folder queries
CREATE INDEX IF NOT EXISTS idx_media_items_folder_path ON media_items(folder_path);
CREATE INDEX IF NOT EXISTS idx_media_items_bucket_folder ON media_items(s3_bucket, folder_path);
