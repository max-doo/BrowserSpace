import type { AppInfo } from "../../../../packages/contracts/workspace";
export async function native<T = AppInfo>(
  type: string,
  payload: object,
): Promise<T> {
  const requestId = crypto.randomUUID();
  const message = { protocolVersion: 1, requestId, type, payload };
  if (new TextEncoder().encode(JSON.stringify(message)).length > 65536)
    throw new Error("应用配置过大");
  let response;
  try {
    response = await chrome.runtime.sendNativeMessage(
      "dev.workspace.local_host",
      message,
    );
  } catch {
    throw new Error("本地组件未连接，请安装或修复本地组件");
  }
  if (
    !response ||
    response.protocolVersion !== 1 ||
    response.requestId !== requestId ||
    typeof response.ok !== "boolean"
  )
    throw new Error("本地组件版本不兼容");
  if (!response.ok) throw new Error(response.error?.message || "本地操作失败");
  return response.data as T;
}
