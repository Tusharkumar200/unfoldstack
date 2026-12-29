import express from 'express';
import { orderRouter } from './orders/order.routes.js';

const app = express();
app.use(express.json());
app.get('/health', (_req, res) => {
  res.json({ ok: true });
});
app.use('/v1/orders', orderRouter);
app.listen(Number(process.env.PORT ?? 3000));
