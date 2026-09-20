use crate::config::Config;
use crate::error::AppError;
use aws_config::BehaviorVersion;
use aws_credential_types::Credentials;
use aws_sdk_s3::config::Region;
use aws_sdk_s3::presigning::PresigningConfig;
use aws_sdk_s3::Client as S3Client;
use std::time::Duration;

#[derive(Clone)]
pub struct S3Storage {
    client: S3Client,
    pub bucket: String,
}

impl S3Storage {
    pub async fn new(config: &Config) -> Self {
        let region = Region::new(config.aws_region.clone());
        let mut config_loader = aws_config::defaults(BehaviorVersion::latest()).region(region);

        if let (Some(ak), Some(sk)) = (&config.aws_access_key_id, &config.aws_secret_access_key) {
            let creds = Credentials::new(ak.clone(), sk.clone(), None, None, "wormhole-credentials");
            config_loader = config_loader.credentials_provider(creds);
        }

        let sdk_config = config_loader.load().await;

        let mut s3_config_builder = aws_sdk_s3::config::Builder::from(&sdk_config);
        if let Some(endpoint) = &config.aws_endpoint_url {
            s3_config_builder = s3_config_builder
                .endpoint_url(endpoint)
                .force_path_style(true);
        }

        let client = S3Client::from_conf(s3_config_builder.build());

        Self {
            client,
            bucket: config.aws_s3_bucket.clone(),
        }
    }

    /// Generate a Presigned PUT URL for direct browser-to-S3 upload
    pub async fn generate_presigned_upload_url(
        &self,
        s3_key: &str,
        mime_type: &str,
        expires_in_secs: u64,
    ) -> Result<String, AppError> {
        let presigning_config = PresigningConfig::expires_in(Duration::from_secs(expires_in_secs))
            .map_err(|e| AppError::Internal(format!("Invalid presigning config: {}", e)))?;

        let presigned_req = self
            .client
            .put_object()
            .bucket(&self.bucket)
            .key(s3_key)
            .content_type(mime_type)
            .presigned(presigning_config)
            .await
            .map_err(|e| AppError::S3(format!("Failed to generate upload URL: {}", e)))?;

        Ok(presigned_req.uri().to_string())
    }

    /// Generate a Presigned GET URL for streaming/viewing in browser
    pub async fn generate_presigned_view_url(
        &self,
        s3_key: &str,
        filename: &str,
        expires_in_secs: u64,
    ) -> Result<String, AppError> {
        let presigning_config = PresigningConfig::expires_in(Duration::from_secs(expires_in_secs))
            .map_err(|e| AppError::Internal(format!("Invalid presigning config: {}", e)))?;

        // Inline disposition allows viewing directly in browser
        let inline_disposition = format!("inline; filename=\"{}\"", filename);

        let presigned_req = self
            .client
            .get_object()
            .bucket(&self.bucket)
            .key(s3_key)
            .response_content_disposition(inline_disposition)
            .presigned(presigning_config)
            .await
            .map_err(|e| AppError::S3(format!("Failed to generate view URL: {}", e)))?;

        Ok(presigned_req.uri().to_string())
    }

    /// Generate a Presigned GET URL for downloading as an attachment
    pub async fn generate_presigned_download_url(
        &self,
        s3_key: &str,
        filename: &str,
        expires_in_secs: u64,
    ) -> Result<String, AppError> {
        let presigning_config = PresigningConfig::expires_in(Duration::from_secs(expires_in_secs))
            .map_err(|e| AppError::Internal(format!("Invalid presigning config: {}", e)))?;

        let attachment_disposition = format!("attachment; filename=\"{}\"", filename);

        let presigned_req = self
            .client
            .get_object()
            .bucket(&self.bucket)
            .key(s3_key)
            .response_content_disposition(attachment_disposition)
            .presigned(presigning_config)
            .await
            .map_err(|e| AppError::S3(format!("Failed to generate download URL: {}", e)))?;

        Ok(presigned_req.uri().to_string())
    }

    /// Direct upload of object data into S3/MinIO
    pub async fn put_object_data(
        &self,
        s3_key: &str,
        mime_type: &str,
        data: Vec<u8>,
    ) -> Result<String, AppError> {
        let resp = self
            .client
            .put_object()
            .bucket(&self.bucket)
            .key(s3_key)
            .content_type(mime_type)
            .body(aws_sdk_s3::primitives::ByteStream::from(data))
            .send()
            .await
            .map_err(|e| AppError::S3(format!("Failed to put S3 object: {}", e)))?;

        Ok(resp.e_tag().unwrap_or_default().replace('"', ""))
    }

    /// Retrieve object bytes directly from S3/MinIO
    pub async fn get_object_bytes(&self, s3_key: &str) -> Result<(Vec<u8>, String), AppError> {
        let resp = self
            .client
            .get_object()
            .bucket(&self.bucket)
            .key(s3_key)
            .send()
            .await
            .map_err(|e| AppError::S3(format!("Failed to get S3 object: {}", e)))?;

        let mime = resp
            .content_type()
            .unwrap_or("application/octet-stream")
            .to_string();

        let bytes = resp
            .body
            .collect()
            .await
            .map_err(|e| AppError::S3(format!("Failed to read S3 object stream: {}", e)))?
            .into_bytes()
            .to_vec();

        Ok((bytes, mime))
    }

    /// Ensure the bucket exists (helpful when starting with MinIO)
    pub async fn ensure_bucket_exists(&self) -> Result<(), AppError> {
        match self.client.head_bucket().bucket(&self.bucket).send().await {
            Ok(_) => {
                tracing::info!("S3 bucket '{}' verified.", self.bucket);
                Ok(())
            }
            Err(_) => {
                tracing::info!("S3 bucket '{}' not found, attempting creation...", self.bucket);
                match self.client.create_bucket().bucket(&self.bucket).send().await {
                    Ok(_) => {
                        tracing::info!("Successfully created S3 bucket '{}'.", self.bucket);
                        Ok(())
                    }
                    Err(e) => {
                        tracing::warn!("Could not create bucket '{}': {}. Proceeding assuming bucket exists or will be created.", self.bucket, e);
                        Ok(())
                    }
                }
            }
        }
    }

    /// Delete object from S3
    pub async fn delete_object(&self, s3_key: &str) -> Result<(), AppError> {
        self.client
            .delete_object()
            .bucket(&self.bucket)
            .key(s3_key)
            .send()
            .await
            .map_err(|e| AppError::S3(format!("Failed to delete S3 object: {}", e)))?;

        Ok(())
    }
}
