import { pool } from '../db/pool.js';

export class CustomerRepository {
  async find(id: number) {
    const { rows } = await pool.query('SELECT * FROM customers WHERE id = $1', [id]);
    return rows[0];
  }
}
