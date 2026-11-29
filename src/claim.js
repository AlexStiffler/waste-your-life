import { createClient } from '@supabase/supabase-js';
import { canonical, config, rpc } from './api.js';
import { formatDuration } from './timer.js';
import { cleanName, validReceipt } from './receipt.js';

const byId = (id) => document.getElementById(id);
const authStorageKey = 'wyl-auth';
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function setupClaim({ sync, journal, tab, persist, eligible, returning, refreshLeaderboard }) {
  const status = byId('certificate-status');
  const google = byId('google');
  const form = byId('certificate-form');
  const name = byId('recipient');
  const issue = byId('issue');
  const signout = byId('signout');
  const preview = byId('certificate-preview');
  const base = new URL(import.meta.env.BASE_URL, location.origin);
  const callback = new URL(base);
  callback.searchParams.set('certificate', '1');
  let session = null;
  let recipient = '';
  let image = null;
  let objectUrl = '';
  let render;

  const { auth } = createClient(config.url, config.key, {
    auth: { flowType: 'pkce', detectSessionInUrl: true, storageKey: authStorageKey },
  });

  function showUser(next) {
    session = next?.user?.app_metadata?.provider === 'google' ? next : null;
    recipient = cleanName(session?.user?.user_metadata?.full_name || session?.user?.user_metadata?.name);
    google.hidden = Boolean(session);
    signout.hidden = !session;
    form.hidden = !session || Boolean(image);
    byId('name-label').hidden = Boolean(recipient);
    name.required = !recipient;
    byId('rank-controls').hidden = !session;
    if (recipient) name.value = '';
  }

  function resetPreview() {
    image = null;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = '';
    preview.removeAttribute('src');
    preview.hidden = true;
    byId('certificate-actions').hidden = true;
    byId('copy-fallback').hidden = true;
    name.value = '';
    byId('rank-publish').hidden = true;
    byId('rank-alias').value = '';
    byId('rank-status').textContent = '';
  }

  const query = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.slice(1));
  const callbackError = query.get('error') ?? fragment.get('error');
  const login = await auth.getSession();
  showUser(login.data.session);
  if (returning) {
    tab.remove('oauth');
    history.replaceState(history.state, '', base.pathname);
  }
  status.textContent = session ? 'Your eligible, server-validated session time will be printed on the certificate.' :
    callbackError === 'access_denied' ? 'Sign-in was cancelled. You can try again.' :
      callbackError || login.error || returning ? 'Sign-in could not be completed. Try signing in again.' :
        'Sign in with Google to put your name on it.';
  auth.onAuthStateChange((event, next) => {
    if (event === 'SIGNED_OUT') resetPreview();
    if (event !== 'INITIAL_SESSION') showUser(next);
  });

  google.addEventListener('click', async () => {
    if (!tab.set('oauth', true)) {
      status.textContent = 'Google sign-in needs browser storage to preserve your timer through the redirect.';
      return;
    }
    google.disabled = true;
    status.textContent = 'Opening Google sign-in…';
    persist();
    try {
      const health = await fetch(config.url + '/auth/v1/health', {
        headers: { apikey: config.key },
        signal: AbortSignal.timeout(6000),
      });
      if (!health.ok) throw new Error('Sign-in unavailable.');
      const attempt = await auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: callback.href, skipBrowserRedirect: true },
      });
      if (attempt.error || !attempt.data.url) throw new Error('Sign-in unavailable.');
      const destination = new URL(attempt.data.url);
      if (destination.origin !== config.url || destination.pathname !== '/auth/v1/authorize') throw new Error('Unexpected sign-in URL.');
      await sync.sync({ urgent: true });
      persist();
      location.assign(destination.href);
    } catch {
      tab.remove('oauth');
      status.textContent = 'Google sign-in is temporarily unavailable. You can try again.';
    } finally {
      google.disabled = false;
    }
  });

  signout.addEventListener('click', async () => {
    signout.disabled = true;
    try {
      const result = await auth.signOut({ scope: 'local' });
      if (result.error) throw result.error;
      resetPreview();
      showUser(null);
      status.textContent = 'Signed out. Your timer is still running.';
    } catch {
      status.textContent = 'Sign-out did not finish. Try again.';
    } finally {
      signout.disabled = false;
    }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void issueCertificate();
  });

  async function issueCertificate(automatic = false) {
    if (issue.disabled || image || !session) return;
    if (automatic && !eligible()) {
      for (let attempt = 0; attempt < 8 && !eligible() && !document.hidden; attempt += 1) await pause(250);
    }
    if (issue.disabled || image || !session) return;
    if (!eligible()) {
      status.textContent = 'Use the tab that is currently timing your session to claim its certificate.';
      return;
    }
    const displayName = recipient || cleanName(name.value);
    if (!displayName) {
      status.textContent = 'Enter the name you want printed on the certificate.';
      name.focus();
      return;
    }
    issue.disabled = true;
    status.textContent = 'Validating your session time…';
    try {
      const { data, error } = await auth.getSession();
      if (error || !data.session) {
        showUser(null);
        status.textContent = 'Your sign-in expired. Sign in again to claim your certificate.';
        return;
      }
      let flushed = await sync.sync({ urgent: true });
      journal.issueKey ??= crypto.randomUUID();
      persist();
      const getReceipt = () => rpc('wyl_issue', { ...sync.credentials(), p_request: journal.issueKey }, {
        token: data.session.access_token,
      });
      let receipt = await getReceipt();
      if (automatic && receipt.code === 'too_soon' && eligible()) {
        await pause(1200);
        if (!eligible() || session?.user.id !== data.session.user.id) return;
        flushed = await sync.sync({ urgent: true });
        receipt = await getReceipt();
      }
      if (receipt.code !== 'ok' || !validReceipt(receipt)) {
        status.textContent = {
          too_soon: 'There is no validated time yet. Try again in a few seconds.',
          paused: 'Certificate issuance is temporarily paused.',
          rate_limited: 'Wait a minute between certificate claims.',
          unauthenticated: 'Sign in with Google again to claim a certificate.',
        }[receipt.code] ?? 'This session could not be validated yet. Try again after global sync resumes.';
        return;
      }
      render ??= await import('./certificate.js');
      const canvas = render.drawCertificate({ name: displayName, receipt, url: canonical });
      const png = await render.toPng(canvas);
      // A sign-out may have completed while the receipt or image was rendering.
      if (session?.user.id !== data.session.user.id) return;
      resetPreview();
      image = { canvas, png, receipt };
      journal.issueKey = null;
      persist();
      objectUrl = URL.createObjectURL(png);
      preview.alt = 'Preview of your personalised Certificate of Wasted Life for ' + displayName + '. Validated time ' + formatDuration(receipt.seconds) + '.';
      preview.src = objectUrl;
      preview.hidden = false;
      form.hidden = true;
      byId('certificate-actions').hidden = false;
      byId('rank-publish').hidden = false;
      try {
        byId('share').hidden = !navigator.canShare?.({ files: [shareFile()] });
      } catch { byId('share').hidden = true; }
      status.textContent = flushed ? 'Issued with server-validated time. The Department is thoroughly unimpressed.' :
        'Issued with the latest server-validated time. Pending time was unavailable.';
    } catch (error) {
      status.textContent = [401, 403].includes(error.status)
        ? 'Your sign-in expired. Sign in again to claim your certificate.'
        : 'The certificate could not be prepared. Try again when the service is available.';
      if ([401, 403].includes(error.status)) showUser(null);
    } finally {
      issue.disabled = false;
    }
  }

  const rankForm = byId('rank-publish');
  const rankButton = byId('rank-submit');
  const rankRemove = byId('rank-remove');
  const rankStatus = byId('rank-status');

  async function updateRanking(publish) {
    if (!session || rankButton.disabled || rankRemove.disabled || (publish && !image)) return;
    const alias = cleanName(byId('rank-alias').value);
    if (publish && (Array.from(alias).length < 2 || Array.from(alias).length > 40 || alias.includes('@'))) {
      rankStatus.textContent = 'Use a public name of 2–40 characters without an email address.';
      return;
    }
    rankButton.disabled = rankRemove.disabled = true;
    rankStatus.textContent = publish ? 'Publishing your entry…' : 'Removing your entry…';
    try {
      const { data, error } = await auth.getSession();
      if (error || !data.session) throw new Error('Session expired.');
      const result = await rpc(publish ? 'wyl_rank_publish' : 'wyl_rank_remove',
        publish ? { p_certificate: image.receipt.id, p_name: alias } : {},
        { token: data.session.access_token });
      if (result.code !== 'ok') throw new Error('Ranking update rejected.');
      rankStatus.textContent = publish
        ? 'Entry saved. The board shows the 10 longest sessions.'
        : 'Your entry has been removed from the public leaderboard.';
      await refreshLeaderboard();
    } catch {
      rankStatus.textContent = 'The leaderboard could not be updated. Try again.';
    } finally {
      rankButton.disabled = rankRemove.disabled = false;
    }
  }

  rankForm.addEventListener('submit', (event) => { event.preventDefault(); void updateRanking(true); });
  rankRemove.addEventListener('click', () => void updateRanking(false));

  if (recipient && !callbackError) void issueCertificate(true);

  function shareFile() {
    return new File([image.png], 'certificate-of-wasted-life.png', { type: 'image/png' });
  }

  byId('png').addEventListener('click', () => {
    if (image) render.download(image.png, 'certificate-of-wasted-life.png');
  });
  byId('pdf').addEventListener('click', async (event) => {
    if (!image) return;
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const pdf = await render.toPdf(image.canvas);
      render.download(pdf, 'certificate-of-wasted-life.pdf');
    } catch {
      status.textContent = 'The PDF could not be prepared. You can still download the PNG.';
    } finally { button.disabled = false; }
  });
  byId('share').addEventListener('click', async () => {
    if (!image) return;
    try {
      await navigator.share({ title: 'Certificate of Wasted Life', files: [shareFile()] });
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = 'Sharing is unavailable here. Download the image to share it.';
    }
  });
  byId('copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(canonical);
      status.textContent = 'Website link copied.';
    } catch {
      const link = byId('share-url');
      byId('copy-fallback').hidden = false;
      link.value = canonical;
      link.focus();
      link.select();
      status.textContent = 'The website link is ready to copy.';
    }
  });
}
