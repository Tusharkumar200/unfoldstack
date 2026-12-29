import type { Request, Response } from 'express';
import { CustomerRepository } from '../customers/customer.repository.js';
import { OrderRepository } from './order.repository.js';
import { OrderService } from './order.service.js';

const service = new OrderService(new OrderRepository(), new CustomerRepository());

export const orderController = {
  async create(req: Request, res: Response) {
    res.status(201).json(await service.place(req.body.customerId, req.body.total));
  },
  async list(_req: Request, res: Response) {
    res.json(await service.list());
  },
};
