import type { DynamicModule, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { Module, RequestMethod } from '@nestjs/common';
import type { PrismaClient } from '../../../generated/prisma/client.js';
import { Database } from '../../shared/database/database.js';
import {
  exactJsonRoutePolicy,
  jsonBodyPolicy,
  noInputPolicy,
} from '../../shared/http/http-policy.js';
import type { SessionState } from './postgres-session-repository.js';
import { PostgresSessionRepository } from './postgres-session-repository.js';
import { SessionController } from './session.controller.js';
import { SessionHttpService } from './session-http.service.js';
import { SessionIssuanceHttpService } from './session-issuance-http.service.js';

@Module({})
export class SessionModule implements NestModule {
  public static register(
    databaseModule: DynamicModule,
    loginKey?: Uint8Array,
    firstDeviceEligible?: (client: PrismaClient, session: SessionState) => Promise<boolean>,
  ): DynamicModule {
    return {
      module: SessionModule,
      imports: [databaseModule],
      controllers: [SessionController],
      providers: [
        {
          provide: SessionHttpService,
          inject: [Database],
          useFactory: (database: Database) =>
            new SessionHttpService(
              new PostgresSessionRepository(database.client),
              firstDeviceEligible && ((session) => firstDeviceEligible(database.client, session)),
            ),
        },
        {
          provide: SessionIssuanceHttpService,
          inject: [Database],
          useFactory: (database: Database) =>
            new SessionIssuanceHttpService(database.client, loginKey),
        },
      ],
      exports: [SessionHttpService],
    };
  }

  public configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(jsonBodyPolicy(), noInputPolicy('/v1/session', ['GET']))
      .forRoutes({ path: 'v1/session', method: RequestMethod.ALL });
    for (const route of ['renew', 'recover', 'logout', 'logout-receipt']) {
      const path = `v1/session/${route}`;
      consumer
        .apply(jsonBodyPolicy(1024, 8), exactJsonRoutePolicy(`/${path}`, ['POST']))
        .forRoutes({ path, method: RequestMethod.ALL });
    }
  }
}
