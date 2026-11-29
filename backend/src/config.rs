use std::env;

#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    pub host: String,
    pub port: u16,
    pub aws_region: String,
    pub aws_access_key_id: Option<String>,
    pub aws_secret_access_key: Option<String>,
    pub aws_s3_bucket: String,
    pub aws_endpoint_url: Option<String>,
    pub presigned_upload_expiry_secs: u64,
    pub presigned_download_expiry_secs: u64,
}

impl Config {
    pub fn from_env() -> Self {
        // Load .env if present
        let _ = dotenvy::dotenv();

        let database_url = env::var("DATABASE_URL")
            .unwrap_or_else(|_| "postgres://sacred_space:sacred_space@localhost:5433/sacred_space".to_string());

        let host = env::var("HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
        let port = env::var("PORT")
            .ok()
            .and_then(|p| p.parse::<u16>().ok())
            .unwrap_or(4000);

        let aws_region = env::var("AWS_REGION").unwrap_or_else(|_| "us-east-1".to_string());
        let aws_access_key_id = env::var("AWS_ACCESS_KEY_ID").ok();
        let aws_secret_access_key = env::var("AWS_SECRET_ACCESS_KEY").ok();
        let aws_s3_bucket = env::var("AWS_S3_BUCKET")
            .unwrap_or_else(|_| "sacred-space-personal-vault".to_string());
        let aws_endpoint_url = env::var("AWS_ENDPOINT_URL").ok();

        let presigned_upload_expiry_secs = env::var("PRESIGNED_UPLOAD_EXPIRY_SECS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(900);

        let presigned_download_expiry_secs = env::var("PRESIGNED_DOWNLOAD_EXPIRY_SECS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(3600);

        Self {
            database_url,
            host,
            port,
            aws_region,
            aws_access_key_id,
            aws_secret_access_key,
            aws_s3_bucket,
            aws_endpoint_url,
            presigned_upload_expiry_secs,
            presigned_download_expiry_secs,
        }
    }
}
