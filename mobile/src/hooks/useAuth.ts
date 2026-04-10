import { useAuthStore } from '../store/auth.store'

export function useAuth() {
  const { user } = useAuthStore()

  // Stub functions kept for compatibility — login system has been removed.
  // Access is direct via device ID.
  async function login(_email: string, _password: string) {}
  async function register(_payload: object) {}
  async function logout() {}

  return { user, login, register, logout }
}
