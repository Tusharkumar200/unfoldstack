# Example: how placing an order works

A finished answer to "What happens when a customer places an order, and is anything wrong with it?" for a small Express and React shop. Notice that each claim has a source, that doubt is stated, and that the scope is explicit.

---

Placing an order charges the card first and saves the order second, so a failed save leaves a paying customer with no order.

Read: `client/src` and `server`, except tests. Not read: nothing else is relevant to this flow.

```mermaid
sequenceDiagram
  actor C as Customer
  participant P as Checkout.jsx
  participant A as POST /api/orders
  participant G as protect
  participant O as orderController
  participant S as orderService
  participant Y as paymentService
  participant N as notificationService
  participant M as MongoDB
  C->>P: Place order
  P->>A: placeOrder(items)
  A->>G: check token
  G->>M: User.findById
  A->>O: createOrder
  O->>S: place(user, items)
  S->>M: Product.find
  S->>Y: charge(user, total)
  Note over S,Y: The card is charged here
  S->>M: Order.create
  S->>N: orderPlaced(user, order)
  O-->>P: 201
```

| Step | Source |
| --- | --- |
| Page calls the API client | `client/src/pages/Checkout.jsx:5`, `client/src/api/client.js:7` |
| Router mounted behind `protect` | `server/server.js:12` |
| Token checked and user loaded | `server/middleware/auth.js:7`, `server/middleware/auth.js:8` |
| Controller calls the service | `server/controllers/orderController.js:4` |
| Card charged | `server/services/orderService.js:9`, `server/services/paymentService.js:6` |
| Order saved | `server/services/orderService.js:10` |
| Email sent | `server/services/orderService.js:11`, `server/services/notificationService.js:8` |

## Findings

**The card is charged before the order exists (high).** If `Order.create` fails at `server/services/orderService.js:10`, the charge at line 9 stands and nothing records it. Smallest fix: save the order as pending, charge, then mark it paid.

**Quantity is ignored in the total (high).** The total adds one price per product (`server/services/orderService.js:8`), although each item has a quantity (`server/models/Order.js:5`). Ordering three of something charges for one.

**A failed email fails the request (medium).** `orderPlaced` is awaited at `server/services/orderService.js:11`, so a mail outage returns an error after the customer has paid. They may try again and pay twice.

**Signed-in users can probably read each other's orders (high, some doubt).** `getOrder` looks up by id only (`server/controllers/orderController.js:9`) and `protect` checks identity, not ownership. I found no ownership check, but have not seen this run.

## Unknown

- Whether Stripe webhooks reconcile payments elsewhere. Nothing in this repository handles them.
