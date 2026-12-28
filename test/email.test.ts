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

  it("sends verification email through Brevo's HTTPS API", async () => {
    const environment = {
      EMAIL_PROVIDER: "brevo",
      BREVO_API_KEY: "brevo-test-key",
      EMAIL_FROM: "verify@example.com",
    };
    let request: { url: string; init?: RequestInit } | undefined;
    const sender = createVerificationEmailSender(environment, {
      async fetch(url, init) {
        request = { url: String(url), init };
        return new Response(JSON.stringify({ id: "email-id" }), { status: 200 });
      },
    });

    await sender.sendVerificationEmail("customer@example.net", "482913");

    expect(request?.url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(new Headers(request?.init?.headers).get("api-key")).toBe("brevo-test-key");
    expect(new Headers(request?.init?.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(request?.init?.body))).toMatchObject({
      sender: { name: "Twiggy Genie", email: environment.EMAIL_FROM },
      to: [{ email: "customer@example.net" }],
      subject: "Verify your Twiggy Genie email",
      textContent: expect.stringContaining("482913"),
      htmlContent: expect.stringContaining("482913"),
    });
  });

  it("reports Brevo HTTP failures without logging request data", async () => {
    const environment = {
      EMAIL_PROVIDER: "brevo",
      BREVO_API_KEY: "brevo-test-key",
      EMAIL_FROM: "verify@example.com",
    };
    const logError = vi.fn();
    const sender = createVerificationEmailSender(environment, {
      fetch: async () => new Response(JSON.stringify({
        code: "unauthorized",
        message: "Request from customer@example.net with code 482913 and brevo-test-key was rejected",
      }), { status: 403 }),
      logError,
    });

    await expect(sender.sendVerificationEmail("customer@example.net", "482913"))
      .rejects.toThrow("Brevo email delivery failed with HTTP 403");

    expect(logError).toHaveBeenCalledWith("Brevo verification email delivery failed", {
      code: "BREVO_HTTP_ERROR",
      command: "POST /v3/smtp/email",
      responseCode: 403,
      response: "unauthorized: Request from [REDACTED] with code [REDACTED] and [REDACTED] was rejected",
    });
    expect(JSON.stringify(logError.mock.calls)).not.toContain("brevo-test-key");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("customer@example.net");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("482913");
  });

  it("requires a Brevo API key when Brevo is selected", () => {
    expect(() => createVerificationEmailSender({
      EMAIL_PROVIDER: "brevo",
      EMAIL_FROM: "verify@example.com",
    })).toThrow(/BREVO_API_KEY/);
  });
});
