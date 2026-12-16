import { invoke } from '@tauri-apps/api/core';
import { listen, emit } from '@tauri-apps/api/event';
import { Low } from 'lowdb';
import { TauriLowdbAdapter } from './db/TauriLowdbAdapter';
import { createOpenAI } from '@ai-sdk/openai';
import { generateText, tool, stepCountIs } from 'ai';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { z } from 'zod';
import {
  hydrateProjectForDevice,
  hydrateSSHForDevice,
  stampProjectForDevice,
  stampSSHForDevice,
} from './sync/mergeEngine';
import type { SyncConfig, SyncVaultPayload } from './types';

// Helper to log to Tauri terminal
async function logToBackend(msg: string) {
  try {
    await invoke('print_frontend_log', { msg });
  } catch (err) {
    console.error(err);
  }
}

// Initialize lowdb on the frontend
let db: Low<any>;
let syncConfigCache: SyncConfig | null = null;
const localMutationListeners = new Set<() => void>();

function notifyLocalMutation() {
  localMutationListeners.forEach((cb) => {
    try {
      cb();
    } catch (err) {
      console.error('localMutation listener error:', err);
    }
  });
}

function getRuntimePlatform(): 'win32' | 'darwin' | 'linux' {
  if (navigator.userAgent.includes('Windows')) return 'win32';
  if (navigator.userAgent.includes('Mac')) return 'darwin';
  return 'linux';
}

function getDefaultDeviceName(platform: string): string {
  if (platform === 'darwin') return 'macOS 设备';
  if (platform === 'win32') return 'Windows 设备';
  return 'Linux 设备';
}

async function ensureSyncConfig(): Promise<SyncConfig> {
  if (syncConfigCache) return syncConfigCache;

  const platform = getRuntimePlatform();
  let rawObj: any = {};
  try {
    const rawStr = await invoke<string>('get_sync_config');
    if (rawStr && rawStr.trim()) {
      rawObj = JSON.parse(rawStr);
    }
  } catch (err) {
    await logToBackend(`ensureSyncConfig read failed: ${err}`);
  }

  let needsSave = false;
  let deviceId = rawObj.deviceId;
  if (!deviceId || typeof deviceId !== 'string') {
    const rand = Math.random().toString(36).slice(2, 8);
    deviceId = `dev-${platform === 'darwin' ? 'mac' : platform === 'win32' ? 'win' : 'lnx'}-${rand}`;
    needsSave = true;
  }

  const config: SyncConfig = {
    deviceId,
    deviceName: rawObj.deviceName || getDefaultDeviceName(platform),
    enabled: Boolean(rawObj.enabled),
    autoSync: rawObj.autoSync !== undefined ? Boolean(rawObj.autoSync) : true,
    mode: rawObj.mode === 'repo' ? 'repo' : 'gist',
    githubToken: decryptString(rawObj.githubToken || ''),
    githubUser: rawObj.githubUser || '',
    gistId: rawObj.gistId || '',
    repoOwner: rawObj.repoOwner || '',
    repoName: rawObj.repoName || '',
    repoBranch: rawObj.repoBranch || 'main',
    repoPath: rawObj.repoPath || 'fileclaw-vault.enc.json',
    masterPassword: decryptString(rawObj.masterPassword || ''),
    proxy: rawObj.proxy || '',
    syncAiModels: rawObj.syncAiModels !== undefined ? Boolean(rawObj.syncAiModels) : true,
    lastSyncAt: rawObj.lastSyncAt || undefined,
    lastRemoteSha: rawObj.lastRemoteSha || undefined,
    lastEtag: rawObj.lastEtag || undefined,
    lastPushedByDevice: rawObj.lastPushedByDevice || undefined,
  };

  syncConfigCache = config;
  if (needsSave) {
    await persistSyncConfig(config);
  }
  return syncConfigCache;
}

async function persistSyncConfig(config: SyncConfig): Promise<SyncConfig> {
  syncConfigCache = config;
  const serialized = JSON.stringify(
    {
      ...config,
      githubToken: encryptString(config.githubToken || ''),
      masterPassword: encryptString(config.masterPassword || ''),
    },
    null,
    2
  );
  await invoke('save_sync_config', { data: serialized });
  return config;
}

// Tools confirmation states
let confirmCallback: ((data: { toolId: string; toolName: string; args: any }) => void) | null = null;
let resolveConfirmation: ((approved: boolean) => void) | null = null;

const requestUserApproval = (toolName: string, args: any): Promise<boolean> => {
  return new Promise((resolve) => {
    if (confirmCallback) {
      const toolId = Date.now().toString();
      resolveConfirmation = resolve;
      confirmCallback({
        toolId,
        toolName,
        args,
      });
    } else {
      resolve(true); // Fallback: auto-approve
    }
  });
};

