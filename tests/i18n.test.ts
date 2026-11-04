import { describe, expect, it } from "vitest";
import { t } from "../apps/extension/src/i18n";

describe("i18n 文案", () => {
  it("隐藏工作区的页数文案在中英文中都有完整插值", () => {
    expect(t("zh", "hiddenWorkspacePageCount", { count: 3 })).toBe("3 页");
    expect(t("en", "hiddenWorkspacePageCount", { count: 3 })).toBe("3 pages");
  });
});
