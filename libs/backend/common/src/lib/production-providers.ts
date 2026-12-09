import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as nodemailer from 'nodemailer';
import { SmsProvider, EmailProvider, StorageProvider } from './interfaces';

export class ProductionSmsProvider implements SmsProvider {
  private readonly logger = new Logger(ProductionSmsProvider.name);

  /**
   * Normalizes Kenyan and East African phone numbers to E.164 format (+254...)
   */
  private formatPhoneNumber(phone: string): string {
    let clean = (phone || '').trim().replace(/[\s-]/g, '');
    if (clean.startsWith('0')) {
      clean = `+254${clean.slice(1)}`;
    } else if (clean.startsWith('254')) {
      clean = `+${clean}`;
    } else if (!clean.startsWith('+')) {
      clean = `+${clean}`;
    }
    return clean;
  }

  async sendSms(to: string, message: string): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const formattedPhone = this.formatPhoneNumber(to);
    const username = process.env.AT_USERNAME;
    const apiKey = process.env.AT_API_KEY;
    const senderId = process.env.AT_SENDER_ID; // Alphanumeric Sender ID (e.g. CABI)

    if (username && apiKey && username !== 'mock') {
      try {
        const isSandbox = username.toLowerCase() === 'sandbox';
        const endpoint = isSandbox
          ? 'https://api.sandbox.africastalking.com/version1/messaging'
          : 'https://api.africastalking.com/version1/messaging';

        const bodyParams = new URLSearchParams();
        bodyParams.append('username', username);
        bodyParams.append('to', formattedPhone);
        bodyParams.append('message', message);
        if (senderId && !isSandbox) {
          bodyParams.append('from', senderId);
        }

        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            apiKey: apiKey,
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: bodyParams.toString(),
        });

        const result = (await response.json().catch(() => ({}))) as any;
        const messageId = result?.SMSMessageData?.Recipients?.[0]?.messageId || `at_${Date.now()}`;
        this.logger.log(`[Africa's Talking SMS] Dispatched to ${formattedPhone}: HTTP ${response.status} (ID: ${messageId})`);
        return { success: response.ok, messageId };
      } catch (err: any) {
        this.logger.warn(`[Africa's Talking SMS Delivery Warning] Failed to ${formattedPhone}: ${err?.message}`);
        return { success: false, error: err?.message, messageId: `err_${Date.now()}` };
      }
    }

    // Local / Sandbox Fallback Logger (never log plaintext OTPs or tokens in production)
    if (process.env.NODE_ENV === 'production') {
      this.logger.warn(
        `📱 [SMS NOT CONFIGURED] AT_USERNAME/AT_API_KEY missing; skipped live SMS to ${formattedPhone} (content redacted).`,
      );
      return { success: false, error: 'SMS provider not configured', messageId: `unconfigured_sms_${Date.now()}` };
    }
    this.logger.log(`📱 [SMS SANDBOX] To: ${formattedPhone} | Message: ${message}`);
    return { success: true, messageId: `mock_sms_${Date.now()}` };
  }

  async sendOtp(to: string, otp: string): Promise<{ success: boolean; messageId?: string; error?: string }> {
    return this.sendSms(to, `Welcome to Cabi Africa! Your verification code is: ${otp}. It expires in 10 minutes.`);
  }
}

export class ProductionEmailProvider implements EmailProvider {
  private readonly logger = new Logger(ProductionEmailProvider.name);
  private transporter: nodemailer.Transporter | null = null;
  private initializingPromise: Promise<void> | null = null;

  private async getTransporter(): Promise<nodemailer.Transporter> {
    if (this.transporter) {
      return this.transporter;
    }

    if (!this.initializingPromise) {
      this.initializingPromise = (async () => {
        const host = process.env.SMTP_HOST;
        const port = Number(process.env.SMTP_PORT) || 587;
        const user = process.env.SMTP_USER;
        const pass = process.env.SMTP_PASS;
        const secure = process.env.SMTP_SECURE === 'true' || port === 465;

        if (host && user && pass) {
          this.transporter = nodemailer.createTransport({
            host,
            port,
            secure,
            auth: { user, pass },
            family: 4,
            connectionTimeout: 8000,
            greetingTimeout: 8000,
            socketTimeout: 10000,
          } as any);
          this.logger.log(`[EmailProvider] Configured live SMTP transport (${host}:${port})`);
        } else if (process.env.NODE_ENV === 'production') {
          this.transporter = nodemailer.createTransport({ jsonTransport: true });
          this.logger.warn(
            '[EmailProvider] SMTP_HOST/SMTP_USER/SMTP_PASS not configured in production; emails will not be delivered externally.',
          );
        } else {
          try {
            const testAccount = await nodemailer.createTestAccount();
            this.transporter = nodemailer.createTransport({
              host: 'smtp.ethereal.email',
              port: 587,
              secure: false,
              auth: { user: testAccount.user, pass: testAccount.pass },
            });
            this.logger.log('[EmailProvider] Configured Ethereal test account fallback');
          } catch {
            this.transporter = nodemailer.createTransport({ jsonTransport: true });
            this.logger.log('[EmailProvider] Configured JSON simulated fallback transport');
          }
        }
      })();
    }

    await this.initializingPromise;
    return this.transporter!;
  }

