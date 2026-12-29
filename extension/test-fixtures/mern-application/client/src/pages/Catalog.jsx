import { useEffect, useState } from 'react';
import { listProducts } from '../api/client';
import ProductCard from '../components/ProductCard';

export default function Catalog() {
  const [products, setProducts] = useState([]);
  useEffect(() => {
    listProducts().then((r) => setProducts(r.data));
  }, []);
  return products.map((p) => <ProductCard key={p._id} product={p} />);
}
