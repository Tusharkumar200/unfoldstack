import { PostList } from '@/components/PostList';
import { listPosts } from '@/lib/posts';

export default async function Home() {
  return <PostList posts={await listPosts()} />;
}
