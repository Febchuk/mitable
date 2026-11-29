import { getSchoolBranding } from "@/lib/branding/school";

/**
 * Minimal Resend wrapper. Direct fetch — no SDK dependency.
 *
 * From address resolves in this order:
 *   1. RESEND_FROM env var (set this to "Mitable <noreply@mitable.ai>" once
 *      mitable.ai is verified in Resend)
 *   2. Resend's onboarding sender (`onboarding@resend.dev`) — works without
 *      domain verification but only delivers to the email address on your
 *      Resend account. Useful for local dev.
 */

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const FROM = process.env.RESEND_FROM?.trim() || "Mitable <noreply@mitable.ai>";

export async function sendFamilyEmailBatch(input: {
  addresses: string[];
  subject: string;
  text: string;
  idempotencyKey: string;
}): Promise<"accepted" | "stubbed" | "unconfigured" | "rejected" | "unknown"> {
  if (process.env.NODE_ENV !== "production" && process.env.FAMILY_EMAIL_TRANSPORT === "stub") {
    return "stubbed";
  }
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return "unconfigured";

  try {
    const response = await fetch(`${RESEND_ENDPOINT}/batch`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
        "x-batch-validation": "strict",
      },
      body: JSON.stringify(
        input.addresses.map((address) => ({
          from: FROM,
          to: [address],
          subject: input.subject,
          text: input.text,
        }))
      ),
      signal: AbortSignal.timeout(10_000),
    });
    if ([400, 401, 403, 422].includes(response.status)) return "rejected";
    if (!response.ok) return "unknown";
    const { data } = (await response.json()) as { data?: { id?: string }[] };
    return Array.isArray(data) &&
      data.length === input.addresses.length &&
      data.every((email) => email?.id)
      ? "accepted"
      : "unknown";
  } catch {
    return "unknown";
  }
}

export interface SendInviteInput {
  to: string;
  inviteUrl: string;
  schoolName: string;
  inviterName: string;
}

export interface SendResult {
  id: string;
}

export async function sendTeacherInviteEmail(input: SendInviteInput): Promise<SendResult> {
  return sendInviteEmail({
    ...input,
    subject: `${input.inviterName} invited you to ${input.schoolName} on Mitable`,
    eyebrow: "An invitation to teach",
    heading: `${input.inviterName} invited you to ${input.schoolName}`,
    body: "Mitable is a calm place to keep notes, track each child's progress, and turn it into thoughtful reports for parents. Set up your account to join the classroom.",
  });
}

/** Send a parent-facing invitation to create a Mitable account. */
export async function sendGuardianInviteEmail(input: SendInviteInput): Promise<SendResult> {
  return sendInviteEmail({
    ...input,
    subject: `${input.inviterName} invited you to follow your child's learning on Mitable`,
    eyebrow: "An invitation for your family",
    heading: `${input.inviterName} invited you to ${input.schoolName}`,
    body: "Mitable gives you a simple place to follow your child's learning, see progress, and receive reports from the classroom. Set up your parent account to get started.",
  });
}

