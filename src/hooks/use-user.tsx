import {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
  useCallback,
} from 'react';
import type { UserProfile as UserProfileType, Context } from '@/lib/types';
import { getDb } from '@/lib/database';

interface UserContextType {
  user: UserProfileType;
  contexts: Context[];
  addContext: (contextName: string) => void;
  deleteContext: (contextId: string) => void;
  updateContextOrder: (contextIds: string[], generalContextPosition?: number) => void;
  updateGold: (amount: number) => void;
  updateHealth: (amount: number) => void;
  updatePotionPurchase: () => void;
  isLoading: boolean;
}

const UserContext = createContext<UserContextType | undefined>(undefined);

const emptyUser: UserProfileType = {
  name: 'Adventurer',
  email: '',
  avatarUrl: '',
  gold_count: 0,
  health: 100,
};

function dbRowToUserProfile(row: Record<string, unknown>): UserProfileType {
  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? 'Adventurer'),
    email: String(row.email ?? ''),
    avatarUrl: String(row.avatar_url ?? ''),
    gold_count: Number(row.gold_count ?? 0),
    health: Number(row.health ?? 100),
    generalContextOrder: row.general_context_order != null ? Number(row.general_context_order) : undefined,
    damageTaken: Number(row.damage_taken ?? 0),
    dailyPotionPurchases: Number(row.daily_potion_purchases ?? 0),
    lastPotionResetDate: row.last_potion_reset_date as string | undefined,
  };
}

function dbRowToContext(row: Record<string, unknown>): Context {
  return {
    id: String(row.id),
    name: String(row.name),
    order: row.order != null ? Number(row.order) : undefined,
  };
}

export function UserProvider({ children }: { children: ReactNode }) {
  const [userProfile, setUserProfile] = useState<UserProfileType>(emptyUser);
  const [contexts, setContexts] = useState<Context[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      const db = getDb();
      try {
        const [profileRow, contextRows] = await Promise.all([
          db.getUserProfile(),
          db.getAll('contexts'),
        ]);
        if (profileRow) {
          setUserProfile(dbRowToUserProfile(profileRow));
        }
        setContexts(contextRows.map(dbRowToContext));
      } catch (error) {
        console.error('Failed to load user data:', error);
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, []);

  const updateGold = useCallback((amount: number) => {
    const db = getDb();
    db.incrementUserField('gold_count', amount).then(newValue => {
      setUserProfile(prev => ({ ...prev, gold_count: newValue }));
    });
  }, []);

  const updateHealth = useCallback((amount: number) => {
    const db = getDb();

    if (amount < 0) {
      db.incrementUserField('damage_taken', Math.abs(amount));
    } else if (amount > 0) {
      db.updateUserProfile({ damage_taken: 0 });
    }

    db.incrementUserField('health', amount).then(newValue => {
      setUserProfile(prev => ({
        ...prev,
        health: newValue,
        damageTaken: amount > 0 ? 0 : (prev.damageTaken ?? 0) + Math.abs(amount),
      }));
    });
  }, []);

  const addContext = useCallback(
    (contextName: string) => {
      if (!contextName.trim()) return;

      const contextExists = contexts.some(
        (context) => context.name.toLowerCase() === contextName.toLowerCase()
      );
      if (contextExists) return;

      const db = getDb();
      const id = crypto.randomUUID();
      const newContext: Context = { id, name: contextName };

      db.insert('contexts', { id, name: contextName });
      setContexts(prev => [...prev, newContext]);
    },
    [contexts]
  );

  const deleteContext = useCallback((contextId: string) => {
    const db = getDb();
    db.remove('contexts', contextId);
    setContexts(prev => prev.filter(c => c.id !== contextId));
  }, []);

  const updateContextOrder = useCallback(
    (contextIds: string[], generalContextPosition?: number) => {
      if (!contextIds.length) return;

      const db = getDb();
      contextIds.forEach((contextId, index) => {
        let order = index;
        if (generalContextPosition !== undefined && index >= generalContextPosition) {
          order = index + 1;
        }
        db.update('contexts', contextId, { order });
      });

      if (generalContextPosition !== undefined) {
        db.updateUserProfile({ general_context_order: generalContextPosition });
        setUserProfile(prev => ({ ...prev, generalContextOrder: generalContextPosition }));
      }

      setContexts(prev => {
        const updated = [...prev];
        contextIds.forEach((contextId, index) => {
          const ctx = updated.find(c => c.id === contextId);
          if (ctx) {
            let order = index;
            if (generalContextPosition !== undefined && index >= generalContextPosition) {
              order = index + 1;
            }
            ctx.order = order;
          }
        });
        return updated;
      });
    },
    []
  );

  const updatePotionPurchase = useCallback(() => {
    const db = getDb();
    const today = new Date().toISOString().split('T')[0];
    const lastResetDate = userProfile.lastPotionResetDate
      ? userProfile.lastPotionResetDate.split('T')[0]
      : null;

    if (!lastResetDate || lastResetDate !== today) {
      db.updateUserProfile({
        daily_potion_purchases: 1,
        last_potion_reset_date: today,
      });
      setUserProfile(prev => ({
        ...prev,
        dailyPotionPurchases: 1,
        lastPotionResetDate: today,
      }));
    } else {
      db.incrementUserField('daily_potion_purchases', 1).then(newValue => {
        setUserProfile(prev => ({
          ...prev,
          dailyPotionPurchases: newValue,
        }));
      });
    }
  }, [userProfile.lastPotionResetDate]);

  return (
    <UserContext.Provider
      value={{
        user: userProfile,
        contexts,
        isLoading,
        addContext,
        deleteContext,
        updateContextOrder,
        updateGold,
        updateHealth,
        updatePotionPurchase,
      }}
    >
      {children}
    </UserContext.Provider>
  );
}

export function useUser() {
  const context = useContext(UserContext);
  if (context === undefined) {
    throw new Error('useUser must be used within a UserProvider');
  }
  return context;
}
