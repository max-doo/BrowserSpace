import { describe, expect, it } from "vitest";
import { en, t, zh } from "../apps/extension/src/i18n";

describe("i18n 文案", () => {
  it("隐藏工作区的页数文案在中英文中都有完整插值", () => {
    expect(t("zh", "hiddenWorkspacePageCount", { count: 3 })).toBe("3 页");
    expect(t("en", "hiddenWorkspacePageCount", { count: 3 })).toBe("3 pages");
  });

  it("所有中文键都有非空英文文案", () => {
    for (const key of Object.keys(zh) as (keyof typeof zh)[]) {
      expect(en[key]?.trim()).not.toBe("");
    }
  });

  it("首次隐私说明在中英文中都可读", () => {
    expect(t("zh", "privacyNoticeStart")).toBe("开始使用");
    expect(t("en", "privacyNoticeStart")).toBe("Get started");
    expect(t("zh", "viewPrivacyPolicy")).toBe("查看隐私政策");
    expect(t("en", "viewPrivacyPolicy")).toBe("View privacy policy");
  });
});
