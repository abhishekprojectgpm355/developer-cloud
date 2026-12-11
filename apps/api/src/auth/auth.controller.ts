import { All, Controller, Req, Res } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AuthService } from './auth.service';
import { AUTH_CLIENT_IP_HEADER, createAuthClientAddressResolver } from './forwarded-client';

@Controller('auth')
export class AuthController {
  private readonly clientAddress = createAuthClientAddressResolver(process.env.AUTH_TRUSTED_PROXY_CIDRS ?? '');

  constructor(private readonly authService: AuthService) {}

  @All('*')
  async handleAuth(@Req() req: IncomingMessage, @Res() res: ServerResponse): Promise<void> {
    const address = this.clientAddress(req.socket.remoteAddress, req.headers['x-forwarded-for']);
    delete req.headers[AUTH_CLIENT_IP_HEADER];
    if (address) req.headers[AUTH_CLIENT_IP_HEADER] = address;
    const handler = await this.authService.getNodeHandler();
    await handler(req, res);
  }
}
