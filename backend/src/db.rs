use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;
use std::time::Duration;
use tracing::info;

pub async fn create_pool_and_migrate(database_url: &str) -> Result<PgPool, sqlx::Error> {
    info!("Connecting to PostgreSQL database...");

    let pool = PgPoolOptions::new()
        .max_connections(50)
        .min_connections(5)
        .acquire_timeout(Duration::from_secs(15))
        .idle_timeout(Duration::from_secs(300))
        .connect(database_url)
        .await?;


    info!("Running pending database migrations...");
    sqlx::migrate!("./migrations").run(&pool).await?;

    info!("Database connected and migrations applied successfully.");
    Ok(pool)
}
