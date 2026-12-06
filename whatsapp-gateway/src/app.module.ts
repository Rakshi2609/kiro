import { Module } from '@nestjs/common';
import { WhatsAppController } from './whatsapp/whatsapp.controller';
import { WhatsAppService } from './whatsapp/whatsapp.service';

@Module({
  controllers: [WhatsAppController],
  providers: [WhatsAppService],
})
export class AppModule {}
