import type { DynamicModule, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { Module, RequestMethod } from '@nestjs/common';
import { Database } from '../shared/database/database.js';
import { exactJsonRoutePolicy, jsonBodyPolicy } from '../shared/http/http-policy.js';
import { BootstrapController } from './bootstrap/bootstrap.controller.js';
import type { BootstrapConfig } from './bootstrap/bootstrap-config.js';
import { BootstrapHttpService } from './bootstrap/bootstrap-http.service.js';
import { PostgresBootstrapLimits } from './bootstrap/postgres-bootstrap-limits.js';
import { PostgresInitialDeviceBootstrap } from './bootstrap/postgres-initial-device-bootstrap.js';
import { PostgresVaultRepository } from './postgres-vault-repository.js';

export const bootstrapMaxBodyBytes = 192 * 1024;

@Module({})
export class VaultModule implements NestModule {
  public static register(databaseModule: DynamicModule, config?: BootstrapConfig): DynamicModule {
    return {
      module: VaultModule,
      imports: [databaseModule],
      controllers: [BootstrapController],
      providers: [
        {
          provide: BootstrapHttpService,
          inject: [Database],
          useFactory: (database: Database) => {
            if (!config) return new BootstrapHttpService();
            const limits = new PostgresBootstrapLimits(database.client, config);
            return new BootstrapHttpService({
              bootstrap: new PostgresInitialDeviceBootstrap(
                database.client,
                new PostgresVaultRepository(database.client, config.keys),
                undefined,
                limits,
              ),
              limits,
            });
          },
        },
      ],
      exports: [],
    };
  }

  public configure(consumer: MiddlewareConsumer): void {
    for (const path of ['/v1/vault/bootstrap', '/v1/vault/bootstrap/receipt']) {
      consumer
        .apply(jsonBodyPolicy(bootstrapMaxBodyBytes, 8, true), exactJsonRoutePolicy(path, ['POST']))
        .forRoutes({ path: path.slice(1), method: RequestMethod.ALL });
    }
  }
}
