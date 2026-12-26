import { CustomerRepository } from '../customers/customer.repository.js';
import { OrderRepository } from './order.repository.js';

export class OrderService {
  constructor(
    private readonly orders: OrderRepository,
    private readonly customers: CustomerRepository,
  ) {}

  async place(customerId: number, total: number) {
    const customer = await this.customers.find(customerId);
    if (!customer) throw new Error('Unknown customer');
    return this.orders.insert(customerId, total);
  }
  list() {
    return this.orders.list();
  }
}
