import { jwtVerify } from 'jose';

const secret = new TextEncoder().encode(process.env.SESSION_SECRET);

export async function requireSession(request: Request) {
  const token = request.headers.get('authorization')?.slice(7) ?? '';
  const { payload } = await jwtVerify(token, secret);
  return payload.sub as string;
}
