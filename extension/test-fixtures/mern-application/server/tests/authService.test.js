import { expect, it } from 'vitest';
import authService from '../services/authService';

it('exposes login and register', () => {
  expect(Object.keys(authService)).toEqual(['login', 'register']);
});
