import { registerOperationsDeskRoutes } from './operationsDeskRouter.ts';
import { Router } from 'express';
import { registerAcademyDeskRoutes } from './academyDeskRouter.ts';
import { registerModules4to10Routes } from './modules4to10Router.ts';
import { registerOracleCoreRoutes } from './oracleCoreRouter.ts';
import { registerOracleOperationsRoutes } from './oracleOperationsRouter.ts';

export function createOracleApiRouter(): Router {
  const router = Router();
  registerModules4to10Routes(router);
  registerOracleCoreRoutes(router);
  registerOracleOperationsRoutes(router);
  registerAcademyDeskRoutes(router);
  registerOperationsDeskRoutes(router);
  return router;
}
