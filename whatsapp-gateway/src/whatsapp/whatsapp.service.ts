import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  WASocket,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import axios from 'axios';
import pino from 'pino';
import * as QRCode from 'qrcode';
import { useDbAuthState } from './db-auth-state';

export type ConnectionStateName =
  | 'disconnected'
  | 'connecting'
  | 'qr_ready'
  | 'pairing_ready'
  | 'connected';

@Injectable()
export class WhatsAppService implements OnModuleInit {
  private readonly logger = new Logger(WhatsAppService.name);
  private sock: WASocket | null = null;
  private clearSessionFn: (() => Promise<void>) | null = null;

  private status: ConnectionStateName = 'disconnected';
  private qrRaw: string | null = null;
  private qrDataUrl: string | null = null;
  private pairingCode: string | null = null;
  private connectedUser: { id?: string; name?: string } | null = null;
  private lastError: string | null = null;

  private readonly backendUrl = process.env.BACKEND_URL || 'http://localhost:8000';
  private sessionId = process.env.WA_SESSION_ID || 'default_distributor_session';
  private safeMode = (process.env.WHATSAPP_SAFE_MODE ?? 'true').toLowerCase() === 'true';
  private allowedJids: Set<string> = new Set(
    (process.env.WHATSAPP_ALLOWED_JIDS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

  async onModuleInit() {
    // Auto-start connection if existing session exists in DB, retrying once if backend is warming up
    this.connect({ usePairingCode: false }).catch((err) => {
      this.logger.warn(`Initial WhatsApp connect deferred: ${err?.message}`);
      setTimeout(() => {
        if (this.status === 'disconnected') {
          this.connect({ usePairingCode: false }).catch(() => {});
        }
      }, 3000);
    });
  }

  getStatus() {
    return {
      status: this.status,
      sessionId: this.sessionId,
      connectedUser: this.connectedUser,
      qrDataUrl: this.qrDataUrl,
      pairingCode: this.pairingCode,
      safeMode: this.safeMode,
      allowedJids: Array.from(this.allowedJids),
      lastError: this.lastError,
    };
  }

  updateConfig(config: { safeMode?: boolean; allowedJids?: string[] }) {
    if (typeof config.safeMode === 'boolean') {
      this.safeMode = config.safeMode;
    }
    if (Array.isArray(config.allowedJids)) {
      this.allowedJids = new Set(
        config.allowedJids
          .map((j) => j.trim())
          .filter(Boolean)
          .map((j) => (j.includes('@') ? j : `${j.replace(/\D/g, '')}@s.whatsapp.net`)),
      );
    }
    return this.getStatus();
  }

  async connect(options: { usePairingCode?: boolean; phoneNumber?: string; sessionId?: string } = {}) {
    if (options.sessionId && options.sessionId.trim()) {
      this.sessionId = options.sessionId.trim();
    }
    if (this.sock) {
      try {
        this.sock.end(undefined);
      } catch {
        // ignore
      }
      this.sock = null;
    }

    this.status = 'connecting';
    this.qrRaw = null;
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.lastError = null;

    const { state, saveCreds, clearSession } = await useDbAuthState(
      this.backendUrl,
      this.sessionId,
    );
    this.clearSessionFn = clearSession;

    let version: [number, number, number] | undefined;
    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
    } catch {
      version = undefined;
    }

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      printQRInTerminal: false,
      logger: pino({ level: 'silent' }) as any,
      browser: Browsers.ubuntu('Chrome'),
    });
    this.sock = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      if (this.sock !== sock) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr && !options.usePairingCode) {
        this.qrRaw = qr;
        this.qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
        this.status = 'qr_ready';
        this.logger.log('WhatsApp QR code ready in /wa/status and Settings UI.');
      }

      if (connection === 'open') {
        this.status = 'connected';
        this.qrRaw = null;
        this.qrDataUrl = null;
        this.pairingCode = null;
        this.lastError = null;
        this.connectedUser = {
          id: sock.user?.id,
          name: sock.user?.name,
        };
        this.logger.log(`WhatsApp connected & session persisted in DB as ${sock.user?.id}`);
      }

      if (connection === 'close') {
        const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        const restartRequired = statusCode === DisconnectReason.restartRequired;
        this.connectedUser = null;
        this.pairingCode = null;
        this.lastError = (lastDisconnect?.error as any)?.message || `Closed (${statusCode ?? 'unknown'})`;
        this.status = 'disconnected';

        if (loggedOut && this.clearSessionFn) {
          this.logger.warn('WhatsApp logged out; clearing DB session.');
          await this.clearSessionFn();
        } else if (
          restartRequired ||
          sock.authState?.creds?.registered ||
          Boolean(sock.authState?.creds?.me?.id)
        ) {
          const delayMs = restartRequired ? 500 : 4000;
          this.logger.log(`Reconnecting WhatsApp socket in ${delayMs}ms (code=${statusCode})...`);
          setTimeout(() => {
            if (this.status === 'disconnected') {
              this.connect({ usePairingCode: false }).catch(() => {});
            }
          }, delayMs);
        }
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const msg of messages) {
        if (!msg.message || msg.key.fromMe) continue;
        await this.handleInboundMessage(msg);
      }
    });

    if (options.usePairingCode && options.phoneNumber && !state.creds.registered) {
      const cleanDigits = options.phoneNumber.replace(/\D/g, '');
      await new Promise((r) => setTimeout(r, 2500));
      try {
        const code = await sock.requestPairingCode(cleanDigits);
        this.pairingCode = code;
        this.status = 'pairing_ready';
        this.logger.log(`WhatsApp Pairing Code issued for ${cleanDigits}: ${code}`);
      } catch (err: any) {
        this.lastError = err?.message || 'Failed to generate pairing code';
        throw err;
      }
    }

    return this.getStatus();
  }

  async logout() {
    try {
      if (this.sock) {
        await this.sock.logout();
      }
    } catch {
      // ignore
    }
    if (this.clearSessionFn) {
      await this.clearSessionFn();
    }
    this.sock = null;
    this.status = 'disconnected';
    this.connectedUser = null;
    this.qrRaw = null;
    this.qrDataUrl = null;
    this.pairingCode = null;
    return this.getStatus();
  }

  async sendMessage(
    jid: string,
    text: string,
    opts?: { documentBase64?: string; fileName?: string; mimetype?: string },
  ) {
    if (!this.sock || this.status !== 'connected') {
      return {
        sent: false,
        simulated: true,
        reason: 'WhatsApp socket not connected; reply logged in OrderDesk only.',
      };
    }

    const normalizedJid = jid.includes('@') ? jid : `${jid.replace(/\D/g, '')}@s.whatsapp.net`;
    if (this.safeMode && this.allowedJids.size > 0 && !this.allowedJids.has(normalizedJid)) {
      return {
        sent: false,
        blockedBySafeMode: true,
        reason: `Blocked by WHATSAPP_SAFE_MODE: ${normalizedJid} is not in allowlist.`,
      };
    }

    try {
      const hasDoc = Boolean(opts?.documentBase64);
      this.logger.log(
        `Sending WhatsApp ${hasDoc ? `document (${opts?.fileName || 'report.xlsx'})` : 'message'} to ${normalizedJid} (${text.length} chars)`,
      );
      const payload: any = hasDoc
        ? {
            document: Buffer.from(opts!.documentBase64!, 'base64'),
            mimetype:
              opts?.mimetype ||
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            fileName: opts?.fileName || 'report.xlsx',
            caption: text || undefined,
          }
        : { text };
      const sentMsg = await this.sock.sendMessage(normalizedJid, payload);
      const msgId = sentMsg?.key?.id || null;
      this.logger.log(`WhatsApp message dispatched to ${normalizedJid} (id=${msgId})`);
      return {
        sent: true,
        jid: normalizedJid,
        targetJid: sentMsg?.key?.remoteJid || normalizedJid,
        messageId: msgId,
      };
    } catch (err: any) {
      const reason = err?.message || 'Failed to send WhatsApp message';
      this.logger.error(`Failed to send WhatsApp message to ${normalizedJid}: ${reason}`);
      return {
        sent: false,
        jid: normalizedJid,
        reason,
      };
    }
  }

  private async handleInboundMessage(msg: any) {
    const rawJid: string = msg.key.remoteJid || '';
    const altJid: string = msg.key.remoteJidAlt || '';
    const remoteJid: string =
      rawJid.endsWith('@lid') && altJid && altJid.includes('@s.whatsapp.net')
        ? altJid
        : rawJid;
    if (!remoteJid || remoteJid.endsWith('@g.us') || remoteJid === 'status@broadcast') {
      return; // Focus on 1:1 B2B buyer chats
    }

    if (this.safeMode && this.allowedJids.size > 0 && !this.allowedJids.has(remoteJid)) {
      this.logger.debug(`Ignoring non-allowlisted JID ${remoteJid} in Safe Mode.`);
      return;
    }

    let content = msg.message;
    // Unwrap ephemeral, view-once, and document-with-caption envelopes used by WhatsApp
    for (let depth = 0; depth < 3 && content; depth += 1) {
      if (content.ephemeralMessage?.message) {
        content = content.ephemeralMessage.message;
      } else if (content.viewOnceMessage?.message) {
        content = content.viewOnceMessage.message;
      } else if (content.viewOnceMessageV2?.message) {
        content = content.viewOnceMessageV2.message;
      } else if (content.documentWithCaptionMessage?.message) {
        content = content.documentWithCaptionMessage.message;
      } else {
        break;
      }
    }
    if (!content) return;

    let inputFormat: 'text' | 'voice' | 'image' | 'pdf' = 'text';
    let textBody = '';
    let mediaBase64: string | null = null;
    let mediaFilename: string | null = null;
    let mediaMime: string | null = null;

    if (content.conversation) {
      textBody = content.conversation;
    } else if (content.extendedTextMessage?.text) {
      textBody = content.extendedTextMessage.text;
    } else if (content.audioMessage) {
      inputFormat = 'voice';
      mediaMime = content.audioMessage.mimetype || 'audio/ogg';
      const ext = mediaMime.includes('mp4') || mediaMime.includes('aac')
        ? 'm4a'
        : mediaMime.includes('mpeg')
        ? 'mp3'
        : mediaMime.includes('wav')
        ? 'wav'
        : 'ogg';
      mediaFilename = `voice_${Date.now()}.${ext}`;
      const buf = (await downloadMediaMessage(msg, 'buffer', {})) as Buffer;
      mediaBase64 = buf.toString('base64');
    } else if (content.imageMessage) {
      inputFormat = 'image';
      textBody = content.imageMessage.caption || '';
      mediaMime = content.imageMessage.mimetype || 'image/jpeg';
      mediaFilename = `chit_${Date.now()}.jpg`;
      const buf = (await downloadMediaMessage(msg, 'buffer', {})) as Buffer;
      mediaBase64 = buf.toString('base64');
    } else if (content.documentMessage) {
      const mime = content.documentMessage.mimetype || '';
      const fname = content.documentMessage.fileName || `po_${Date.now()}.pdf`;
      if (mime.includes('pdf') || fname.toLowerCase().endsWith('.pdf')) {
        inputFormat = 'pdf';
        textBody = content.documentMessage.caption || '';
        mediaMime = mime || 'application/pdf';
        mediaFilename = fname;
        const buf = (await downloadMediaMessage(msg, 'buffer', {})) as Buffer;
        mediaBase64 = buf.toString('base64');
      }
    }

    if (!textBody && !mediaBase64) return;

    try {
      await axios.post(
        `${this.backendUrl.replace(/\/$/, '')}/api/v1/ingest/whatsapp`,
        {
          phone_jid: remoteJid,
          sender_name: msg.pushName || remoteJid.split('@')[0],
          wa_message_id: msg.key.id,
          session_id: this.sessionId,
          input_format: inputFormat,
          text: textBody,
          media_base64: mediaBase64,
          media_filename: mediaFilename,
          media_mime: mediaMime,
        },
        { timeout: 120000 },
      );
    } catch (err: any) {
      this.logger.error(`Failed to forward WhatsApp message to Python backend: ${err?.message}`);
    }
  }
}
