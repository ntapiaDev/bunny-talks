import { BadRequestException, Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { installationLoginSchema, loginDescriptorRequestSchema } from '@bunny-talks/validation';
import { runHttpWork } from '../../shared/http/http-policy.js';
import { requestSource } from '../../shared/http/request-source.js';
import { PublicRoute } from '../sessions/session.guard.js';
import { LoginService } from './login.service.js';

@Controller('v1/auth/login')
export class LoginController {
  public constructor(@Inject(LoginService) private readonly authentication: LoginService) {}

  @Post('descriptor')
  @PublicRoute()
  @HttpCode(200)
  public descriptor(@Body() body: unknown, @Req() request: Request) {
    const input = loginDescriptorRequestSchema.safeParse(body);
    if (!input.success) throw new BadRequestException();
    return runHttpWork(request, () =>
      this.authentication.descriptor(input.data.email, requestSource(request)),
    );
  }

  @Post()
  @PublicRoute()
  @HttpCode(201)
  public async login(@Body() body: unknown, @Req() request: Request) {
    const input = installationLoginSchema.safeParse(body);
    if (!input.success) throw new BadRequestException();
    return runHttpWork(request, () =>
      this.authentication.login(input.data, requestSource(request)),
    );
  }
}
