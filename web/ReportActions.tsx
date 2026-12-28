import { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, Share2 } from 'lucide-react';
import { tr } from './ui';
import type { PrintJob } from './pdf';

export function ReportActions({
  job,
  sound,
  secondary,
}: {
  job: PrintJob;
  sound: boolean;
  secondary?: boolean;
}) {
  const tx = tr(job.lang);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [ready, setReady] = useState<{ file: File; url: string } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(
    () => () => {
      if (ready) URL.revokeObjectURL(ready.url);
    },
    [ready],
  );
  async function savePdf() {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try {
      const { createReport, download } = await import('./pdf');
      const data = ready?.file ?? (await createReport(job));
      if (!alive.current) return;
      const filename =
        'vestibular-' +
        (job.source === 'simulation' ? 'simulation' : 'preview') +
        '-' +
        job.lang +
        '.pdf';
      const file = ready?.file ?? new File([data], filename, { type: 'application/pdf' });
      if (!ready) setReady({ file, url: URL.createObjectURL(file) });
      download(file, filename);
      setStatus(tx('PDF ready.', 'PDF đã sẵn sàng.'));
      if (sound) {
        const fx = new Audio('/confirm.wav');
        fx.volume = 0.4;
        void fx.play().catch(() => undefined);
      }
    } catch {
      if (alive.current)
        setStatus(
          tx(
            'Could not create the PDF. Check your connection and try again.',
            'Chưa tạo được PDF. Kiểm tra mạng rồi thử lại.',
          ),
        );
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function share() {
    if (!ready) return;
    try {
      await navigator.share({ files: [ready.file], title: 'Vestibular Screening Aid' });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError'))
        setStatus(
          tx('Save the PDF to share it from your files.', 'Tải PDF để chia sẻ từ thư mục tệp.'),
        );
    }
  }
  return (
    <div className="exports">
      <div className="action-line">
        {ready && (
          <a href={ready.url} target="_blank" rel="noreferrer" className="plain open-pdf">
            <ExternalLink />
            {tx('Open or print', 'Mở hoặc in')}
          </a>
        )}
        {ready && navigator.canShare?.({ files: [ready.file] }) && (
          <button className="secondary" onClick={() => void share()}>
            <Share2 />
            {tx('Share', 'Chia sẻ')}
          </button>
        )}
        <button
          data-testid="pdf"
          className={secondary ? 'secondary' : undefined}
          disabled={busy}
          onClick={() => void savePdf()}
        >
          <Download />
          {busy ? tx('Preparing…', 'Đang tạo…') : tx('Download PDF', 'Tải PDF')}
        </button>
      </div>
      <span role="status">{status}</span>
    </div>
  );
}
