import { pool } from '../db/pool.js';

export class OrderRepository {
  async insert(customerId: number, total: number) {
    const { rows } = await pool.query(
      `INSERT INTO orders (customer_id, total, status) VALUES ($1, $2, 'new') RETURNING *`,
      [customerId, total],
    );
    return rows[0];
  }
  async list() {
    return (await pool.query('SELECT * FROM orders')).rows;
  }
}
