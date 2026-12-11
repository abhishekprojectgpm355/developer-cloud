'use client';

import * as React from 'react';
import { usePathname } from 'next/navigation';
import { fetchCurrentUser, type AuthUser } from '@/lib/auth-client';

type Account = AuthUser | null | undefined;
const AccountContext = React.createContext<{ account: Account } | null>(null);

function useAccountSession(enabled: boolean) {
  const pathname = usePathname();
  const [account, setAccount] = React.useState<Account>();

  React.useEffect(() => {
    if (!enabled) return;
    let ignore = false;
    let version = 0;

    async function loadAccount() {
      const request = ++version;
      const session = await fetchCurrentUser().catch(() => null);
      if (!ignore && request === version) setAccount(session?.user ?? null);
    }

    void loadAccount();
    window.addEventListener('focus', loadAccount);
    return () => {
      ignore = true;
      window.removeEventListener('focus', loadAccount);
    };
  }, [enabled, pathname]);

  return account;
}

export function PublicAccountProvider({ children }: { children: React.ReactNode }) {
  const account = useAccountSession(true);
  return <AccountContext.Provider value={{ account }}>{children}</AccountContext.Provider>;
}

export function usePublicAccount() {
  const context = React.useContext(AccountContext);
  const localAccount = useAccountSession(context === null);
  return context ? context.account : localAccount;
}
