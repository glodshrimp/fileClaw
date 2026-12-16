import {
  AIModelConfig,
  Account,
  OnlineSystem,
  Project,
  ReminderItem,
  ReminderList,
  SSHInfo,
  SyncVaultPayload,
} from '../types';

const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days

export function isPathCompatibleWithPlatform(
  p: string | undefined,
  platform: string
): boolean {
  if (!p || !p.trim()) return false;
  const trimmed = p.trim();
  if (platform === 'win32') {
    return /^[a-zA-Z]:[\\/]/.test(trimmed) || /^\\\\/.test(trimmed);
  }
  return trimmed.startsWith('/') || trimmed.startsWith('~');
}

export function isSerialPortCompatibleWithPlatform(
  port: string | undefined,
  platform: string
): boolean {
  if (!port || !port.trim()) return false;
  const trimmed = port.trim();
  if (platform === 'win32') {
    return /^COM\d+$/i.test(trimmed);
  }
  return trimmed.startsWith('/dev/');
}

export function hydrateProjectForDevice(
  project: Project,
  deviceId: string,
  platform: string
): Project {
  const existingMap = project.devicePaths || {};
  const ownSlot = existingMap[deviceId];

  if (ownSlot) {
    return {
      ...project,
      path: ownSlot.path,
      codePath: ownSlot.codePath || '',
      devicePaths: existingMap,
    };
  }

  const hasAnyDeviceSlot = Object.keys(existingMap).length > 0;
  if (!hasAnyDeviceSlot && isPathCompatibleWithPlatform(project.path, platform)) {
    const initializedMap = {
      [deviceId]: {
        path: project.path,
        codePath: project.codePath || '',
        updatedAt: project.updatedAt || project.createdAt || new Date().toISOString(),
      },
    };
    return {
      ...project,
      devicePaths: initializedMap,
    };
  }

  // Synced from another OS/device where this device has not bound a local path yet
  return {
    ...project,
    path: '',
    codePath: '',
    devicePaths: existingMap,
  };
}

export function stampProjectForDevice(project: Project, deviceId: string): Project {
  const now = new Date().toISOString();
  const nextMap = { ...(project.devicePaths || {}) };
  if (project.path && project.path.trim()) {
    nextMap[deviceId] = {
      path: project.path.trim(),
      codePath: project.codePath?.trim() || '',
      updatedAt: now,
    };
  }
  return {
    ...project,
    devicePaths: nextMap,
    updatedAt: project.updatedAt || now,
  };
}

export function hydrateSSHForDevice(
  ssh: SSHInfo,
  deviceId: string,
  platform: string
): SSHInfo {
  const existingMap = ssh.deviceOverrides || {};
  const ownSlot = existingMap[deviceId];

  if (ownSlot) {
    return {
      ...ssh,
      keyPath: ownSlot.keyPath,
      cwd: ownSlot.cwd,
      shell: ownSlot.shell,
      serialPort: ownSlot.serialPort,
      deviceOverrides: existingMap,
    };
  }

  const hasAnySlot = Object.keys(existingMap).length > 0;
  const hasCompatibleFields =
    isPathCompatibleWithPlatform(ssh.keyPath, platform) ||
    isPathCompatibleWithPlatform(ssh.cwd, platform) ||
    isSerialPortCompatibleWithPlatform(ssh.serialPort, platform);

  if (!hasAnySlot && hasCompatibleFields) {
    const initializedMap = {
      [deviceId]: {
        keyPath: ssh.keyPath,
        cwd: ssh.cwd,
        shell: ssh.shell,
        serialPort: ssh.serialPort,
        updatedAt: ssh.updatedAt || ssh.createdAt || new Date().toISOString(),
      },
    };
    return {
      ...ssh,
      deviceOverrides: initializedMap,
    };
  }

  return {
    ...ssh,
    keyPath: isPathCompatibleWithPlatform(ssh.keyPath, platform) ? ssh.keyPath : undefined,
    cwd: isPathCompatibleWithPlatform(ssh.cwd, platform) ? ssh.cwd : undefined,
    shell: undefined,
    serialPort: isSerialPortCompatibleWithPlatform(ssh.serialPort, platform)
      ? ssh.serialPort
      : undefined,
    deviceOverrides: existingMap,
  };
}

export function stampSSHForDevice(ssh: SSHInfo, deviceId: string): SSHInfo {
  const now = new Date().toISOString();
  const nextMap = { ...(ssh.deviceOverrides || {}) };
  if (ssh.keyPath || ssh.cwd || ssh.shell || ssh.serialPort) {
    nextMap[deviceId] = {
      keyPath: ssh.keyPath || undefined,
      cwd: ssh.cwd || undefined,
      shell: ssh.shell || undefined,
      serialPort: ssh.serialPort || undefined,
      updatedAt: now,
    };
  } else {
    delete nextMap[deviceId];
  }
  return {
    ...ssh,
    deviceOverrides: nextMap,
    updatedAt: ssh.updatedAt || now,
  };
}

function getItemTimestamp(item: { updatedAt?: string; createdAt?: string }): string {
  return item.updatedAt || item.createdAt || '1970-01-01T00:00:00.000Z';
}