async function sendInviteEmail(
  input: SendInviteInput & { subject: string; eyebrow: string; heading: string; body: string }
): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not set; cannot dispatch invite email");
  }

  const html = renderInviteHtml(input);
  const text = renderInviteText(input);

  const res = await fetch(RESEND_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM,
      to: [input.to],
      subject: input.subject,
      html,
      text,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Resend ${res.status}: ${body}`);
  }
  const json = (await res.json()) as { id?: string };
  if (!json.id) throw new Error("Resend response missing id");
  return { id: json.id };
}

function renderInviteText({
  inviteUrl,
  inviterName,
  body,
  schoolName,
}: SendInviteInput & { body: string }): string {
  const brand = getSchoolBranding(schoolName);
  return [
    `Hi,`,
    ``,
    `${inviterName} invited you to Mitable. ${body}`,
    ``,
    `Set up your account here:`,
    inviteUrl,
    ``,
    `This link is good for 14 days. If it expires, ask ${inviterName} to send you a new one.`,
    ``,
    brand ? `Questions? Contact ${brand.contactEmail}.` : `— The Mitable team`,
  ].join("\n");
}

function renderInviteHtml({
  inviteUrl,
  inviterName,
  eyebrow,
  heading,
  body,
  schoolName,
}: SendInviteInput & {
  eyebrow: string;
  heading: string;
  body: string;
}): string {
  // Plain HTML, no template engine. Inline styles only — most email clients
  // strip <style> blocks. Warm cream background to match the app.
  const safeEyebrow = escapeHtml(eyebrow);
  const safeHeading = escapeHtml(heading);
  const safeBody = escapeHtml(body);
  const safeInviter = escapeHtml(inviterName);
  const safeUrl = escapeHtml(inviteUrl);
  const brand = getSchoolBranding(schoolName);
  const brandHeader = brand
    ? `<p style="margin:0 0 22px;"><img src="${brand.emailLogoUrl}" alt="${brand.name}" width="144" height="72" style="display:block;width:144px;height:72px;object-fit:contain;" /></p>`
    : "";
  const contactFooter = brand
    ? `Questions? Email <a href="mailto:${brand.contactEmail}" style="color:#8A8275;">${brand.contactEmail}</a>.`
    : "Didn't expect this email? You can safely ignore it.";

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#FBF7EF;font-family:Georgia, 'Iowan Old Style', serif;color:#2A2723;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF7EF;padding:40px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border:1px solid #E8DFD0;border-radius:18px;padding:36px 32px;">
            <tr><td>
              ${brandHeader}
              <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#8A8275;margin-bottom:14px;">${safeEyebrow}</div>
              <h1 style="font-size:22px;font-weight:600;line-height:1.25;margin:0 0 14px;color:#2A2723;letter-spacing:-0.005em;">
                ${safeHeading}
              </h1>
              <p style="font-size:15px;line-height:1.55;color:#4A453E;margin:0 0 22px;">
                ${safeBody}
              </p>
              <p style="margin:0 0 26px;">
                <a href="${safeUrl}"
                   style="display:inline-block;background:#2A2723;color:#FFFBF3;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;letter-spacing:0.01em;">
                  Set up your account
                </a>
              </p>
              <p style="font-size:13px;line-height:1.5;color:#8A8275;margin:0 0 4px;">
                Or paste this link into your browser:
              </p>
              <p style="font-size:12px;line-height:1.5;color:#4A453E;word-break:break-all;margin:0 0 22px;">
                ${safeUrl}
              </p>
              <hr style="border:none;border-top:1px solid #E8DFD0;margin:22px 0 18px;" />
              <p style="font-size:12px;line-height:1.5;color:#8A8275;margin:0;">
                This link works for 14 days. If it's expired, ask ${safeInviter} to send a new one.
                ${contactFooter}
              </p>
            </td></tr>
          </table>
          <p style="font-size:11px;color:#8A8275;margin:18px 0 0;letter-spacing:0.04em;">Mitable · noreply@mitable.ai</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/* ------------------------------------------------------------------ */
/*  Report delivery email (sent to guardians / parents)               */
/* ------------------------------------------------------------------ */

import type { EmailJob, EmailSender } from "@/lib/admin/email-worker";
import { getAppUrl } from "@/lib/utils/app-url";

export class ResendEmailSender implements EmailSender {
  async send(job: EmailJob): Promise<{ ok: boolean; messageId?: string; error?: string }> {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      return { ok: false, error: "RESEND_API_KEY is not set" };
    }
    if (!job.email) {
      return { ok: false, error: "No email address for guardian" };
    }

    const studentName = job.studentName ?? "Student";
    const reportType = capitalizeReportType(job.reportType ?? "daily");
    const dateLabel = job.reportDate
      ? formatEmailDate(job.reportDate)
      : new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    const schoolName = job.schoolName?.trim() || "Your school";
    const subject = `Your child's report is ready — ${schoolName}`;
    const reportUrl = `${getAppUrl()}/parents/reports/${encodeURIComponent(job.reportId)}?child=${encodeURIComponent(job.studentId)}`;

    const html = renderReportEmailHtml({
      schoolName,
      studentName,
      reportType,
      dateLabel,
      messageBody: job.messageBody,
      reportUrl,
    });
    const text = renderReportEmailText({
      schoolName,
      studentName,
      reportType,
      dateLabel,
      messageBody: job.messageBody,
      reportUrl,
    });

    try {
      const payload: Record<string, unknown> = {
        from: FROM,
        to: [job.email],
        subject,
        html,
        text,
      };
      const res = await fetch(RESEND_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `report/${job.recipientId}`,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const body = await res.text();
        return { ok: false, error: `Resend ${res.status}: ${body}` };
      }

      const json = (await res.json()) as { id?: string };
      if (!json.id) return { ok: false, error: "Email provider did not confirm a message ID" };
      return { ok: true, messageId: json.id };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }
}

