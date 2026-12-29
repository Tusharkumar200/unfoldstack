import { DeleteButton } from '@/components/DeleteButton';
import { getPost } from '@/lib/posts';

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const post = await getPost((await params).id);
  return (
    <article>
      <h1>{post?.title}</h1>
      <DeleteButton id={post!.id} />
    </article>
  );
}
