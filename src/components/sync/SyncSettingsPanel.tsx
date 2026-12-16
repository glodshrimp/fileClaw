import React, { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  RefreshCw,
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  History,
  UploadCloud,
  DownloadCloud,
  Laptop,
  GitBranch,
  FileCode2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useSyncStore } from '../../sync/useSyncStore';
import { SyncGithubMode, SyncRevisionItem } from '../../types';
import { confirmDialog } from '../ui/ModalDialog';
import { toast } from '../../contexts/useToastStore';

export const SyncSettingsPanel: React.FC = () => {
  const { state } = useApp();
  const {
    config,
    status,
    lastError,
    lastSummary,
    initSync,
    updateConfig,
    verifyAndBindGithub,
    syncNow,
    listRevisions,
    restoreRevision,
  } = useSyncStore();

  const [deviceName, setDeviceName] = useState('');
  const [mode, setMode] = useState<SyncGithubMode>('gist');
  const [githubToken, setGithubToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [gistId, setGistId] = useState('');
  const [repoOwner, setRepoOwner] = useState('');
  const [repoName, setRepoName] = useState('');
  const [repoBranch, setRepoBranch] = useState('main');
  const [repoPath, setRepoPath] = useState('fileclaw-vault.enc.json');
  const [proxy, setProxy] = useState('');
  const [masterPassword, setMasterPassword] = useState('');
  const [showMasterPw, setShowMasterPw] = useState(false);

  const [isTesting, setIsTesting] = useState(false);
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<SyncRevisionItem[]>([]);
  const [loadingRevisions, setLoadingRevisions] = useState(false);
  const [revisionsLoaded, setRevisionsLoaded] = useState(false);
  const initializedFormRef = useRef(false);

  useEffect(() => {
    initSync();
  }, [initSync]);

  useEffect(() => {
    if (!config) return;
    if (!initializedFormRef.current) {
      initializedFormRef.current = true;
      setDeviceName(config.deviceName || '');
      setMode(config.mode || 'gist');
      setGithubToken(config.githubToken || '');
      setGistId(config.gistId || '');
      setRepoOwner(config.repoOwner || '');
      setRepoName(config.repoName || '');
      setRepoBranch(config.repoBranch || 'main');
      setRepoPath(config.repoPath || 'fileclaw-vault.enc.json');
      setProxy(config.proxy || '');
      setMasterPassword(config.masterPassword || '');
      return;
    }

    // Only hydrate auto-discovered remote identifiers without clobbering user input
    if (config.gistId && !gistId) {
      setGistId(config.gistId);
    }
    if (config.repoOwner && !repoOwner) {
      setRepoOwner(config.repoOwner);
    }
  }, [config]);

  const persistFormOnBlur = () => {
    if (!initializedFormRef.current) return;
    updateConfig(buildFormPatch());
  };

  const buildFormPatch = () => ({
    deviceName: deviceName.trim() || config?.deviceName || '未命名设备',
    mode,
    githubToken: githubToken.trim(),
    gistId: gistId.trim(),
    repoOwner: repoOwner.trim(),
    repoName: repoName.trim(),
    repoBranch: repoBranch.trim() || 'main',
    repoPath: repoPath.trim() || 'fileclaw-vault.enc.json',
    proxy: proxy.trim(),
    masterPassword,
  });

  const handleSaveAll = async () => {
    const saved = await updateConfig(buildFormPatch());
    toast.success('同步配置已保存', `本机标识：${saved.deviceName}`);
  };

  const handleVerifyGithub = async () => {
    setIsTesting(true);
    setTestMessage(null);
    try {
      await updateConfig(buildFormPatch());
      const res = await verifyAndBindGithub(buildFormPatch());
      const msg = res.discoveredGistId
        ? `已连接 @${res.login}，并自动发现云端同步 Gist (${res.discoveredGistId.slice(0, 8)}...)`
        : `已连接 GitHub 账号 @${res.login}`;
      setTestMessage(msg);
      toast.success('GitHub 连接验证成功', msg);
    } catch (err: any) {
      const msg = err?.message || String(err);
      setTestMessage(`验证失败：${msg}`);
      toast.error('GitHub 验证失败', msg);
    } finally {
      setIsTesting(false);
    }
  };

  const handleManualSync = async () => {
    await updateConfig(buildFormPatch());
    await syncNow({ silent: false, mode: 'merge' });
  };

  const handleForcePush = async () => {
    const ok = await confirmDialog({
      title: '强制以本机覆盖云端？',
      message:
        '此操作将跳过双向合并，直接用本机当前全部数据加密覆盖 GitHub 上的同步文件。云端原有未合并内容仅可在历史版本中找回。',
      confirmText: '确认覆盖云端',
      variant: 'warning',
    });
    if (!ok) return;
    await updateConfig(buildFormPatch());
    await syncNow({ silent: false, mode: 'force-push' });
  };

  const handleForcePull = async () => {
    const ok = await confirmDialog({
      title: '强制从云端恢复本机？',
      message:
        '此操作将用云端解密后的数据直接替换本机项目、账号、SSH 与待办记录（各设备本地目录映射会自动隔离保留）。确定继续吗？',
      confirmText: '确认覆盖本机',
      variant: 'danger',
    });
    if (!ok) return;
    await updateConfig(buildFormPatch());
    await syncNow({ silent: false, mode: 'force-pull' });
  };

  const handleLoadRevisions = async () => {
    setLoadingRevisions(true);
    try {
      await updateConfig(buildFormPatch());
      const list = await listRevisions();
      setRevisions(list);
      setRevisionsLoaded(true);
    } catch (err: any) {
      toast.error('读取 GitHub 历史版本失败', err?.message || String(err));
    } finally {
      setLoadingRevisions(false);
    }
  };

  const handleRestoreRevision = async (rev: SyncRevisionItem, strategy: 'merge' | 'overwrite') => {
    const ok = await confirmDialog({
      title: strategy === 'merge' ? '从历史版本合并找回' : '回滚到此历史版本',
      message:
        strategy === 'merge'
          ? `将从 ${new Date(rev.committedAt).toLocaleString()} 的快照中恢复缺失或误删的数据并合并到本机，不会丢失本机新增项。`
          : `将本机数据完全回滚为 ${new Date(rev.committedAt).toLocaleString()} 的快照状态，确定继续吗？`,
      confirmText: strategy === 'merge' ? '合并找回' : '确认回滚',
      variant: strategy === 'merge' ? 'primary' : 'danger',
    });
    if (!ok) return;
    await updateConfig(buildFormPatch());
    await restoreRevision(rev.id, strategy);
  };

  const aiProxy = state.aiSettings.proxy?.trim() || '';
  const isEnabled = Boolean(config?.enabled);
  const autoSync = config?.autoSync !== false;
  const syncAiModels = config?.syncAiModels !== false;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-left-4 duration-200">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-text-primary flex items-center gap-2">
            <span>GitHub 多端加密同步与智能合并</span>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">
              E2EE 零知识加密
            </span>
          </h3>
          <p className="text-xs text-text-tertiary mt-1">
            通过 GitHub API 在 macOS 与 Windows 间自动合并项目、账号、SSH 与待办提醒，无需自建服务器
          </p>
        </div>
        <button
          type="button"
          onClick={handleManualSync}
          disabled={status === 'syncing'}
          className="btn-primary flex items-center gap-1.5 px-4 py-2 text-xs shadow-sm disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${status === 'syncing' ? 'animate-spin' : ''}`} />
          <span>{status === 'syncing' ? '正在同步合并...' : '立即双向同步'}</span>
        </button>
      </div>

      {/* Status & Device Card */}
      <div className="bg-background-secondary border border-border/80 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-semibold text-text-primary">多端自动同步总开关</h4>
                {config?.githubUser && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                    @{config.githubUser}
                  </span>
                )}
              </div>
              <p className="text-xs text-text-tertiary mt-0.5">
                {config?.lastSyncAt
                  ? `上次同步：${new Date(config.lastSyncAt).toLocaleString()}${
                      config.lastPushedByDevice ? ` · 最近推送设备：${config.lastPushedByDevice}` : ''
                    }`
                  : '尚未执行过云端同步'}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={isEnabled}
            onClick={() => updateConfig({ ...buildFormPatch(), enabled: !isEnabled })}
            className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
              isEnabled ? 'bg-primary' : 'bg-background-tertiary'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                isEnabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {(lastSummary || lastError) && (
          <div
            className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-start gap-2 ${
              status === 'error' || lastError
                ? 'bg-red-500/10 border-red-500/25 text-red-500'
                : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {status === 'error' || lastError ? (
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" />
            )}
            <span className="break-all leading-relaxed">{lastError || lastSummary}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-border/50">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-text-secondary flex items-center gap-1.5">
              <Laptop className="w-3.5 h-3.5 text-primary" />
              <span>当前设备名称（用于区分 Mac / Windows 路径）</span>
            </label>
            <input
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              onBlur={persistFormOnBlur}
              placeholder="例如：MacBook Pro / 公司 Windows"
              className="w-full px-3 py-2 bg-background border border-border rounded-lg text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-text-secondary block">
              本机唯一设备 ID（自动生成）
            </span>
            <div className="px-3 py-2 bg-background/60 border border-border rounded-lg text-xs font-mono text-text-tertiary select-all">
              {config?.deviceId || '正在初始化...'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-1 text-xs">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => updateConfig({ ...buildFormPatch(), autoSync: e.target.checked })}
              className="rounded border-border text-primary focus:ring-primary"
            />
            <span className="text-text-secondary">数据变更 8 秒后自动合并推送（启动/唤醒时自动拉取）</span>
          </label>

          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={syncAiModels}
              onChange={(e) => updateConfig({ ...buildFormPatch(), syncAiModels: e.target.checked })}
              className="rounded border-border text-primary focus:ring-primary"
            />
            <span className="text-text-secondary">同步 AI 模型配置与 Key（不同步本机对话历史）</span>
          </label>
        </div>
      </div>

      {/* GitHub Channel Card */}
      <div className="bg-background-secondary border border-border/80 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold text-text-primary">GitHub 存储通道</h4>
            <p className="text-xs text-text-tertiary mt-0.5">
              无需电脑安装 Git，支持私密 Gist（零配置）或私有仓库文件（精细权限）
            </p>
          </div>

          {/* Mode Toggle */}
          <div className="flex bg-background border border-border rounded-xl p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setMode('gist')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                mode === 'gist' ? 'bg-primary text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Secret Gist（推荐）</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('repo')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                mode === 'repo' ? 'bg-primary text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>Private Repo</span>
            </button>
          </div>
        </div>

        {/* PAT Token */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-text-secondary block">
            GitHub Personal Access Token
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <input
                type={showToken ? 'text' : 'password'}
                value={githubToken}
                onChange={(e) => setGithubToken(e.target.value)}
                onBlur={persistFormOnBlur}
                placeholder={mode === 'gist' ? 'ghp_...（勾选 gist 权限即可）' : 'github_pat_...（授予单个私有仓库 Contents 读写权限）'}
                className="w-full pl-3 pr-9 py-2 bg-background border border-border rounded-lg text-xs font-mono text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                aria-label={showToken ? '隐藏 Token' : '显示 Token'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-tertiary hover:text-text-primary cursor-pointer"
              >
                {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            <button
              type="button"
              onClick={handleVerifyGithub}
              disabled={isTesting || !githubToken.trim()}
              className="px-4 py-2 rounded-lg bg-background-tertiary hover:bg-primary hover:text-white text-text-primary text-xs font-medium border border-border transition-colors disabled:opacity-40 cursor-pointer flex items-center gap-1.5"
            >
              <Sparkles className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin' : ''}`} />
              <span>{isTesting ? '验证中...' : '验证并自动绑定'}</span>
            </button>
          </div>
          {testMessage && (
            <p className="text-[11px] text-primary mt-1">{testMessage}</p>
          )}
        </div>

        {/* Mode-specific fields */}
        {mode === 'gist' ? (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-text-secondary block">
              Secret Gist ID（留空将在首次同步时自动搜索或创建私密 Gist）
            </label>
            <input
              type="text"
              value={gistId}
              onChange={(e) => setGistId(e.target.value)}
              onBlur={persistFormOnBlur}
              placeholder="留空自动创建 / 第二台电脑验证 Token 后自动识别"
              className="w-full px-3 py-2 bg-background border border-border rounded-lg text-xs font-mono text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-text-secondary block">仓库所有者 (Owner)</label>
              <input
                type="text"
                value={repoOwner}
                onChange={(e) => setRepoOwner(e.target.value)}
                onBlur={persistFormOnBlur}
                placeholder="GitHub 用户名"
                className="w-full px-3 py-2 bg-background border border-border rounded-lg text-xs font-mono text-text-primary focus:outline-none focus:border-primary"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-text-secondary block">私有仓库名 (Repo)</label>
              <input
                type="text"
                value={repoName}
                onChange={(e) => setRepoName(e.target.value)}
                onBlur={persistFormOnBlur}
                placeholder="例如：fileclaw-sync"
                className="w-full px-3 py-2 bg-background border border-border rounded-lg text-xs font-mono text-text-primary focus:outline-none focus:border-primary"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-text-secondary block">分支 (Branch)</label>
              <input
                type="text"
                value={repoBranch}
                onChange={(e) => setRepoBranch(e.target.value)}
                placeholder="main"
                className="w-full px-3 py-2 bg-background border border-border rounded-lg text-xs font-mono text-text-primary focus:outline-none focus:border-primary"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-text-secondary block">加密文件路径</label>
              <input
                type="text"
                value={repoPath}
                onChange={(e) => setRepoPath(e.target.value)}
                placeholder="fileclaw-vault.enc.json"
                className="w-full px-3 py-2 bg-background border border-border rounded-lg text-xs font-mono text-text-primary focus:outline-none focus:border-primary"
              />
            </div>
          </div>
        )}

        {/* Network Proxy */}
        <div className="space-y-1.5 pt-2 border-t border-border/50">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-text-secondary">
              网络代理（可选，支持 http:// 或 socks5://）
            </label>
            {aiProxy && !proxy.trim() && (
              <button
                type="button"
                onClick={() => setProxy(aiProxy)}
                className="text-[11px] text-primary hover:underline cursor-pointer"
              >
                填入 AI 代理 ({aiProxy})
              </button>
            )}
          </div>
          <input
            type="text"
            value={proxy}
            onChange={(e) => setProxy(e.target.value)}
            onBlur={persistFormOnBlur}
            placeholder={
              aiProxy
                ? `留空将自动复用 AI 代理：${aiProxy}`
                : '例如：http://127.0.0.1:7890 或 socks5://127.0.0.1:7890'
            }
            className="w-full px-3 py-2 bg-background border border-border rounded-lg text-xs font-mono text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          />
        </div>
      </div>

      {/* E2EE Master Password Card */}
      <div className="bg-background-secondary border border-border/80 rounded-xl p-5 space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-emerald-500/10 text-emerald-500 flex items-center justify-center flex-shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="flex-1">
            <h4 className="text-sm font-semibold text-text-primary">端到端加密主密码 (E2EE)</h4>
            <p className="text-xs text-text-tertiary mt-0.5 leading-relaxed">
              使用 <code className="px-1 bg-background rounded border border-border">PBKDF2-SHA256 (600,000次) + AES-256-GCM</code> 在本地加密后才上传 GitHub。SSH 密码、账号密码与 API Key 永不以明文出端。<strong>请务必在 Mac 与 Windows 上设置完全一致的主密码。</strong>
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <div className="relative flex-1">
            <KeyRound className="w-3.5 h-3.5 text-text-tertiary absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type={showMasterPw ? 'text' : 'password'}
              value={masterPassword}
              onChange={(e) => setMasterPassword(e.target.value)}
              onBlur={persistFormOnBlur}
              placeholder="输入用于多端加解密的同步主密码（仅保存在本机）..."
              className="w-full pl-9 pr-9 py-2 bg-background border border-border rounded-lg text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
            />
            <button
              type="button"
              onClick={() => setShowMasterPw((v) => !v)}
              aria-label={showMasterPw ? '隐藏主密码' : '显示主密码'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-tertiary hover:text-text-primary cursor-pointer"
            >
              {showMasterPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
          <button
            type="button"
            onClick={handleSaveAll}
            className="btn-nexus-blue px-4 py-2 text-xs flex-shrink-0"
          >
            保存配置
          </button>
        </div>
      </div>

      {/* History Time Machine & Advanced Recovery */}
      <div className="bg-background-secondary border border-border/80 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold text-text-primary flex items-center gap-1.5">
              <History className="w-4 h-4 text-primary" />
              <span>GitHub 版本时光机与高级恢复</span>
            </h4>
            <p className="text-xs text-text-tertiary mt-0.5">
              可查看最近 10 次同步修订，误删重要记录时支持从历史快照安全合并找回
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadRevisions}
              disabled={loadingRevisions}
              className="px-3 py-1.5 rounded-lg bg-background hover:bg-background-tertiary border border-border text-xs font-medium text-text-primary flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRevisions ? 'animate-spin' : ''}`} />
              <span>{revisionsLoaded ? '刷新历史版本' : '查看历史版本'}</span>
            </button>
            <button
              type="button"
              onClick={handleForcePush}
              disabled={status === 'syncing'}
              className="px-3 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-medium flex items-center gap-1 cursor-pointer"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>本机覆盖云端</span>
            </button>
            <button
              type="button"
              onClick={handleForcePull}
              disabled={status === 'syncing'}
              className="px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-500 text-xs font-medium flex items-center gap-1 cursor-pointer"
            >
              <DownloadCloud className="w-3.5 h-3.5" />
              <span>云端覆盖本机</span>
            </button>
          </div>
        </div>

        {revisionsLoaded && (
          <div className="border-t border-border/50 pt-3 space-y-2">
            {revisions.length === 0 ? (
              <p className="text-xs text-text-tertiary text-center py-4">暂无历史修订记录</p>
            ) : (
              revisions.map((rev) => (
                <div
                  key={rev.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-background border border-border/70 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-text-primary truncate">
                      {rev.message || '同步修订'}{' '}
                      <span className="font-mono text-[10px] text-text-tertiary">
                        ({rev.id.slice(0, 7)})
                      </span>
                    </div>
                    <div className="text-[10px] text-text-tertiary mt-0.5">
                      {rev.committedAt ? new Date(rev.committedAt).toLocaleString() : '未知时间'} · {rev.author || 'GitHub'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRestoreRevision(rev, 'merge')}
                      className="px-2.5 py-1 rounded-md bg-primary/10 hover:bg-primary/20 text-primary text-[11px] font-medium cursor-pointer"
                    >
                      合并找回
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRestoreRevision(rev, 'overwrite')}
                      className="px-2.5 py-1 rounded-md bg-background-secondary hover:bg-red-500/15 text-text-secondary hover:text-red-500 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>回滚</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