async function getDb() {
  if (!db) {
    await logToBackend('getDb: Initializing TauriLowdbAdapter...');
    const adapter = new TauriLowdbAdapter<any>('data.json');
    db = new Low(adapter, {
      projects: [],
      systems: [],
      accounts: [],
      sshInfo: [],
      tracks: [],
      globalTodos: [],
      reminderLists: [],
      reminderItems: [],
      remindersMigratedV2: false,
      tombstones: {},
      chatSessions: [],
      aiSettings: {
        models: [],
        activeModelId: null,
        proxy: '',
      },
      gitSettings: {
        gitPath: '',
      }
    });
    
    await logToBackend('getDb: Reading from database file...');
    await db.read();
    
    await logToBackend(`getDb: db.read completed. db.data is null? ${db.data === null || db.data === undefined}`);
    
    // Ensure all base structures are present
    db.data = db.data || {};
    db.data.projects = db.data.projects || [];
    db.data.systems = db.data.systems || [];
    db.data.accounts = db.data.accounts || [];
    db.data.sshInfo = db.data.sshInfo || [];
    db.data.tracks = db.data.tracks || [];
    db.data.globalTodos = db.data.globalTodos || [];
    db.data.reminderLists = db.data.reminderLists || [];
    db.data.reminderItems = db.data.reminderItems || [];
    db.data.tombstones = db.data.tombstones || {};

    const syncCfg = await ensureSyncConfig();
    const runtimePlatform = getRuntimePlatform();

    // Ensure default system inbox list exists & migrate legacy tracks/globalTodos once
    let needsMigrationWrite = false;
    const nowIso = new Date().toISOString();
    if (!db.data.reminderLists.some((l: any) => l.id === 'inbox')) {
      db.data.reminderLists.unshift({
        id: 'inbox',
        name: '日常事项',
        color: 'blue',
        icon: 'inbox',
        description: '每日工作记录与通用待办提醒',
        isSystem: true,
        archived: false,
        sortOrder: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      needsMigrationWrite = true;
    }

    if (!db.data.remindersMigratedV2) {
      const existingItemIds = new Set((db.data.reminderItems || []).map((i: any) => i.id));
      const existingListIds = new Set((db.data.reminderLists || []).map((l: any) => l.id));

      // Migrate globalTodos -> inbox
      for (const todo of db.data.globalTodos) {
        const itemId = `gtodo-${todo.id}`;
        if (!existingItemIds.has(itemId) && todo.content) {
          db.data.reminderItems.push({
            id: itemId,
            listId: 'inbox',
            title: String(todo.content).trim(),
            completed: Boolean(todo.completed),
            completedAt: todo.completed ? (todo.createdAt || nowIso) : undefined,
            repeat: 'none',
            priority: 'none',
            flagged: false,
            tags: [],
            subtasks: [],
            createdAt: todo.createdAt || nowIso,
            updatedAt: todo.createdAt || nowIso,
          });
          existingItemIds.add(itemId);
        }
      }

      // Migrate ProjectTrack -> ReminderList + ReminderItems
      const priorityColorMap: Record<number, string> = {
        3: 'red',
        2: 'orange',
        1: 'blue',
        0: 'green',
      };
      const priorityLevelMap: Record<number, 'none' | 'low' | 'medium' | 'high'> = {
        3: 'high',
        2: 'high',
        1: 'medium',
        0: 'low',
      };

      for (const track of db.data.tracks) {
        const listId = `track-${track.id}`;
        if (!existingListIds.has(listId) && track.name) {
          db.data.reminderLists.push({
            id: listId,
            name: track.name,
            color: priorityColorMap[track.priority] || 'cyan',
            icon: track.projectId ? 'folder' : 'rocket',
            projectId: track.projectId || undefined,
            description: track.overview || '',
            isSystem: false,
            archived: Boolean(track.archived) || track.status === 'COMPLETED',
            createdAt: track.createdAt || nowIso,
            updatedAt: track.updatedAt || nowIso,
          });
          existingListIds.add(listId);
        }

        // Parse optional end date from timeframe "YYYY-MM-DD - YYYY-MM-DD"
        let endDueDate: string | undefined;
        if (typeof track.timeframe === 'string') {
          const parts = track.timeframe.split(' - ').map((s: string) => s.trim());
          const candidate = parts[1] || parts[0];
          if (candidate && /^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
            endDueDate = candidate;
          }
        }

        const trackTags = Array.isArray(track.factors)
          ? track.factors.map((f: string) => String(f).trim()).filter(Boolean)
          : [];

        if (Array.isArray(track.todos)) {
          for (const t of track.todos) {
            const itemId = `ttodo-${track.id}-${t.id}`;
            if (!existingItemIds.has(itemId) && t.content) {
              db.data.reminderItems.push({
                id: itemId,
                listId,
                title: String(t.content).trim(),
                completed: Boolean(t.completed),
                completedAt: t.completed ? (track.updatedAt || nowIso) : undefined,
                dueDate: !t.completed ? endDueDate : undefined,
                repeat: 'none',
                priority: priorityLevelMap[track.priority] || 'none',
                flagged: track.priority >= 3,
                tags: trackTags,
                subtasks: [],
                createdAt: track.createdAt || nowIso,
                updatedAt: track.updatedAt || nowIso,
              });
              existingItemIds.add(itemId);
            }
          }
        }

        if (Array.isArray(track.updates)) {
          for (const u of track.updates) {
            const itemId = `tupdate-${track.id}-${u.id}`;
            if (!existingItemIds.has(itemId) && u.content) {
              db.data.reminderItems.push({
                id: itemId,
                listId,
                title: String(u.content).trim(),
                notes: '历史项目进展记录',
                completed: true,
                completedAt: u.timestamp || track.updatedAt || nowIso,
                repeat: 'none',
                priority: 'none',
                flagged: false,
                tags: trackTags,
                subtasks: [],
                createdAt: u.timestamp || track.createdAt || nowIso,
                updatedAt: u.timestamp || track.updatedAt || nowIso,
              });
              existingItemIds.add(itemId);
            }
          }
        }
      }

      db.data.remindersMigratedV2 = true;
      needsMigrationWrite = true;
    }

    if (needsMigrationWrite) {
      try {
        await db.write();
      } catch (err) {
        await logToBackend(`Failed to persist migrated reminders: ${err}`);
      }
    }

    // Hydrate project devicePaths & SSH deviceOverrides for this machine
    let hydratedDirty = false;
    db.data.projects = (db.data.projects || []).map((p: any) => {
      const next = hydrateProjectForDevice(p, syncCfg.deviceId, runtimePlatform);
      if (JSON.stringify(next.devicePaths || {}) !== JSON.stringify(p.devicePaths || {})) {
        hydratedDirty = true;
      }
      return next;
    });
    db.data.sshInfo = (db.data.sshInfo || []).map((s: any) => {
      const next = hydrateSSHForDevice(s, syncCfg.deviceId, runtimePlatform);
      if (JSON.stringify(next.deviceOverrides || {}) !== JSON.stringify(s.deviceOverrides || {})) {
        hydratedDirty = true;
      }
      return next;
    });
    if (hydratedDirty) {
      try {
        await db.write();
      } catch (err) {
        await logToBackend(`Failed to persist hydrated device paths: ${err}`);
      }
    }

    db.data.chatSessions = db.data.chatSessions || [];
    db.data.aiSettings = db.data.aiSettings || { models: [], activeModelId: null };
    db.data.gitSettings = db.data.gitSettings || { gitPath: '' };
    
    try {
      await invoke('set_git_path', { path: db.data.gitSettings.gitPath || '' });
    } catch (err) {
      await logToBackend(`Failed to initialize git path in Rust: ${err}`);
    }
    
    await logToBackend(`getDb: Initialization finished. projects count=${db.data.projects.length}, sshInfo count=${db.data.sshInfo.length}`);
  }
  return db;
}

// Simple base64 encrypters to replace electron's safeStorage
function encryptString(str: string): string {
  if (!str) return str;
  return 'enc:b64:' + btoa(unescape(encodeURIComponent(str)));
}

function decryptString(str: string): string {
  if (!str) return str;
  if (typeof str !== 'string') return str;
  if (str.startsWith('enc:b64:')) {
    try {
      return decodeURIComponent(escape(atob(str.substring(8))));
    } catch {
      return str;
    }
  }
  if (str.startsWith('enc:')) {
    // Cannot decrypt old Electron safeStorage passwords natively, return empty to trigger re-entry
    return '';
  }
  return str;
}

// Abort controller for AI chat
let currentAbortController: AbortController | null = null;

// Global API Bridge definition
const electronAPI: any = {
  platform: navigator.userAgent.includes('Windows') ? 'win32' : navigator.userAgent.includes('Mac') ? 'darwin' : 'linux',
  minimize: async () => await getCurrentWindow().minimize(),
  maximize: async () => await getCurrentWindow().toggleMaximize(),
  isMaximized: async () => await getCurrentWindow().isMaximized(),
  close: async () => await getCurrentWindow().hide(),
  startDragging: async () => await getCurrentWindow().startDragging(),

  // Database CRUD - Projects
  getProjects: async () => {
    const db = await getDb();
    const cfg = await ensureSyncConfig();
    const plat = getRuntimePlatform();
    return (db.data.projects || []).map((p: any) => hydrateProjectForDevice(p, cfg.deviceId, plat));
  },
  addProject: async (project: any) => {
    const db = await getDb();
    const cfg = await ensureSyncConfig();
    const now = new Date().toISOString();
    const stamped = stampProjectForDevice({ ...project, createdAt: project.createdAt || now, updatedAt: now }, cfg.deviceId);
    db.data.projects.push(stamped);
    if (db.data.tombstones) delete db.data.tombstones[`project:${stamped.id}`];
    await db.write();
    notifyLocalMutation();
  },
  updateProject: async (id: string, project: any) => {
    const db = await getDb();
    const cfg = await ensureSyncConfig();
    const now = new Date().toISOString();
    const existing = db.data.projects.find((p: any) => p.id === id);
    const mergedProj = {
      ...(existing || {}),
      ...project,
      id,
      devicePaths: { ...(existing?.devicePaths || {}), ...(project?.devicePaths || {}) },
      updatedAt: now,
    };
    const stamped = stampProjectForDevice(mergedProj, cfg.deviceId);
    db.data.projects = db.data.projects.map((p: any) => (p.id === id ? stamped : p));
    if (db.data.tombstones) delete db.data.tombstones[`project:${id}`];
    await db.write();
    notifyLocalMutation();
  },
  deleteProject: async (id: string) => {
    const db = await getDb();
    db.data.projects = db.data.projects.filter((p: any) => p.id !== id);
    db.data.tombstones = db.data.tombstones || {};
    db.data.tombstones[`project:${id}`] = new Date().toISOString();
    await db.write();
    notifyLocalMutation();
  },

  // Database CRUD - Systems
  getSystems: async () => {
    const db = await getDb();
    return db.data.systems;
  },
  addSystem: async (system: any) => {
    const db = await getDb();
    const now = new Date().toISOString();
    const nextSys = { ...system, createdAt: system.createdAt || now, updatedAt: now };
    const idx = db.data.systems.findIndex((s: any) => s.id === nextSys.id);
    if (idx >= 0) {
      db.data.systems[idx] = nextSys;
    } else {
      db.data.systems.push(nextSys);
    }
    if (db.data.tombstones) delete db.data.tombstones[`system:${nextSys.id}`];
    await db.write();
    notifyLocalMutation();
  },
  updateSystem: async (id: string, system: any) => {
    const db = await getDb();
    const now = new Date().toISOString();
    db.data.systems = db.data.systems.map((s: any) => (s.id === id ? { ...s, ...system, id, updatedAt: now } : s));
    if (db.data.tombstones) delete db.data.tombstones[`system:${id}`];
    await db.write();
    notifyLocalMutation();
  },
  deleteSystem: async (id: string) => {
    const db = await getDb();
    db.data.systems = db.data.systems.filter((s: any) => s.id !== id);
    db.data.tombstones = db.data.tombstones || {};
    db.data.tombstones[`system:${id}`] = new Date().toISOString();
    await db.write();
    notifyLocalMutation();
  },

  // Database CRUD - Accounts
  getAccounts: async () => {
    const db = await getDb();
    return db.data.accounts.map((a: any) => ({ ...a, password: decryptString(a.password) }));
  },
  addAccount: async (account: any) => {
    const db = await getDb();
    const now = new Date().toISOString();
    const encrypted = {
      ...account,
      createdAt: account.createdAt || now,
      updatedAt: now,
      password: encryptString(account.password),
    };
    const idx = db.data.accounts.findIndex((a: any) => a.id === account.id);
    if (idx >= 0) {
      db.data.accounts[idx] = encrypted;
    } else {
      db.data.accounts.push(encrypted);
    }
    if (db.data.tombstones) delete db.data.tombstones[`account:${account.id}`];
    await db.write();
    notifyLocalMutation();
  },
  updateAccount: async (id: string, account: any) => {
    const db = await getDb();
    const now = new Date().toISOString();
    const encrypted = {
      ...account,
      id,
      updatedAt: now,
      password: encryptString(account.password),
    };
    db.data.accounts = db.data.accounts.map((a: any) => (a.id === id ? encrypted : a));
    if (db.data.tombstones) delete db.data.tombstones[`account:${id}`];
    await db.write();
    notifyLocalMutation();
  },
  deleteAccount: async (id: string) => {
    const db = await getDb();
    db.data.accounts = db.data.accounts.filter((a: any) => a.id !== id);
    db.data.tombstones = db.data.tombstones || {};
    db.data.tombstones[`account:${id}`] = new Date().toISOString();
    await db.write();
    notifyLocalMutation();
  },

  // Database CRUD - SSHInfo
  getSSHInfo: async () => {
    const db = await getDb();
    const cfg = await ensureSyncConfig();
    const plat = getRuntimePlatform();
    return (db.data.sshInfo || []).map((s: any) => ({
      ...hydrateSSHForDevice(s, cfg.deviceId, plat),
      password: decryptString(s.password),
    }));
  },
  addSSHInfo: async (sshInfo: any) => {
    const db = await getDb();
    const cfg = await ensureSyncConfig();
    const now = new Date().toISOString();
    const stamped = stampSSHForDevice(
      { ...sshInfo, createdAt: sshInfo.createdAt || now, updatedAt: now },
      cfg.deviceId
    );
    const encrypted = { ...stamped, password: encryptString(stamped.password || '') };
    db.data.sshInfo.push(encrypted);
    if (db.data.tombstones) delete db.data.tombstones[`ssh:${stamped.id}`];
    await db.write();
    notifyLocalMutation();
    return { ...stamped, password: sshInfo.password };
  },
  updateSSHInfo: async (id: string, sshInfo: any) => {
    const db = await getDb();
    const cfg = await ensureSyncConfig();
    const now = new Date().toISOString();
    const existing = db.data.sshInfo.find((s: any) => s.id === id);
    const mergedSsh = {
      ...(existing || {}),
      ...sshInfo,
      id,
      deviceOverrides: { ...(existing?.deviceOverrides || {}), ...(sshInfo?.deviceOverrides || {}) },
      updatedAt: now,
    };
    const stamped = stampSSHForDevice(mergedSsh, cfg.deviceId);
    const encrypted = { ...stamped, password: encryptString(stamped.password || '') };
    db.data.sshInfo = db.data.sshInfo.map((s: any) => (s.id === id ? encrypted : s));
    if (db.data.tombstones) delete db.data.tombstones[`ssh:${id}`];
    await db.write();
    notifyLocalMutation();
    return { ...stamped, password: sshInfo.password };
  },
  deleteSSHInfo: async (id: string) => {
    const db = await getDb();
    db.data.sshInfo = db.data.sshInfo.filter((s: any) => s.id !== id);
    db.data.tombstones = db.data.tombstones || {};
    db.data.tombstones[`ssh:${id}`] = new Date().toISOString();
    await db.write();
    notifyLocalMutation();
  },

  // Database CRUD - Tracks
  getTracks: async () => {
    const db = await getDb();
    return db.data.tracks || [];
  },
  addTrack: async (track: any) => {
    const db = await getDb();
    const newTrack = {
      id: track.id || Date.now().toString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...track,
    };
    db.data.tracks.push(newTrack);
    await db.write();
    return newTrack;
  },
  updateTrack: async (id: string, track: any) => {
    const db = await getDb();
    db.data.tracks = db.data.tracks.map((t: any) => t.id === id ? { ...t, ...track, updatedAt: new Date().toISOString() } : t);
    await db.write();
  },
  deleteTrack: async (id: string) => {
    const db = await getDb();
    db.data.tracks = db.data.tracks.filter((t: any) => t.id !== id);
    await db.write();
  },

  // Database CRUD - GlobalTodos
  getGlobalTodos: async () => {
    const db = await getDb();
    return db.data.globalTodos || [];
  },
  addGlobalTodo: async (todo: any) => {
    const db = await getDb();
    const newTodo = {
      id: todo.id || Date.now().toString(),
      createdAt: new Date().toISOString(),
      completed: false,
      ...todo,
    };
    db.data.globalTodos.push(newTodo);
    await db.write();
    return newTodo;
  },
  updateGlobalTodo: async (id: string, todo: any) => {
    const db = await getDb();
    db.data.globalTodos = db.data.globalTodos.map((t: any) => t.id === id ? { ...t, ...todo } : t);
    await db.write();
  },
  deleteGlobalTodo: async (id: string) => {
    const db = await getDb();
    db.data.globalTodos = db.data.globalTodos.filter((t: any) => t.id !== id);
    await db.write();
  },

  // Database CRUD - ReminderLists & ReminderItems
  getReminderLists: async () => {
    const db = await getDb();
    return db.data.reminderLists || [];
  },
  addReminderList: async (list: any) => {
    const db = await getDb();
    const now = new Date().toISOString();
    const newList = {
      id: list.id || `list-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: list.name || '未命名列表',
      color: list.color || 'blue',
      icon: list.icon || 'list',
      projectId: list.projectId || undefined,
      description: list.description || '',
      isSystem: Boolean(list.isSystem),
      archived: Boolean(list.archived),
      sortOrder: typeof list.sortOrder === 'number' ? list.sortOrder : db.data.reminderLists.length,
      createdAt: list.createdAt || now,
      updatedAt: now,
    };
    db.data.reminderLists.push(newList);
    if (db.data.tombstones) delete db.data.tombstones[`reminderList:${newList.id}`];
    await db.write();
    notifyLocalMutation();
    return newList;
  },
  updateReminderList: async (id: string, list: any) => {
    const db = await getDb();
    const now = new Date().toISOString();
    let updatedList: any = null;
    db.data.reminderLists = db.data.reminderLists.map((l: any) => {
      if (l.id === id) {
        updatedList = { ...l, ...list, id, updatedAt: now };
        return updatedList;
      }
      return l;
    });
    if (db.data.tombstones) delete db.data.tombstones[`reminderList:${id}`];
    await db.write();
    notifyLocalMutation();
    return updatedList;
  },
  deleteReminderList: async (id: string) => {
    if (id === 'inbox') return; // Protect system inbox
    const db = await getDb();
    const now = new Date().toISOString();
    db.data.tombstones = db.data.tombstones || {};
    db.data.tombstones[`reminderList:${id}`] = now;
    (db.data.reminderItems || []).forEach((item: any) => {
      if (item.listId === id) {
        db.data.tombstones[`reminderItem:${item.id}`] = now;
      }
    });
    db.data.reminderLists = db.data.reminderLists.filter((l: any) => l.id !== id);
    db.data.reminderItems = db.data.reminderItems.filter((item: any) => item.listId !== id);
    await db.write();
    notifyLocalMutation();
  },

  getReminderItems: async () => {
    const db = await getDb();
    return db.data.reminderItems || [];
  },
  addReminderItem: async (item: any) => {
    const db = await getDb();
    const now = new Date().toISOString();
    const newItem = {
      id: item.id || `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      listId: item.listId || 'inbox',
      title: item.title || '',
      notes: item.notes || '',
      url: item.url || '',
      completed: Boolean(item.completed),
      completedAt: item.completed ? (item.completedAt || now) : undefined,
      dueDate: item.dueDate || undefined,
      dueTime: item.dueTime || undefined,
      snoozedUntil: item.snoozedUntil || undefined,
      lastNotifiedKey: item.lastNotifiedKey || undefined,
      repeat: item.repeat || 'none',
      priority: item.priority || 'none',
      flagged: Boolean(item.flagged),
      tags: Array.isArray(item.tags) ? item.tags : [],
      subtasks: Array.isArray(item.subtasks) ? item.subtasks : [],
      createdAt: item.createdAt || now,
      updatedAt: now,
    };
    db.data.reminderItems.unshift(newItem);
    if (db.data.tombstones) delete db.data.tombstones[`reminderItem:${newItem.id}`];
    await db.write();
    notifyLocalMutation();
    return newItem;
  },
  updateReminderItem: async (id: string, item: any) => {
    const db = await getDb();
    const now = new Date().toISOString();
    let updatedItem: any = null;
    db.data.reminderItems = db.data.reminderItems.map((existing: any) => {
      if (existing.id === id) {
        updatedItem = { ...existing, ...item, id, updatedAt: now };
        return updatedItem;
      }
      return existing;
    });
    if (db.data.tombstones) delete db.data.tombstones[`reminderItem:${id}`];
    await db.write();
    notifyLocalMutation();
    return updatedItem;
  },
  deleteReminderItem: async (id: string) => {
    const db = await getDb();
    db.data.reminderItems = db.data.reminderItems.filter((i: any) => i.id !== id);
    db.data.tombstones = db.data.tombstones || {};
    db.data.tombstones[`reminderItem:${id}`] = new Date().toISOString();
    await db.write();
    notifyLocalMutation();
  },
  clearCompletedReminders: async (listId?: string) => {
    const db = await getDb();
    const now = new Date().toISOString();
    db.data.tombstones = db.data.tombstones || {};
    db.data.reminderItems = db.data.reminderItems.filter((i: any) => {
      if (!i.completed) return true;
      if (listId && i.listId !== listId) return true;
      db.data.tombstones[`reminderItem:${i.id}`] = now;
      return false;
    });
    await db.write();
    notifyLocalMutation();
  },

  sendSystemNotification: async (title: string, body: string, subtitle?: string) => {
    let sentNative = false;
    try {
      await invoke('send_system_notification', {
        title,
        body,
        subtitle: subtitle || null,
      });
      sentNative = true;
    } catch {
      // Fallback to Web Notification API if Rust command is unavailable
    }

    if (!sentNative && typeof window !== 'undefined' && 'Notification' in window) {
      try {
        if (Notification.permission === 'granted') {
          new Notification(subtitle ? `${title} · ${subtitle}` : title, { body });
          sentNative = true;
        } else if (Notification.permission !== 'denied') {
          const perm = await Notification.requestPermission();
          if (perm === 'granted') {
            new Notification(subtitle ? `${title} · ${subtitle}` : title, { body });
            sentNative = true;
          }
        }
      } catch {
        // Ignore Web Notification errors
      }
    }
    return sentNative;
  },

  // Chat sessions
  getChatSessions: async () => {
    const db = await getDb();
    return db.data.chatSessions || [];
  },
  saveChatSession: async (session: any) => {
    const db = await getDb();
    const exists = db.data.chatSessions.find((s: any) => s.id === session.id);
    if (exists) {
      db.data.chatSessions = db.data.chatSessions.map((s: any) => s.id === session.id ? session : s);
    } else {
      db.data.chatSessions.push(session);
    }
    await db.write();
    return true;
  },
  deleteChatSession: async (id: string) => {
    const db = await getDb();
    db.data.chatSessions = db.data.chatSessions.filter((s: any) => s.id !== id);
    await db.write();
    return true;
  },

  // AI settings
  getAISettings: async () => {
    const db = await getDb();
    const settings = db.data.aiSettings || { models: [], activeModelId: null };
    // Decrypt apiKeys
    const decryptedModels = (settings.models || []).map((m: any) => ({
      ...m,
      apiKey: decryptString(m.apiKey)
    }));
    return { ...settings, models: decryptedModels };
  },
  updateAISettings: async (settings: any) => {
    const db = await getDb();
    const now = new Date().toISOString();
    const current = db.data.aiSettings || { models: [], activeModelId: null };
    const updated = { ...current, ...settings };
    if (Array.isArray(updated.models)) {
      const oldModels = current.models || [];
      const nextIds = new Set(updated.models.map((m: any) => m.id));
      db.data.tombstones = db.data.tombstones || {};
      for (const oldM of oldModels) {
        if (oldM?.id && !nextIds.has(oldM.id)) {
          db.data.tombstones[`aiModel:${oldM.id}`] = now;
        }
      }
      updated.models = updated.models.map((m: any) => {
        delete db.data.tombstones[`aiModel:${m.id}`];
        return {
          ...m,
          updatedAt: m.updatedAt || now,
          apiKey: encryptString(m.apiKey),
        };
      });
    }
    db.data.aiSettings = updated;
    await db.write();
    notifyLocalMutation();
    return true;
  },

  // GitHub Multi-Device Sync Bridge
  getSyncConfig: async () => {
    return await ensureSyncConfig();
  },
  saveSyncConfig: async (patch: Partial<SyncConfig>) => {
    const current = await ensureSyncConfig();
    const next: SyncConfig = { ...current, ...patch };
    return await persistSyncConfig(next);
  },
  onLocalDataMutated: (callback: () => void) => {
    localMutationListeners.add(callback);
    return () => {
      localMutationListeners.delete(callback);
    };
  },
  buildLocalSyncPayload: async (): Promise<SyncVaultPayload> => {
    const db = await getDb();
    const cfg = await ensureSyncConfig();
    const plat = getRuntimePlatform();
    const aiModels = (db.data.aiSettings?.models || []).map((m: any) => ({
      ...m,
      apiKey: decryptString(m.apiKey),
      updatedAt: m.updatedAt || new Date().toISOString(),
    }));
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      projects: (db.data.projects || []).map((p: any) =>
        stampProjectForDevice(hydrateProjectForDevice(p, cfg.deviceId, plat), cfg.deviceId)
      ),
      systems: db.data.systems || [],
      accounts: (db.data.accounts || []).map((a: any) => ({
        ...a,
        password: decryptString(a.password),
      })),
      sshInfo: (db.data.sshInfo || []).map((s: any) => ({
        ...stampSSHForDevice(hydrateSSHForDevice(s, cfg.deviceId, plat), cfg.deviceId),
        password: decryptString(s.password),
      })),
      reminderLists: db.data.reminderLists || [],
      reminderItems: db.data.reminderItems || [],
      aiModels,
      activeModelId: db.data.aiSettings?.activeModelId || null,
      tombstones: db.data.tombstones || {},
    };
  },
  applyMergedSyncPayload: async (merged: SyncVaultPayload): Promise<void> => {
    const db = await getDb();
    const cfg = await ensureSyncConfig();
    const plat = getRuntimePlatform();

    db.data.projects = (merged.projects || []).map((p) =>
      hydrateProjectForDevice(p, cfg.deviceId, plat)
    );
    db.data.systems = merged.systems || [];
    db.data.accounts = (merged.accounts || []).map((a) => ({
      ...a,
      password: encryptString(a.password),
    }));
    db.data.sshInfo = (merged.sshInfo || []).map((s) => ({
      ...hydrateSSHForDevice(s, cfg.deviceId, plat),
      password: encryptString(s.password || ''),
    }));
    db.data.reminderLists = merged.reminderLists || [];
    db.data.reminderItems = merged.reminderItems || [];
    db.data.tombstones = merged.tombstones || {};

    if (cfg.syncAiModels !== false && Array.isArray(merged.aiModels)) {
      db.data.aiSettings = {
        ...(db.data.aiSettings || { models: [], activeModelId: null }),
        models: merged.aiModels.map((m) => ({
          ...m,
          apiKey: encryptString(m.apiKey),
        })),
        activeModelId:
          merged.activeModelId !== undefined
            ? merged.activeModelId
            : db.data.aiSettings?.activeModelId ?? null,
      };
    }

    await db.write();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('fileclaw-sync-applied'));
    }
  },

  // File system invokes
  localListDir: (dirPath: string) => invoke('local_list_dir', { dirPath }),
  localSearchFiles: (rootPath: string, query: string, maxResults?: number) => invoke('local_search_files', { rootPath, query, maxResults }),
  localHomeDir: () => invoke('local_home_dir'),
  localStat: (filePath: string) => invoke('local_stat', { filePath }),
  localWriteFile: (filePath: string, content: string) => invoke('local_write_file', { filePath, content }),
  localCreateNode: (parentPath: string, name: string, isDir: boolean) => invoke('local_create_node', { parentPath, name, isDir }),
  localDeleteNode: (filePath: string) => invoke('local_delete_node', { filePath }),
  localCopyFile: (srcPath: string, destPath: string) => invoke('local_copy_file', { srcPath, destPath }),
  localRenameNode: (oldPath: string, newPath: string) => invoke('local_rename_node', { oldPath, newPath }),
  localWriteFileToClipboard: (path: string) => invoke('local_write_file_to_clipboard', { path }),
  localReadFileFromClipboard: () => invoke('local_read_file_from_clipboard'),
  readFileBase64: (filePath: string) => invoke('read_file_base64', { filePath }),
  selectDirectory: () => invoke('select_directory'),
  selectFiles: () => invoke('select_files'),
  openDirectory: (path: string) => invoke('open_directory', { dirPath: path }),
  revealInFolder: (path: string) => invoke('reveal_in_folder', { path }),
  openPath: (path: string) => invoke('open_directory', { dirPath: path }),
  executeBashCommand: (command: string, cwd?: string) => invoke('execute_bash_command', { command, cwd }),
  openExternal: (url: string) => invoke('opener_open_url', { url }), // Use tauri-plugin-opener standard command

  // PTY shell commands
  ptySpawn: (id: string, cwd?: string, shell?: string) => invoke('pty_spawn', { id, cwd: cwd || null, shell: shell || null }),
  ptyWrite: (id: string, data: string) => invoke('pty_write', { id, data }),
  ptyResize: (id: string, cols: number, rows: number) => invoke('pty_resize', { id, cols, rows }),
  ptyDestroy: (id: string) => invoke('pty_destroy', { id }),
  ptyDestroySession: (sessionKey: string) => invoke('pty_destroy_session', { sessionKey }),
  onPtyOutput: (id: string, callback: (data: string) => void) => {
    let active = true;
    const unlistenPromise = listen(`pty-output-${id}`, (event: any) => {
      if (active) callback(event.payload);
    });
    return () => {
      active = false;
      unlistenPromise.then(unlistenFn => {
        if (typeof unlistenFn === 'function') unlistenFn();
      }).catch(console.error);
    };
  },
  onPtyExit: (id: string, callback: (code: number) => void) => {
    let active = true;
    const unlistenPromise = listen(`pty-exit-${id}`, (event: any) => {
      if (active) callback(event.payload);
    });
    return () => {
      active = false;
      unlistenPromise.then(unlistenFn => {
        if (typeof unlistenFn === 'function') unlistenFn();
      }).catch(console.error);
    };
  },

  // Serial port commands
  serialListPorts: async () => {
    try {
      return await invoke('serial_list_ports');
    } catch (err) {
      console.warn('serial_list_ports fallback:', err);
      return [];
    }
  },
  serialConnect: async (id: string, options: {
    portName: string;
    baudRate: number;
    dataBits: number;
    stopBits: number;
    parity: string;
    flowControl: string;
  }) => {
    try {
      await invoke('serial_connect', {
        id,
        portName: options.portName,
        baudRate: Number(options.baudRate) || 115200,
        dataBits: Number(options.dataBits) || 8,
        stopBits: Number(options.stopBits) || 1,
        parity: options.parity || 'none',
        flowControl: options.flowControl || 'none',
      });
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  },
  serialWrite: (id: string, data: string) => invoke('serial_write', { id, data }),
  serialSetSignals: (id: string, dtr?: boolean, rts?: boolean) => invoke('serial_set_signals', {
    id,
    dtr: typeof dtr === 'boolean' ? dtr : null,
    rts: typeof rts === 'boolean' ? rts : null,
  }),
  serialDisconnect: (id: string) => invoke('serial_disconnect', { id }),
  onSerialOutput: (id: string, callback: (data: string) => void) => {
    let active = true;
    const unlistenPromise = listen(`serial-output-${id}`, (event: any) => {
      if (active) callback(event.payload);
    });
    return () => {
      active = false;
      unlistenPromise.then(unlistenFn => {
        if (typeof unlistenFn === 'function') unlistenFn();
      }).catch(console.error);
    };
  },
  onSerialError: (id: string, callback: (err: string) => void) => {
    let active = true;
    const unlistenPromise = listen(`serial-error-${id}`, (event: any) => {
      if (active) callback(event.payload);
    });
    return () => {
      active = false;
      unlistenPromise.then(unlistenFn => {
        if (typeof unlistenFn === 'function') unlistenFn();
      }).catch(console.error);
    };
  },
  onSerialClosed: (id: string, callback: () => void) => {
    let active = true;
    const unlistenPromise = listen(`serial-closed-${id}`, () => {
      if (active) callback();
    });
    return () => {
      active = false;
      unlistenPromise.then(unlistenFn => {
        if (typeof unlistenFn === 'function') unlistenFn();
      }).catch(console.error);
    };
  },

  // SSH & SFTP commands
  sshConnect: async (id: string, options: any) => {
    const res: any = await invoke('ssh_connect', {
      id,
      host: options.host,
      port: options.port || 22,
      username: options.username,
      password: options.password || null,
      keyPath: options.keyPath || null,
      passphrase: options.passphrase || null,
    });
    return res;
  },
  sshDisconnect: (id: string) => invoke('ssh_disconnect', { id }),
  sshWrite: (id: string, data: string) => invoke('ssh_write_shell', { id, shellId: id, data }),
  sshResize: (id: string, cols: number, rows: number) => invoke('ssh_resize_shell', { id, shellId: id, cols, rows }),
  sshOpenShell: (id: string, shellId: string) => invoke('ssh_open_shell', { id, shellId }),
  sshCloseShell: (id: string, shellId: string) => invoke('ssh_close_shell', { id, shellId }),
  sshWriteShell: (id: string, shellId: string, data: string) => invoke('ssh_write_shell', { id, shellId, data }),
  sshResizeShell: (id: string, shellId: string, cols: number, rows: number) => invoke('ssh_resize_shell', { id, shellId, cols, rows }),
  sshExec: (id: string, command: string) => invoke('ssh_exec', { id, command }),
  sshForwardLocal: async (id: string, tunnelId: string, localPort: number, remoteHost: string, remotePort: number) => {
    try {
      await invoke('ssh_forward_local', { id, tunnelId, localPort, remoteHost, remotePort });
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  },
  sshForwardRemote: async (id: string, tunnelId: string, remotePort: number, localHost: string, localPort: number) => {
    try {
      await invoke('ssh_forward_remote', { id, tunnelId, remotePort, localHost, localPort });
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  },
  sshStopTunnel: (id: string, tunnelId: string) => invoke('ssh_stop_tunnel', { id, tunnelId }),
  
  sftpList: (id: string, path: string) => invoke('sftp_list', { id, path }),
  sftpMkdir: (id: string, path: string) => invoke('sftp_mkdir', { id, path }),
  sftpRmdir: (id: string, path: string) => invoke('sftp_rmdir', { id, path }),
  sftpUnlink: (id: string, path: string) => invoke('sftp_unlink', { id, path }),
  sftpRename: (id: string, oldPath: string, newPath: string) => invoke('sftp_rename', { id, oldPath, newPath }),
  sftpUpload: (id: string, localPath: string, remotePath: string, jid: string, options?: any) => invoke('sftp_upload', { id, localPath, remotePath, jid, options: options || null }),
  sftpDownload: (id: string, remotePath: string, localPath: string, jid: string, options?: any) => invoke('sftp_download', { id, remotePath, localPath, jid, options: options || null }),
  sftpCancelTransfer: (jid: string) => invoke('sftp_cancel_transfer', { jid }),
  sftpStat: (id: string, filePath: string) => invoke('sftp_stat', { id, filePath }),
  sftpChmod: (id: string, filePath: string, mode: number) => invoke('sftp_chmod', { id, filePath, mode }),

  onSshOutput: (id: string, callback: (data: string) => void) => {
    let active = true;
    const unlistenPromise = listen(`ssh-output-${id}`, (event: any) => {
      if (active) callback(event.payload);
    });
    return () => {
      active = false;
      unlistenPromise.then(unlistenFn => {
        if (typeof unlistenFn === 'function') unlistenFn();
      }).catch(console.error);
    };
  },
  emitSshOutput: (id: string, data: string) => emit(`ssh-output-${id}`, data),
  emitSshReconnected: (id: string) => emit(`ssh-reconnected-${id}`, {}),
  onSshReconnected: (id: string, callback: () => void) => {
    let active = true;
    const unlistenPromise = listen(`ssh-reconnected-${id}`, () => {
      if (active) callback();
    });
    return () => {
      active = false;
      unlistenPromise.then(unlistenFn => {
        if (typeof unlistenFn === 'function') unlistenFn();
      }).catch(console.error);
    };
  },
  onSshClosed: (id: string, callback: () => void) => {
    let active = true;
    const unlistenPromise = listen(`ssh-closed-${id}`, () => {
      if (active) callback();
    });
    return () => {
      active = false;
      unlistenPromise.then(unlistenFn => {
        if (typeof unlistenFn === 'function') unlistenFn();
      }).catch(console.error);
    };
  },
  onSshShellEof: (shellId: string, callback: () => void) => {
    let active = true;
    const unlistenPromise = listen(`ssh-shell-eof-${shellId}`, () => {
      if (active) callback();
    });
    return () => {
      active = false;
      unlistenPromise.then(unlistenFn => {
        if (typeof unlistenFn === 'function') unlistenFn();
      }).catch(console.error);
    };
  },
  onSshError: (id: string, callback: (err: string) => void) => {
    let active = true;
    const unlistenPromise = listen(`ssh-error-${id}`, (event: any) => {
      if (active) callback(event.payload);
    });
    return () => {
      active = false;
      unlistenPromise.then(unlistenFn => {
        if (typeof unlistenFn === 'function') unlistenFn();
      }).catch(console.error);
    };
  },
  onSftpProgress: (callback: (data: any) => void) => {
    let active = true;
    const unlistenPromise = listen('sftp-progress', (event: any) => {
      if (active) callback(event.payload);
    });
    return () => {
      active = false;
      unlistenPromise.then(unlistenFn => {
        if (typeof unlistenFn === 'function') unlistenFn();
      }).catch(console.error);
    };
  },

  // Global search
  globalSearch: async (keyword: string) => {
    const db = await getDb();
    const kw = keyword.toLowerCase();
    const results: any[] = [];
    
    // Search projects
    (db.data.projects || []).forEach((p: any) => {
      if (p.name?.toLowerCase().includes(kw) || p.description?.toLowerCase().includes(kw)) {
        results.push({ type: 'project', id: p.id, title: p.name, description: p.description, data: p });
      }
    });

    // Search systems
    (db.data.systems || []).forEach((s: any) => {
      if (s.name?.toLowerCase().includes(kw) || s.url?.toLowerCase().includes(kw)) {
        results.push({ type: 'system', id: s.id, title: s.name, description: s.url, data: s });
      }
    });

    // Search accounts
    (db.data.accounts || []).forEach((a: any) => {
      if (a.username?.toLowerCase().includes(kw) || a.platform?.toLowerCase().includes(kw)) {
        results.push({ type: 'account', id: a.id, title: `${a.platform} (${a.username})`, description: a.description, data: a });
      }
    });

    // Search SSH / Serial / Local connections
    (db.data.sshInfo || []).forEach((s: any) => {
      const targetStr = `${s.name || ''} ${s.host || ''} ${s.serialPort || ''} ${s.cwd || ''} ${s.description || ''}`.toLowerCase();
      if (targetStr.includes(kw)) {
        const desc = s.protocol === 'serial'
          ? `${s.serialPort || 'COM1'} @ ${s.baudRate || 115200}`
          : s.protocol === 'local'
            ? `本地终端 (${s.cwd || '~'})`
            : `${s.username}@${s.host}`;
        results.push({ type: 'ssh', id: s.id, title: s.name, description: desc, data: s });
      }
    });

    // Search Reminders
    (db.data.reminderItems || []).forEach((r: any) => {
      const targetStr = `${r.title || ''} ${r.notes || ''} ${(r.tags || []).join(' ')}`.toLowerCase();
      if (targetStr.includes(kw)) {
        const list = (db.data.reminderLists || []).find((l: any) => l.id === r.listId);
        results.push({
          type: 'reminder',
          id: r.id,
          title: r.title,
          description: `${list?.name || '提醒事项'}${r.dueDate ? ` · ${r.dueDate}` : ''}`,
          data: r,
        });
      }
    });

    return results;
  },

  exportData: async () => {
    const db = await getDb();
    return db.data;
  },
  importData: async (data: any) => {
    const db = await getDb();
    db.data = data;
    await db.write();
    return true;
  },
  getDbPath: () => invoke('get_db_path'),
  printFrontendLog: (msg: string) => invoke('print_frontend_log', { msg }),
  initProjectDirectory: async (path: string) => {
    // Check if directory exists, if not create it
    try {
      await invoke('local_create_node', { parentPath: path, name: '', isDir: true });
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || String(err) };
    }
  },

  // AI Chat powered by Vercel AI SDK on client side with tool calling
  aiChat: async (apiKey: string, model: string, messages: any[], provider?: string, baseURL?: string) => {
    currentAbortController = new AbortController();
    
    // Construct custom provider URL or headers if needed
    const defaultBaseURLs: Record<string, string> = {
      openrouter: 'https://openrouter.ai/api/v1',
      nvidia: 'https://integrate.api.nvidia.com/v1',
      gemini: 'https://generativelanguage.googleapis.com/v1',
    };

    const targetBaseURL = baseURL || defaultBaseURLs[provider || 'openrouter'];
    
    try {
      const openaiProvider = createOpenAI({
        apiKey,
        baseURL: targetBaseURL,
        headers: provider === 'openrouter' ? {
          'HTTP-Referer': 'https://github.com/jinlong/FileClaw',
          'X-Title': 'FileClaw Project Manager',
        } : {},
      });

      const response = await generateText({
        model: openaiProvider(model),
        messages: messages.map(m => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: m.content
        })),
        abortSignal: currentAbortController.signal,
        stopWhen: stepCountIs(10),
        tools: {
          listDirectory: tool({
            description: 'List contents of a local directory',
            inputSchema: z.object({
              path: z.string().describe('The absolute path of the directory to list'),
            }),
            execute: async ({ path }) => {
              try {
                return await electronAPI.localListDir(path);
              } catch (e: any) {
                return `Error listing directory: ${e.message || String(e)}`;
              }
            }
          }),
          readFile: tool({
            description: 'Read the text contents of a file',
            inputSchema: z.object({
              path: z.string().describe('The absolute path of the file to read'),
            }),
            execute: async ({ path }) => {
              try {
                const res = await electronAPI.readFileBase64(path);
                if (res.type === 'text') {
                  return res.data;
                } else {
                  return `[Binary file, base64 data length: ${res.data.length}]`;
                }
              } catch (e: any) {
                return `Error reading file: ${e.message || String(e)}`;
              }
            }
          }),
          writeFile: tool({
            description: 'Create or overwrite a file with content',
            inputSchema: z.object({
              path: z.string().describe('The absolute path of the file to write'),
              content: z.string().describe('The file content to write'),
            }),
            execute: async ({ path, content }) => {
              try {
                await electronAPI.localWriteFile(path, content);
                return `Successfully wrote to file at ${path}`;
              } catch (e: any) {
                return `Error writing file: ${e.message || String(e)}`;
              }
            }
          }),
          deleteNode: tool({
            description: 'Delete a file or directory',
            inputSchema: z.object({
              path: z.string().describe('The absolute path of the node to delete'),
            }),
            execute: async ({ path }) => {
              try {
                await electronAPI.localDeleteNode(path);
                return `Successfully deleted node at ${path}`;
              } catch (e: any) {
                return `Error deleting node: ${e.message || String(e)}`;
              }
            }
          }),
          executeCommand: tool({
            description: 'Execute a bash/shell command locally to compile, test, or run scripts (requires user approval)',
            inputSchema: z.object({
              command: z.string().describe('The command string to execute'),
              cwd: z.string().optional().describe('The current working directory to execute the command in'),
            }),
            execute: async ({ command, cwd }) => {
              const approved = await requestUserApproval('execute_command', { command, cwd });
              if (!approved) {
                return 'Command execution rejected by user.';
              }
              try {
                return await electronAPI.executeBashCommand(command, cwd);
              } catch (e: any) {
                return `Command failed:\n${e.message || String(e)}`;
              }
            }
          }),
          updateProjectMemory: tool({
            description: 'Record or update project-level context in a memory file (TERAX.md) at the root of the project to track goals, decisions, and system structures',
            inputSchema: z.object({
              projectPath: z.string().describe('The root path of the project'),
              memoryContent: z.string().describe('The updated memory content in markdown format'),
            }),
            execute: async ({ projectPath, memoryContent }) => {
              const memoryPath = projectPath + (projectPath.includes('\\') ? '\\' : '/') + 'TERAX.md';
              try {
                await electronAPI.localWriteFile(memoryPath, memoryContent);
                return `Successfully updated project memory file (TERAX.md) at ${memoryPath}`;
              } catch (e: any) {
                return `Error updating project memory: ${e.message || String(e)}`;
              }
            }
          })
        }
      });

      return {
        choices: [
          {
            message: {
              content: response.text,
              reasoning_content: null,
            }
          }
        ]
      };
    } catch (err: any) {
      if (err.name === 'AbortError') {
        throw new DOMException('Aborted', 'AbortError');
      }
      throw err;
    }
  },

  aiAbort: async () => {
    if (currentAbortController) {
      currentAbortController.abort();
      currentAbortController = null;
    }
    return true;
  },

  // Git APIs
  gitInit: (repoPath: string) => invoke('git_init', { repoPath }),
  gitDiscoverRoots: (workspacePath: string) => invoke('git_discover_roots', { workspacePath }),
  gitUnstage: (repoPath: string, filePath: string) => invoke('git_unstage', { repoPath, filePath }),
  gitUnstageFiles: (repoPath: string, files: string[]) => invoke('git_unstage_files', { repoPath, files }),
  gitCreateBranch: (repoPath: string, name: string, base: string | null, checkout: boolean, force?: boolean) =>
    invoke('git_create_branch', { repoPath, name, base, checkout, force: force ?? null }),
  gitDeleteBranch: (repoPath: string, name: string, force: boolean) => invoke('git_delete_branch', { repoPath, name, force }),
  gitRenameBranch: (repoPath: string, oldName: string, newName: string) => invoke('git_rename_branch', { repoPath, oldName, newName }),
  gitMergeBranch: (repoPath: string, branch: string) => invoke('git_merge_branch', { repoPath, branch }),
  gitCreateTag: (repoPath: string, tagName: string, commit: string | null, message: string | null, force: boolean) =>
    invoke('git_create_tag', { repoPath, tagName, commit, message, force }),
  gitTags: (repoPath: string) => invoke('git_tags', { repoPath }),
  gitDeleteTag: (repoPath: string, tagName: string) => invoke('git_delete_tag', { repoPath, tagName }),
  gitStatus: (repoPath: string) => invoke('git_status', { repoPath }),
  gitCurrentBranch: (repoPath: string) => invoke('git_current_branch', { repoPath }),
  gitBranches: (repoPath: string) => invoke('git_branches', { repoPath }),
  gitCheckout: (repoPath: string, branch: string) => invoke('git_checkout', { repoPath, branch }),
  gitAdd: (repoPath: string, filePath: string) => invoke('git_add', { repoPath, filePath }),
  gitAddFiles: (repoPath: string, files: string[]) => invoke('git_add_files', { repoPath, files }),
  gitRestore: (repoPath: string, filePath: string) => invoke('git_restore', { repoPath, filePath }),
  gitRestoreFiles: (repoPath: string, files: string[]) => invoke('git_restore_files', { repoPath, files }),
  gitCommit: (repoPath: string, files: string[], message: string) => invoke('git_commit', { repoPath, files, message }),
  gitPush: (repoPath: string, remote: string, branch: string, force: boolean, pushTags?: boolean, setUpstream?: boolean) =>
    invoke('git_push', {
      repoPath,
      remote,
      branch,
      force,
      pushTags: pushTags ?? null,
      setUpstream: setUpstream ?? null,
    }),
  gitPull: (repoPath: string, remote: string, branch: string, rebase: boolean) => invoke('git_pull', { repoPath, remote, branch, rebase }),
  gitFetch: (repoPath: string) => invoke('git_fetch', { repoPath }),
  gitRemotes: (repoPath: string) => invoke('git_remotes', { repoPath }),
  gitSetRemoteUrl: (repoPath: string, name: string, url: string) => invoke('git_set_remote_url', { repoPath, name, url }),
  gitAddRemote: (repoPath: string, name: string, url: string) => invoke('git_add_remote', { repoPath, name, url }),
  gitRemoveRemote: (repoPath: string, name: string) => invoke('git_remove_remote', { repoPath, name }),
  gitHistory: (repoPath: string, filePath?: string, limit?: number, skip?: number) =>
    invoke('git_history', { repoPath, filePath: filePath ?? null, limit: limit ?? null, skip: skip ?? null }),
  gitLogGraph: (repoPath: string, branch?: string, limit?: number, skip?: number) =>
    invoke('git_log_graph', { repoPath, branch: branch ?? null, limit: limit ?? null, skip: skip ?? null }),
  gitUnpushedCommits: (repoPath: string, remote: string, branch: string) => invoke('git_unpushed_commits', { repoPath, remote, branch }),
  gitCommitFiles: (repoPath: string, hash: string) => invoke('git_commit_files', { repoPath, hash }),
  gitShowFile: (repoPath: string, hash: string, filePath: string) => invoke('git_show_file', { repoPath, hash, filePath }),
  gitStashPush: (repoPath: string, message?: string, includeUntracked?: boolean) =>
    invoke('git_stash_push', { repoPath, message: message ?? null, includeUntracked: includeUntracked ?? null }),
  gitStashList: (repoPath: string) => invoke('git_stash_list', { repoPath }),
  gitStashPop: (repoPath: string, index: number) => invoke('git_stash_pop', { repoPath, index }),
  gitStashApply: (repoPath: string, index: number) => invoke('git_stash_apply', { repoPath, index }),
  gitStashDrop: (repoPath: string, index: number) => invoke('git_stash_drop', { repoPath, index }),
  gitStashFiles: (repoPath: string, index: number) => invoke('git_stash_files', { repoPath, index }),
  gitCherryPick: (repoPath: string, hash: string) => invoke('git_cherry_pick', { repoPath, hash }),
  gitRevertCommit: (repoPath: string, hash: string) => invoke('git_revert_commit', { repoPath, hash }),
  gitReset: (repoPath: string, target: string, mode: 'soft' | 'mixed' | 'hard') => invoke('git_reset', { repoPath, target, mode }),
  gitRefreshStatus: (workspacePath: string, gitRoots: string[] | null, activeTabPath: string | null) =>
    invoke('git_refresh_status', { workspacePath, gitRoots, activeTabPath }),


  // Git Settings APIs
  getGitSettings: async () => {
    const db = await getDb();
    return db.data.gitSettings || { gitPath: '' };
  },
  updateGitSettings: async (settings: any) => {
    const db = await getDb();
    const current = db.data.gitSettings || { gitPath: '' };
    const updated = { ...current, ...settings };
    db.data.gitSettings = updated;
    await db.write();
    try {
      await invoke('set_git_path', { path: updated.gitPath || '' });
    } catch (err) {
      console.error('Failed to sync git path to Rust:', err);
    }
    return true;
  },
  testGitPath: (path: string) => invoke('test_git_path', { path }),

  // Sensitivity execution listener for agents
  onConfirmToolExecution: (callback: (data: any) => void) => {
    confirmCallback = callback;
    return () => {
      confirmCallback = null;
    };
  },
  respondToToolExecution: async (toolId: string, approved: boolean) => {
    if (resolveConfirmation) {
      resolveConfirmation(approved);
      resolveConfirmation = null;
    }
  }
};

window.electronAPI = electronAPI;
export default electronAPI;
