import type { DynamicModule, MiddlewareConsumer, NestModule } from '@nestjs/common';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Module,
  Post,
  Req,
  RequestMethod,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { ProfileAvailability, SocialProfile } from '@bunny-talks/validation';
import { createProfileSchema, profileHandleCheckSchema } from '@bunny-talks/validation';
import { authenticatedSession } from '../auth/sessions/session.guard.js';
import { Database } from '../shared/database/database.js';
import { exactJsonRoutePolicy, jsonBodyPolicy, runHttpWork } from '../shared/http/http-policy.js';
import { requestSource } from '../shared/http/request-source.js';
import { recordDatabaseFailure } from '../shared/observability/diagnostics.js';
import { PostgresProfile, ProfileHandleUnavailable } from './postgres-profile.js';

function requireAuthorizedDevice(request: Request) {
  const actor = authenticatedSession(request);
  if (actor.session.deviceState !== 'authorized') throw new ForbiddenException();
  return actor;
}

function unavailable(error: unknown): never {
  recordDatabaseFailure(error);
  throw new ServiceUnavailableException();
}

@Controller('v1/me/profile')
class ProfileController {
  public constructor(@Inject(PostgresProfile) private readonly profiles: PostgresProfile) {}

  @Get()
  public read(@Req() request: Request): Promise<{ profile: SocialProfile | null }> {
    if (request.body !== undefined) throw new BadRequestException();
    const { session } = requireAuthorizedDevice(request);
    return runHttpWork(request, async () => {
      const profile = await this.profiles.read(session.accountId).catch(unavailable);
      return { profile };
    });
  }

  @Post()
  public create(@Body() body: unknown, @Req() request: Request): Promise<SocialProfile> {
    const { session, token } = requireAuthorizedDevice(request);
    const input = createProfileSchema.safeParse(body);
    if (!input.success) throw new BadRequestException();
    return runHttpWork(request, async () => {
      const result = await this.profiles.create(session.accountId, token, input.data);
      if (result.status === 'handle-unavailable') throw new ProfileHandleUnavailable();
      if (result.status === 'profile-exists') throw new ConflictException();
      return result.profile;
    });
  }

  @Post('handle-availability')
  @HttpCode(200)
  public availability(
    @Body() body: unknown,
    @Req() request: Request,
  ): Promise<ProfileAvailability> {
    const { session } = requireAuthorizedDevice(request);
    const input = profileHandleCheckSchema.safeParse(body);
    if (!input.success) throw new BadRequestException();
    return runHttpWork(request, async () => {
      const result = await this.profiles
        .availability(session.accountId, requestSource(request), input.data.handle)
        .catch(unavailable);
      if (!result) throw new HttpException('', 429);
      return result;
    });
  }
}

@Module({})
export class ProfileModule implements NestModule {
  public static register(databaseModule: DynamicModule, quotaKey: Uint8Array): DynamicModule {
    return {
      module: ProfileModule,
      imports: [databaseModule],
      controllers: [ProfileController],
      providers: [
        {
          provide: PostgresProfile,
          inject: [Database],
          useFactory: (database: Database) => new PostgresProfile(database.client, quotaKey),
        },
      ],
    };
  }

  public configure(consumer: MiddlewareConsumer): void {
    // GET shares the same resource path as create. Each exact method has its own input rules.
    const path = 'v1/me/profile';
    consumer
      .apply(jsonBodyPolicy(2048, 8, true), exactJsonRoutePolicy(`/${path}`, ['GET', 'POST']))
      .forRoutes({ path, method: RequestMethod.ALL });
    const check = `${path}/handle-availability`;
    consumer
      .apply(jsonBodyPolicy(128, 8, true), exactJsonRoutePolicy(`/${check}`, ['POST']))
      .forRoutes({ path: check, method: RequestMethod.ALL });
  }
}
