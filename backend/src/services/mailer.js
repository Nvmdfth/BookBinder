/**
 * Outgoing email. Optional: without SMTP_HOST, SMTP_FROM and APP_URL the app
 * never offers it, and an administrator hands out links instead.
 *
 * APP_URL is required because a link built from the request's own Host header
 * would let anyone have a genuine reset email sent out pointing at their site.
 */
const nodemailer = require('nodemailer');

const appUrl = () => (process.env.APP_URL || '').trim().replace(/\/+$/, '');

const canSendEmail = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM && /^https?:\/\//.test(appUrl()));

let transport;
function mailer() {
  if (!transport) {
    const port = Number.parseInt(process.env.SMTP_PORT, 10) || 587;
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    });
  }
  return transport;
}

const sendEmail = ({ to, subject, text }) => mailer().sendMail({ from: process.env.SMTP_FROM, to, subject, text });

module.exports = { canSendEmail, sendEmail, appUrl };
