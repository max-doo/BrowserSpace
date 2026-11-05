import { useState } from "react";
import type { AppConfig } from "../../../../packages/contracts/workspace";
import { useI18n } from "../i18n/context";
import { send } from "../infra/client";

export function AppEditor({
  config,
  busy,
  workspaces = [],
  workspaceId,
  save,
  remove,
}: {
  config?: AppConfig;
  busy: boolean;
  workspaces?: { id: string; name: string }[];
  workspaceId?: string;
  save: (config: AppConfig, workspaceId?: string) => Promise<void>;
  remove?: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [template, setTemplate] = useState("custom");
  const [directory, setDirectory] = useState(config?.workingDirectory || "");
  const [picking, setPicking] = useState(false);
  const [checkingPorts, setCheckingPorts] = useState(false);
  const [portErrors, setPortErrors] = useState<Partial<Record<"frontendPort" | "backendPort", number>>>({});
  const [parseError, setParseError] = useState("");
  const initialEnvironment = { ...config?.environment };
  delete initialEnvironment.FRONTEND_PORT;
  delete initialEnvironment.PORT;
  const templates: Record<
    string,
    { executable: string; args: string }
  > = {
    vite: {
      executable: "npm.cmd",
      args: '["run","dev","--","--host","127.0.0.1"]',
    },
    next: {
      executable: "npm.cmd",
      args: '["run","dev","--","--hostname","127.0.0.1"]',
    },
    fastapi: {
      executable: "python.exe",
      args: '["-m","uvicorn","main:app","--host","127.0.0.1"]',
    },
  };
  const selected = templates[template];
  const requiresExecutable = !config && !selected;
  const requiredMark = <span className="danger" aria-hidden="true"> *</span>;
  const executableField = (
    <label>
      <span>{t("appExecutable")}{requiresExecutable && requiredMark}</span>
      <input
        key={template}
        name="executable"
        required
        placeholder="npm.cmd"
        defaultValue={config?.executable || selected?.executable}
      />
    </label>
  );
  const portFields = [
    { name: "frontendPort", label: "appFrontendPort", value: config?.environment?.FRONTEND_PORT },
    { name: "backendPort", label: "appBackendPort", value: config?.environment?.PORT },
  ] as const;
  const portInputs = portFields.map(({ name, label, value }) => (
    <label key={name}>
      {t(label)}
      <input
        name={name}
        type="number"
        min={1}
        max={65535}
        step={1}
        placeholder={t("appPortDefault")}
        defaultValue={value}
        aria-invalid={Boolean(portErrors[name])}
        aria-describedby={portErrors[name] ? `app-${name}-error` : undefined}
        onInput={() => setPortErrors((previous) => ({ ...previous, [name]: undefined }))}
      />
      {portErrors[name] && (
        <span id={`app-${name}-error`} className="danger" role="alert">
          {t("appPortUnavailable", { port: portErrors[name] })}
        </span>
      )}
    </label>
  ));
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || checkingPorts) return;
        const form = e.currentTarget;
        const d = new FormData(form);
        let args: string[];
        let environment: Record<string, string>;
        try {
          const parsed: unknown = JSON.parse(String(d.get("args")).trim() || "[]");
          if (!Array.isArray(parsed) || !parsed.every((arg) => typeof arg === "string")) {
            throw new Error();
          }
          args = parsed;
        } catch {
          setParseError(t("appArgsError"));
          return;
        }
        try {
          const parsed: unknown = JSON.parse(
            String(d.get("environment")).trim() || "{}",
          );
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
              !Object.values(parsed).every((value) => typeof value === "string")) {
            throw new Error();
          }
          environment = parsed as Record<string, string>;
        } catch {
          setParseError(t("appEnvError"));
          return;
        }
        const frontendPort = d.get("frontendPort") ? String(Number(d.get("frontendPort"))) : "";
        const backendPort = d.get("backendPort") ? String(Number(d.get("backendPort"))) : "";
        const ports = [...new Set([frontendPort, backendPort].filter(Boolean).map(Number))];
        setParseError("");
        setPortErrors({});
        if (ports.length > 0) {
          setCheckingPorts(true);
          try {
            const unavailable = await send<number[]>({ type: "NATIVE", method: "APP_CHECK_PORTS", ports });
            if (!form.isConnected) return;
            const errors: typeof portErrors = {};
            let firstInvalid: HTMLInputElement | undefined;
            for (const { name } of portFields) {
              const input = form.elements.namedItem(name) as HTMLInputElement;
              if (input.value !== d.get(name)) return;
              if (unavailable.includes(input.valueAsNumber)) {
                errors[name] = input.valueAsNumber;
                firstInvalid ??= input;
              }
            }
            if (firstInvalid) {
              setPortErrors(errors);
              const options = firstInvalid.closest("details");
              if (options) options.open = true;
              firstInvalid.focus();
              return;
            }
          } catch {
            setParseError(t("appPortCheckFailed"));
            return;
          } finally {
            setCheckingPorts(false);
          }
        }
        if (frontendPort) environment.FRONTEND_PORT = frontendPort;
        else delete environment.FRONTEND_PORT;
        if (backendPort) environment.PORT = backendPort;
        else delete environment.PORT;

        let previewUrl = String(d.get("url")).trim();
        let healthUrl = String(d.get("health")).trim();
        if (frontendPort && frontendPort !== (config?.environment?.FRONTEND_PORT || "")) {
          const address = new URL(previewUrl || "http://127.0.0.1");
          address.port = frontendPort;
          previewUrl = address.toString();
        } else if (!frontendPort && config?.environment?.FRONTEND_PORT && previewUrl === config.previewUrl) {
          previewUrl = "";
        }
        if (backendPort && healthUrl && backendPort !== (config?.environment?.PORT || "")) {
          const address = new URL(healthUrl);
          address.port = backendPort;
          healthUrl = address.toString();
        } else if (!backendPort && config?.environment?.PORT && healthUrl === config.healthUrl) {
          healthUrl = "";
        }
        await save({
          appId: config?.appId || crypto.randomUUID(),
          displayName: String(d.get("name")),
          workingDirectory: String(d.get("directory")),
          executable: String(d.get("executable")),
          arguments: args,
          previewUrl,
          healthUrl,
          startupTimeoutMs: Number(d.get("timeout")) * 1000,
          environment,
          approvedByUser: true,
        }, config ? undefined : String(d.get("workspace") || "") || undefined);
      }}
    >
      <label>
        <span>{t("name")}{requiredMark}</span>
        <input name="name" required defaultValue={config?.displayName} />
      </label>
      <div className="directory-group">
        <label htmlFor="app-directory">{t("appDirectory")}{requiredMark}</label>
        <div className="directory-field">
        <input id="app-directory" name="directory" required placeholder="D:\Projects\my-app" value={directory} onChange={(e) => setDirectory(e.target.value)} />
        <button type="button" disabled={picking} onClick={async () => {
          setPicking(true);
          setParseError("");
          try {
            const result = await send<{ path: string }>({ type: "NATIVE", method: "PICK_DIRECTORY" });
            if (result.path) setDirectory(result.path);
          } catch (e) {
            setParseError((e as Error).message);
          } finally {
            setPicking(false);
          }
        }}>{picking ? t("browsing") : t("browse")}</button>
        </div>
      </div>
      {requiresExecutable && executableField}
      {config && portInputs}
      <details onInvalidCapture={(e) => {
        e.currentTarget.open = true;
      }}>
        <summary>{t("appStartupOptions")}</summary>
        {!config && (
          <label>
            {t("appType")}
            <select
              value={template}
              onChange={(e) => {
                setTemplate(e.target.value);
                setParseError("");
              }}
            >
              <option value="custom">{t("appTypeCustom")}</option>
              <option value="vite">Vite</option>
              <option value="next">Next.js</option>
              <option value="fastapi">FastAPI</option>
            </select>
          </label>
        )}
        {!config && workspaces.length > 0 && (
          <label>
            {t("appWorkspace")}
            <select name="workspace" defaultValue={workspaceId || workspaces[0].id}>
              {workspaces.map((w) => (
                <option value={w.id} key={w.id}>{w.name}</option>
              ))}
            </select>
          </label>
        )}
        {!requiresExecutable && executableField}
        {!config && portInputs}
        <label>
          {t("appArgs")}
          <textarea
            key={template}
            name="args"
            rows={2}
            spellCheck={false}
            placeholder={t("appArgsPlaceholder")}
            defaultValue={config?.arguments?.length
              ? JSON.stringify(config.arguments)
              : selected?.args}
          />
        </label>
        <label>
          {t("appUrl")}
          <input
            name="url"
            type="url"
            placeholder={t("appUrlPlaceholder")}
            defaultValue={config?.previewUrl}
          />
        </label>
        <label>
          {t("appEnv")}
          <textarea
            name="environment"
            rows={3}
            spellCheck={false}
            defaultValue={JSON.stringify(initialEnvironment)}
          />
        </label>
        <label>
          {t("appHealthcheck")}
          <input name="health" type="url" defaultValue={config?.healthUrl} />
        </label>
        <label>
          {t("appTimeout")}
          <input
            name="timeout"
            type="number"
            min={5}
            max={180}
            defaultValue={(config?.startupTimeoutMs || 30000) / 1000}
          />
        </label>
      </details>
      <div className="form-actions">
        {remove && (
          <button
            type="button"
            className="danger"
            disabled={busy || checkingPorts}
            onClick={() => void remove()}
          >
            {t("deleteApp")}
          </button>
        )}
        <button className="primary" disabled={busy || checkingPorts}>
          {t("save")}
        </button>
      </div>
      {parseError && (
        <p className="error" role="alert">
          {parseError}
        </p>
      )}
    </form>
  );
}
