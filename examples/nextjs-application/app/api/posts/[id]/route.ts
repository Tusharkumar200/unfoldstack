import { deletePost, getPost } from '@/lib/posts';

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  return Response.json(await getPost((await params).id));
}

export async function DELETE(_request: Request, { params }: Context) {
  await deletePost((await params).id);
  return new Response(null, { status: 204 });
}
