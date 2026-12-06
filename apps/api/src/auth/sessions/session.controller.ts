import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { SessionDto } from '@bunny-talks/contracts';
import {
  sessionLogoutSchema,
  sessionRecoverSchema,
  sessionRenewSchema,
} from '@bunny-talks/validation';
import { runHttpWork } from '../../shared/http/http-policy.js';
import { requestSource } from '../../shared/http/request-source.js';
import { parseBearer, PublicRoute } from './session.guard.js';
import { SessionHttpService } from './session-http.service.js';
import { SessionIssuanceHttpService } from './session-issuance-http.service.js';

@Controller('v1/session')
export class SessionController {
  public constructor(
    @Inject(SessionHttpService) private readonly sessions: SessionHttpService,
    @Inject(SessionIssuanceHttpService) private readonly issuance: SessionIssuanceHttpService,
  ) {}

  @Get()
  @PublicRoute()
  public read(@Req() request: Request): Promise<SessionDto> {
    return runHttpWork(request, () => this.sessions.read(parseBearer(request.rawHeaders)));
  }

  @Delete()
  @PublicRoute()
  @HttpCode(204)
  public revoke(@Req() request: Request): Promise<void> {
    return runHttpWork(request, () => this.sessions.revokeCurrent(parseBearer(request.rawHeaders)));
  }

  @Post('renew')
  @PublicRoute()
  @HttpCode(200)
  public renew(@Body() body: unknown, @Req() request: Request) {
    const input = sessionRenewSchema.safeParse(body);
    if (!input.success) throw new BadRequestException();
    return runHttpWork(request, () => this.issuance.renew(input.data, requestSource(request)));
  }

  @Post('recover')
  @PublicRoute()
  @HttpCode(200)
  public recover(@Body() body: unknown, @Req() request: Request) {
    const input = sessionRecoverSchema.safeParse(body);
    if (!input.success) throw new BadRequestException();
    return runHttpWork(request, () => this.issuance.recover(input.data, requestSource(request)));
  }

  @Post('logout')
  @PublicRoute()
  @HttpCode(200)
  public logout(@Body() body: unknown, @Req() request: Request) {
    const input = sessionLogoutSchema.safeParse(body);
    if (!input.success) throw new BadRequestException();
    return runHttpWork(request, () => this.issuance.logout(input.data, requestSource(request)));
  }

  @Post('logout-receipt')
  @PublicRoute()
  @HttpCode(200)
  public recoverLogout(@Body() body: unknown, @Req() request: Request) {
    const input = sessionLogoutSchema.safeParse(body);
    if (!input.success) throw new BadRequestException();
    return runHttpWork(request, () =>
      this.issuance.recoverLogout(input.data, requestSource(request)),
    );
  }
}
