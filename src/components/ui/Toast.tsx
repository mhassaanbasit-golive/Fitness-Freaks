import React, { createContext, useCallback, useContext, useState } from 'react';
import { X } from '@phosphor-icons/react';

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'default' | 'success' | 'danger';
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
}

interface ToastContextValue {
  showToast: (toast: Omit<ToastItem, 'id'> & { durationMs?: number }) => void;
}

const ToastContext = createContext<ToastContextValue>({ showToast: () => undefined });

export function useToast() {
  return useContext(ToastContext);
}

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (item: Omit<ToastItem, 'id'> & { durationMs?: number }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-2), { ...item, id }]);
      const ttl = item.durationMs ?? (item.actionLabel ? 8000 : 4000);
      setTimeout(() => dismiss(id), ttl);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-24 sm:bottom-6 left-1/2 sm:left-auto sm:right-6 -translate-x-1/2 sm:translate-x-0 z-[110] flex flex-col gap-2.5 w-[calc(100vw-32px)] sm:w-[380px] pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5 border backdrop-blur-md transition-all duration-200 ${
              t.tone === 'danger'
                ? 'bg-[#260B08]/95 border-[#FF3B1F]/40 text-white'
                : t.tone === 'success'
                  ? 'bg-[#171A0A]/95 border-[#E6FF3F]/35 text-[#F4F4F0]'
                  : 'bg-[#1A1A1A]/95 border-white/10 text-[#F4F4F0]'
            }`}
          >
            <span className="text-[14px] leading-snug">{t.message}</span>
            <div className="flex items-center gap-2 shrink-0">
              {t.actionLabel && t.onAction ? (
                <button
                  type="button"
                  onClick={async () => {
                    await t.onAction?.();
                    dismiss(t.id);
                  }}
                  className="rounded-full bg-[#E6FF3F] px-3 py-1.5 text-[13px] font-medium text-[#0E0E0E] hover:bg-[#C9E629]"
                >
                  {t.actionLabel}
                </button>
              ) : null}
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismiss(t.id)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-[#A8A8A2] hover:text-white"
              >
                <X weight="light" size={16} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
