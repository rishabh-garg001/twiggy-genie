import { describe, expect, it, vi } from "vitest";
import { createVerificationEmailSender, type SmtpOptions } from "../src/email";

const gmailEnvironment = {
  EMAIL_PROVIDER: "smtp",
  SMTP_HOST: "smtp.gmail.com",
  SMTP_PORT: "587",
  SMTP_SECURE: "false",
  SMTP_USER: "sender@example.com",
  SMTP_PASS: "smtp-secret-password",
  EMAIL_FROM: "Twiggy Genie <sender@example.com>",
};

describe("verification email sender", () => {
  it("uses STARTTLS on port 587 and configured sender", async () => {
    let capturedOptions: unknown;
    const sentMessages: unknown[] = [];
    const sender = createVerificationEmailSender(gmailEnvironment, {
      createTransport(options) {
        capturedOptions = options;
        return {
          async sendMail(message) { sentMessages.push(message); return {}; },
        };
      },
    });

    await sender.sendVerificationEmail("customer@example.net", "482913");

    expect(capturedOptions).toMatchObject({
      host: "smtp.gmail.com",
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: gmailEnvironment.SMTP_USER, pass: gmailEnvironment.SMTP_PASS },
    });
    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0]).toMatchObject({
      from: gmailEnvironment.EMAIL_FROM,
      to: "customer@example.net",
    });
  });

  it("accepts implicit TLS for port 465 and rejects malformed secure flags", () => {
    let tlsOptions: unknown;
    const createTransport = (options: SmtpOptions) => {
      tlsOptions = options;
      return { sendMail: async () => ({}) };
    };
    createVerificationEmailSender({ ...gmailEnvironment, SMTP_PORT: "465", SMTP_SECURE: "true" }, { createTransport });
    expect(tlsOptions).toMatchObject({ port: 465, secure: true, requireTLS: false });

    expect(() => createVerificationEmailSender({ ...gmailEnvironment, SMTP_SECURE: "yes" })).toThrow(/SMTP_SECURE/);
  });

  it("logs SMTP response diagnostics while redacting credentials, recipient, and OTP", async () => {
    const error = Object.assign(new Error("private SMTP message"), {
      code: "EAUTH",
      command: "AUTH PLAIN",
      responseCode: 535,
      response: "535 auth rejected sender@example.com customer@example.net 482913 smtp-secret-password",
    });
    const logError = vi.fn();
    const sender = createVerificationEmailSender(gmailEnvironment, {
      createTransport: () => ({
        sendMail: async () => { throw error; },
      }),
      logError,
    });

    await expect(sender.sendVerificationEmail("customer@example.net", "482913")).rejects.toBe(error);

    expect(logError).toHaveBeenCalledOnce();
    const [message, diagnostics] = logError.mock.calls[0];
    expect(message).toBe("SMTP verification email delivery failed");
    expect(diagnostics).toMatchObject({ code: "EAUTH", command: "AUTH PLAIN", responseCode: 535 });
    expect(diagnostics.response).not.toContain("sender@example.com");
    expect(diagnostics.response).not.toContain("customer@example.net");
    expect(diagnostics.response).not.toContain("482913");
    expect(diagnostics.response).not.toContain("smtp-secret-password");
    expect(JSON.stringify(diagnostics)).not.toContain("private SMTP message");
  });

  it("sends verification email through Resend's HTTPS API", async () => {
    const environment = {
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "resend-test-key",
      EMAIL_FROM: "Twiggy Genie <verify@example.com>",
    };
    let request: { url: string; init?: RequestInit } | undefined;
    const sender = createVerificationEmailSender(environment, {
      async fetch(url, init) {
        request = { url: String(url), init };
        return new Response(JSON.stringify({ id: "email-id" }), { status: 200 });
      },
    });

    await sender.sendVerificationEmail("customer@example.net", "482913");

    expect(request?.url).toBe("https://api.resend.com/emails");
    expect(new Headers(request?.init?.headers).get("Authorization")).toBe("Bearer resend-test-key");
    expect(JSON.parse(String(request?.init?.body))).toMatchObject({
      from: environment.EMAIL_FROM,
      to: ["customer@example.net"],
      subject: "Verify your Twiggy Genie email",
      text: expect.stringContaining("482913"),
      html: expect.stringContaining("482913"),
    });
  });

  it("reports Resend HTTP failures without logging request data", async () => {
    const environment = {
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "resend-test-key",
      EMAIL_FROM: "Twiggy Genie <verify@example.com>",
    };
    const logError = vi.fn();
    const sender = createVerificationEmailSender(environment, {
      fetch: async () => new Response("private provider response", { status: 403 }),
      logError,
    });

    await expect(sender.sendVerificationEmail("customer@example.net", "482913"))
      .rejects.toThrow("Resend email delivery failed with HTTP 403");

    expect(logError).toHaveBeenCalledWith("Resend verification email delivery failed", {
      code: "RESEND_HTTP_ERROR",
      command: "POST /emails",
      responseCode: 403,
      response: undefined,
    });
    expect(JSON.stringify(logError.mock.calls)).not.toContain("resend-test-key");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("customer@example.net");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("482913");
  });

  it("requires a Resend API key when Resend is selected", () => {
    expect(() => createVerificationEmailSender({
      EMAIL_PROVIDER: "resend",
      EMAIL_FROM: "Twiggy Genie <verify@example.com>",
    })).toThrow(/RESEND_API_KEY/);
  });
});
