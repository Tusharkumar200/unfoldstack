import { Router } from 'express';
import { requireAuth } from '../auth/require-api-key.js';
import { orderController } from './order.controller.js';

export const orderRouter = Router();
orderRouter.use(requireAuth);
orderRouter.post('/', orderController.create);
orderRouter.get('/', orderController.list);
