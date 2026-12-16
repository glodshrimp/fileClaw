import { invoke } from '@tauri-apps/api/core';
import { SyncRevisionItem } from '../types';
import { base64ToUtf8, utf8ToBase64 } from './base64Utils';

export const VAULT_FILENAME = 'fileclaw-vault.enc.json';

interface RustGithubApiResponse {
  status: number;
  body: string;
  etag?: string | null;
}

async function githubRequest(params: {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  url: string;
  token: string;
  body?: unknown;
  proxy?: string;
  etag?: string;
}): Promise<RustGithubApiResponse> {
  const res = await invoke<RustGithubApiResponse>('github_api_request', {
    req: {
      method: params.method,
      url: params.url,
      token: params.token.trim(),
      body: params.body !== undefined ? JSON.stringify(params.body) : null,
      proxy: params.proxy?.trim() ? params.proxy.trim() : null,
      etag: params.etag?.trim() ? params.etag.trim() : null,
    },
  });
  return res;
}

function buildGithubHttpError(status: number, body: string, context: string): Error {
  let apiMsg = '';
  try {
    const parsed = JSON.parse(body);
    if (parsed?.message) apiMsg = String(parsed.message);
  } catch {
    // ignore non-json
  }

  if (status === 401) {
    return new Error('GitHub Token 无效或已过期 (401)，请在设置中重新检查 Token');
  }
  if (status === 403) {
    return new Error(
      `GitHub 拒绝访问 (403)：请检查 Token 权限是否勾选 gist / repo (${apiMsg || context})`
    );
  }
  if (status === 404) {
    return new Error(`未找到指定的 GitHub 资源 (404)：${apiMsg || context}`);
  }
  return new Error(
    `${context}失败 (HTTP ${status})${apiMsg ? `: ${apiMsg}` : ''}`
  );
}

