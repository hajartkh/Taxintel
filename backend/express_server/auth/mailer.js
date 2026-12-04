import nodemailer from 'nodemailer';

/** Returns sendMail({ to, subject, text }), using the SMTP_* variables from .env. */
export function createMailer({ SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM }) {
  if (!SMTP_HOST) {
    console.warn('SMTP_HOST is not set: password reset mails will not be sent');
    return async () => {
      throw new Error('SMTP_HOST is not set');
    };
  }
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: SMTP_PORT === '465',
    // Never send the mailbox password over an unencrypted connection.
    ...(SMTP_USER ? { requireTLS: true, auth: { user: SMTP_USER, pass: SMTP_PASS } } : {}),
  });
  return (mail) => transport.sendMail({ from: { name: 'TaxIntel', address: MAIL_FROM || SMTP_USER }, ...mail });
}
