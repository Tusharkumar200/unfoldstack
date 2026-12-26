import { placeOrder } from '../api/client';

export default function Checkout({ cart }) {
  const submit = async () => {
    await placeOrder(cart);
  };
  return <button onClick={submit}>Place order</button>;
}
