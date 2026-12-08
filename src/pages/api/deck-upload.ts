import type { APIRoute } from 'astro';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { del } from '@vercel/blob';

// On-demand route: everything else on the site stays static.
export const prerender = false;

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Issues one-off upload tokens for pitch decks (browser → Vercel Blob directly,
 * so files bigger than the 4.5 MB function body limit work), and checks every
 * finished upload really is a PDF — a renamed .exe/.docm is deleted at once.
 * Needs BLOB_READ_WRITE_TOKEN, which Vercel adds when a Blob store is connected.
 */
export const POST: APIRoute = async ({ request }) => {
  if (!import.meta.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_READ_WRITE_TOKEN) {
    return json({ error: 'File upload is not configured.' }, 503);
  }
  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return json({ error: 'Bad request.' }, 400);
  }

  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!/^decks\/[\w.-]{1,120}\.pdf$/i.test(pathname)) throw new Error('Only PDF files are accepted.');
        return {
          allowedContentTypes: ['application/pdf'],
          maximumSizeInBytes: MAX_BYTES,
          addRandomSuffix: true,
        };
      },
      onUploadCompleted: async ({ blob }) => {
        // Content-type is client-declared; verify the actual bytes.
        const res = await fetch(blob.url, { headers: { Range: 'bytes=0-4' } });
        const head = new Uint8Array(await res.arrayBuffer()).slice(0, 5);
        const isPdf = String.fromCharCode(...head) === '%PDF-';
        if (!isPdf) await del(blob.url);
      },
    });
    return json(result, 200);
  } catch (err) {
    return json({ error: (err as Error).message }, 400);
  }
};

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