function mergeTombstones(
  local: Record<string, string>,
  remote: Record<string, string>,
  nowMs: number = Date.now()
): Record<string, string> {
  const merged: Record<string, string> = {};
  const allKeys = new Set([...Object.keys(local || {}), ...Object.keys(remote || {})]);
  for (const k of allKeys) {
    const lTs = local?.[k];
    const rTs = remote?.[k];
    const best = lTs && rTs ? (lTs >= rTs ? lTs : rTs) : (lTs || rTs);
    if (!best) continue;
    const ms = Date.parse(best);
    if (!Number.isNaN(ms) && nowMs - ms <= TOMBSTONE_TTL_MS) {
      merged[k] = best;
    }
  }
  return merged;
}

interface CollectionMergeStats<T> {
  items: T[];
  addedFromRemote: number;
  updatedFromRemote: number;
  removedByTombstone: number;
  localOnlyOrNewer: number;
}

function mergeCollection<T extends { id: string; updatedAt?: string; createdAt?: string }>(
  prefix: string,
  localItems: T[],
  remoteItems: T[],
  tombstones: Record<string, string>,
  options?: {
    protectedIds?: Set<string>;
    customMergePair?: (localItem: T, remoteItem: T, winner: T) => T;
    customHydrate?: (item: T) => T;
  }
): CollectionMergeStats<T> {
  const localMap = new Map<string, T>();
  for (const item of localItems || []) {
    if (item?.id) localMap.set(item.id, item);
  }
  const remoteMap = new Map<string, T>();
  for (const item of remoteItems || []) {
    if (item?.id) remoteMap.set(item.id, item);
  }

  const allIds = new Set([...localMap.keys(), ...remoteMap.keys()]);
  const result: T[] = [];
  let addedFromRemote = 0;
  let updatedFromRemote = 0;
  let removedByTombstone = 0;
  let localOnlyOrNewer = 0;

  for (const id of allIds) {
    const lItem = localMap.get(id);
    const rItem = remoteMap.get(id);
    const tombKey = `${prefix}:${id}`;
    const tombTs = tombstones[tombKey];
    const isProtected = options?.protectedIds?.has(id) ?? false;

    if (lItem && rItem) {
      const lTs = getItemTimestamp(lItem);
      const rTs = getItemTimestamp(rItem);
      const maxTs = lTs >= rTs ? lTs : rTs;

      if (!isProtected && tombTs && tombTs >= maxTs) {
        removedByTombstone++;
        continue;
      }

      const remoteWins = rTs > lTs;
      const baseWinner = remoteWins ? rItem : lItem;
      let mergedItem = options?.customMergePair
        ? options.customMergePair(lItem, rItem, baseWinner)
        : baseWinner;
      if (options?.customHydrate) {
        mergedItem = options.customHydrate(mergedItem);
      }

      if (remoteWins) {
        updatedFromRemote++;
      } else if (lTs > rTs) {
        localOnlyOrNewer++;
      }
      result.push(mergedItem);
    } else if (lItem) {
      const lTs = getItemTimestamp(lItem);
      if (!isProtected && tombTs && tombTs >= lTs) {
        removedByTombstone++;
        continue;
      }
      localOnlyOrNewer++;
      result.push(options?.customHydrate ? options.customHydrate(lItem) : lItem);
    } else if (rItem) {
      const rTs = getItemTimestamp(rItem);
      if (!isProtected && tombTs && tombTs >= rTs) {
        continue;
      }
      addedFromRemote++;
      result.push(options?.customHydrate ? options.customHydrate(rItem) : rItem);
    }
  }

  return {
    items: result,
    addedFromRemote,
    updatedFromRemote,
    removedByTombstone,
    localOnlyOrNewer,
  };
}

export interface MergeVaultResult {
  merged: SyncVaultPayload;
  hasChangesForLocal: boolean;
  hasChangesForRemote: boolean;
  summaryText: string;
}

