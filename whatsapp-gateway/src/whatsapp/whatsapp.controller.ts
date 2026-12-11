import { Body, Controller, Get, Post } from '@nestjs/common';
import { WhatsAppService } from './whatsapp.service';

@Controller('wa')
export class WhatsAppController {
  constructor(private readonly waService: WhatsAppService) {}

  @Get('status')
  getStatus() {
    return this.waService.getStatus();
  }

  @Post('connect')
  connectQr(@Body() body?: { sessionId?: string }) {
    return this.waService.connect({ usePairingCode: false, sessionId: body?.sessionId });
  }

  @Post('pairing-code')
  requestPairingCode(@Body() body: { phoneNumber: string; sessionId?: string }) {
    return this.waService.connect({
      usePairingCode: true,
      phoneNumber: body.phoneNumber,
      sessionId: body.sessionId,
    });
  }

  @Post('config')
  updateConfig(@Body() body: { safeMode?: boolean; allowedJids?: string[] }) {
    return this.waService.updateConfig(body);
  }

  @Post('send')
  send(
    @Body()
    body: {
      jid: string;
      text?: string;
      documentBase64?: string;
      fileName?: string;
      mimetype?: string;
    },
  ) {
    return this.waService.sendMessage(body.jid, body.text || '', {
      documentBase64: body.documentBase64,
      fileName: body.fileName,
      mimetype: body.mimetype,
    });
  }

  @Post('logout')
  logout() {
    return this.waService.logout();
  }
}
