use crate::handlers::device;
use crate::handlers::media;
use crate::handlers::upload::{self, AppState};
use axum::{
    extract::DefaultBodyLimit,
    http::{header, HeaderValue, Method},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde_json::json;
use tower_http::compression::CompressionLayer;
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;

async fn health_check() -> impl IntoResponse {
    Json(json!({
        "status": "ok",
        "service": "sacred-space-api",
        "version": env!("CARGO_PKG_VERSION")
    }))
}

pub fn create_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(HeaderValue::from_static("http://localhost:5173"))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::CONTENT_TYPE,
            header::AUTHORIZATION,
            header::ACCEPT,
            header::HeaderName::from_static("x-requested-with"),
        ]);

    Router::new()
        .route("/health", get(health_check))
        .route("/api/uploads/presign", post(upload::presign_upload))
        .route("/api/uploads/complete", post(upload::complete_upload))
        .route("/api/uploads/direct", post(upload::direct_upload))
        .route(
            "/api/uploads/multipart/initiate",
            post(upload::initiate_multipart_upload),
        )
        .route(
            "/api/uploads/multipart/part-url",
            post(upload::presign_multipart_part),
        )
        .route(
            "/api/uploads/multipart/complete",
            post(upload::complete_multipart_upload),
        )
        .route(
            "/api/uploads/multipart/abort",
            post(upload::abort_multipart_upload),
        )
        .route("/api/media", get(media::list_media))
        .route(
            "/api/media/:id",
            get(media::get_media)
                .patch(media::update_media)
                .delete(media::delete_media),
        )
        .route("/api/media/:id/stream", get(media::stream_media))
        .route("/api/media/:id/preview", get(media::preview_media))
        .route("/api/media/:id/download", get(media::download_media))
        .route("/api/stats", get(media::get_stats))
        .route("/api/folders", get(media::list_folders).delete(media::delete_folder))
        // iPhone Direct Tethered Sync endpoints
        .route("/api/device/status", get(device::get_device_status))
        .route("/api/device/catalog", get(device::get_device_catalog))
        .route("/api/device/sync", post(device::start_device_sync))
        .route("/api/device/sync/status", get(device::get_sync_status))
        .route("/api/device/sync/pause", post(device::pause_device_sync))
        .route("/api/device/sync/resume", post(device::resume_device_sync))
        .route("/api/device/sync/cancel", post(device::cancel_device_sync))
        .layer(cors)
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .layer(DefaultBodyLimit::max(10 * 1024 * 1024 * 1024))

        .with_state(state)
}
