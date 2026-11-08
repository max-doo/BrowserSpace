import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type LocaleMessage = { message: string };
type LocaleMessages = Record<string, LocaleMessage>;
type Manifest = {
  name?: string;
  default_locale?: string;
  description?: string;
  permissions?: string[];
  optional_permissions?: string[];
};

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

const manifest = readJson<Manifest>("apps/extension/manifest.json");
const locales = {
  en: readJson<LocaleMessages>("apps/extension/public/_locales/en/messages.json"),
  zh_CN: readJson<LocaleMessages>(
    "apps/extension/public/_locales/zh_CN/messages.json",
  ),
};

function messageText(key: string, messages: LocaleMessages) {
  return messages[key]?.message || "";
}

describe("manifest 本地化", () => {
  it("默认语言存在，所有 __MSG_ 键都有中英文文案", () => {
    expect(manifest.default_locale).toBe("en");
    const keys = Array.from(
      JSON.stringify(manifest).matchAll(/__MSG_([A-Za-z0-9_]+)__/g),
      (match) => match[1],
    );
    expect(keys.length).toBeGreaterThan(0);
    for (const locale of Object.values(locales)) {
      for (const key of keys) {
        expect(messageText(key, locale).trim()).not.toBe("");
      }
    }
  });

  it("扩展名称与侧栏标题、语言包和隐私政策保持一致", () => {
    const name = "BrowserSpace - Your browser workspace, always by your side";
    expect(manifest.name).toBe(name);
    expect(name.length).toBeLessThanOrEqual(75);
    expect(readFileSync("apps/extension/sidepanel.html", "utf8")).toContain(
      `<title>${name}</title>`,
    );
    expect(
      readFileSync("apps/extension/public/privacy.html", "utf8"),
    ).toContain(name);
    for (const locale of Object.values(locales)) {
      expect(messageText("actionTitle", locale)).toContain(name);
    }
  });

  it("商店摘要不超过 132 个字符", () => {
    for (const locale of Object.values(locales)) {
      const description = messageText("appDescription", locale);
      expect(description.length).toBeGreaterThan(0);
      expect(description.length).toBeLessThanOrEqual(132);
    }
  });

  it("历史搜索保持必需权限，不增加运行时权限请求", () => {
    expect(manifest.permissions).toContain("history");
    expect(manifest.optional_permissions ?? []).not.toContain("history");
  });

  it("内置隐私政策包含 Limited Use 声明", () => {
    const html = readFileSync(
      "apps/extension/public/privacy.html",
      "utf8",
    );
    expect(html).toContain("Limited Use");
    expect(html).toContain("chrome.storage.local");
  });
});
