import { createPost, listPosts } from '@/lib/posts';
import { requireSession } from '@/lib/session';

export async function GET() {
  return Response.json(await listPosts());
}

export async function POST(request: Request) {
  const authorId = await requireSession(request);
  return Response.json(await createPost(authorId, await request.json()), { status: 201 });
}
