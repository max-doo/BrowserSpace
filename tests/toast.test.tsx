import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Toast } from "../apps/extension/src/sidepanel/Toast";

describe("Toast 组件", () => {
  it("正确渲染脱离文档流的浮动结构、操作按钮与关闭叉号按钮", () => {
    const html = renderToStaticMarkup(
      <Toast
        toast={{
          id: "test-1",
          message: "已取消收藏并删除书签",
          actionLabel: "撤销",
          onAction: () => {},
        }}
        onClose={() => {}}
      />,
    );

    expect(html).toContain('class="toast-container"');
    expect(html).toContain('role="status"');
    expect(html).toContain("已取消收藏并删除书签");
    expect(html).toContain('class="toast-action"');
    expect(html).toContain("撤销");
    expect(html).toContain('class="toast-close"');
    expect(html).toContain('aria-label="关闭"');
  });

  it("无操作时仅渲染信息文本和关闭按钮", () => {
    const html = renderToStaticMarkup(
      <Toast
        toast={{
          id: "test-2",
          message: "已恢复收藏",
        }}
        onClose={() => {}}
      />,
    );

    expect(html).toContain("已恢复收藏");
    expect(html).not.toContain('class="toast-action"');
    expect(html).toContain('class="toast-close"');
  });
});
