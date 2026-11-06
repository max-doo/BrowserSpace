import { useState } from "react";
import { Ellipsis, Eye, EyeOff, File, LayoutGrid, Pencil, Star, StarOff, Plus, Settings, Square, X } from "lucide-react";
import { extension } from "../infra/client";

const icons = {
  plus: Plus,
  settings: Settings,
  more: Ellipsis,
  close: X,
  tab: File,
  stop: Square,
  edit: Pencil,
  pin: Star,
  unpin: StarOff,
  grid: LayoutGrid,
  eyeOff: EyeOff,
  eye: Eye,
} as const;
export type IconName = keyof typeof icons;

export function Icon({ name, size = 15, strokeWidth = 1.8 }: { name: IconName; size?: number; strokeWidth?: number }) {
  const LucideIcon = icons[name];
  return <LucideIcon size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}
export function TabIcon({ src, pageUrl, storedImage, fallbackSrc, revision = 0, dock = false }: { src?: string; pageUrl?: string; storedImage?: string; fallbackSrc?: string; revision?: number; dock?: boolean }) {
  const [failures, setFailures] = useState<{ revision: number; sources: string[] }>({ revision, sources: [] });
  const [loaded, setLoaded] = useState<{ source: string; pageUrl?: string }>();
  const failedSources = failures.revision === revision ? failures.sources : [];
  const fail = (source: string) => setFailures((previous) => ({
    revision, sources: [...(previous.revision === revision ? previous.sources : []), source],
  }));
  let cached: string | undefined;
  if (extension && pageUrl) {
    const url = new URL(chrome.runtime.getURL("/_favicon/"));
    url.searchParams.set("pageUrl", pageUrl);
    url.searchParams.set("size", "32");
    if (revision) url.searchParams.set("v", String(revision));
    cached = url.toString();
  }
  const source = [storedImage, src, cached, fallbackSrc].find((candidate) => candidate && !failedSources.includes(candidate));
  const previous = loaded && sameOrigin(loaded.pageUrl, pageUrl) ? loaded.source : undefined;
  if (dock) return (
    <span className="dock-icon">
      {!previous && (!source || loaded?.source !== source) && <span className={`dock-icon-placeholder${source ? " is-loading" : ""}`}><Icon name="tab" /></span>}
      {previous && previous !== source && <img className="favicon" src={previous} alt="" onError={() => setLoaded(undefined)} />}
      {source && <img className="favicon" src={source} alt="" style={{ visibility: loaded?.source === source ? "visible" : "hidden" }}
        onLoad={() => setLoaded({ source, pageUrl })} onError={() => fail(source)} />}
    </span>
  );
  return source ? (
    <img className="favicon" src={source} alt="" onError={() => fail(source)} />
  ) : (
    <Icon name="tab" />
  );
}
export function sameOrigin(first?: string, second?: string) {
  try {
    return Boolean(first && second && new URL(first).origin === new URL(second).origin);
  } catch {
    return false;
  }
}
