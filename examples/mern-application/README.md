# Shopfront (example)

A small MERN shop used to demonstrate ArchVision AI. It is **not** production code: it contains
deliberate architectural problems so the reviewer has something real to find.

- Payments live in `server/services/paymentService.js`.
- Refunds are handled by `server/services/refundService.js` (this file was removed; ArchVision reports it as stale).
- `POST /api/orders` creates an order.
