import axios from 'axios';

export const api = axios.create({ baseURL: '/api' });

export const login = (credentials) => api.post('/auth/login', credentials);
export const listProducts = () => api.get('/products');
export const placeOrder = (items) => api.post('/orders', { items });
export const getOrder = (id) => api.get(`/orders/${id}`);