  async sendEmail(to: string, subject: string, body: string): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const from = process.env.SMTP_FROM || process.env.EMAIL_FROM || '"Cabi Africa" <no-reply@cabi.africa>';
    const isHtml = /<[a-z][\s\S]*>/i.test(body);

    try {
      const transporter = await this.getTransporter();
      const info = await transporter.sendMail({
        from,
        to,
        subject,
        text: isHtml ? undefined : body,
        html: isHtml ? body : undefined,
      });

      const previewUrl = nodemailer.getTestMessageUrl(info);
      if (previewUrl) {
        this.logger.log(`📧 [Email Dispatched (Test Preview)]: ${previewUrl}`);
      } else {
        this.logger.log(`📧 [Email Dispatched] To: ${to} | Subject: "${subject}" | ID: ${info.messageId}`);
      }

      return { success: true, messageId: info.messageId };
    } catch (err: any) {
      this.logger.warn(`📧 [Email Dispatch Warning] To: ${to} failed: ${err.message}`);
      return { success: false, error: err.message, messageId: `err_${Date.now()}` };
    }
  }
}

const STORAGE_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

function validateBufferSignature(buffer: Buffer, ext: string): boolean {
  if (!buffer || buffer.length < 4) return false;
  if (ext === '.jpg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (ext === '.png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (ext === '.webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (ext === '.pdf') {
    return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return false;
}

/**
 * Persistent local/Docker-volume storage provider backed by UPLOAD_STORAGE_DIR (default /data/uploads in Docker).
 * Writes files into private category folders served exclusively through the authenticated `/api/documents/:category/:filename` route.
 */
@Injectable()
export class LocalDiskStorageProvider implements StorageProvider {
  private readonly logger = new Logger(LocalDiskStorageProvider.name);

  private getStorageRoot(): string {
    if (process.env.UPLOAD_STORAGE_DIR && process.env.UPLOAD_STORAGE_DIR.trim()) {
      return path.resolve(process.env.UPLOAD_STORAGE_DIR.trim());
    }
    return path.resolve(process.cwd(), 'data', 'uploads');
  }

  private resolveCategory(logicalPath: string): 'driver-docs' | 'vehicles' | 'claims' | 'orgs' | 'profiles' {
    const firstSegment = String(logicalPath || '').split('/').filter(Boolean)[0]?.toLowerCase() || '';
    if (firstSegment === 'vehicles') return 'vehicles';
    if (firstSegment === 'claims') return 'claims';
    if (firstSegment === 'orgs') return 'orgs';
    if (firstSegment === 'profiles') return 'profiles';
    return 'driver-docs';
  }

  async uploadFile(file: any, logicalPath: string): Promise<{ url: string }> {
    const mime = String(file?.mimetype || '').toLowerCase();
    const ext = STORAGE_MIME_TO_EXT[mime];
    if (!ext) {
      throw new Error(`Unsupported file MIME type: ${mime || 'unknown'}`);
    }

    let fileBuffer: Buffer | null = null;
    if (Buffer.isBuffer(file?.buffer)) {
      fileBuffer = file.buffer;
    } else if (typeof file?.path === 'string' && file.path) {
      fileBuffer = await fs.promises.readFile(file.path);
    } else if (typeof file?.filepath === 'string' && file.filepath) {
      fileBuffer = await fs.promises.readFile(file.filepath);
    }

    if (!fileBuffer || !validateBufferSignature(fileBuffer, ext)) {
      throw new Error('Uploaded file failed magic-byte signature validation.');
    }

    const segments = String(logicalPath || '').split('/').filter(Boolean);
    const category = this.resolveCategory(logicalPath);
    const ownerPrefix = (segments[1] || 'anon').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 16) || 'anon';
    const docType = (segments[2] || 'doc').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 24) || 'doc';

    const storageDir = path.join(this.getStorageRoot(), category);
    await fs.promises.mkdir(storageDir, { recursive: true });

    const filename = `${ownerPrefix}_${docType}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}${ext}`;
    const diskPath = path.resolve(storageDir, filename);
    if (!diskPath.startsWith(path.resolve(storageDir) + path.sep)) {
      throw new Error('Invalid storage path detected.');
    }

    await fs.promises.writeFile(diskPath, fileBuffer);
    const url = `/api/documents/${category}/${filename}`;
    this.logger.log(`[LocalDiskStorage] Saved ${url} (${fileBuffer.length} bytes)`);
    return { url };
  }

  async deleteFile(url: string): Promise<void> {
    const match = String(url || '').match(/^\/api\/documents\/([a-z-]+)\/([a-zA-Z0-9._-]+)$/);
    if (!match) return;
    const [, category, filename] = match;
    const categoryDir = path.resolve(this.getStorageRoot(), category);
    const diskPath = path.resolve(categoryDir, filename);
    if (!diskPath.startsWith(categoryDir + path.sep)) return;
    await fs.promises.unlink(diskPath).catch(() => {});
  }
}
