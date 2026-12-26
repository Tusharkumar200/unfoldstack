'use client';

export function DeleteButton({ id }: { id: string }) {
  return <button onClick={() => fetch(`/api/posts/${id}`, { method: 'DELETE' })}>Delete</button>;
}
