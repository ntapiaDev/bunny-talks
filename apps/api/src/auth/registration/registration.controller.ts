import { BadRequestException, Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  registrationCompleteSchema,
  registrationPrepareSchema,
  registrationReceiptSchema,
  registrationRequestSchema,
} from '@bunny-talks/validation';
import { runHttpWork } from '../../shared/http/http-policy.js';
import { requestSource } from '../../shared/http/request-source.js';
import { PublicRoute } from '../sessions/session.guard.js';
import { RegistrationHttpService } from './registration-http.service.js';

@Controller('v1/auth/registration')
export class RegistrationController {
  public constructor(
    @Inject(RegistrationHttpService) private readonly registration: RegistrationHttpService,
  ) {}

  @Post('request')
  @PublicRoute()
  @HttpCode(202)
  public async request(@Body() body: unknown, @Req() request: Request) {
    const input = registrationRequestSchema.safeParse(body);
    if (!input.success) throw new BadRequestException();
    return runHttpWork(request, () =>
      this.registration.request(input.data, requestSource(request)),
    );
  }

  @Post('prepare')
  @PublicRoute()
  @HttpCode(200)
  public prepare(@Body() body: unknown, @Req() request: Request) {
    const input = registrationPrepareSchema.safeParse(body);
    if (!input.success) throw new BadRequestException();
    return runHttpWork(request, () =>
      this.registration.prepare(input.data, requestSource(request)),
    );
  }

  @Post('receipt')
  @PublicRoute()
  @HttpCode(200)
  public receipt(@Body() body: unknown, @Req() request: Request) {
    const input = registrationReceiptSchema.safeParse(body);
    if (!input.success) throw new BadRequestException();
    return runHttpWork(request, () =>
      this.registration.receipt(input.data, requestSource(request)),
    );
  }

  @Post('complete')
  @PublicRoute()
  @HttpCode(200)
  public async complete(@Body() body: unknown, @Req() request: Request) {
    const input = registrationCompleteSchema.safeParse(body);
    if (!input.success) throw new BadRequestException();
    return runHttpWork(request, () =>
      this.registration.complete(input.data, requestSource(request)),
    );
  }
}
