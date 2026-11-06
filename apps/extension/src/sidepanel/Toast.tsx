import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "../i18n/context";

export interface ToastData {
  id: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
  duration?: number;
}

export function Toast({ toast, onClose }: { toast: ToastData; onClose: () => void }) {
  const { t } = useI18n();
  const [isLeaving, setIsLeaving] = useState(false);
  const duration = toast.duration ?? 5000;
  const remainingRef = useRef(duration);
  const startRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const handleClose = useCallback(() => {
    setIsLeaving(true);
    setTimeout(() => {
      onCloseRef.current();
    }, 200);
  }, []);

  const pauseTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startRef.current));
    }
  }, []);

  const startTimer = useCallback(() => {
    startRef.current = Date.now();
    timerRef.current = setTimeout(() => {
      handleClose();
    }, remainingRef.current);
  }, [handleClose]);

  useEffect(() => {
    remainingRef.current = duration;
    startRef.current = Date.now();
    const timeout = setTimeout(() => {
      handleClose();
    }, remainingRef.current);
    timerRef.current = timeout;
    return () => {
      clearTimeout(timeout);
    };
  }, [duration, handleClose]);

  return (
    <div className="toast-container" role="status" aria-live="polite">
      <div
        className={`toast${isLeaving ? " toast-leave" : ""}`}
        onMouseEnter={pauseTimer}
        onMouseLeave={startTimer}
      >
        <span className="toast-message">{toast.message}</span>
        <div className="toast-actions">
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              className="toast-action"
              onClick={async () => {
                handleClose();
                await toast.onAction?.();
              }}
            >
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            className="toast-close"
            aria-label={t("close")}
            title={t("close")}
            onClick={handleClose}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
