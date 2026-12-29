import { prisma } from './db';

export const listPosts = () => prisma.post.findMany({ where: { published: true } });
export const getPost = (id: string) => prisma.post.findUnique({ where: { id }, include: { author: true } });
export async function createPost(authorId: string, input: { title: string; body: string }) {
  return prisma.post.create({ data: { ...input, authorId } });
}
export const deletePost = (id: string) => prisma.post.delete({ where: { id } });
