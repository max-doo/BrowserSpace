import { describe, expect, it } from "vitest";
import {
  movePageKey,
  orderedPageKeys,
  pageKey,
  parsePageKey,
  sanitizePageOrder,
} from "../packages/contracts/page-order";
import type { Shortcut } from "../packages/contracts/workspace";

const shortcut = (id: string, workspaceId = "w"): Shortcut => ({
  id,
  workspaceId,
  name: id,
  url: `https://${id}.example/`,
});
const app = (appId: string, workspaceId = "w") => ({ appId, workspaceId });

describe("工作区页面行顺序", () => {
  it("没有显式顺序时先固定页、再本地应用，并排除其他工作区", () => {
    expect(
      orderedPageKeys(
        [shortcut("A"), shortcut("B"), shortcut("C", "other")],
        [app("app-1"), app("app-2", "other")],
        "w",
      ),
    ).toEqual([
      "shortcut:A",
      "shortcut:B",
      "app:app-1",
    ]);
  });

  it("显式顺序可以交错固定页与本地应用，未知项被忽略并追加缺失项", () => {
    expect(
      orderedPageKeys(
        [shortcut("A"), shortcut("B")],
        [app("app-1"), app("app-2")],
        "w",
        ["app:app-2", "shortcut:B", "app:missing", "shortcut:missing", "app:app-1"],
      ),
    ).toEqual([
      "app:app-2",
      "shortcut:B",
      "app:app-1",
      "shortcut:A",
    ]);
    expect(
      orderedPageKeys(
        [shortcut("A"), shortcut("B")],
        [app("app-1")],
        "w",
        ["shortcut:B"],
      ),
    ).toEqual(["shortcut:B", "shortcut:A", "app:app-1"]);
  });

  it("拖动到目标前后只移动来源，不改变其他行", () => {
    const keys = ["shortcut:A", "shortcut:B", "app:app-1"];
    expect(movePageKey(keys, "app:app-1", "shortcut:A", false)).toEqual([
      "app:app-1",
      "shortcut:A",
      "shortcut:B",
    ]);
    expect(movePageKey(keys, "shortcut:A", "shortcut:B", true)).toEqual([
      "shortcut:B",
      "shortcut:A",
      "app:app-1",
    ]);
    expect(movePageKey(keys, "shortcut:A", "shortcut:A", true)).toEqual(keys);
    expect(movePageKey(keys, "shortcut:missing", "shortcut:A", true)).toEqual(keys);
    expect(movePageKey(keys, "app:app-1", "shortcut:missing", true)).toEqual(keys);
  });

  it("保存/导入时清洗显式顺序：去重并丢弃非字符串和未知键", () => {
    const allowed = new Set(["shortcut:A", "app:app-1"]);
    expect(
      sanitizePageOrder(
        ["app:app-1", "app:app-1", "shortcut:A", "app:missing", 42],
        allowed,
      ),
    ).toEqual(["app:app-1", "shortcut:A"]);
    expect(sanitizePageOrder(undefined, allowed)).toEqual([]);
  });

  it("页面行键可稳定往返解析并拒绝未知类型", () => {
    expect(pageKey("shortcut", "A")).toBe("shortcut:A");
    expect(pageKey("app", "app-1")).toBe("app:app-1");
    expect(parsePageKey("shortcut:A")).toEqual({ kind: "shortcut", id: "A" });
    expect(parsePageKey("app:app-1")).toEqual({ kind: "app", id: "app-1" });
    expect(parsePageKey("tab:1")).toBeUndefined();
    expect(parsePageKey("shortcut:")).toBeUndefined();
  });
});
