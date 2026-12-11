import { Controller, Get, Header, HttpStatus, Optional, Res } from '@nestjs/common';
import { getPublicPlatformEndpoints } from './config/platform-urls';
import { DatabaseService } from './database/database.service';
import { shareHealthProbe } from './health-probe';
import { ValkeyService } from './valkey/valkey.service';

export interface HttpResponseLike {
  status(code: number): unknown;
}

export interface LiveHealthResponse {
  readonly status: 'ok';
}

export interface ReadyHealthResponse {
  readonly status: 'ok' | 'not_ready';
  readonly checks: {
    readonly database: 'up' | 'down';
  };
}

@Controller()
export class HealthController {
  private readonly databaseProbe = shareHealthProbe(async () => (await this.databaseService.checkReadiness()).ready);
  private readonly valkeyProbe = shareHealthProbe(async () => (await this.valkeyService?.ping()) ?? false);

  constructor(
    private readonly databaseService: DatabaseService,
    @Optional() private readonly valkeyService?: ValkeyService,
  ) {}

  @Get('platform/endpoints')
  @Header('Cache-Control', 'no-store')
  platformEndpoints() {
    return getPublicPlatformEndpoints();
  }

  @Get('health/live')
  @Header('Cache-Control', 'no-store')
  live(): LiveHealthResponse {
    return { status: 'ok' };
  }

  @Get('health/ready')
  @Header('Cache-Control', 'no-store')
  async ready(@Res({ passthrough: true }) res: HttpResponseLike): Promise<ReadyHealthResponse> {
    if (!(await this.databaseProbe())) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
      return {
        status: 'not_ready',
        checks: { database: 'down' },
      };
    }

    res.status(HttpStatus.OK);
    return {
      status: 'ok',
      checks: { database: 'up' },
    };
  }

  @Get('valkey')
  @Header('Cache-Control', 'no-store')
  async valkey(@Res({ passthrough: true }) res: HttpResponseLike) {
    const up = await this.valkeyProbe();
    res.status(up ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: up ? 'ok' : 'not_ready', checks: { valkey: up ? 'up' : 'down' } };
  }
}
