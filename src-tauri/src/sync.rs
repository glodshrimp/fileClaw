use std::fs;
use std::time::Duration;
use serde::{Deserialize, Serialize};
use tauri::Manager;

#[tauri::command]
pub fn get_sync_config(app_handle: tauri::AppHandle) -> Result<String, String> {
    let app_dir = app_handle
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Failed to get app local data dir: {}", e))?;

    let config_path = app_dir.join("sync_config.json");
    if !config_path.exists() {
        return Ok("{}".to_string());
    }

    fs::read_to_string(config_path)
        .map_err(|e| format!("Failed to read sync config file: {}", e))
}

#[tauri::command]
pub fn save_sync_config(app_handle: tauri::AppHandle, data: String) -> Result<(), String> {
    let app_dir = app_handle
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Failed to get app local data dir: {}", e))?;

    if !app_dir.exists() {
        fs::create_dir_all(&app_dir)
            .map_err(|e| format!("Failed to create app data directory: {}", e))?;
    }

    let config_path = app_dir.join("sync_config.json");
    fs::write(config_path, data)
        .map_err(|e| format!("Failed to write sync config file: {}", e))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubApiRequest {
    pub method: String,
    pub url: String,
    pub token: String,
    pub body: Option<String>,
    pub proxy: Option<String>,
    pub etag: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubApiResponse {
    pub status: u16,
    pub body: String,
    pub etag: Option<String>,
}

#[tauri::command]
pub async fn github_api_request(req: GithubApiRequest) -> Result<GithubApiResponse, String> {
    let trimmed_url = req.url.trim();
    if !trimmed_url.starts_with("https://api.github.com/")
        && !trimmed_url.starts_with("https://gist.githubusercontent.com/")
    {
        return Err("Disallowed GitHub endpoint URL".to_string());
    }

    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(35))
        .user_agent("FileClaw-Desktop-Sync/1.0");

    if let Some(ref proxy_url) = req.proxy {
        let proxy_trimmed = proxy_url.trim();
        if !proxy_trimmed.is_empty() {
            let proxy = reqwest::Proxy::all(proxy_trimmed)
                .map_err(|e| format!("无效的网络代理地址 ({}): {}", proxy_trimmed, e))?;
            builder = builder.proxy(proxy);
        }
    }

    let client = builder
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {}", e))?;

    let method_upper = req.method.trim().to_uppercase();
    let method = match method_upper.as_str() {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        "PATCH" => reqwest::Method::PATCH,
        "PUT" => reqwest::Method::PUT,
        "DELETE" => reqwest::Method::DELETE,
        other => return Err(format!("Unsupported HTTP method: {}", other)),
    };

    let mut request_builder = client
        .request(method, trimmed_url)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");

    let token_trimmed = req.token.trim();
    if !token_trimmed.is_empty() {
        request_builder = request_builder.header("Authorization", format!("Bearer {}", token_trimmed));
    }

    if let Some(ref etag) = req.etag {
        let etag_trimmed = etag.trim();
        if !etag_trimmed.is_empty() {
            request_builder = request_builder.header("If-None-Match", etag_trimmed);
        }
    }

    if let Some(body_str) = req.body {
        request_builder = request_builder
            .header("Content-Type", "application/json")
            .body(body_str);
    }

    let response = request_builder
        .send()
        .await
        .map_err(|e| format!("GitHub 网络请求失败: {}", e))?;

    let status = response.status().as_u16();
    let etag = response
        .headers()
        .get("etag")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let body = response
        .text()
        .await
        .map_err(|e| format!("读取 GitHub 响应内容失败: {}", e))?;

    Ok(GithubApiResponse { status, body, etag })
}
