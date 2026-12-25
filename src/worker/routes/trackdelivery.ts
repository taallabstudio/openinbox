// TrackDelivery sends through the same configured provider chain as the TAAL LAB mailbox.
import { Hono } from 'hono';
import type { AppBindings } from '../types';
import type { SessionUser } from '../types';
import { first, run } from '../db/db';
import { saveDraft, sendDraft } from '../services/send';
import { isValidAddress } from '../mail/address';

export const trackdelivery = new Hono<AppBindings>();

function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aa = encoder.encode(a);
  const bb = encoder.encode(b);
  let diff = aa.length ^ bb.length;
  const length = Math.max(aa.length, bb.length);
  for (let i = 0; i < length; i++) diff |= (aa[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

trackdelivery.post('/send', async (c) => {
  const secret = c.env.TRACKDELIVERY_API_TOKEN;
  const supplied = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!secret) return c.json({ sent: false, error: 'TrackDelivery sending is not configured.' }, 503);
  if (!supplied || !constantTimeEqual(secret, supplied)) {
    return c.json({ sent: false, error: 'Unauthorized.' }, 401);
  }

  const input = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  if (!input) return c.json({ sent: false, error: 'Invalid JSON body.' }, 400);
  const to = String(input.to ?? '').trim().toLowerCase();
  const subject = String(input.subject ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 900);
  const html = String(input.html ?? '');
  const text = String(input.text ?? '');
  const idempotencyKey = String(c.req.header('idempotency-key') ?? input.idempotencyKey ?? '').trim().slice(0, 180);

  if (!isValidAddress(to)) return c.json({ sent: false, error: 'A valid recipient address is required.' }, 400);
  if (!subject || (!html && !text) || html.length > 150_000 || text.length > 80_000) {
    return c.json({ sent: false, error: 'The subject and message body are required; message is too large.' }, 400);
  }
  if (!idempotencyKey) return c.json({ sent: false, error: 'An idempotency key is required.' }, 400);

  const now = Date.now();
  const inserted = await run(
    c.env.DB,
    "INSERT OR IGNORE INTO trackdelivery_sends (idempotency_key, status, created_at, updated_at) VALUES (?, 'processing', ?, ?)",
    idempotencyKey,
    now,
    now,
  );
  if (!inserted.meta.changes) {
    const prior = await first<{ status: string; message_id: number | null }>(
      c.env.DB,
      'SELECT status, message_id FROM trackdelivery_sends WHERE idempotency_key = ?',
      idempotencyKey,
    );
    if (prior?.status === 'sent') return c.json({ sent: true, duplicate: true, messageId: prior.message_id });
    if (prior?.status === 'processing') return c.json({ sent: false, error: 'This transfer notification is already being processed.' }, 409);
    const claimed = await run(
      c.env.DB,
      "UPDATE trackdelivery_sends SET status = 'processing', error = NULL, updated_at = ? WHERE idempotency_key = ? AND status = 'failed'",
      now,
      idempotencyKey,
    );
    if (!claimed.meta.changes) return c.json({ sent: false, error: 'This transfer notification has already been claimed.' }, 409);
  }

  let draftId: number | null = null;
  try {
    const mailbox = await first<{
      mailbox_id: number;
      address: string;
      user_id: number;
      email: string;
      name: string;
      role: SessionUser['role'];
      must_change_password: number;
      totp_enabled: number;
      preferences: string;
    }>(
      c.env.DB,
      `SELECT a.mailbox_id, a.address, u.id AS user_id, u.email, u.name, u.role,
              u.must_change_password, u.totp_enabled, u.preferences
       FROM addresses a
       JOIN mailbox_members mm ON mm.mailbox_id = a.mailbox_id AND mm.can_send = 1
       JOIN users u ON u.id = mm.user_id AND u.status = 'active'
       WHERE lower(a.address) = 'contact@taallab.in'
       ORDER BY CASE u.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.id
       LIMIT 1`,
    );
    if (!mailbox) throw new Error('The contact@taallab.in mailbox is not configured with an active sender.');

    const user: SessionUser = {
      id: mailbox.user_id,
      email: mailbox.email,
      name: mailbox.name,
      role: mailbox.role,
      mustChangePassword: Boolean(mailbox.must_change_password),
      totpEnabled: Boolean(mailbox.totp_enabled),
      preferences: (() => { try { return JSON.parse(mailbox.preferences || '{}'); } catch { return {}; } })(),
    };
    const draft = await saveDraft(c.env, user, {
      mailboxId: mailbox.mailbox_id,
      from: mailbox.address,
      to: [{ name: '', address: to }],
      cc: [],
      bcc: [],
      subject,
      html,
      text,
    });
    draftId = draft.id;
    const sent = await sendDraft(c.env, user, draft.id);
    if (sent.status !== 'sent') {
      await run(
        c.env.DB,
        "UPDATE trackdelivery_sends SET status = 'failed', message_id = ?, error = ?, updated_at = ? WHERE idempotency_key = ?",
        draft.id,
        sent.error ?? sent.status,
        Date.now(),
        idempotencyKey,
      );
      return c.json({ sent: false, error: sent.error ?? 'The mail provider did not send the message.' }, 502);
    }
    await run(
      c.env.DB,
      "UPDATE trackdelivery_sends SET status = 'sent', message_id = ?, error = NULL, updated_at = ? WHERE idempotency_key = ?",
      draft.id,
      Date.now(),
      idempotencyKey,
    );
    return c.json({ sent: true, messageId: draft.id });
  } catch (error) {
    await run(
      c.env.DB,
      "UPDATE trackdelivery_sends SET status = 'failed', message_id = ?, error = ?, updated_at = ? WHERE idempotency_key = ?",
      draftId,
      error instanceof Error ? error.message.slice(0, 500) : 'Unknown sending error',
      Date.now(),
      idempotencyKey,
    ).catch(() => undefined);
    return c.json({ sent: false, error: error instanceof Error ? error.message : 'The notification could not be sent.' }, 502);
  }
});
