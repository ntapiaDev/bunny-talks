import type { DynamicModule, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { Controller, Get, Module, RequestMethod } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LoginModule } from './auth/login/login.module.js';
import { RegistrationModule } from './auth/registration/registration.module.js';
import { PublicRoute, SessionGuard } from './auth/sessions/session.guard.js';
import { SessionModule } from './auth/sessions/session.module.js';
import type { HttpConfig } from './config.js';
import { ProfileModule } from './profile/profile.module.js';
import { DatabaseModule } from './shared/database/database.module.js';
import { HttpInputGuard } from './shared/http/http-input.guard.js';
import { jsonBodyPolicy, noInputPolicy } from './shared/http/http-policy.js';
import { canStartFirstDeviceBootstrap } from './vault/bootstrap/bootstrap-eligibility.js';
import { VaultModule } from './vault/vault.module.js';

@Controller('health/live')
class HealthController {
  @Get()
  @PublicRoute()
  public live(): { status: 'ok' } {
    return { status: 'ok' };
  }
}

@Module({})
export class AppModule implements NestModule {
  public static register(config: HttpConfig): DynamicModule {
    if (config.mode === 'production' && config.registration)
      throw new Error('Invalid registration configuration');
    if (config.mode === 'production' && config.login)
      throw new Error('Invalid login configuration');
    if (config.mode === 'production' && config.bootstrap)
      throw new Error('Invalid vault bootstrap configuration');
    // Share this exact module instance with every consumer; never register it per domain.
    const databaseModule = DatabaseModule.register(config.databaseUrl);
    return {
      module: AppModule,
      imports: [
        databaseModule,
        SessionModule.register(
          databaseModule,
          config.login?.hmacKey,
          config.bootstrap ? canStartFirstDeviceBootstrap : undefined,
        ),
        LoginModule.register(databaseModule, config.login),
        RegistrationModule.register(databaseModule, config.registration),
        VaultModule.register(databaseModule, config.bootstrap),
        // Temporary integration gate. Profile admission owns a separate budget and HMAC domain.
        ...(config.bootstrap
          ? [ProfileModule.register(databaseModule, config.bootstrap.quotaKey)]
          : []),
      ],
      controllers: [HealthController],
      providers: [
        { provide: APP_GUARD, useClass: HttpInputGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    };
  }

  public configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(jsonBodyPolicy(), noInputPolicy('/health/live', ['GET']))
      .forRoutes({ path: 'health/live', method: RequestMethod.ALL });
  }
}
