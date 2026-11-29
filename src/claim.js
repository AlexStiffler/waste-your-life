import { drawCertificate, download, toPdf, toPng } from './certificate.js';
import { cleanName } from './receipt.js';
import { certificateEndpoint } from './endpoints.js';

const byId = (id) => document.getElementById(id);

export function setupClaim({ snapshot, refreshLeaderboard }) {
  const form = byId('certificate-form');
  const status = byId('certificate-status');
  const issue = byId('issue');
  const preview = byId('certificate-preview');
  const url = new URL(import.meta.env.BASE_URL, location.origin).href;
  let image;
  let pending;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (issue.disabled) return;
    const name = cleanName(byId('recipient').value);
    if (!name) {
      status.textContent = 'Enter the name you want on the certificate.';
      byId('recipient').focus();
      return;
    }
    pending = pending?.name === name ? pending : { id: crypto.randomUUID(), name, ...snapshot() };
    issue.disabled = true;
    status.textContent = 'Saving your entry and preparing your certificate…';
    let saved = false;
    try {
      const response = await fetch(certificateEndpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pending),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error('Certificate could not be saved.');
      const receipt = await response.json();
      saved = true;
      void refreshLeaderboard();
      const canvas = drawCertificate({ name: receipt.name, receipt, url });
      const png = await toPng(canvas);
      if (image) URL.revokeObjectURL(image.url);
      image = { canvas, png, url: URL.createObjectURL(png) };
      preview.src = image.url;
      preview.hidden = false;
      byId('certificate-actions').hidden = false;
      pending = undefined;
      status.textContent = 'Your name and lifetime time are on the record. Download your certificate below.';
    } catch {
      status.textContent = saved ? 'Your entry was saved. Try again to prepare the download.' :
        'Your certificate could not be confirmed. Try again to save your entry.';
    } finally {
      issue.disabled = false;
    }
  });

  byId('png').addEventListener('click', () => {
    if (image) download(image.png, 'certificate-of-wasted-life.png');
  });
  const pdf = byId('pdf');
  pdf.addEventListener('click', async () => {
    if (!image) return;
    pdf.disabled = true;
    try {
      download(await toPdf(image.canvas), 'certificate-of-wasted-life.pdf');
    } catch {
      status.textContent = 'The PDF could not be prepared. You can still download the PNG.';
    } finally {
      pdf.disabled = false;
    }
  });
}
