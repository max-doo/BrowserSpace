import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

// 统一浮层菜单：固定定位并自动收进视口内，避免菜单溢出被面板裁切。
export function ContextMenu({ x, y, onClose, children, keyboardTrigger }: {
  x: number;
  y: number;
  onClose: () => void;
  children: ReactNode;
  keyboardTrigger?: HTMLButtonElement;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const margin = 8;
    menu.style.left = `${Math.max(margin, Math.min(x, window.innerWidth - menu.offsetWidth - margin))}px`;
    menu.style.top = `${Math.max(margin, Math.min(y, window.innerHeight - menu.offsetHeight - margin))}px`;
  }, [x, y, children]);
  useLayoutEffect(() => {
    if (keyboardTrigger) ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [keyboardTrigger]);
  useEffect(() => {
    const close = () => onCloseRef.current();
    const inside = (node: EventTarget | null) => Boolean(ref.current?.contains(node as Node));
    const dismiss = (event: PointerEvent) => { if (!inside(event.target)) close(); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close();
      keyboardTrigger?.focus({ preventScroll: true });
      event.preventDefault();
    };
    const closeOutside = (event: Event) => { if (!inside(event.target)) close(); };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", escape);
    document.addEventListener("scroll", closeOutside, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("scroll", closeOutside, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [keyboardTrigger]);
  return (
    <div
      ref={ref}
      role="menu"
      className="menu-content workspace-context-menu"
      onClick={(event) => { if ((event.target as Element).closest("button")) onCloseRef.current(); }}
    >
      {children}
    </div>
  );
}
