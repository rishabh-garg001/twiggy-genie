import nodemailer from "nodemailer";
import type { SendMailOptions } from "nodemailer";
import type { VerificationEmailSender } from "./accounts";

type MailEnvironment = {
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_SECURE?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  EMAIL_FROM?: string;
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]!);

export type SmtpOptions = {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  auth: { user: string; pass: string };
  connectionTimeout: number;
  greetingTimeout: number;
  socketTimeout: number;
};

type EmailSenderDependencies = {
  createTransport?: (options: SmtpOptions) => { sendMail(message: SendMailOptions): Promise<unknown> };
  logError?: (message: string, diagnostics: Record<string, string | number | undefined>) => void;
};

const diagnosticText = (value: unknown, secrets: string[]) => {
  if (typeof value !== "string") return undefined;
  let safe = value.slice(0, 500);
  for (const secret of secrets) {
    if (secret) safe = safe.split(secret).join("[REDACTED]");
  }
  return safe
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b\d{6}\b/g, "[REDACTED_CODE]")
    .replace(/[\r\n\t]+/g, " ");
};

const logSmtpFailure = (
  error: unknown,
  secrets: string[],
  logError: NonNullable<EmailSenderDependencies["logError"]>,
) => {
  const smtpError = error as { code?: unknown; command?: unknown; responseCode?: unknown; response?: unknown } | null;
  const diagnostics = {
    code: diagnosticText(smtpError?.code, secrets),
    command: diagnosticText(smtpError?.command, secrets),
    responseCode: typeof smtpError?.responseCode === "number" ? smtpError.responseCode : undefined,
    response: diagnosticText(smtpError?.response, secrets),
  };
  logError("SMTP verification email delivery failed", diagnostics);
};

export function createVerificationEmailSender(
  env: MailEnvironment = process.env,
  dependencies: EmailSenderDependencies = {},
): VerificationEmailSender {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, EMAIL_FROM } = env;
  const port = Number(SMTP_PORT);
  if (!SMTP_HOST || !Number.isInteger(port) || port < 1 || port > 65535 ||
      !["true", "false"].includes((SMTP_SECURE ?? "").trim().toLowerCase()) ||
      !SMTP_USER || !SMTP_PASS || !EMAIL_FROM) {
    throw new Error("SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, and EMAIL_FROM must be configured");
  }

  const secure = SMTP_SECURE!.trim().toLowerCase() === "true";
  const transportOptions: SmtpOptions = {
    host: SMTP_HOST,
    port,
    secure,
    requireTLS: !secure,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  };
  const transporter = (dependencies.createTransport ?? nodemailer.createTransport)(transportOptions);
  const logError = dependencies.logError ?? ((message, diagnostics) => console.error(message, diagnostics));

  return {
    async sendVerificationEmail(to, otp) {
      const code = escapeHtml(otp);
      try {
        await transporter.sendMail({
          from: EMAIL_FROM,
          to,
          subject: "Verify your Twiggy Genie email",
          text: `Your Twiggy Genie verification code is ${otp}. It expires in 5 minutes. If you did not create an account, you can ignore this email.`,
          html: `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f5f6f0;font-family:Arial,sans-serif;color:#202b23">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border-radius:16px;padding:36px">
          <tr><td>
            <p style="margin:0 0 24px;color:#285b43;font-size:22px;font-weight:700">twiggy<span style="color:#9cae69">genie</span></p>
            <h1 style="margin:0 0 12px;font-size:24px">Verify your email</h1>
            <p style="margin:0;color:#68736a;line-height:1.6">Use this one-time code to finish creating your account.</p>
            <p style="margin:26px 0;padding:16px;background:#f2f6ee;border-radius:10px;text-align:center;color:#173b2b;font-size:32px;font-weight:700;letter-spacing:8px">${code}</p>
            <p style="margin:0;color:#68736a;line-height:1.6">This code expires in <strong>5 minutes</strong>. Never share it with anyone.</p>
            <p style="margin:24px 0 0;color:#879078;font-size:12px">If you did not create a Twiggy Genie account, you can ignore this email.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`,
        });
      } catch (error) {
        logSmtpFailure(error, [
          SMTP_USER,
          SMTP_PASS,
          Buffer.from(SMTP_USER).toString("base64"),
          Buffer.from(SMTP_PASS).toString("base64"),
          Buffer.from(`\0${SMTP_USER}\0${SMTP_PASS}`).toString("base64"),
          to,
          otp,
        ], logError);
        throw error;
      }
    },
  };
}
