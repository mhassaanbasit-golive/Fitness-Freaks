import React, { useMemo, useState } from 'react';
import { Desktop, DeviceMobile, EnvelopeSimple, X } from '@phosphor-icons/react';
import { formatPKDateTime } from '../lib/format';
import { useLenisScroll } from '../motion/LenisProvider';
import { Button } from './ui/Button';

export interface EmailPreviewPayload {
  subject: string;
  toAddress?: string | null;
  memberName?: string | null;
  body: string;
  html?: string | null;
  status?: string | null;
  scheduledAt?: string | null;
  sentAt?: string | null;
}

function escapeHtmlClient(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildFallbackEmailHtml(bodyText: string): string {
  const paragraphs = bodyText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map(
      (line) =>
        `<p style="margin:0 0 14px 0;color:#F4F4F0;font-size:16px;line-height:1.6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">${escapeHtmlClient(line)}</p>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:24px 12px;background-color:#050505;color:#F4F4F0;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background-color:#121212;border:1px solid #242424;border-radius:20px;overflow:hidden;">
    <tr>
      <td style="height:4px;background:linear-gradient(90deg,#FF8A1F 0%,#FF5A1F 55%,#E6FF3F 100%);font-size:0;line-height:0;">&nbsp;</td>
    </tr>
    <tr>
      <td style="padding:28px 24px 18px 24px;">
        <div style="font-size:18px;font-weight:800;letter-spacing:0.06em;color:#F4F4F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;margin-bottom:22px;">FITNESS FREAKS</div>
        ${paragraphs}
      </td>
    </tr>
    <tr>
      <td style="padding:18px 24px 24px 24px;border-top:1px solid #242424;">
        <p style="margin:0;color:#A8A8A2;font-size:13px;line-height:1.5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
          Fitness Freaks, DHA EME Sector, Lahore. Reply to this email and the front desk will read it.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export const EmailPreviewDialog: React.FC<{
  preview: EmailPreviewPayload | null;
  onClose: () => void;
}> = ({ preview, onClose }) => {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const { stop, start } = useLenisScroll();

  React.useEffect(() => {
    if (!preview) return;
    stop();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      start();
      window.removeEventListener('keydown', onKey);
    };
  }, [preview, onClose, stop, start]);

  const srcDoc = useMemo(() => {
    if (!preview) return '';
    return preview.html?.trim() ? preview.html : buildFallbackEmailHtml(preview.body);
  }, [preview]);

  if (!preview) return null;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center p-0 sm:p-4 ff-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Email preview"
    >
      <div onClick={onClose} className="fixed inset-0 bg-black/75 backdrop-blur-sm" />
      <div
        data-lenis-prevent
        className="ff-modal-panel relative z-10 w-full max-w-[740px] max-h-[92dvh] rounded-t-[28px] sm:rounded-[28px] bg-[#121212] border border-white/15 flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 px-5 sm:px-6 pt-5 pb-4 border-b border-white/[0.08]">
          <div className="min-w-0 flex items-center gap-3">
            <div className="h-10 w-10 rounded-full bg-[#E6FF3F]/15 text-[#E6FF3F] flex items-center justify-center shrink-0">
              <EnvelopeSimple weight="light" size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-[18px] sm:text-[20px] font-bold text-[#F4F4F0] truncate">
                Email preview
              </h3>
              <p className="text-[13px] text-[#A8A8A2] truncate">
                Exact look members receive in Gmail
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:inline-flex items-center rounded-full bg-[#1A1A1A] p-1 border border-white/10">
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  viewport === 'desktop' ? 'bg-[#E6FF3F] text-[#0E0E0E]' : 'text-[#A8A8A2] hover:text-[#F4F4F0]'
                }`}
              >
                <Desktop size={15} weight="light" />
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setViewport('mobile')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  viewport === 'mobile' ? 'bg-[#E6FF3F] text-[#0E0E0E]' : 'text-[#A8A8A2] hover:text-[#F4F4F0]'
                }`}
              >
                <DeviceMobile size={15} weight="light" />
                Phone
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close email preview"
              className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#A8A8A2] hover:text-[#F4F4F0] hover:bg-white/10 transition-colors"
            >
              <X weight="light" size={20} />
            </button>
          </div>
        </div>

        {/* Metadata strip */}
        <div className="px-5 sm:px-6 py-3.5 bg-[#161615] border-b border-white/[0.08] space-y-1.5 text-[13px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#A8A8A2] truncate">
              From: <strong className="font-medium text-[#F4F4F0]">Fitness Freaks &lt;fitnessfreakspak@gmail.com&gt;</strong>
            </span>
            {preview.status ? (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[12px] ${
                  preview.status === 'sent'
                    ? 'bg-[#E6FF3F]/15 text-[#E6FF3F]'
                    : preview.status === 'failed'
                      ? 'bg-[#260B08] text-[#FF3B1F]'
                      : 'bg-white/10 text-[#F4F4F0]'
                }`}
              >
                <span className="capitalize">{preview.status}</span>
                {preview.status === 'queued' && preview.scheduledAt
                  ? ` · ${formatPKDateTime(preview.scheduledAt)}`
                  : preview.sentAt
                    ? ` · ${formatPKDateTime(preview.sentAt)}`
                    : ''}
              </span>
            ) : null}
          </div>
          {preview.toAddress || preview.memberName ? (
            <div className="text-[#A8A8A2] truncate">
              To:{' '}
              <span className="text-[#F4F4F0]">
                {preview.memberName ? `${preview.memberName} ` : ''}
                {preview.toAddress ? `<${preview.toAddress}>` : ''}
              </span>
            </div>
          ) : null}
          <div className="text-[#A8A8A2] truncate">
            Subject: <strong className="font-medium text-[#F4F4F0]">{preview.subject}</strong>
          </div>
        </div>

        {/* Rendered HTML frame */}
        <div className="flex-1 overflow-y-auto bg-[#080808] p-3 sm:p-5 flex justify-center">
          <div
            className={`w-full transition-[max-width] duration-300 ease-out rounded-[20px] overflow-hidden border border-white/10 bg-[#050505] ${
              viewport === 'mobile' ? 'max-w-[360px]' : 'max-w-full'
            }`}
          >
            <iframe
              title="Rendered email preview"
              sandbox=""
              srcDoc={srcDoc}
              className="w-full h-[420px] sm:h-[460px] border-0 bg-[#050505]"
            />
          </div>
        </div>

        <div className="px-5 sm:px-6 py-3.5 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3 bg-[#121212]">
          <p className="text-[12px] sm:text-[13px] text-[#A8A8A2]">
            Automatic sending connects once a 16-letter Gmail App Password is added in Settings.
          </p>
          <Button variant="primary" size="sm" onClick={onClose}>
            Close preview
          </Button>
        </div>
      </div>
    </div>
  );
};
