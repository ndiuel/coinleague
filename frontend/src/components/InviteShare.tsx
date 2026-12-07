import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Link2, MessageCircle, QrCode, Share2 } from "lucide-react";
import { absoluteUrl } from "../lib/api";
import { copyToClipboard } from "../lib/utils";
import { useToast } from "../lib/toast";
import { Badge, Button, CopyButton } from "./ui";

export function InviteShare({
  code,
  path,
  leagueName,
  compact = false,
}: {
  code: string;
  path?: string;
  leagueName: string;
  compact?: boolean;
}) {
  const toast = useToast();
  const [showQr, setShowQr] = useState(false);
  const joinPath = path || `/join/${code}`;
  const url = absoluteUrl(joinPath);
  const shareText = `Join my CoinLeague competition "${leagueName}". Draft a virtual crypto portfolio and compete for the top spot. Invite code: ${code}`;

  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: `Join ${leagueName} on CoinLeague`, text: shareText, url });
        return;
      } catch {
        /* fall through to copy */
      }
    }
    await copyToClipboard(url);
    toast.success("Invitation link copied.");
  }

  return (
    <div className={compact ? "rounded-2xl border border-line bg-elevated/50 p-3" : "rounded-2xl border border-line bg-surface p-4"}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-muted" />
          <p className="text-xs font-bold">Invitation link</p>
          <Badge tone="neutral">{code}</Badge>
        </div>
        <button
          onClick={() => setShowQr((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted transition hover:text-ink"
        >
          <QrCode className="h-3.5 w-3.5" /> {showQr ? "Hide QR" : "Show QR"}
        </button>
      </div>
      <div className="mt-2.5 flex items-center gap-2">
        <div className="mono min-w-0 flex-1 truncate rounded-lg border border-line bg-surface px-2.5 py-2 text-[11px] text-muted">
          {url}
        </div>
        <CopyButton value={url} label="Copy" />
      </div>
      <div className="mt-2 flex gap-2">
        <Button size="sm" variant="secondary" onClick={share} icon={<Share2 className="h-3.5 w-3.5" />}>
          Share
        </Button>
        <a
          href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(url)}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-elevated px-3 text-xs font-semibold text-ink transition hover:bg-line/40"
        >
          <MessageCircle className="h-3.5 w-3.5" /> Post
        </a>
      </div>
      {showQr ? (
        <div className="mt-3 flex flex-col items-center gap-2 rounded-xl border border-line bg-white p-3">
          <QRCodeSVG value={url} size={compact ? 128 : 164} level="M" bgColor="#ffffff" fgColor="#0b1430" />
          <p className="text-[10px] font-medium text-slate-500">Scan to open the invitation</p>
        </div>
      ) : null}
    </div>
  );
}
