import { create } from 'zustand';
import { SyncConfig, SyncRevisionItem, SyncRunResult } from '../types';
import {
  decryptVaultEnvelope,
  encryptVaultPayload,
  parseEnvelopeJson,
} from './cryptoVault';
import {
  hydrateProjectForDevice,
  hydrateSSHForDevice,
  mergeVaultPayloads,
} from './mergeEngine';
import {
  createGistVault,
  fetchGistRevisionContent,
  fetchGistVault,
  fetchRepoRevisionContent,
  fetchRepoVault,
  findSyncGist,
  listGistRevisions,
  listRepoRevisions,
  putRepoVault,
  updateGistVault,
  verifyGithubToken,
} from './githubClient';
import { toast } from '../contexts/useToastStore';

export type SyncStatus = 'disabled' | 'idle' | 'syncing' | 'success' | 'error';

interface SyncStoreState {
  config: SyncConfig | null;
  status: SyncStatus;
  lastError: string | null;
  lastSummary: string | null;
  isInitialized: boolean;

  initSync: () => Promise<void>;
  updateConfig: (patch: Partial<SyncConfig>) => Promise<SyncConfig>;
  verifyAndBindGithub: (overrideConfig?: Partial<SyncConfig>) => Promise<{
    login: string;
    discoveredGistId?: string | null;
  }>;
  syncNow: (options?: {
    silent?: boolean;
    mode?: 'merge' | 'force-push' | 'force-pull';
  }) => Promise<SyncRunResult>;
  listRevisions: () => Promise<SyncRevisionItem[]>;
  restoreRevision: (
    revisionId: string,
    strategy: 'merge' | 'overwrite'
  ) => Promise<SyncRunResult>;
}

let inFlightSyncPromise: Promise<SyncRunResult> | null = null;
let debounceTimer: number | null = null;
let unlistenMutation: (() => void) | null = null;

async function resolveEffectiveProxy(config: SyncConfig): Promise<string | undefined> {
  if (config.proxy && config.proxy.trim()) return config.proxy.trim();
  try {
    const aiSettings = await window.electronAPI.getAISettings();
    if (aiSettings?.proxy && aiSettings.proxy.trim()) {
      return aiSettings.proxy.trim();
    }
  } catch {
    // ignore
  }
  return undefined;
}

function validateSyncConfig(cfg: SyncConfig): string | null {
  if (!cfg.githubToken || !cfg.githubToken.trim()) {
    return '请先配置 GitHub Personal Access Token';
  }
  if (!cfg.masterPassword || !cfg.masterPassword.trim()) {
    return '请先设置端到端同步主密码';
  }
  if (cfg.mode === 'repo') {
    if (!cfg.repoOwner?.trim() || !cfg.repoName?.trim()) {
      return 'Private Repo 模式下请填写仓库所有者与仓库名称';
    }
  }
  return null;
}

