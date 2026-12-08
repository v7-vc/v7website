/**
 * Contact form submission.
 *
 * Two paths, selected by `data-provider` (see src/config/form.ts):
 *
 *  - `web3forms` — normal CORS request; the JSON response is inspected, so
 *    "sent" means the provider accepted the enquiry. This replaces the old
 *    `mode: 'no-cors'` behaviour, which could never confirm delivery: the
 *    browser hides the response, so a rejected payload looked exactly like
 *    success and leads were silently lost.
 *
 *  - `legacy` — the current production path (Zapier catch hook). Zapier sends
 *    no CORS headers, so the request must stay `no-cors` and success is
 *    reported optimistically. Kept byte-for-byte compatible with today's
 *    behaviour so that deploying this file cannot regress a working form.
 *
 * Without JS both paths still POST natively to the same endpoint.
 */

async function looksLikePdf(file: File) {
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  return String.fromCharCode(...head) === '%PDF-';
}

async function uploadDeck(file: File): Promise<string> {
  // loaded only when someone actually attaches a deck
  const { upload } = await import('@vercel/blob/client');
  const safe = file.name.replace(/\.pdf$/i, '').replace(/[^\w.-]+/g, '-').slice(0, 80) || 'deck';
  const blob = await upload(`decks/${safe}.pdf`, file, {
    access: 'public',
    contentType: 'application/pdf',
    handleUploadUrl: '/api/deck-upload',
  });
  return blob.url;
}

type StatusKind = 'pending' | 'ok' | 'error';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const SENT_MESSAGE = 'Thanks — we’ll be in touch soon.';

function setStatus(el: HTMLElement | null, kind: StatusKind, text: string) {
  if (!el) return;
  el.textContent = text;
  el.dataset.state = kind;
}

async function submitForm(form: HTMLFormElement) {
  const status = form.querySelector<HTMLElement>('[data-form-status]');
  const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  // dual-label buttons (.btnswap) keep "Sending…" on the resting label only
  const label = btn?.querySelector('.btnswap__rest') ?? btn?.querySelector('span') ?? btn;
  const fileInput = form.querySelector<HTMLInputElement>('input[type="file"]');
  const fileName = form.querySelector<HTMLElement>('[data-file-name]');
  const legacy = form.dataset.provider !== 'web3forms';

  // native validation first — don't send half-filled leads
  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }

  const data = new FormData(form);

  // honeypot: real users never fill this
  if ((data.get('botcheck') as string)?.length) return;
  data.delete('botcheck');

  const upload = fileInput?.files?.[0];
  // The file itself never goes to the form provider: it is uploaded to our own
  // storage first and only its link travels in the enquiry.
  data.delete('presentation');
  if (upload) {
    if (upload.size > MAX_UPLOAD_BYTES) {
      setStatus(status, 'error', 'That file is over 10 MB — please send a link instead.');
      return;
    }
    if (!(await looksLikePdf(upload))) {
      setStatus(status, 'error', 'Only PDF files are accepted — please send a link for other formats.');
      return;
    }
  }

  if (!legacy) {
    // give the notification a useful subject line
    const name = ((data.get('name') as string) || '').trim();
    data.set('subject', name ? `v7.vc — new enquiry from ${name}` : 'v7.vc — new enquiry');
    if (name) data.set('from_name', name);
  }

  const original = label?.textContent ?? 'Submit';
  form.dataset.sending = 'true';
  if (btn) btn.disabled = true;
  if (label) label.textContent = 'Sending…';
  setStatus(status, 'pending', '');

  const done = () => {
    form.reset();
    if (fileName) fileName.textContent = '';
    setStatus(status, 'ok', SENT_MESSAGE);
  };

  try {
    if (upload && !legacy) {
      if (label) label.textContent = 'Uploading…';
      try {
        data.set('deck_file', await uploadDeck(upload));
      } catch (err) {
        // never lose the enquiry because of the attachment
        data.set('deck_file', `upload failed (${upload.name})`);
        console.error('[forms] Deck upload failed:', err);
      }
      if (label) label.textContent = 'Sending…';
    }

    if (legacy) {
      // No delivery provider configured (PUBLIC_WEB3FORMS_KEY unset). The old
      // Zapier hook never delivered anything, so never pretend it worked.
      setStatus(status, 'error', 'The form is temporarily unavailable. Please email hello@v7.vc.');
      console.error('[forms] No form provider configured (PUBLIC_WEB3FORMS_KEY is empty).');
      return;
    }

    const res = await fetch(form.action, {
      method: 'POST',
      body: data,
      headers: { Accept: 'application/json' },
    });
    const payload = await res.json().catch(() => null);

    if (res.ok && payload?.success) {
      done();
    } else {
      // surface the real reason instead of a blanket "something went wrong"
      const reason = payload?.message || `${res.status} ${res.statusText}`;
      setStatus(status, 'error', `Could not send (${reason}). Please email hello@v7.vc.`);
      console.error('[forms] Submission rejected:', reason);
    }
  } catch (err) {
    setStatus(status, 'error', 'Something went wrong — please email hello@v7.vc.');
    console.error('[forms] Submission failed:', err);
  } finally {
    delete form.dataset.sending;
    if (btn) btn.disabled = false;
    if (label) label.textContent = original;
    // a sent form has just been reset, so let the gate disable the button again
    form.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

/**
 * Keeps the submit button inactive until the form's required fields are valid.
 * Opt-in per form via `data-validate-gate`, so adding it to one form can't
 * silently change the look of the others.
 *
 * Native validity is the source of truth (required + `type="email"` format),
 * so the rules live in the markup rather than being duplicated here.
 */
function initValidityGate(form: HTMLFormElement) {
  if (!form.hasAttribute('data-validate-gate')) return;
  const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (!btn) return;

  const sync = () => {
    // never fight the "Sending…" state — that disable is owned by submitForm()
    if (form.dataset.sending === 'true') return;
    btn.disabled = !form.checkValidity();
  };

  form.addEventListener('input', sync);
  form.addEventListener('change', sync);
  sync();
}

export function initForms() {
  document.querySelectorAll<HTMLFormElement>('form[data-contact-form]').forEach((form) => {
    if (form.dataset.formBound) return;
    form.dataset.formBound = 'true';

    const fileInput = form.querySelector<HTMLInputElement>('input[type="file"]');
    const fileName = form.querySelector<HTMLElement>('[data-file-name]');
    if (fileInput && fileName) {
      fileInput.addEventListener('change', () => {
        fileName.textContent = fileInput.files?.[0]?.name ?? '';
      });
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void submitForm(form);
    });

    initValidityGate(form);
  });
}

initForms();
