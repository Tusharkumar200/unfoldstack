import { login } from '../api/client';

export default function Login() {
  const submit = (e) => {
    e.preventDefault();
    return login(Object.fromEntries(new FormData(e.target)));
  };
  return (
    <form onSubmit={submit}>
      <input name="email" />
      <input name="password" type="password" />
      <button>Sign in</button>
    </form>
  );
}
