-- Add s3_upload_id column to media_items to track AWS S3 multipart uploads
ALTER TABLE media_items ADD COLUMN IF NOT EXISTS s3_upload_id VARCHAR(255);