export function mergeVaultPayloads(
  local: SyncVaultPayload,
  remote: SyncVaultPayload,
  currentDeviceId: string,
  platform: string,
  syncAiModels: boolean = true
): MergeVaultResult {
  const tombstones = mergeTombstones(local.tombstones || {}, remote.tombstones || {});

  const projRes = mergeCollection<Project>(
    'project',
    local.projects || [],
    remote.projects || [],
    tombstones,
    {
      customMergePair: (lItem, rItem, winner) => {
        const mergedPaths = {
          ...(rItem.devicePaths || {}),
          ...(lItem.devicePaths || {}),
        };
        if (lItem.devicePaths?.[currentDeviceId]) {
          mergedPaths[currentDeviceId] = lItem.devicePaths[currentDeviceId];
        }
        return {
          ...winner,
          devicePaths: mergedPaths,
        };
      },
      customHydrate: (item) => hydrateProjectForDevice(item, currentDeviceId, platform),
    }
  );

  const sysRes = mergeCollection<OnlineSystem>(
    'system',
    local.systems || [],
    remote.systems || [],
    tombstones
  );

  const accRes = mergeCollection<Account>(
    'account',
    local.accounts || [],
    remote.accounts || [],
    tombstones
  );

  const sshRes = mergeCollection<SSHInfo>(
    'ssh',
    local.sshInfo || [],
    remote.sshInfo || [],
    tombstones,
    {
      customMergePair: (lItem, rItem, winner) => {
        const mergedOverrides = {
          ...(rItem.deviceOverrides || {}),
          ...(lItem.deviceOverrides || {}),
        };
        if (lItem.deviceOverrides?.[currentDeviceId]) {
          mergedOverrides[currentDeviceId] = lItem.deviceOverrides[currentDeviceId];
        }
        return {
          ...winner,
          deviceOverrides: mergedOverrides,
        };
      },
      customHydrate: (item) => hydrateSSHForDevice(item, currentDeviceId, platform),
    }
  );

  const listRes = mergeCollection<ReminderList>(
    'reminderList',
    local.reminderLists || [],
    remote.reminderLists || [],
    tombstones,
    {
      protectedIds: new Set(['inbox']),
    }
  );

  const itemRes = mergeCollection<ReminderItem>(
    'reminderItem',
    local.reminderItems || [],
    remote.reminderItems || [],
    tombstones
  );

  let mergedAiModels = local.aiModels || [];
  let mergedActiveModelId = local.activeModelId ?? null;
  let aiAdded = 0;
  let aiUpdated = 0;
  let aiRemoved = 0;
  let aiLocalNewer = 0;

  if (syncAiModels) {
    const aiRes = mergeCollection<AIModelConfig>(
      'aiModel',
      local.aiModels || [],
      remote.aiModels || [],
      tombstones
    );
    mergedAiModels = aiRes.items;
    aiAdded = aiRes.addedFromRemote;
    aiUpdated = aiRes.updatedFromRemote;
    aiRemoved = aiRes.removedByTombstone;
    aiLocalNewer = aiRes.localOnlyOrNewer;
    if (!mergedActiveModelId && remote.activeModelId) {
      if (mergedAiModels.some((m) => m.id === remote.activeModelId)) {
        mergedActiveModelId = remote.activeModelId;
      }
    }
    if (mergedActiveModelId && !mergedAiModels.some((m) => m.id === mergedActiveModelId)) {
      mergedActiveModelId = mergedAiModels[0]?.id || null;
    }
  }

  const totalAddedFromRemote =
    projRes.addedFromRemote +
    sysRes.addedFromRemote +
    accRes.addedFromRemote +
    sshRes.addedFromRemote +
    listRes.addedFromRemote +
    itemRes.addedFromRemote +
    aiAdded;

  const totalUpdatedFromRemote =
    projRes.updatedFromRemote +
    sysRes.updatedFromRemote +
    accRes.updatedFromRemote +
    sshRes.updatedFromRemote +
    listRes.updatedFromRemote +
    itemRes.updatedFromRemote +
    aiUpdated;

  const totalRemovedLocally =
    projRes.removedByTombstone +
    sysRes.removedByTombstone +
    accRes.removedByTombstone +
    sshRes.removedByTombstone +
    listRes.removedByTombstone +
    itemRes.removedByTombstone +
    aiRemoved;

  const totalLocalAhead =
    projRes.localOnlyOrNewer +
    sysRes.localOnlyOrNewer +
    accRes.localOnlyOrNewer +
    sshRes.localOnlyOrNewer +
    listRes.localOnlyOrNewer +
    itemRes.localOnlyOrNewer +
    aiLocalNewer;

  const newRemoteTombstones = Object.keys(local.tombstones || {}).some(
    (k) => !remote.tombstones?.[k] || local.tombstones[k] > remote.tombstones[k]
  );
  const newLocalTombstones = Object.keys(remote.tombstones || {}).some(
    (k) => !local.tombstones?.[k] || remote.tombstones[k] > local.tombstones[k]
  );

  const hasChangesForLocal =
    totalAddedFromRemote > 0 ||
    totalUpdatedFromRemote > 0 ||
    totalRemovedLocally > 0 ||
    newLocalTombstones;

  const hasChangesForRemote = totalLocalAhead > 0 || newRemoteTombstones;

  const parts: string[] = [];
  if (totalAddedFromRemote > 0) parts.push(`拉取新增 ${totalAddedFromRemote} 项`);
  if (totalUpdatedFromRemote > 0) parts.push(`更新 ${totalUpdatedFromRemote} 项`);
  if (totalRemovedLocally > 0) parts.push(`同步删除 ${totalRemovedLocally} 项`);
  if (totalLocalAhead > 0) parts.push(`推送本地变更 ${totalLocalAhead} 项`);

  const summaryText =
    parts.length > 0 ? parts.join('，') : '双端数据已完全一致';

  return {
    merged: {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      projects: projRes.items,
      systems: sysRes.items,
      accounts: accRes.items,
      sshInfo: sshRes.items,
      reminderLists: listRes.items,
      reminderItems: itemRes.items,
      aiModels: mergedAiModels,
      activeModelId: mergedActiveModelId,
      tombstones,
    },
    hasChangesForLocal,
    hasChangesForRemote,
    summaryText,
  };
}
