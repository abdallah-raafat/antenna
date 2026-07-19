import { OWNER_ADMIN_EMAIL } from "./config";
import { PlatformError } from "./database";
import { logger } from "../lib/logger";

export async function sendTransactionalEmail(input: {
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    if (process.env.NODE_ENV === "production") {
      throw new PlatformError(503, "EMAIL_NOT_CONFIGURED", "Email delivery is not configured yet.");
    }
    logger.warn({ to: input.to, subject: input.subject }, "Email delivery skipped in development");
    return false;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: input.subject,
      html: input.html,
      ...(input.replyTo ? { reply_to: input.replyTo } : {}),
    }),
  });
  if (!response.ok) {
    logger.error({ status: response.status, recipient: input.to }, "Transactional email failed");
    throw new PlatformError(502, "EMAIL_DELIVERY_FAILED", "The email could not be delivered. Please try again.");
  }
  return true;
}

export async function notifyOwnerOfSupport(input: {
  reporterName: string;
  replyEmail: string;
  subject: string;
  message: string;
}): Promise<boolean> {
  try {
    return await sendTransactionalEmail({
      to: OWNER_ADMIN_EMAIL,
      subject: `[Spark Squad Support] ${input.subject}`,
      replyTo: input.replyEmail,
      html: `<h2>New support request</h2><p><strong>From:</strong> ${escapeHtml(input.reporterName)} (${escapeHtml(input.replyEmail)})</p><p>${escapeHtml(input.message).replace(/\n/g, "<br>")}</p>`,
    });
  } catch (error) {
    logger.warn({ error }, "Support request stored but owner email notification failed");
    return false;
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[character] ?? character);
}