export async function verifyGithubToken(
  token: string,
  proxy?: string
): Promise<{ login: string; name?: string }> {
  const res = await githubRequest({
    method: 'GET',
    url: 'https://api.github.com/user',
    token,
    proxy,
  });

  if (res.status < 200 || res.status >= 300) {
    throw buildGithubHttpError(res.status, res.body, '验证 GitHub Token');
  }

  const data = JSON.parse(res.body);
  return {
    login: data.login,
    name: data.name || data.login,
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Secret Gist API
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export async function findSyncGist(
  token: string,
  proxy?: string
): Promise<string | null> {
  const res = await githubRequest({
    method: 'GET',
    url: 'https://api.github.com/gists?per_page=100',
    token,
    proxy,
  });

  if (res.status < 200 || res.status >= 300) {
    throw buildGithubHttpError(res.status, res.body, '检索同步 Gist');
  }

  const gists = JSON.parse(res.body) as Array<{
    id: string;
    files?: Record<string, { filename?: string }>;
  }>;

  const found = gists.find((g) => g.files && Boolean(g.files[VAULT_FILENAME]));
  return found ? found.id : null;
}

export async function fetchGistVault(
  token: string,
  gistId: string,
  proxy?: string,
  etag?: string
): Promise<
  | { notModified: true }
  | { notModified: false; exists: false }
  | { notModified: false; exists: true; content: string; etag?: string }
> {
  const res = await githubRequest({
    method: 'GET',
    url: `https://api.github.com/gists/${encodeURIComponent(gistId.trim())}`,
    token,
    proxy,
    etag,
  });

  if (res.status === 304) {
    return { notModified: true };
  }
  if (res.status === 404) {
    return { notModified: false, exists: false };
  }
  if (res.status < 200 || res.status >= 300) {
    throw buildGithubHttpError(res.status, res.body, '读取 Secret Gist');
  }

  const gist = JSON.parse(res.body);
  const fileObj = gist?.files?.[VAULT_FILENAME];
  if (!fileObj) {
    return { notModified: false, exists: false };
  }

  let content = fileObj.content || '';
  if (fileObj.truncated && fileObj.raw_url) {
    const rawRes = await githubRequest({
      method: 'GET',
      url: fileObj.raw_url,
      token,
      proxy,
    });
    if (rawRes.status >= 200 && rawRes.status < 300) {
      content = rawRes.body;
    } else {
      throw buildGithubHttpError(rawRes.status, rawRes.body, '读取大体积 Gist 原始内容');
    }
  }

  return {
    notModified: false,
    exists: true,
    content,
    etag: res.etag || undefined,
  };
}

export async function createGistVault(
  token: string,
  contentStr: string,
  proxy?: string
): Promise<{ gistId: string; etag?: string }> {
  const res = await githubRequest({
    method: 'POST',
    url: 'https://api.github.com/gists',
    token,
    proxy,
    body: {
      description: 'FileClaw Encrypted Multi-Device Sync Vault (E2EE)',
      public: false,
      files: {
        [VAULT_FILENAME]: {
          content: contentStr,
        },
      },
    },
  });

  if (res.status < 200 || res.status >= 300) {
    throw buildGithubHttpError(res.status, res.body, '创建 Secret Gist');
  }

  const data = JSON.parse(res.body);
  return {
    gistId: data.id,
    etag: res.etag || undefined,
  };
}

export async function updateGistVault(
  token: string,
  gistId: string,
  contentStr: string,
  proxy?: string
): Promise<{ etag?: string }> {
  const res = await githubRequest({
    method: 'PATCH',
    url: `https://api.github.com/gists/${encodeURIComponent(gistId.trim())}`,
    token,
    proxy,
    body: {
      files: {
        [VAULT_FILENAME]: {
          content: contentStr,
        },
      },
    },
  });

  if (res.status < 200 || res.status >= 300) {
    throw buildGithubHttpError(res.status, res.body, '更新 Secret Gist');
  }

  return {
    etag: res.etag || undefined,
  };
}

export async function listGistRevisions(
  token: string,
  gistId: string,
  proxy?: string
): Promise<SyncRevisionItem[]> {
  const res = await githubRequest({
    method: 'GET',
    url: `https://api.github.com/gists/${encodeURIComponent(gistId.trim())}/commits?per_page=10`,
    token,
    proxy,
  });

  if (res.status < 200 || res.status >= 300) {
    throw buildGithubHttpError(res.status, res.body, '读取 Gist 历史版本');
  }

  const commits = JSON.parse(res.body) as Array<{
    version: string;
    committed_at: string;
    user?: { login?: string };
  }>;

  return commits.map((c) => ({
    id: c.version,
    committedAt: c.committed_at,
    message: 'Secret Gist 同步修订',
    author: c.user?.login || 'GitHub',
  }));
}

export async function fetchGistRevisionContent(
  token: string,
  gistId: string,
  version: string,
  proxy?: string
): Promise<string> {
  const res = await githubRequest({
    method: 'GET',
    url: `https://api.github.com/gists/${encodeURIComponent(gistId.trim())}/${encodeURIComponent(version)}`,
    token,
    proxy,
  });

  if (res.status < 200 || res.status >= 300) {
    throw buildGithubHttpError(res.status, res.body, '获取 Gist 指定版本内容');
  }

  const gist = JSON.parse(res.body);
  const fileObj = gist?.files?.[VAULT_FILENAME];
  if (!fileObj) {
    throw new Error('该历史版本中不包含同步密文文件');
  }
  if (fileObj.truncated && fileObj.raw_url) {
    const rawRes = await githubRequest({
      method: 'GET',
      url: fileObj.raw_url,
      token,
      proxy,
    });
    if (rawRes.status >= 200 && rawRes.status < 300) return rawRes.body;
  }
  return fileObj.content || '';
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Private Repo Contents API
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function encodeRepoPath(path: string): string {
  return path
    .split('/')
    .map((seg) => encodeURIComponent(seg.trim()))
    .filter(Boolean)
    .join('/');
}

export async function fetchRepoVault(
  token: string,
  owner: string,
  repo: string,
  path: string,
  branch: string,
  proxy?: string,
  etag?: string
): Promise<
  | { notModified: true }
  | { notModified: false; exists: false }
  | { notModified: false; exists: true; content: string; sha: string; etag?: string }
> {
  const cleanPath = encodeRepoPath(path || VAULT_FILENAME);
  const cleanBranch = encodeURIComponent((branch || 'main').trim());
  const url = `https://api.github.com/repos/${encodeURIComponent(owner.trim())}/${encodeURIComponent(repo.trim())}/contents/${cleanPath}?ref=${cleanBranch}`;

  const res = await githubRequest({
    method: 'GET',
    url,
    token,
    proxy,
    etag,
  });

  if (res.status === 304) {
    return { notModified: true };
  }
  if (res.status === 404) {
    return { notModified: false, exists: false };
  }
  if (res.status < 200 || res.status >= 300) {
    throw buildGithubHttpError(res.status, res.body, '读取私有仓库同步文件');
  }

  const data = JSON.parse(res.body);
  let contentBase64 = data.content || '';
  if (!contentBase64 && data.sha) {
    // Fallback to Git Blobs API for files > 1MB
    const blobRes = await githubRequest({
      method: 'GET',
      url: `https://api.github.com/repos/${encodeURIComponent(owner.trim())}/${encodeURIComponent(repo.trim())}/git/blobs/${data.sha}`,
      token,
      proxy,
    });
    if (blobRes.status < 200 || blobRes.status >= 300) {
      throw buildGithubHttpError(blobRes.status, blobRes.body, '读取 Git Blob 同步数据');
    }
    const blobData = JSON.parse(blobRes.body);
    contentBase64 = blobData.content || '';
  }

  return {
    notModified: false,
    exists: true,
    content: base64ToUtf8(contentBase64),
    sha: data.sha,
    etag: res.etag || undefined,
  };
}

export async function putRepoVault(
  token: string,
  owner: string,
  repo: string,
  path: string,
  branch: string,
  contentStr: string,
  sha: string | undefined,
  deviceName: string,
  proxy?: string
): Promise<{ conflict: true } | { conflict: false; sha: string; etag?: string }> {
  const cleanPath = encodeRepoPath(path || VAULT_FILENAME);
  const url = `https://api.github.com/repos/${encodeURIComponent(owner.trim())}/${encodeURIComponent(repo.trim())}/contents/${cleanPath}`;

  const payload: Record<string, any> = {
    message: `sync: update vault from ${deviceName} (${new Date().toISOString()})`,
    content: utf8ToBase64(contentStr),
    branch: (branch || 'main').trim(),
  };
  if (sha) {
    payload.sha = sha;
  }

  const res = await githubRequest({
    method: 'PUT',
    url,
    token,
    proxy,
    body: payload,
  });

  if (res.status === 409 || res.status === 422) {
    return { conflict: true };
  }
  if (res.status < 200 || res.status >= 300) {
    throw buildGithubHttpError(res.status, res.body, '推送同步文件至私有仓库');
  }

  const data = JSON.parse(res.body);
  return {
    conflict: false,
    sha: data?.content?.sha || '',
    etag: res.etag || undefined,
  };
}

export async function listRepoRevisions(
  token: string,
  owner: string,
  repo: string,
  path: string,
  branch: string,
  proxy?: string
): Promise<SyncRevisionItem[]> {
  const cleanPath = encodeURIComponent((path || VAULT_FILENAME).trim());
  const cleanBranch = encodeURIComponent((branch || 'main').trim());
  const url = `https://api.github.com/repos/${encodeURIComponent(owner.trim())}/${encodeURIComponent(repo.trim())}/commits?path=${cleanPath}&sha=${cleanBranch}&per_page=10`;

  const res = await githubRequest({
    method: 'GET',
    url,
    token,
    proxy,
  });

  if (res.status < 200 || res.status >= 300) {
    throw buildGithubHttpError(res.status, res.body, '读取仓库提交历史');
  }

  const commits = JSON.parse(res.body) as Array<{
    sha: string;
    commit?: {
      message?: string;
      author?: { name?: string; date?: string };
    };
  }>;

  return commits.map((c) => ({
    id: c.sha,
    committedAt: c.commit?.author?.date || '',
    message: c.commit?.message || 'Vault sync',
    author: c.commit?.author?.name || owner,
  }));
}

export async function fetchRepoRevisionContent(
  token: string,
  owner: string,
  repo: string,
  path: string,
  commitSha: string,
  proxy?: string
): Promise<string> {
  const res = await fetchRepoVault(token, owner, repo, path, commitSha, proxy);
  if ('notModified' in res && !res.notModified && res.exists) {
    return res.content;
  }
  throw new Error('无法读取该提交节点下的同步文件内容');
}
