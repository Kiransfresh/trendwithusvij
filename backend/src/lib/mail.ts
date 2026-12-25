import nodemailer from 'nodemailer';
import { config } from '../config.js';

const transport = config.SMTP_URL ? nodemailer.createTransport(config.SMTP_URL) : undefined;
export const mailConfigured = !!transport;
export async function sendMail(to: string, subject: string, text: string) {
  await transport?.sendMail({ from: config.MAIL_FROM, to, subject, text });
}
