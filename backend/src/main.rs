use backend::config::Config;
use backend::db;
use backend::handlers::upload::AppState;
use backend::routes;
use backend::s3::S3Storage;
use std::net::SocketAddr;
use std::sync::Arc;
use tracing::info;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Initialize logging
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,backend=debug,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    info!("Starting Sacred Space S3 Personal Cloud Storage Backend...");

    let config = Arc::new(Config::from_env());

    // Connect to Postgres and execute migrations
    let db = db::create_pool_and_migrate(&config.database_url).await?;

    // Initialize S3 Storage client
    let s3 = Arc::new(S3Storage::new(&config).await);
    let _ = s3.ensure_bucket_exists().await;

    info!(
        bucket = %config.aws_s3_bucket,
        region = %config.aws_region,
        "AWS S3 client initialized"
    );

    let state = AppState {
        db,
        s3,
        config: config.clone(),
        sync_progress: Arc::new(tokio::sync::RwLock::new(backend::models::DeviceSyncProgress::default())),
        sync_cancel_flag: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        sync_pause_flag: Arc::new(std::sync::atomic::AtomicBool::new(false)),
    };

    let app = routes::create_router(state);

    let addr: SocketAddr = format!("{}:{}", config.host, config.port).parse()?;
    info!("Sacred Space API server listening on http://{}", addr);

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;

    Ok(())
}
