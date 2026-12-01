/**
 * The secret vault for partner keys (connections register). In production this is Google
 * Secret Manager; tests use memory. Keys go only here: never code, database, logs or events.
 */
export interface SecretVault {
  put(name: string, value: string): Promise<void>;
  get(name: string): Promise<string | undefined>;
  has(name: string): Promise<boolean>;
  remove(name: string): Promise<void>;
}

export class MemoryVault implements SecretVault {
  private store = new Map<string, string>();
  async put(name: string, value: string) {
    this.store.set(name, value);
  }
  async get(name: string) {
    return this.store.get(name);
  }
  async has(name: string) {
    return this.store.has(name);
  }
  async remove(name: string) {
    this.store.delete(name);
  }
}

/** Vault name for one field of one connector in one environment. */
export function vaultName(connector: string, env: 'test' | 'live', field: string): string {
  return `connections/${connector}/${env}/${field}`;
}
