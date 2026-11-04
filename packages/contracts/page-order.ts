import type { AppLink, Shortcut } from "./workspace";

export type PageKeyKind = "shortcut" | "app";
export type PageKey = { kind: PageKeyKind; id: string };

/** 工作区页面行的稳定键；固定页和应用关联的 ID 由扩展生成，不含冒号。 */
export function pageKey(kind: PageKeyKind, id: string): string {
  return `${kind}:${id}`;
}

export function parsePageKey(value: string): PageKey | undefined {
  const separator = value.indexOf(":");
  if (separator <= 0) return undefined;
  const kind = value.slice(0, separator);
  const id = value.slice(separator + 1);
  if (!id || (kind !== "shortcut" && kind !== "app")) return undefined;
  return { kind, id };
}

/**
 * 只保留属于该工作区、不重复的字符串键。
 * 保存时用它剪掉已解绑的行，读取时用它忽略导入配置里的未知键。
 */
export function sanitizePageOrder(order: unknown, allowed: Set<string>): string[] {
  if (!Array.isArray(order)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const key of order) {
    if (typeof key !== "string" || seen.has(key) || !allowed.has(key)) continue;
    seen.add(key);
    result.push(key);
  }
  return result;
}

/** 没有显式顺序时保持旧行为：固定页在前，应用关联随后。 */
export function orderedPageKeys(
  shortcuts: Shortcut[],
  apps: AppLink[],
  workspaceId: string,
  order: string[] = [],
): string[] {
  const available = [
    ...shortcuts
      .filter((item) => item.workspaceId === workspaceId)
      .map((item) => pageKey("shortcut", item.id)),
    ...apps
      .filter((item) => item.workspaceId === workspaceId)
      .map((item) => pageKey("app", item.appId)),
  ];
  const result = sanitizePageOrder(order, new Set(available));
  const seen = new Set(result);
  for (const key of available) {
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(key);
  }
  return result;
}

/** 把来源行移动到目标行之前或之后；未知键或原地移动保持原顺序。 */
export function movePageKey(
  keys: string[],
  source: string,
  target: string,
  after: boolean,
): string[] {
  if (source === target) return keys;
  const from = keys.indexOf(source);
  if (from < 0 || !keys.includes(target)) return keys;
  const next = [...keys];
  const [item] = next.splice(from, 1);
  const targetIndex = next.indexOf(target);
  next.splice(targetIndex + (after ? 1 : 0), 0, item);
  return next;
}