export const useSyncStore = create<SyncStoreState>((set, get) => ({
  config: null,
  status: 'disabled',
  lastError: null,
  lastSummary: null,
  isInitialized: false,

  initSync: async () => {
    if (get().isInitialized) return;
    try {
      const cfg = await window.electronAPI.getSyncConfig();
      set({
        config: cfg,
        status: cfg.enabled ? 'idle' : 'disabled',
        isInitialized: true,
      });

      if (!unlistenMutation) {
        unlistenMutation = window.electronAPI.onLocalDataMutated(() => {
          const cur = get().config;
          if (!cur?.enabled || !cur.autoSync) return;
          if (validateSyncConfig(cur)) return;

          if (debounceTimer !== null) {
            window.clearTimeout(debounceTimer);
          }
          debounceTimer = window.setTimeout(() => {
            debounceTimer = null;
            get().syncNow({ silent: true, mode: 'merge' });
          }, 8000);
        });
      }
    } catch (err: any) {
      set({
        isInitialized: true,
        status: 'error',
        lastError: err?.message || String(err),
      });
    }
  },

  updateConfig: async (patch) => {
    const saved = await window.electronAPI.saveSyncConfig(patch);
    const validationErr = validateSyncConfig(saved);
    set((state) => ({
      config: saved,
      lastError: validationErr === null ? null : state.lastError,
      status: !saved.enabled
        ? 'disabled'
        : validationErr === null && state.status === 'error'
          ? 'idle'
          : state.status === 'disabled'
            ? 'idle'
            : state.status,
    }));
    return saved;
  },

  verifyAndBindGithub: async (overrideConfig) => {
    const baseCfg = get().config || (await window.electronAPI.getSyncConfig());
    const effective = { ...baseCfg, ...(overrideConfig || {}) };
    if (!effective.githubToken?.trim()) {
      throw new Error('请先输入 GitHub Personal Access Token');
    }
    const proxy = await resolveEffectiveProxy(effective);
    const user = await verifyGithubToken(effective.githubToken, proxy);

    let discoveredGistId: string | null = null;
    const patch: Partial<SyncConfig> = {
      ...overrideConfig,
      githubUser: user.login,
    };

    if (effective.mode === 'gist' && !effective.gistId?.trim()) {
      discoveredGistId = await findSyncGist(effective.githubToken, proxy);
      if (discoveredGistId) {
        patch.gistId = discoveredGistId;
      }
    } else if (effective.mode === 'repo' && !effective.repoOwner?.trim()) {
      patch.repoOwner = user.login;
    }

    await get().updateConfig(patch);
    return { login: user.login, discoveredGistId };
  },

  syncNow: async (options) => {
    if (inFlightSyncPromise) {
      return inFlightSyncPromise;
    }

    const run = async (): Promise<SyncRunResult> => {
      const silent = Boolean(options?.silent);
      const mode = options?.mode || 'merge';

      try {
        const cfg = await window.electronAPI.getSyncConfig();
        set({ config: cfg });
        const validationErr = validateSyncConfig(cfg);
        if (validationErr) {
          if (!silent) {
            toast.warning('无法执行同步', validationErr);
          }
          set({ status: cfg.enabled ? 'error' : 'disabled', lastError: validationErr });
          return {
            success: false,
            summary: validationErr,
            timestamp: new Date().toISOString(),
            error: validationErr,
          };
        }

        set({ status: 'syncing', lastError: null });

        const proxy = await resolveEffectiveProxy(cfg);
        const platform = window.electronAPI.platform || 'darwin';
        const localPayload = await window.electronAPI.buildLocalSyncPayload();
        const nowIso = new Date().toISOString();

        // ── FORCE PUSH ──
        if (mode === 'force-push') {
          const envelope = await encryptVaultPayload(localPayload, cfg.masterPassword, {
            deviceId: cfg.deviceId,
            deviceName: cfg.deviceName,
            pushedAt: nowIso,
          });
          const envelopeStr = JSON.stringify(envelope, null, 2);
          let nextPatch: Partial<SyncConfig> = {
            lastSyncAt: nowIso,
            lastPushedByDevice: cfg.deviceName,
          };

          if (cfg.mode === 'gist') {
            let targetGistId = cfg.gistId?.trim();
            if (!targetGistId) {
              targetGistId = (await findSyncGist(cfg.githubToken, proxy)) || undefined;
            }
            if (targetGistId) {
              const res = await updateGistVault(cfg.githubToken, targetGistId, envelopeStr, proxy);
              nextPatch.gistId = targetGistId;
              nextPatch.lastEtag = res.etag;
            } else {
              const res = await createGistVault(cfg.githubToken, envelopeStr, proxy);
              nextPatch.gistId = res.gistId;
              nextPatch.lastEtag = res.etag;
            }
          } else {
            const owner = cfg.repoOwner!.trim();
            const repo = cfg.repoName!.trim();
            const path = (cfg.repoPath || 'fileclaw-vault.enc.json').trim();
            const branch = (cfg.repoBranch || 'main').trim();
            const remoteInfo = await fetchRepoVault(cfg.githubToken, owner, repo, path, branch, proxy);
            const currentSha =
              !remoteInfo.notModified && remoteInfo.exists ? remoteInfo.sha : undefined;
            const putRes = await putRepoVault(
              cfg.githubToken,
              owner,
              repo,
              path,
              branch,
              envelopeStr,
              currentSha,
              cfg.deviceName,
              proxy
            );
            if (putRes.conflict) {
              throw new Error('仓库提交发生并发冲突，请重试');
            }
            nextPatch.lastRemoteSha = putRes.sha;
            nextPatch.lastEtag = putRes.etag;
          }

          await get().updateConfig(nextPatch);
          const summary = '已强制将本机加密快照覆盖推送至 GitHub';
          set({ status: 'success', lastError: null, lastSummary: summary });
          if (!silent) toast.success('强制推送完成', summary);
          return { success: true, summary, timestamp: nowIso };
        }

        // ── MERGE OR FORCE PULL (with CAS retry for Repo 409 conflict) ──
        let attempt = 0;
        const maxAttempts = 2;

        while (attempt < maxAttempts) {
          attempt++;
          let workingCfg = get().config || cfg;

          // 1. Discover Gist ID automatically if missing
          if (workingCfg.mode === 'gist' && !workingCfg.gistId?.trim()) {
            const discovered = await findSyncGist(workingCfg.githubToken, proxy);
            if (discovered) {
              workingCfg = await get().updateConfig({ gistId: discovered });
            }
          }

          // 2. Fetch remote vault
          let remoteExists = false;
          let remoteContent = '';
          let remoteSha: string | undefined;
          let remoteEtag: string | undefined;

          // Only use conditional ETag when doing silent merge and not retrying
          const useEtag =
            mode === 'merge' && attempt === 1 && silent ? workingCfg.lastEtag : undefined;

          if (workingCfg.mode === 'gist') {
            if (workingCfg.gistId?.trim()) {
              const fetchRes = await fetchGistVault(
                workingCfg.githubToken,
                workingCfg.gistId,
                proxy,
                useEtag
              );
              if (fetchRes.notModified) {
                const summary = '云端无新增变更，数据已是最新';
                await get().updateConfig({ lastSyncAt: nowIso });
                set({ status: 'success', lastError: null, lastSummary: summary });
                return {
                  success: true,
                  skippedNotModified: true,
                  summary,
                  timestamp: nowIso,
                };
              }
              if (fetchRes.exists) {
                remoteExists = true;
                remoteContent = fetchRes.content;
                remoteEtag = fetchRes.etag;
              }
            }
          } else {
            const owner = workingCfg.repoOwner!.trim();
            const repo = workingCfg.repoName!.trim();
            const path = (workingCfg.repoPath || 'fileclaw-vault.enc.json').trim();
            const branch = (workingCfg.repoBranch || 'main').trim();
            const fetchRes = await fetchRepoVault(
              workingCfg.githubToken,
              owner,
              repo,
              path,
              branch,
              proxy,
              useEtag
            );
            if (fetchRes.notModified) {
              const summary = '云端无新增变更，数据已是最新';
              await get().updateConfig({ lastSyncAt: nowIso });
              set({ status: 'success', lastError: null, lastSummary: summary });
              return {
                success: true,
                skippedNotModified: true,
                summary,
                timestamp: nowIso,
              };
            }
            if (fetchRes.exists) {
              remoteExists = true;
              remoteContent = fetchRes.content;
              remoteSha = fetchRes.sha;
              remoteEtag = fetchRes.etag;
            }
          }

          // 3. Remote does not exist yet -> First upload
          if (!remoteExists) {
            if (mode === 'force-pull') {
              throw new Error('GitHub 云端尚无任何同步数据，无法执行覆盖恢复');
            }
            const envelope = await encryptVaultPayload(
              localPayload,
              workingCfg.masterPassword,
              {
                deviceId: workingCfg.deviceId,
                deviceName: workingCfg.deviceName,
                pushedAt: nowIso,
              }
            );
            const envelopeStr = JSON.stringify(envelope, null, 2);

            if (workingCfg.mode === 'gist') {
              const created = await createGistVault(
                workingCfg.githubToken,
                envelopeStr,
                proxy
              );
              await get().updateConfig({
                gistId: created.gistId,
                lastEtag: created.etag,
                lastSyncAt: nowIso,
                lastPushedByDevice: workingCfg.deviceName,
              });
            } else {
              const putRes = await putRepoVault(
                workingCfg.githubToken,
                workingCfg.repoOwner!.trim(),
                workingCfg.repoName!.trim(),
                (workingCfg.repoPath || 'fileclaw-vault.enc.json').trim(),
                (workingCfg.repoBranch || 'main').trim(),
                envelopeStr,
                undefined,
                workingCfg.deviceName,
                proxy
              );
              if (putRes.conflict) continue;
              await get().updateConfig({
                lastRemoteSha: putRes.sha,
                lastEtag: putRes.etag,
                lastSyncAt: nowIso,
                lastPushedByDevice: workingCfg.deviceName,
              });
            }

            const summary = '已初始化 GitHub 加密同步仓库并上传本机数据';
            set({ status: 'success', lastError: null, lastSummary: summary });
            if (!silent) toast.success('首次同步成功', summary);
            return { success: true, summary, timestamp: nowIso };
          }

          // 4. Decrypt remote envelope
          const envelope = parseEnvelopeJson(remoteContent);
          const remotePayload = await decryptVaultEnvelope(
            envelope,
            workingCfg.masterPassword
          );

          if (mode === 'force-pull') {
            const hydrated = {
              ...remotePayload,
              projects: (remotePayload.projects || []).map((p) =>
                hydrateProjectForDevice(p, workingCfg.deviceId, platform)
              ),
              sshInfo: (remotePayload.sshInfo || []).map((s) =>
                hydrateSSHForDevice(s, workingCfg.deviceId, platform)
              ),
            };
            await window.electronAPI.applyMergedSyncPayload(hydrated);
            await get().updateConfig({
              lastSyncAt: nowIso,
              lastRemoteSha: remoteSha,
              lastEtag: remoteEtag,
              lastPushedByDevice: envelope.meta?.deviceName,
            });
            const summary = `已强制从云端（来自 ${envelope.meta?.deviceName || '远端设备'}）恢复本机数据`;
            set({ status: 'success', lastError: null, lastSummary: summary });
            if (!silent) toast.success('云端恢复完成', summary);
            return { success: true, summary, timestamp: nowIso };
          }

          // 5. Record-level merge
          const mergeRes = mergeVaultPayloads(
            localPayload,
            remotePayload,
            workingCfg.deviceId,
            platform,
            workingCfg.syncAiModels !== false
          );

          if (mergeRes.hasChangesForLocal) {
            await window.electronAPI.applyMergedSyncPayload(mergeRes.merged);
          }

          let finalEtag = remoteEtag;
          let finalSha = remoteSha;
          let pushedDevice = envelope.meta?.deviceName;

          if (mergeRes.hasChangesForRemote) {
            const nextEnvelope = await encryptVaultPayload(
              mergeRes.merged,
              workingCfg.masterPassword,
              {
                deviceId: workingCfg.deviceId,
                deviceName: workingCfg.deviceName,
                pushedAt: nowIso,
              }
            );
            const nextEnvelopeStr = JSON.stringify(nextEnvelope, null, 2);

            if (workingCfg.mode === 'gist') {
              const upRes = await updateGistVault(
                workingCfg.githubToken,
                workingCfg.gistId!,
                nextEnvelopeStr,
                proxy
              );
              finalEtag = upRes.etag;
              pushedDevice = workingCfg.deviceName;
            } else {
              const putRes = await putRepoVault(
                workingCfg.githubToken,
                workingCfg.repoOwner!.trim(),
                workingCfg.repoName!.trim(),
                (workingCfg.repoPath || 'fileclaw-vault.enc.json').trim(),
                (workingCfg.repoBranch || 'main').trim(),
                nextEnvelopeStr,
                remoteSha,
                workingCfg.deviceName,
                proxy
              );
              if (putRes.conflict) {
                if (attempt < maxAttempts) continue;
                throw new Error('云端版本刚被另一台设备更新，请再次点击同步完成合并');
              }
              finalSha = putRes.sha;
              finalEtag = putRes.etag;
              pushedDevice = workingCfg.deviceName;
            }
          }

          await get().updateConfig({
            lastSyncAt: nowIso,
            lastRemoteSha: finalSha,
            lastEtag: finalEtag,
            lastPushedByDevice: pushedDevice,
          });

          set({
            status: 'success',
            lastError: null,
            lastSummary: mergeRes.summaryText,
          });
          if (!silent) {
            toast.success('多端同步完成', mergeRes.summaryText);
          }
          return {
            success: true,
            summary: mergeRes.summaryText,
            timestamp: nowIso,
          };
        }

        throw new Error('同步重试次数超限');
      } catch (err: any) {
        const msg = err?.message || String(err);
        set({ status: 'error', lastError: msg });
        if (!silent) {
          toast.error('多端同步失败', msg);
        }
        return {
          success: false,
          summary: msg,
          timestamp: new Date().toISOString(),
          error: msg,
        };
      } finally {
        inFlightSyncPromise = null;
      }
    };

    inFlightSyncPromise = run().finally(() => {
      inFlightSyncPromise = null;
    });
    return inFlightSyncPromise;
  },

  listRevisions: async () => {
    const cfg = get().config || (await window.electronAPI.getSyncConfig());
    if (!cfg.githubToken?.trim()) {
      throw new Error('请先填写 GitHub Token');
    }
    const proxy = await resolveEffectiveProxy(cfg);
    if (cfg.mode === 'gist') {
      if (!cfg.gistId?.trim()) {
        throw new Error('尚未绑定或生成同步 Gist ID');
      }
      return await listGistRevisions(cfg.githubToken, cfg.gistId, proxy);
    }
    if (!cfg.repoOwner?.trim() || !cfg.repoName?.trim()) {
      throw new Error('请先填写仓库所有者与仓库名称');
    }
    return await listRepoRevisions(
      cfg.githubToken,
      cfg.repoOwner,
      cfg.repoName,
      cfg.repoPath || 'fileclaw-vault.enc.json',
      cfg.repoBranch || 'main',
      proxy
    );
  },

  restoreRevision: async (revisionId, strategy) => {
    const cfg = get().config || (await window.electronAPI.getSyncConfig());
    const validationErr = validateSyncConfig(cfg);
    if (validationErr) {
      throw new Error(validationErr);
    }

    set({ status: 'syncing', lastError: null });
    try {
      const proxy = await resolveEffectiveProxy(cfg);
      const platform = window.electronAPI.platform || 'darwin';
      const rawContent =
        cfg.mode === 'gist'
          ? await fetchGistRevisionContent(cfg.githubToken, cfg.gistId!, revisionId, proxy)
          : await fetchRepoRevisionContent(
              cfg.githubToken,
              cfg.repoOwner!,
              cfg.repoName!,
              cfg.repoPath || 'fileclaw-vault.enc.json',
              revisionId,
              proxy
            );

      const envelope = parseEnvelopeJson(rawContent);
      const revPayload = await decryptVaultEnvelope(envelope, cfg.masterPassword);

      if (strategy === 'overwrite') {
        const hydrated = {
          ...revPayload,
          projects: (revPayload.projects || []).map((p) =>
            hydrateProjectForDevice(p, cfg.deviceId, platform)
          ),
          sshInfo: (revPayload.sshInfo || []).map((s) =>
            hydrateSSHForDevice(s, cfg.deviceId, platform)
          ),
        };
        await window.electronAPI.applyMergedSyncPayload(hydrated);
        const summary = `已回滚到历史版本 (${revisionId.slice(0, 7)})`;
        set({ status: 'success', lastSummary: summary });
        toast.success('历史版本回滚成功', summary);
        return { success: true, summary, timestamp: new Date().toISOString() };
      }

      const localPayload = await window.electronAPI.buildLocalSyncPayload();
      // Merge while ignoring tombstones for items that existed in that revision so deleted items can be recovered
      const revSafePayload = {
        ...revPayload,
        tombstones: {},
      };
      const localSafePayload = {
        ...localPayload,
        tombstones: {},
      };
      const mergeRes = mergeVaultPayloads(
        localSafePayload,
        revSafePayload,
        cfg.deviceId,
        platform,
        cfg.syncAiModels !== false
      );
      await window.electronAPI.applyMergedSyncPayload(mergeRes.merged);
      const summary = `已从历史版本 (${revisionId.slice(0, 7)}) 合并找回数据`;
      set({ status: 'success', lastSummary: summary });
      toast.success('历史数据合并找回成功', summary);
      return { success: true, summary, timestamp: new Date().toISOString() };
    } catch (err: any) {
      const msg = err?.message || String(err);
      set({ status: 'error', lastError: msg });
      toast.error('恢复历史版本失败', msg);
      return {
        success: false,
        summary: msg,
        timestamp: new Date().toISOString(),
        error: msg,
      };
    }
  },
}));
