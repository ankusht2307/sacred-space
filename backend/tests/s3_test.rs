use backend::config::Config;
use backend::s3::S3Storage;

#[tokio::test]
async fn test_presigned_url_generation() {
    let config = Config {
        database_url: "postgres://mock".to_string(),
        host: "0.0.0.0".to_string(),
        port: 4000,
        aws_region: "us-east-1".to_string(),
        aws_access_key_id: Some("AKIAIOSFODNN7EXAMPLE".to_string()),
        aws_secret_access_key: Some("wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".to_string()),
        aws_s3_bucket: "sacred-space-test-bucket".to_string(),
        aws_endpoint_url: None,
        presigned_upload_expiry_secs: 900,
        presigned_download_expiry_secs: 3600,
    };

    let s3 = S3Storage::new(&config).await;

    // Test Presigned PUT upload URL
    let s3_key = "media/test-id/vacation.jpg";
    let upload_url = s3
        .generate_presigned_upload_url(s3_key, "image/jpeg", 900)
        .await
        .expect("Should generate presigned upload URL");

    assert!(upload_url.contains("sacred-space-test-bucket"));
    assert!(upload_url.contains("X-Amz-Signature"));
    assert!(upload_url.contains("X-Amz-Algorithm=AWS4-HMAC-SHA256"));
    assert!(upload_url.contains("X-Amz-Expires=900"));

    // Test Presigned GET view URL
    let view_url = s3
        .generate_presigned_view_url(s3_key, "vacation.jpg", 3600)
        .await
        .expect("Should generate presigned view URL");

    assert!(view_url.contains("sacred-space-test-bucket"));
    assert!(view_url.contains("inline"));
    assert!(view_url.contains("X-Amz-Signature"));
    assert!(view_url.contains("X-Amz-Expires=3600"));

    // Test Presigned GET download URL
    let download_url = s3
        .generate_presigned_download_url(s3_key, "vacation.jpg", 3600)
        .await
        .expect("Should generate presigned download URL");

    assert!(download_url.contains("sacred-space-test-bucket"));
    assert!(download_url.contains("attachment"));
    assert!(download_url.contains("X-Amz-Signature"));
}