function capitalizeReportType(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

function formatEmailDate(raw: string): string {
  try {
    const d = new Date(raw);
    return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  } catch {
    return raw;
  }
}

interface EmailRenderInput {
  schoolName: string;
  studentName: string;
  reportType: string;
  dateLabel: string;
  messageBody: string | null;
  reportUrl: string;
}

function renderReportEmailText(input: EmailRenderInput): string {
  const { studentName, reportType, dateLabel, messageBody, reportUrl } = input;
  const brand = getSchoolBranding(input.schoolName);
  const lines = [`${reportType} Report for ${studentName}`, dateLabel, ""];
  if (messageBody?.trim()) {
    lines.push(messageBody.trim(), "");
  }
  lines.push(
    "Sign in to Mitable to view the full report:",
    reportUrl,
    "",
    "—",
    "Sent by your child's school via Mitable.",
    brand
      ? `Questions? Contact ${brand.contactEmail}.`
      : "Questions? Please reach out to the school directly."
  );
  return lines.join("\n");
}

function renderReportEmailHtml(input: EmailRenderInput): string {
  const { studentName, reportType, dateLabel, messageBody, reportUrl } = input;
  const brand = getSchoolBranding(input.schoolName);
  const brandHeader = brand
    ? `<tr><td style="padding:24px 36px 0;"><img src="${brand.emailLogoUrl}" alt="${brand.name}" width="144" height="72" style="display:block;width:144px;height:72px;object-fit:contain;" /></td></tr>`
    : "";
  const contactFooter = brand
    ? `Questions? Email <a href="mailto:${brand.contactEmail}" style="color:#A09A8E;">${brand.contactEmail}</a>.`
    : "Questions? Please reach out to the school directly.";
  const safeName = escapeHtml(studentName);
  const safeType = escapeHtml(reportType);
  const safeDate = escapeHtml(dateLabel);
  const safeReportUrl = escapeHtml(reportUrl);

  const hasMessage = !!messageBody?.trim();
  const messageHtml = hasMessage
    ? messageBody!
        .trim()
        .split(/\n{2,}/)
        .map(
          (p) =>
            `<p style="font-size:15px;line-height:1.65;color:#4A453E;margin:0 0 12px;">${escapeHtml(p.trim())}</p>`
        )
        .join("\n")
    : "";

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"/></head>
<body style="margin:0;padding:0;background:#F5F1EA;font-family:Georgia,'Iowan Old Style','Palatino Linotype',serif;color:#2A2723;-webkit-text-size-adjust:100%;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F1EA;">
    <tr><td style="padding:48px 20px 32px;" align="center">

      <!-- Card -->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;background:#FFFFFF;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(42,39,35,0.06);">

        <!-- Accent stripe -->
        <tr><td style="height:4px;background:#82C0CC;font-size:0;line-height:0;">&nbsp;</td></tr>
        ${brandHeader}

        <!-- Header -->
        <tr><td style="padding:32px 36px 0;">
          <p style="margin:0 0 4px;font-size:26px;font-weight:700;line-height:1.2;color:#2A2723;letter-spacing:-0.02em;">
            ${safeName}
          </p>
          <p style="margin:0;font-size:13px;color:#8A8275;line-height:1.5;">
            ${safeType} Report &nbsp;&middot;&nbsp; ${safeDate}
          </p>
        </td></tr>

        <!-- Divider -->
        <tr><td style="padding:20px 36px 0;">
          <hr style="border:none;border-top:1px solid #E8DFD0;margin:0;" />
        </td></tr>

        <!-- Body -->
        <tr><td style="padding:20px 36px 0;">
          ${
            hasMessage
              ? `
          ${messageHtml}
          <p style="font-size:14px;line-height:1.6;color:#6B665C;margin:16px 0 0;font-style:italic;">
            Sign in to Mitable to view the full report.
          </p>
          `
              : `
          <p style="font-size:15px;line-height:1.65;color:#4A453E;margin:0;">
            A new report for ${safeName} is ready for you. Sign in to Mitable to view it.
          </p>
          `
          }
          <p style="margin:20px 0 0;">
            <a href="${safeReportUrl}"
               style="display:inline-block;background:#2A2723;color:#FFFBF3;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;letter-spacing:0.01em;">
              View report in Mitable
            </a>
          </p>
        </td></tr>

        <!-- Footer divider -->
        <tr><td style="padding:24px 36px 0;">
          <hr style="border:none;border-top:1px solid #E8DFD0;margin:0;" />
        </td></tr>

        <!-- Footer -->
        <tr><td style="padding:16px 36px 28px;">
          <p style="margin:0;font-size:12px;line-height:1.5;color:#A09A8E;">
            Sent by your child&rsquo;s school via Mitable.<br/>
            ${contactFooter}
          </p>
        </td></tr>

      </table>
      <!-- /Card -->

      <p style="margin:20px 0 0;font-size:11px;color:#A09A8E;letter-spacing:0.04em;text-align:center;">
        Mitable
      </p>

    </td></tr>
  </table>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
